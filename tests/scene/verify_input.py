"""Run real scene input against a synthetic camera, never touching hardware.

Run with the project's Python environment after npm ci --prefix scene.
The browser driver uses the same Node Playwright install as the scene QA tools.
"""
import json
import math
import subprocess
import sys
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'tests/python'))
from backend.astra.server import CaptureManager, handler_for, MENU, get_sketch_recognizer
from test_scene_input import fingers


class Replay:
    """A calibrated 30 Hz sequence with real depth changes and a fingertip hole."""
    info = {'name': 'synthetic'}
    registration = SimpleNamespace(metadata={'width': 640, 'height': 480,
                                             'intrinsics': [500, 500, 320, 240]})

    def __init__(self):
        self.seq = 0
        self.bgr = np.zeros((480, 640, 3), np.uint8)
        self.depth = np.full((480, 640), 645, np.uint16)

    def read(self):
        time.sleep(.034)
        self.seq += 1
        n = self.seq
        # Repeat the same sketch with working hand landmarks but no depth
        # until after recognition, as on a near-range sensor dropout.
        no_depth = n >= 310
        if no_depth:
            n -= 167
        yaw = 0
        # Settle over a crystal and drag equally along camera X and Z.
        dx = min(.12, max(0, n-38)*.005)
        self.depth.fill(645 + round(dx*640*645/500) if n < 90 else 645)
        if n < 90:
            opened = n < 20 or n >= 68
            hands = [('Right', fingers(opened, opened))]
        elif n < 128:
            hands = [('Left', fingers(thumb=n < 116))]
        elif n < 143:
            hands, yaw = [], 27
        elif 152 <= n < 256:
            # The detector is allowed to change its hand order at every frame.
            left = fingers(False, False) if n < 243 else fingers()
            hands = [('Left', left), ('Right', fingers())]
            if n % 2 == 0:
                hands.reverse()
        else:
            hands = [('Right', fingers())]

        labels = [[{'categoryName': side}] for side, _ in hands]
        worlds = [h for _, h in hands]
        images = [[dict(x=.5+.75*p['x'], y=.5+p['y'], z=0.) for p in h] for h in worlds]
        for i, (side, _) in enumerate(hands):
            if side != 'Right':
                continue
            if n < 90:
                for p in images[i]:
                    p['x'] -= dx
            t = max(0, min(90, n-152))*math.tau/90
            images[i][8].update(x=.5-.22*math.sin(t), y=.5-.206*math.sin(t*2))
            if 143 <= n < 165:
                # A 550 mm hand with background visible at the finger.
                self.depth.fill(550)
                u, v = round(images[i][8]['x']*640), round(images[i][8]['y']*480)
                self.depth[v-2:v+3, u-2:u+3] = 1800
            elif 165 <= n < 243:
                self.depth.fill(800)  # must not move the locked drawing plane
        if no_depth:
            self.depth.fill(0)
        tracking = dict(landmarks=images, worldLandmarks=worlds, handedness=labels)
        head = dict(status='tracked', sampleMs=n*34, yaw=yaw, pitch=0)
        return self.bgr, self.depth, dict(sequence=self.seq, tracking=tracking, headPose=head)

    def close(self):
        pass


def verify():
    output = ROOT / 'local-output/input-replay'
    output.mkdir(parents=True, exist_ok=True)
    manager = CaptureManager(Replay)
    with ThreadingHTTPServer(('127.0.0.1', 0), None) as server:
        port = server.server_address[1]
        server.RequestHandlerClass = handler_for(manager, MENU, port)
        server.RequestHandlerClass.log_message = lambda *args: None
        get_sketch_recognizer().status()
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            driver = Path(__file__).with_name('input-replay.cjs')
            process = subprocess.run(['node', str(driver), str(port), str(output)], cwd=ROOT,
                                     check=True, stdout=subprocess.PIPE, timeout=300)
            report = json.loads(process.stdout)
        finally:
            server.shutdown()
            manager.stop(shutdown=True)
            thread.join()

    (output / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
    for name, expected in [('town', '凤蝶'), ('lake', '斑蝶')]:
        row = report[name]
        print(name, row)
        ok = (row['walk'] and row['run'] and row['drew'] and row['gripped'] and row['released']
              and row['moved'] > .1 and row['distance'] > .1 and row['yaw'] > .01
              and row['tip'] == 645 and row['stopped'] and not row['errors']
              and row['recognition'] and row['recognition']['type'] == 'butterfly'
              and row['recognition']['displayName'] == expected and row['recognition']['ok'])
        if not ok:
            raise AssertionError(f"{name} failed. See {output / 'report.json'}")


if __name__ == '__main__':
    verify()
