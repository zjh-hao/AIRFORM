"""Same-origin scene selector + lease-controlled Astra bridge on loopback.

Run from repository root: python -m backend.astra.server --probe
or python -m backend.astra.server (serves the bundled scenes).
Packet v1: uint32 LE JSON length | UTF-8 JSON | JPEG | uint16 LE aligned Z.
"""
import argparse
import json
from pathlib import Path
import secrets
import socket
import struct
import threading
import time
import webbrowser
from functools import partial
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

import cv2
import numpy as np

from .camera import AstraCamera
from .capture_process import IsolatedAstra
from .gestures import PALM, classify_frame
from .hand_gpu import GpuHandTracker
from .hand_tracking import HandTracker, TrackedAstra
from .scene_sketch import recognize_scene
from .scene_files import SCENE_DIR, scene_file
from .sketch_model import get_sketch_recognizer

MENU = SCENE_DIR / 'menu.html'
LEASE_SECONDS = 15
SERVER_NAME = 'AIRFORM-Astra-Python'

SCENE_CONTENT_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.wasm': 'application/wasm',
    '.glb': 'model/gltf-binary',
}


def pack_frame(bgr, depth, metadata):
    ok, jpeg = cv2.imencode('.jpg', bgr, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not ok:
        raise RuntimeError('Cannot encode Astra color frame')
    header = json.dumps({**metadata, 'version': 1, 'jpeg_bytes': jpeg.nbytes,
                         'depth_bytes': depth.nbytes}, separators=(',', ':')).encode()
    return struct.pack('<I', len(header)) + header + jpeg.tobytes() + depth.astype('<u2', copy=False).tobytes()


def _sample_landmark_depth_mm(depth, point):
    if depth is None or not isinstance(point, dict):
        return None
    px, py = point.get('x'), point.get('y')
    if px is None or py is None or not (0.0 <= px <= 1.0 and 0.0 <= py <= 1.0):
        return None
    h, w = depth.shape[:2]
    u = min(w - 1, max(0, int(round(px * w))))
    v = min(h - 1, max(0, int(round(py * h))))
    patch = depth[max(0, v - 2):min(h, v + 3), max(0, u - 2):min(w, u + 3)]
    vals = patch[(patch >= 220) & (patch <= 3800)]
    if vals.size < 3:
        return None
    vals.sort()
    # Keep nearest foreground cluster (<= 22mm step, <= 65mm total span)
    start = 0
    for i in range(1, vals.size):
        if int(vals[i]) - int(vals[i - 1]) > 22 or int(vals[i]) - int(vals[start]) > 65:
            if i - start >= 3:
                return float(np.median(vals[start:i]))
            start = i
    cluster = vals[start:]
    return float(np.median(cluster)) if cluster.size >= 3 else None


def _palm_surface_mm(values):
    if len(values) < 3:
        return None
    center = float(np.median(values))
    inliers = [mm for mm in values if abs(mm - center) <= 65]
    return round(float(np.median(inliers)), 1) if len(inliers) >= 3 else None


def _sample_hand_depth_mm(depth, hand, intrinsics=None):
    if depth is None or not isinstance(hand, list) or len(hand) < 21:
        return None
    tip_mm = _sample_landmark_depth_mm(depth, hand[8])
    palm_vals = []
    for idx in PALM:
        mm = _sample_landmark_depth_mm(depth, hand[idx])
        if mm is not None:
            palm_vals.append(mm)
    # Wrist and knuckles often fall on silhouettes or registration holes.
    # Use the interior of the palm as a second set of independent samples.
    wrist = hand[0]
    knuckles = [hand[i] for i in PALM[1:] if isinstance(hand[i], dict)
                and hand[i].get('x') is not None and hand[i].get('y') is not None]
    if not isinstance(wrist, dict) or wrist.get('x') is None or wrist.get('y') is None:
        knuckles = []
    max_depth = float('inf')
    if intrinsics is not None and knuckles:
        # A single mistracked knuckle must not veto the whole hand.
        fx, fy = intrinsics[:2]
        h, w = depth.shape[:2]
        spans = [((p['x']-wrist['x'])*w/fx)**2 + ((p['y']-wrist['y'])*h/fy)**2
                 for p in knuckles]
        span = float(np.median(spans))**.5
        if span > 0:
            max_depth = 160 / span
    palm_vals = [mm for mm in palm_vals if mm <= max_depth]
    palm_mm = _palm_surface_mm(palm_vals)
    if palm_mm is None:
        for point in knuckles:
            mid = {axis: (point[axis]+wrist[axis])*.5 for axis in ('x', 'y')}
            mm = _sample_landmark_depth_mm(depth, mid)
            if mm is not None and mm <= max_depth:
                palm_vals.append(mm)
        palm_mm = _palm_surface_mm(palm_vals)
    if palm_mm is None:
        # Two matching palm samples can corroborate a measured fingertip for
        # drawing. Do not send weak depth to the relative Z drag controller.
        if (len(palm_vals) == 2 and abs(palm_vals[0]-palm_vals[1]) <= 65
                and tip_mm is not None and abs(tip_mm-sum(palm_vals)/2) <= 140):
            return {'tipMm': round(tip_mm, 1), 'palmMm': None, 'source': '指尖实测'}
        return None
    # Keep measured and inferred depth separate. A fingertip on the
    # silhouette often samples the background instead of the finger.
    if tip_mm is None or abs(tip_mm - palm_mm) > 140:
        return {'tipMm': None, 'palmMm': palm_mm, 'source': '掌心深度辅助'}
    return {'tipMm': round(tip_mm, 1), 'palmMm': palm_mm, 'source': '指尖实测'}


def _render_preview_jpeg(bgr, depth, mode='color'):
    if bgr is None and depth is None:
        return None

    def make_color(w, h):
        if bgr is None:
            return np.full((h, w, 3), 24, dtype=np.uint8)
        small = cv2.resize(bgr, (w, h), interpolation=cv2.INTER_AREA)
        return cv2.flip(small, 1)

    def make_depth(w, h):
        if depth is None:
            return np.full((h, w, 3), 24, dtype=np.uint8)
        d = cv2.resize(depth, (w, h), interpolation=cv2.INTER_NEAREST)
        d = cv2.flip(d, 1)
        valid = (d >= 200) & (d <= 3500)
        norm = np.clip((d.astype(np.float32) - 250.0) / 1450.0, 0.0, 1.0)
        u8 = (np.round((1.0 - norm) * 255.0)).astype(np.uint8)
        colored = cv2.applyColorMap(u8, cv2.COLORMAP_TURBO)
        colored[~valid] = (32, 22, 16)
        return colored

    if mode == 'depth':
        canvas = make_depth(320, 240)
    elif mode == 'split':
        left = make_color(240, 180)
        right = make_depth(240, 180)
        canvas = np.hstack([left, right])
        canvas[:, 239:241] = (180, 210, 230)
    else:
        canvas = make_color(320, 240)

    ok, jpeg = cv2.imencode('.jpg', canvas, [cv2.IMWRITE_JPEG_QUALITY, 68])
    return jpeg.tobytes() if ok else None


class CaptureManager:
    """Single camera owner, bounded latest-frame slot and per-browser lease.

    All native camera operations happen on one thread. Stop joins that owner
    before another session can open; stale stop/frame requests cannot affect a
    new session. A closed/crashed browser loses its lease and releases hardware.
    """
    def __init__(self, factory=IsolatedAstra, lease_seconds=LEASE_SECONDS, tracked=False):
        self.factory, self.lease_seconds = factory, lease_seconds
        self.tracked = tracked
        self.lock = threading.RLock()
        self.changed = threading.Condition(self.lock)
        self.lifecycle = threading.Lock()
        self.thread = None
        self.session = None
        self.error = None
        self.packet = None
        self.tracking_packet = None
        self.latest_bgr = None
        self.latest_depth = None
        self.sequence = 0
        self.captured_at = 0

    def start(self, mode='VIDEO', delegate='GPU', lite=False, head_pose=False):
        if mode not in ('VIDEO', 'IMAGE'):
            raise ValueError('Invalid Astra inference mode')
        if delegate not in ('GPU', 'CPU'):
            raise ValueError('Invalid Astra inference device')
        with self.lifecycle:
            with self.changed:
                if self.thread and self.thread.is_alive():
                    raise RuntimeError('Astra is already in use; stop the other page/session first')
                self.session = secrets.token_urlsafe(24)
                self.error = self.packet = self.tracking_packet = None
                self.latest_bgr = self.latest_depth = None
                self.sequence = 0
                self.stop_event = threading.Event()
                self.ready = threading.Event()
                self.last_request = time.monotonic()
                self.thread = threading.Thread(target=self._capture, args=(mode, delegate, bool(lite), head_pose),
                                               name='astra-capture', daemon=True)
                self.thread.start()
            if not self.ready.wait(32):
                self.stop_event.set()
                raise RuntimeError('Astra startup timed out; wait for release before retrying')
            with self.changed:
                if self.error:
                    raise RuntimeError(self.error)
                self.last_request = time.monotonic()
                return {'session': self.session, **self.metadata}

    def _capture(self, mode, delegate, lite=False, head_pose=False):
        camera = None
        try:
            tracker = GpuHandTracker if delegate == 'GPU' else HandTracker
            camera = TrackedAstra(self.factory, mode, tracker, head_pose=head_pose) if self.tracked else self.factory()
            with self.changed:
                self.last_request = time.monotonic()
                self.metadata = {**camera.registration.metadata, 'device': camera.info}
            while not self.stop_event.is_set():
                if time.monotonic() - self.last_request > self.lease_seconds:
                    raise RuntimeError('Astra session expired; camera released')
                bgr, depth, timing = camera.read()
                sequence = timing.get('sequence', self.sequence + 1)
                tracking = timing.get('tracking')
                landmarks = tracking.get('landmarks', []) if isinstance(tracking, dict) else []
                hand_depths = [_sample_hand_depth_mm(depth, hand, self.metadata.get('intrinsics'))
                               for hand in landmarks]
                tracking_payload = {
                    'sequence': sequence,
                    'width': int(depth.shape[1]),
                    'height': int(depth.shape[0]),
                    'host_pair_gap_ms': timing.get('host_pair_gap_ms', 0.0),
                    'tracking': tracking,
                    'handDepths': hand_depths,
                    'gestures': classify_frame(tracking, hand_depths),
                }
                if head_pose:
                    tracking_payload['headPose'] = timing.get('headPose')
                tracking_bytes = json.dumps(tracking_payload, separators=(',', ':')).encode()
                packet = None if lite else pack_frame(bgr, depth, {**self.metadata, **timing, 'sequence': sequence})
                with self.changed:
                    self.packet = packet
                    self.tracking_packet = tracking_bytes
                    self.latest_bgr = bgr
                    self.latest_depth = depth
                    self.sequence = sequence
                    self.captured_at = time.monotonic()
                    self.ready.set()
                    self.changed.notify_all()
        except Exception as error:
            with self.changed:
                self.error = str(error)
        finally:
            if camera is not None:
                camera.close()
            with self.changed:
                self.ready.set()
                self.changed.notify_all()

    def _wait_ready_slot(self, session, after):
        with self.changed:
            self._authorize(session)
            self.last_request = time.monotonic()
            self.changed.wait_for(lambda: self.error or self.sequence > after or self.stop_event.is_set(), timeout=1)
            self._authorize(session)
            if self.error:
                raise RuntimeError(self.error)
            if self.stop_event.is_set() or self.sequence == 0:
                raise RuntimeError('Astra has stopped')
            if time.monotonic() - self.captured_at > 1:
                raise RuntimeError('Astra stream is stale; stop and reconnect the camera')
            return self.sequence > after

    def frame(self, session, after):
        with self.changed:
            fresh = self._wait_ready_slot(session, after)
            if not self.packet:
                raise RuntimeError('Astra has stopped')
            return self.packet if fresh else None

    def tracking(self, session, after):
        with self.changed:
            fresh = self._wait_ready_slot(session, after)
            if not self.tracking_packet:
                raise RuntimeError('Astra has stopped')
            return self.tracking_packet if fresh else None

    def preview(self, session, mode='color'):
        with self.changed:
            self._authorize(session)
            self.last_request = time.monotonic()
            if self.error:
                raise RuntimeError(self.error)
            if self.stop_event.is_set():
                raise RuntimeError('Astra has stopped')
            bgr, depth = self.latest_bgr, self.latest_depth
        return _render_preview_jpeg(bgr, depth, mode)

    def _authorize(self, session):
        if not session or session != self.session:
            raise PermissionError('Stale or invalid Astra session')

    def stop(self, session=None, shutdown=False):
        with self.lifecycle:
            with self.changed:
                if not shutdown:
                    self._authorize(session)
                thread = self.thread
                if thread is None:
                    return
                self.stop_event.set()
                self.changed.notify_all()
            thread.join(timeout=8)
            if thread.is_alive():
                raise RuntimeError('Camera is still releasing; do not open another capture process')
            with self.changed:
                self.thread = self.packet = self.tracking_packet = None
                self.latest_bgr = self.latest_depth = None
                self.session = None


def handler_for(manager, menu_file, port, sketch_recognizer=None, scene_directory=SCENE_DIR):
    allowed_hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
    recognizer = sketch_recognizer or get_sketch_recognizer()
    scene_root = scene_directory
    if isinstance(scene_root, (str, Path)):
        scene_root = Path(scene_root).resolve()
    if isinstance(menu_file, str):
        menu_file = Path(menu_file)

    class Handler(BaseHTTPRequestHandler):
        server_version = SERVER_NAME
        protocol_version = 'HTTP/1.1'

        def setup(self):
            super().setup()
            self.request.settimeout(15.0)

        def handle(self):
            try:
                super().handle()
            except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, TimeoutError, OSError):
                self.close_connection = True

        def _check_host(self):
            if self.headers.get('Host') not in allowed_hosts:
                self.close_connection = True
                self.send_error(403, 'Use localhost or 127.0.0.1')
                return False
            return True

        def _send(self, data, content_type='application/json', status=200, cache_control='no-store'):
            try:
                self.send_response(status)
                if status != 204:
                    self.send_header('Content-Type', content_type)
                    self.send_header('Content-Length', str(len(data)))
                self.send_header('Cache-Control', cache_control)
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.end_headers()
                if status != 204 and data:
                    self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError, OSError):
                self.close_connection = True

        def _json(self, data, status=200):
            self._send(json.dumps(data).encode(), status=status)

        def _serve_scene(self, route_path):
            if scene_root is None or not scene_root.is_dir():
                self.send_error(404)
                return
            rel_raw = unquote(route_path[len('/scene/'):]).lstrip('/')
            if not rel_raw:
                rel_raw = 'index.html'
            candidate = scene_file(scene_root, rel_raw)
            if candidate is None:
                self.send_error(404)
                return
            mime = SCENE_CONTENT_TYPES.get(candidate.suffix.lower(), 'application/octet-stream')
            try:
                payload = candidate.read_bytes()
            except OSError:
                self.send_error(404)
                return
            self._send(payload, mime, 200, cache_control='no-cache')

        def do_GET(self):
            if not self._check_host():
                return
            route = urlsplit(self.path)
            if route.path == '/api/astra/frame':
                query = parse_qs(route.query)
                try:
                    packet = manager.frame(query.get('session', [''])[0], int(query.get('after', ['0'])[0]))
                except (RuntimeError, ValueError, PermissionError) as error:
                    self._json({'error': str(error)}, 409)
                    return
                self._send(packet or b'', 'application/octet-stream', 200 if packet else 204)
            elif route.path == '/api/astra/tracking':
                query = parse_qs(route.query)
                try:
                    packet = manager.tracking(query.get('session', [''])[0], int(query.get('after', ['0'])[0]))
                except (RuntimeError, ValueError, PermissionError) as error:
                    self._json({'error': str(error)}, 409)
                    return
                self._send(packet or b'', 'application/json', 200 if packet else 204)
            elif route.path == '/api/astra/preview':
                query = parse_qs(route.query)
                try:
                    jpeg = manager.preview(query.get('session', [''])[0], query.get('mode', ['color'])[0])
                except (RuntimeError, ValueError, PermissionError) as error:
                    self._json({'error': str(error)}, 409)
                    return
                self._send(jpeg or b'', 'image/jpeg', 200 if jpeg else 204)
            elif route.path == '/api/sketch/status':
                self._json(recognizer.status())
            elif route.path.startswith('/api/'):
                self.send_error(404)
            elif route.path == '/scene':
                location = '/scene/' + (f'?{route.query}' if route.query else '')
                self.send_response(302)
                self.send_header('Location', location)
                self.send_header('Content-Length', '0')
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
            elif route.path.startswith('/scene/'):
                self._serve_scene(route.path)
            elif route.path in ('/', '/index.html', '/AIRFORM.html'):
                # Expose the menu only. Its parent also contains source and local data.
                try:
                    page = menu_file.read_bytes()
                except OSError:
                    self.send_error(404)
                    return
                self._send(page, SCENE_CONTENT_TYPES['.html'])
            else:
                self.send_error(404)

        def do_POST(self):
            if not self._check_host():
                return
            origin = self.headers.get('Origin')
            if (self.headers.get('X-KineGlow-Client') != '1'
                    or self.headers.get_content_type() != 'application/json'
                    or (origin is not None and origin not in {f'http://{h}' for h in allowed_hosts})):
                self.close_connection = True
                self._json({'error': 'Same-origin AIRFORM client required'}, 403)
                return
            try:
                max_bytes = 65536 if self.path == '/api/sketch/recognize' else 4096
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 <= size <= max_bytes:
                    self.close_connection = True
                    raise ValueError('Invalid body size')
                body = json.loads(self.rfile.read(size) or b'{}')
                if not isinstance(body, dict):
                    raise ValueError('Expected a JSON object')
                if self.path == '/api/astra/start':
                    self._json(manager.start(
                        body.get('inference', 'VIDEO'),
                        body.get('delegate', 'GPU'),
                        lite=bool(body.get('lite', False)),
                        head_pose=body.get('headPose') is True,
                    ))
                elif self.path == '/api/astra/stop':
                    manager.stop(body.get('session'))
                    self._json({'stopped': True})
                elif self.path == '/api/sketch/recognize' and body.get('sceneInput') is True:
                    self._json(recognize_scene(recognizer, body))
                elif self.path == '/api/sketch/recognize':
                    result = recognizer.recognize(
                        body.get('strokes'),
                        closed_hint=bool(body.get('closedHint', False)),
                        fallback_strokes=body.get('fallbackStrokes'),
                        fallback_closed_hint=bool(body.get('fallbackClosedHint', False)),
                        scene_hint=body.get('sceneHint'),
                    )
                    self._json(result)
                else:
                    self.send_error(404)
            except (RuntimeError, ValueError, PermissionError) as error:
                self._json({'error': str(error)}, 409)

        def log_request(self, code='-', size='-'):
            # A frame request happens many times/second; keep console output
            # useful and never log the per-session token in its query string.
            if urlsplit(self.path).path in ('/api/astra/frame', '/api/astra/tracking', '/api/astra/preview'):
                if isinstance(code, int) and code >= 400:
                    self.log_message('Astra stream request: HTTP %s', code)
                return
            super().log_request(code, size)

    return Handler


def probe(factory, frames):
    camera = factory()
    try:
        start = time.monotonic()
        rows = []
        for _ in range(frames):
            bgr, depth, timing = camera.read()
            valid = depth[depth > 0]
            rows.append({'depth_index': timing['depth_index'], 'valid_depth_pixels': len(valid),
                         'median_mm': float(np.median(valid)) if len(valid) else None,
                         'host_pair_gap_ms': timing['host_pair_gap_ms']})
        return {'device': camera.info, 'calibration': camera.depth.params.as_dict(),
                'frames': frames, 'seconds': time.monotonic() - start,
                'color_shape': list(bgr.shape), 'aligned_depth_shape': list(depth.shape),
                'first': rows[0], 'last': rows[-1],
                'all_frames_have_depth': all(row['valid_depth_pixels'] > 0 for row in rows),
                'depth_indices_increase': all(a['depth_index'] < b['depth_index'] for a, b in zip(rows, rows[1:])),
                'note': 'Host-paired RGB-D; not hardware synchronized. No camera images saved.'}
    finally:
        camera.close()


class WorkshopServer(ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def experiment_is_running(port):
    connection = HTTPConnection('127.0.0.1', port, timeout=1)
    try:
        connection.request('GET', '/scene/assets/airform-v11-ready.svg')
        response = connection.getresponse()
        return response.status == 200 and response.getheader('Server', '').split(' ', 1)[0] == SERVER_NAME
    except (OSError, HTTPException):
        return False
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--openni-dir')
    parser.add_argument('--uri')
    parser.add_argument('--color-index', type=int)
    parser.add_argument('--color-mirrored', action='store_true', help='Unmirror firmware-mirrored UVC input before registration')
    parser.add_argument('--port', type=int, default=4297)
    parser.add_argument('--probe', action='store_true')
    parser.add_argument('--open-browser', action='store_true')
    parser.add_argument('--open-scene', action='store_true', help='Open the Sakuramachi scene on this server')
    parser.add_argument('--open-menu', action='store_true', help='Open the scene selector on the local server')
    parser.add_argument('--frames', type=int, default=30)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    if not 1 <= args.frames <= 1000 or not 1024 <= args.port <= 65535:
        parser.error('frames must be 1..1000; port must be 1024..65535')
    options = dict(openni_dir=args.openni_dir, uri=args.uri, color_index=args.color_index,
                   color_mirrored=args.color_mirrored)
    if args.probe:
        result = probe(partial(AstraCamera, **options), args.frames)
        content = json.dumps(result, indent=2)
        print(content)
        if args.report:
            args.report.parent.mkdir(parents=True, exist_ok=True)
            args.report.write_text(content, encoding='utf-8')
        if not result['all_frames_have_depth'] or not result['depth_indices_increase']:
            raise RuntimeError('Astra probe did not produce valid advancing depth frames')
        return
    for page in (MENU, SCENE_DIR / 'index.html', SCENE_DIR / 'lake.html'):
        if not page.is_file():
            parser.error(f'Missing AIRFORM page: {page.name}')
    manager = CaptureManager(partial(IsolatedAstra, **options), tracked=True)
    port = args.port
    entry = '/scene/' if args.open_scene else '/'
    url = f'http://127.0.0.1:{port}{entry}' + ('?input=astra' if args.open_scene else '')
    open_page = args.open_browser or args.open_scene or args.open_menu
    try:
        server = WorkshopServer(('127.0.0.1', port), handler_for(manager, MENU, port))
    except OSError:
        if not open_page or not experiment_is_running(port):
            raise
        webbrowser.open(url)
        return
    print(f'AIRFORM Astra Python: {url} (camera opens only after Start)', flush=True)
    if SCENE_DIR.is_dir():
        print(f'AIRFORM Sakuramachi: http://127.0.0.1:{port}/scene/?input=astra', flush=True)
    threading.Thread(target=get_sketch_recognizer().status, name='sketch-warmup', daemon=True).start()
    if open_page:
        webbrowser.open(url)
    try:
        server.serve_forever(poll_interval=.2)
    except KeyboardInterrupt:
        pass
    finally:
        manager.stop(shutdown=True)
        server.server_close()


if __name__ == '__main__':
    main()
