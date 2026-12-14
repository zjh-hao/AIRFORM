"""Lightweight local ONNX recognizer for freehand 2D sketches and handwritten letters/digits.

Uses CPUExecutionProvider via onnxruntime so it never contends with DirectML hand tracking:
  1. Xenova/quickdraw-mobilevit-small (28x28 grayscale, 345 QuickDraw classes, normal+hflip TTA)
  2. breezedeus/cnocr-ppocr-en_PP-OCRv4 (48xW RGB, CTC English OCR with conditional slant TTA)
"""
from functools import lru_cache
import json
import math
from pathlib import Path
import threading
import time

import cv2
import numpy as np

try:
    import onnxruntime as ort
except ImportError:  # pragma: no cover - optional runtime guard
    ort = None


ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ROOT / '.cache/sketch-models'
SCENE_HINTS = ('sakuramachi', 'lake')

FALLBACK_EN_DICT = (
    '0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`'
    'abcdefghijklmnopqrstuvwxyz{|}~!"#$%&\'()*+,-./ '
)

QUICKDRAW_TYPE_MAP = {
    'circle': 'sphere',
    'square': 'cube',
    'triangle': 'pyramid',
    'moon': 'moon',
    'star': 'star',
    'cloud': 'cloud',
    'lightning': 'lightning',
    'sun': 'sun',
    'diamond': 'diamond',
    'hexagon': 'hexagon',
    'octagon': 'hexagon',
    'crown': 'crown',
    'house': 'house',
    'barn': 'house',
    'tent': 'house',
    'church': 'house',
    'flower': 'flower',
    'tree': 'tree',
    'umbrella': 'umbrella',
    'butterfly': 'butterfly',
    'snowflake': 'snowflake',
    'smiley face': 'smiley',
    'face': 'smiley',
    'hourglass': 'hourglass',
}

DISPLAY_NAMES = {
    'sphere': '球体',
    'cube': '立方体',
    'pyramid': '四棱锥',
    'moon': '月亮',
    'star': '五角星',
    'cloud': '云朵',
    'lightning': '闪电',
    'sun': '太阳',
    'diamond': '菱钻',
    'hexagon': '六边形',
    'crown': '皇冠',
    'house': '小屋',
    'flower': '花朵',
    'tree': '小树',
    'umbrella': '雨伞',
    'butterfly': '蝴蝶',
    'snowflake': '雪花',
    'smiley': '笑脸',
    'hourglass': '沙漏',
}

# Exclude 'lightning' so slanted hand-drawn 'Z' always gets OCR + horizontal-bar disambiguation.
FAST_PATH_PATTERNS = frozenset({
    'star', 'cloud', 'sun', 'crown', 'flower', 'umbrella', 'smiley face', 'diamond',
})


def _cpu_session_options():
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.enable_mem_pattern = True
    options.add_session_config_entry('session.intra_op.allow_spinning', '0')
    options.add_session_config_entry('session.inter_op.allow_spinning', '0')
    return options


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits)
    exp = np.exp(shifted)
    return exp / np.sum(exp)


def _normalize_strokes(raw_strokes):
    """Validate and convert JSON stroke arrays into list of finite (N, 2) float32 arrays."""
    if not isinstance(raw_strokes, list) or not (1 <= len(raw_strokes) <= 16):
        raise ValueError('strokes must contain 1..16 polylines')
    cleaned = []
    for stroke in raw_strokes:
        if not isinstance(stroke, list) or len(stroke) < 2 or len(stroke) > 512:
            raise ValueError('each stroke must contain 2..512 2D points')
        pts = np.asarray(stroke, dtype=np.float32)
        if pts.ndim != 2 or pts.shape[1] != 2 or not np.all(np.isfinite(pts)):
            raise ValueError('each point must be a finite [x, y] pair')
        cleaned.append(pts)
    return cleaned


def _stroke_geometry_stats(strokes):
    all_pts = np.vstack(strokes)
    mn = all_pts.min(axis=0)
    mx = all_pts.max(axis=0)
    span_x = float(mx[0] - mn[0])
    span_y = float(mx[1] - mn[1])
    diag = math.hypot(span_x, span_y)

    total_len = 0.0
    for st in strokes:
        diffs = st[1:] - st[:-1]
        total_len += float(np.sum(np.hypot(diffs[:, 0], diffs[:, 1])))

    first, last = strokes[0][0], strokes[-1][-1]
    end_gap = float(math.hypot(float(last[0] - first[0]), float(last[1] - first[1])))
    is_single_straight = False
    if len(strokes) == 1 and diag > 1e-5:
        pts = strokes[0]
        chord = float(math.hypot(float(pts[-1, 0] - pts[0, 0]), float(pts[-1, 1] - pts[0, 1])))
        if chord > 0.72 * diag and chord / max(total_len, 1e-5) > 0.90:
            is_single_straight = True

    return {
        'mn': mn,
        'mx': mx,
        'span_x': span_x,
        'span_y': span_y,
        'diag': diag,
        'total_len': total_len,
        'closed_ratio': end_gap / max(diag, 1e-5),
        'is_single_straight': is_single_straight,
    }


def _clean_strokes(strokes, eps_ratio=0.018):
    """Smooth dense 30Hz hand tremor with pinned endpoints, then simplify via RDP."""
    all_pts = np.vstack(strokes)
    span = max(float(all_pts[:, 0].max() - all_pts[:, 0].min()),
               float(all_pts[:, 1].max() - all_pts[:, 1].min()), 1e-4)
    eps = span * eps_ratio
    cleaned = []
    for st in strokes:
        arr = st.copy()
        if len(arr) >= 16:
            diffs = arr[1:] - arr[:-1]
            avg_step = float(np.mean(np.hypot(diffs[:, 0], diffs[:, 1])))
            if avg_step <= span * 0.12:
                for _ in range(2):
                    sm = arr.copy()
                    sm[1:-1] = 0.25 * arr[:-2] + 0.5 * arr[1:-1] + 0.25 * arr[2:]
                    arr = sm
        if len(arr) >= 12:
            poly = cv2.approxPolyDP(arr.reshape(-1, 1, 2), eps, False).reshape(-1, 2)
            if len(poly) >= 2:
                arr = poly
        cleaned.append(arr.astype(np.float32))
    return cleaned


def _rotate_strokes(strokes, angle_deg: float):
    rad = math.radians(angle_deg)
    c, s = math.cos(rad), math.sin(rad)
    all_pts = np.vstack(strokes)
    cx, cy = (all_pts.min(axis=0) + all_pts.max(axis=0)) * 0.5
    rotated = []
    for st in strokes:
        dx = st[:, 0] - cx
        dy = st[:, 1] - cy
        rotated.append(np.column_stack([cx + dx * c - dy * s, cy + dx * s + dy * c]).astype(np.float32))
    return rotated


def _rasterize_quickdraw_view(strokes, size=256, thick=14, pad=0.86, hflip=False) -> np.ndarray:
    img = np.zeros((size, size), dtype=np.uint8)
    all_pts = np.vstack(strokes)
    mn, mx = all_pts.min(axis=0), all_pts.max(axis=0)
    span = max(float(mx[0] - mn[0]), float(mx[1] - mn[1]), 1e-4)
    center = (mn + mx) * 0.5
    scale = (size * pad) / span
    sign_x = -1.0 if hflip else 1.0
    for st in strokes:
        px = np.round(sign_x * (st[:, 0] - center[0]) * scale + size * 0.5).astype(np.int32)
        py = np.round(-(st[:, 1] - center[1]) * scale + size * 0.5).astype(np.int32)
        cv2.polylines(img, [np.column_stack([px, py])], False, 255, thick, cv2.LINE_AA)
    return cv2.resize(img, (28, 28), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0


def _rasterize_quickdraw_batch(strokes) -> np.ndarray:
    clean = _clean_strokes(strokes, eps_ratio=0.020)
    v0 = _rasterize_quickdraw_view(clean, thick=14, pad=0.86, hflip=False)
    v1 = _rasterize_quickdraw_view(clean, thick=13, pad=0.86, hflip=True)
    return np.stack([v0[None], v1[None]], axis=0)


def _compute_ocr_width(clean_strokes, char_h=34, pad_x=18) -> int:
    all_pts = np.vstack(clean_strokes)
    mn, mx = all_pts.min(axis=0), all_pts.max(axis=0)
    span_x = max(float(mx[0] - mn[0]), 1e-4)
    span_y = max(float(mx[1] - mn[1]), 1e-4)
    scale = min(float(char_h) / span_y, 72.0 / span_x)
    return int(max(64, min(144, round(span_x * scale + pad_x * 2))))


def _rasterize_ocr_image(strokes, width: int, height=48, thick=3, char_h=34) -> np.ndarray:
    img = np.full((height, width, 3), 255, dtype=np.uint8)
    all_pts = np.vstack(strokes)
    mn, mx = all_pts.min(axis=0), all_pts.max(axis=0)
    span_x = max(float(mx[0] - mn[0]), 1e-4)
    span_y = max(float(mx[1] - mn[1]), 1e-4)
    scale = min(float(char_h) / span_y, (width - 28.0) / span_x)
    cx = float((mn[0] + mx[0]) * 0.5)
    cy = float((mn[1] + mx[1]) * 0.5)
    for st in strokes:
        px = np.round((st[:, 0] - cx) * scale + width * 0.5).astype(np.int32)
        py = np.round(-(st[:, 1] - cy) * scale + height * 0.5).astype(np.int32)
        cv2.polylines(img, [np.column_stack([px, py])], False, (0, 0, 0), thick, cv2.LINE_AA)
    arr = (img.astype(np.float32) / 255.0 - 0.5) / 0.5
    return np.transpose(arr, (2, 0, 1))


def _decode_ctc(probs: np.ndarray, vocab: list[str]):
    ids = probs.argmax(axis=-1)
    prev = 0
    chars, confs = [], []
    for t, idx in enumerate(ids):
        idx_int = int(idx)
        if idx_int != 0 and idx_int != prev:
            if idx_int < len(vocab):
                chars.append(vocab[idx_int])
                confs.append(float(probs[t, idx_int]))
        prev = idx_int
    text = ''.join(chars).strip()
    conf = min(confs) if confs else 0.0
    return text, conf


def _is_horizontal_z(clean_strokes, stats) -> bool:
    """Distinguish handwritten 'Z' (two near-horizontal bars) from vertical lightning bolt."""
    if len(clean_strokes) != 1 or stats['closed_ratio'] <= 0.25:
        return False
    all_pts = clean_strokes[0]
    span = max(stats['span_x'], stats['span_y'], 1e-4)
    poly = cv2.approxPolyDP(all_pts.reshape(-1, 1, 2), span * 0.08, False).reshape(-1, 2)
    if len(poly) != 4:
        return False
    s0 = poly[1] - poly[0]
    s1 = poly[2] - poly[1]
    s2 = poly[3] - poly[2]
    top_horiz = abs(float(s0[1])) <= 0.45 * abs(float(s0[0])) and abs(float(s0[0])) >= 0.28 * stats['span_x']
    bot_horiz = abs(float(s2[1])) <= 0.45 * abs(float(s2[0])) and abs(float(s2[0])) >= 0.28 * stats['span_x']
    opposite_diag = (s0[0] * s1[0] < 0) and (s1[0] * s2[0] < 0)
    return bool(top_horiz and bot_horiz and opposite_diag)


def _ink_mask(strokes):
    """Same drawing pad as the guide. Normalize size, keeping each pen lift."""
    pts = np.vstack(strokes)
    low = pts.min(axis=0)
    span = pts.max(axis=0) - low
    if min(span) < 1e-4:
        return None
    mask = np.zeros((72, 72), dtype=np.uint8)
    for s in strokes:
        path = np.rint((s - low) / span * 63 + 4).astype(np.int32)
        cv2.polylines(mask, [path], False, 1, 1)
    return mask.astype(bool), cv2.distanceTransform(1-mask, cv2.DIST_L2, 3)


@lru_cache(maxsize=1)
def _guide_templates():
    # One source of truth for the cards and recognizer. The workshop can
    # still run from its own bundle if the optional scene is absent.
    from .scene_files import SCENE_DIR
    path = SCENE_DIR / 'src/gesture-paths.json'
    if not path.is_file():
        return []
    templates = []
    for name, lines in json.loads(path.read_text(encoding='utf-8')).items():
        lines = [np.asarray(st, dtype=np.float32) * [1, -1] for st in lines]
        stats = _stroke_geometry_stats(lines)
        masks = [_ink_mask(lines)]
        if name == 'moon':
            # The scene card shows just the outer bow. Also accept a rounder
            # handwritten C when clients submit the ink directly to the API.
            tip = int(lines[0][:, 1].argmin())
            masks.append(_ink_mask([lines[0][:tip+1]]))
            for angle in (45, 75):
                t = np.deg2rad(np.linspace(angle, 360-angle, 32))
                masks.append(_ink_mask([np.column_stack((np.cos(t), np.sin(t)))]))
        templates.append((name, len(lines), stats['span_x']/stats['span_y'], masks))
    return templates


def _guide_match(strokes, stats):
    """Symmetric contour error in pixels. Reject missing strokes and ambiguous near-ties."""
    mask = _ink_mask(strokes)
    if mask is None:
        return None
    ink, distance = mask
    aspect = stats['span_x']/stats['span_y']
    scores = []

    def contour_error(sample, field, ref, ref_distance):
        return math.sqrt(float(np.mean(field[ref]**2) + np.mean(ref_distance[sample]**2)) * 0.5)

    for name, count, ratio, masks in _guide_templates():
        if name == 'moon':
            if len(strokes) > 2 or not 0.24 < aspect < 1.22:
                continue
            if len(strokes) == 1 and stats['closed_ratio'] > 0.43:
                if len(strokes[0]) < 5 or abs(strokes[0][0,1]-strokes[0][-1,1]) < 0.61*stats['span_y']:
                    continue
                candidates = masks[1:]
            else:
                # The two arcs can be drawn from the same tip, so the gap
                # between the very first and last points is not a closure test.
                candidates = masks[:1]
            score = min(contour_error(ink[:, ::step], distance[:, ::step], *ref)
                        for ref in candidates for step in (1, -1))
            scores.append((score, name))
            continue
        if count != len(strokes) or not 0.55 < aspect/ratio < 1.8:
            continue
        if count == 1:
            if name == 'lightning':
                if stats['closed_ratio'] < 0.48 or _is_horizontal_z(strokes, stats):
                    continue
            elif stats['closed_ratio'] > 0.24:
                continue
            if name == 'butterfly' and aspect < 1.22:
                continue
            if name == 'hourglass' and aspect > 1.08:
                continue
        score = contour_error(ink, distance, *masks[0])
        scores.append((score,name))
    if not scores:
        return None
    scores.sort()
    error, name = scores[0]
    if error > 3.9 or (len(scores)>1 and scores[1][0]-error < 0.43):
        return None
    return name, round(0.98 - 0.05*error, 4)


def _is_double_loop(stroke, stats):
    """Match two rounded lobes in either orientation, independent of speed and start point."""
    w, h = stats['span_x'], stats['span_y']
    if min(w, h) < 1e-4 or len(stroke) < 8 or stats['closed_ratio'] > 0.24:
        return False
    if 0.94 < w / h < 1.22:
        return False
    points = (stroke - stats['mn']) / (w, h) - 0.5
    if w < h:
        points = points[:, ::-1]
    # Interpolate the segments as well as the corners. A flat bar spanning the
    # middle of a lobe is what distinguishes the hourglass from a handwritten 8.
    t = np.arange(5)[:, None, None] / 5.0
    samples = (points[:-1] + t * np.diff(points, axis=0)).reshape(-1, 2)
    center_strip = samples[np.abs(samples[:, 0]) < 0.10]
    if not len(center_strip) or np.max(np.abs(center_strip[:, 1])) > 0.36:
        return False
    a = np.linspace(0, 2 * np.pi, 48, endpoint=False)
    reference = np.column_stack([np.sin(a), np.sin(2*a)]) * 0.5
    d2 = np.sum((reference[:, None] - samples) ** 2, axis=2)
    return np.mean(d2.min(axis=1)) < 0.009 and np.mean(d2.min(axis=0)) < 0.011


def _stacked_triangles(strokes):
    """Two upright, roughly centred tiers. Coordinates here have positive Y up."""
    if len(strokes) != 2:
        return False
    tiers = []
    for line in strokes:
        w, h = np.ptp(line, axis=0)
        if min(w, h) < 1e-4 or not 0.45 < w/h < 2.8:
            return False
        if np.linalg.norm(line[0]-line[-1]) > 0.26 * math.hypot(w, h):
            return False
        # Fit each outline independently so stroke order, size and starting corner can vary.
        normal = (line - line.min(axis=0)) / [w, h]
        corners = cv2.approxPolyDP(normal.astype(np.float32), 0.105, True).reshape(-1, 2)
        if len(corners) != 3:
            return False
        _, higher_base, tip = corners[corners[:, 1].argsort()]
        if higher_base[1] > 0.32 or tip[1] < 0.8 or not 0.17 < tip[0] < 0.83:
            return False
        tiers.append((line[:, 1].max(), line[:, 0].min() + w/2, w, h))
    (y1, x1, w1, h1), (y2, x2, w2, h2) = sorted(tiers, reverse=True)
    return (0.34 < w1/w2 < 1.32 and 0.35 < h1/h2 < 1.9
            and abs(x1-x2) < 0.30 * max(w1, w2)
            and 0.34*h1 < y1-y2 < 1.35*h1 and y1-h1 > y2-0.65*h2)


def _compound_symbol(strokes, stats):
    """Resolve multi-stroke scene sketches before broad image-class aliases."""
    if min(stats['span_x'], stats['span_y']) < 1e-4:
        return None

    # Find the main contour regardless of drawing order. Test its own closure,
    # not the distance between the start of the outline and the end of the stem.
    parts = sorted(strokes, key=lambda st: cv2.arcLength(st, False), reverse=True)
    outline, extras = parts[0], parts[1:]
    box = _stroke_geometry_stats([outline])
    w, h = box['span_x'], box['span_y']
    if min(w, h) < 1e-4 or box['closed_ratio'] > 0.20 or not 0.55 < w / h < 1.9:
        return None
    center = (box['mx'] + box['mn']) / 2
    norm = ((outline - center) / [w, h]).astype(np.float32)
    poly = cv2.approxPolyDP(norm, 0.085, True).reshape(-1, 2)
    radii = np.linalg.norm(norm, axis=1)
    circle = len(poly) >= 5 and np.std(radii) < 0.085
    features = [(line - center) / [w, h] for line in extras]
    if len(extras) == 1:
        inner = features[0]
        if circle and len(inner) >= 5:
            # A nested ring may be off-centre or larger than the reference.
            span = np.ptp(inner, axis=0)
            if (min(span) > 0.21 and max(span) < 0.79 and min(span) / max(span) > 0.58
                    and np.max(np.linalg.norm(inner, axis=1)) < 0.48
                    and np.linalg.norm(inner[0]-inner[-1]) < 0.32*max(span)):
                return 'hexagon'
        # The stem starts below a closed shape. An umbrella has an open arch,
        # and a Q has a diagonal stroke at the lower right.
        stem = inner
        if (np.max(np.abs(stem[:, 0])) < 0.23 and -0.73 < stem[:, 1].max() < -0.26
                and stem[:, 1].min() < -0.78 and np.ptp(stem[:, 0]) < 0.24):
            if len(poly) == 3 and abs(float(poly[poly[:, 1].argmax(), 0])) < 0.28:
                return 'tree'
            if circle:
                return 'flower'
    elif circle:
        # Sun rays are short, outside the ring and radial. Smiley features
        # sit inside it, while snow strokes all pass through the centre.
        if len(features) == 3 and np.max(np.linalg.norm(np.vstack(features), axis=1)) < 0.49:
            mouth, left, right = sorted(features, key=lambda st: np.ptp(st[:, 0]), reverse=True)
            eyes = np.array([left.mean(axis=0), right.mean(axis=0)])
            if (eyes[:, 0].min() < -0.04 and eyes[:, 0].max() > 0.04
                    and np.ptp(eyes[:, 1]) < 0.18 and eyes[:, 1].min() > -0.03
                    and np.ptp(mouth[:, 0]) > 0.24 and mouth[:, 1].mean() < -0.035
                    and mouth[[0, -1], 1].mean()-mouth[:, 1].min() > 0.025):
                return 'smiley'
        rays = []
        for line in features:
            ends = line[[0, -1]]
            radius = np.linalg.norm(ends, axis=1)
            if radius.min() < 0.36 or radius.max() < 0.68 or np.ptp(radius) < 0.12:
                return None
            rays.append(ends.mean(axis=0) / radius.mean())
        if any(np.dot(a, b) < 0.5 for i, a in enumerate(rays) for b in rays[:i]):
            return 'sun'
    return None


def _point_to_polyline_dist(pt: np.ndarray, poly: np.ndarray) -> float:
    best = float('inf')
    for i in range(len(poly) - 1):
        a, b = poly[i], poly[i + 1]
        ab = b - a
        denom = float(ab[0] * ab[0] + ab[1] * ab[1])
        if denom <= 1e-8:
            d = math.hypot(float(pt[0] - a[0]), float(pt[1] - a[1]))
        else:
            t = max(0.0, min(1.0, float(((pt[0] - a[0]) * ab[0] + (pt[1] - a[1]) * ab[1]) / denom)))
            proj_x = float(a[0] + t * ab[0])
            proj_y = float(a[1] + t * ab[1])
            d = math.hypot(float(pt[0]) - proj_x, float(pt[1]) - proj_y)
        if d < best:
            best = d
    return best


def _detect_snowflake(strokes, stats):
    """Detect minimal 3..6 intersecting straight strokes ('米'-like star/snowflake)."""
    if not (3 <= len(strokes) <= 6) or stats['diag'] <= 1e-4:
        return None
    center = (stats['mn'] + stats['mx']) * 0.5
    angles = []
    for st in strokes:
        diffs = st[1:] - st[:-1]
        seg_len = float(np.sum(np.hypot(diffs[:, 0], diffs[:, 1])))
        chord = math.hypot(float(st[-1, 0] - st[0, 0]), float(st[-1, 1] - st[0, 1]))
        if chord < 0.28 * stats['diag'] or chord / max(seg_len, 1e-6) < 0.70:
            return None
        # Require the intersection inside all strokes, away from the ends of A / T.
        if (_point_to_polyline_dist(center, st) > 0.16 * stats['diag']
                or float(np.dot(st[0] - center, st[-1] - center)) >= 0):
            return None
        ang = math.degrees(math.atan2(float(st[-1, 1] - st[0, 1]), float(st[-1, 0] - st[0, 0]))) % 180.0
        angles.append(ang)
    angles.sort()
    distinct = [angles[0]]
    for a in angles[1:]:
        if all(min(abs(a - d), 180.0 - abs(a - d)) >= 20.0 for d in distinct):
            distinct.append(a)
    if len(distinct) >= 3:
        return 0.90
    return None


def _detect_simple_lightning(clean_strokes, stats):
    """Detect simple 1-stroke vertical zigzag lightning bolts (distinct from Z)."""
    if len(clean_strokes) != 1 or stats['closed_ratio'] <= 0.28 or stats['span_y'] <= 1e-4:
        return None
    if stats['span_y'] < 0.72 * stats['span_x'] or _is_horizontal_z(clean_strokes, stats):
        return None
    span = max(stats['span_x'], stats['span_y'], 1e-4)
    poly = cv2.approxPolyDP(clean_strokes[0].reshape(-1, 1, 2), span * 0.07, False).reshape(-1, 2)
    if not (4 <= len(poly) <= 6):
        return None
    dy = np.diff(poly[:, 1])
    # A bolt runs from top to bottom or vice versa. M, W and S have
    # reversals in height or flat ends.
    if (abs(float(poly[-1, 1] - poly[0, 1])) < 0.72 * stats['span_y']
            or min(abs(dy[0]), abs(dy[-1])) < 0.18 * stats['span_y']
            or max(abs(dy[1:-1])) > 0.27 * stats['span_y']):
        return None
    dx = np.diff(poly[:, 0])
    sig = dx[np.abs(dx) >= span * 0.05]
    if len(sig) < 3:
        return None
    reversals = int(np.sum(sig[1:] * sig[:-1] < 0))
    if reversals >= 2:
        return 0.86
    return None


def _detect_simple_umbrella(strokes, stats):
    """Detect 2-stroke umbrella: top curved canopy + vertical handle shaft."""
    if len(strokes) != 2 or stats['span_y'] <= 1e-4 or stats['span_x'] <= 1e-4:
        return None
    s0, s1 = strokes
    def span_box(st):
        mn, mx = st.min(axis=0), st.max(axis=0)
        return mn, mx, float(mx[0] - mn[0]), float(mx[1] - mn[1]), float(st[:, 1].mean()), float(st[:, 0].mean())

    b0 = span_box(s0)
    b1 = span_box(s1)
    for canopy, shaft, arch in ((b0, b1, s0), (b1, b0, s1)):
        c_mn, c_mx, c_sx, c_sy, c_my, c_mx_avg = canopy
        h_mn, h_mx, h_sx, h_sy, _, h_mx_avg = shaft
        # A bar on a T and the bottom of a triangle must not act as a canopy.
        if (abs(arch[0, 0] - arch[-1, 0]) < 0.68 * c_sx
                or c_mx[1] - max(arch[0, 1], arch[-1, 1]) < 0.13 * stats['span_y']):
            continue
        canopy_wide = c_sx >= 0.65 * stats['span_x'] and c_sx >= 1.15 * max(c_sy, 1e-4)
        canopy_high = c_my >= stats['mn'][1] + 0.45 * stats['span_y']
        shaft_tall = h_sy >= 0.48 * stats['span_y'] and h_sy >= 1.05 * max(h_sx, 1e-4)
        shaft_below = h_mn[1] <= stats['mn'][1] + 0.28 * stats['span_y'] and h_mx[1] >= stats['mn'][1] + 0.45 * stats['span_y']
        centered = abs(h_mx_avg - c_mx_avg) <= 0.32 * stats['span_x']
        if canopy_wide and canopy_high and shaft_tall and shaft_below and centered:
            return 0.86
    return None


SAKURAMACHI_ALIASES = {
    'zigzag': 'lightning',
    'bowtie': 'butterfly',
    'bush': 'cloud',
    'parachute': 'umbrella',
    'wheel': 'sun',
    'compass': 'sun',
    'asterisk': 'snowflake',
    'castle': 'crown',
    'clover': 'flower',
}


def _is_circular_outline(strokes, stats) -> bool:
    if len(strokes) > 2 or stats['closed_ratio'] > 0.25 or stats['span_y'] <= 1e-4:
        return False
    aspect = stats['span_x'] / stats['span_y']
    if not (0.76 <= aspect <= 1.32):
        return False
    pts = np.vstack(strokes)
    c = (stats['mn'] + stats['mx']) * 0.5
    radii = np.hypot(pts[:, 0] - c[0], pts[:, 1] - c[1])
    mean_r = float(np.mean(radii))
    return mean_r > 1e-4 and (float(np.std(radii)) / mean_r) <= 0.19


class SketchRecognizer:
    """Thread-safe local ONNX runner for sketch patterns and handwritten letters/digits."""

    def __init__(self, model_dir: Path = MODEL_DIR):
        self.model_dir = Path(model_dir)
        self._lock = threading.Lock()
        self._infer_lock = threading.Lock()
        self._loaded = False
        self._qd_sess = None
        self._qd_in = None
        self._id2label = {}
        self._label2id = {}
        self._ocr_sess = None
        self._ocr_in = None
        self._ocr_vocab = [''] + list(FALLBACK_EN_DICT) + [' ']
        self._error = None

    def _ensure_loaded(self):
        if self._loaded:
            return
        with self._lock:
            if self._loaded:
                return
            self._loaded = True
            if ort is None:
                self._error = 'onnxruntime is not installed'
                return
            try:
                qd_path = self.model_dir / 'quickdraw-mobilevit-small.onnx'
                cfg_path = self.model_dir / 'quickdraw-config.json'
                ocr_path = self.model_dir / 'en_PP-OCRv4_rec_infer.onnx'
                dict_path = self.model_dir / 'en_dict.txt'
                sess_opts = _cpu_session_options()

                if qd_path.is_file() and cfg_path.is_file():
                    cfg = json.loads(cfg_path.read_text(encoding='utf-8'))
                    self._id2label = {int(k): v for k, v in cfg.get('id2label', {}).items()}
                    self._label2id = {v: k for k, v in self._id2label.items()}
                    self._qd_sess = ort.InferenceSession(
                        str(qd_path), sess_options=sess_opts, providers=['CPUExecutionProvider'],
                    )
                    self._qd_in = self._qd_sess.get_inputs()[0].name

                if dict_path.is_file():
                    lines = dict_path.read_text(encoding='utf-8').splitlines()
                    if lines:
                        self._ocr_vocab = [''] + lines + [' ']

                if ocr_path.is_file():
                    self._ocr_sess = ort.InferenceSession(
                        str(ocr_path), sess_options=sess_opts, providers=['CPUExecutionProvider'],
                    )
                    self._ocr_in = self._ocr_sess.get_inputs()[0].name
            except Exception as error:
                self._error = str(error)

    def status(self):
        self._ensure_loaded()
        return {
            'available': bool(self._qd_sess or self._ocr_sess),
            'quickdrawReady': bool(self._qd_sess),
            'ocrReady': bool(self._ocr_sess),
            'quickdrawClasses': len(self._id2label),
            'supportedPatterns': sorted(set(QUICKDRAW_TYPE_MAP.values())),
            'error': self._error,
        }

    def _recognize_single(self, strokes, closed_hint: bool, scene_hint=None):
        stats = _stroke_geometry_stats(strokes)

        # Ignore tiny dots or single nearly-straight lines (let user finish multi-stroke T/H/A/X).
        if stats['diag'] < 1e-3 or stats['total_len'] < 1e-3 or stats['is_single_straight']:
            return {'recognized': False, 'reason': 'stroke-too-simple'}

        clean_strokes = _clean_strokes(strokes, eps_ratio=0.014)
        top_patterns = []
        qd_probs = None
        ocr_text = ''
        ocr_conf = 0.0
        relaxed = scene_hint in SCENE_HINTS

        symbol = None
        guide = None
        spruce = scene_hint == 'lake' and _stacked_triangles(clean_strokes)
        if spruce:
            symbol = 'tree'
        elif relaxed and len(clean_strokes) > 1:
            symbol = _compound_symbol(clean_strokes, stats)
        elif relaxed and _is_double_loop(clean_strokes[0], stats):
            # An upright double loop would otherwise match the hourglass template.
            if stats['span_x'] < stats['span_y']:
                return {'recognized': False, 'reason': 'upright-double-loop'}
            symbol = 'butterfly'
        if relaxed and symbol is None:
            guide = _guide_match(clean_strokes, stats)
            if guide:
                symbol = guide[0]
        if symbol == 'tree' and scene_hint == 'lake' and not spruce:
            return {'recognized': False, 'reason': 'expected-stacked-triangles'}
        if symbol:
            decision = {
                'kind': 'pattern', 'type': symbol, 'label': symbol, 'char': None,
                'displayName': '云杉' if spruce else DISPLAY_NAMES[symbol], 'confidence': guide[1] if guide else 0.90,
            }
            return {'recognized': True, **decision, 'model': ('guide-' if guide else 'geometric-') + symbol,
                    'topPatterns': [], 'ocrText': '', 'ocrConfidence': 0.0}
        qd_batch = _rasterize_quickdraw_batch(strokes) if self._qd_sess is not None else None

        with self._infer_lock:
            if qd_batch is not None:
                logits = self._qd_sess.run(None, {self._qd_in: qd_batch})[0]
                p0 = _softmax(logits[0])
                p1 = _softmax(logits[1]) if logits.shape[0] > 1 else p0
                qd_probs = 0.6 * p0 + 0.4 * p1
                top_indices = np.argsort(-qd_probs)[:6]
                top_patterns = [
                    {'label': self._id2label.get(int(i), str(i)), 'prob': float(qd_probs[i])}
                    for i in top_indices
                ]

            # Both worlds accept only patterns. OCR is exclusive to the workshop.
            skip_ocr = relaxed or (
                top_patterns
                and top_patterns[0]['label'] in FAST_PATH_PATTERNS
                and top_patterns[0]['prob'] >= 0.82
            )
            if self._ocr_sess is not None and not skip_ocr:
                ocr_w = _compute_ocr_width(clean_strokes)
                ocr_img = _rasterize_ocr_image(clean_strokes, ocr_w)
                ocr_out = self._ocr_sess.run(None, {self._ocr_in: ocr_img[None]})[0][0]
                ocr_text, ocr_conf = _decode_ctc(ocr_out, self._ocr_vocab)

                clean_cand = ocr_text.upper() if len(ocr_text) == 1 and ocr_text.isalnum() else ''
                if not (clean_cand and ocr_conf >= 0.75):
                    # Conditional batched slant-correction TTA (-15 deg / +15 deg) for tilted handwriting.
                    s_neg = _rotate_strokes(clean_strokes, -15.0)
                    s_pos = _rotate_strokes(clean_strokes, 15.0)
                    tta_batch = np.stack([
                        _rasterize_ocr_image(s_neg, ocr_w),
                        _rasterize_ocr_image(s_pos, ocr_w),
                    ], axis=0)
                    tta_out = self._ocr_sess.run(None, {self._ocr_in: tta_batch})[0]
                    for idx in range(tta_out.shape[0]):
                        tx, cf = _decode_ctc(tta_out[idx], self._ocr_vocab)
                        if len(tx) == 1 and tx.isalnum() and (not clean_cand or cf > ocr_conf):
                            ocr_text, ocr_conf = tx, cf
                            clean_cand = tx.upper()

        decision = self._arbitrate(
            clean_strokes, top_patterns, qd_probs, ocr_text, ocr_conf,
            stats, len(strokes), closed_hint, scene_hint=scene_hint,
        )
        if not decision:
            return {
                'recognized': False,
                'topPatterns': top_patterns[:3],
                'ocrText': ocr_text,
                'ocrConfidence': round(ocr_conf, 4),
            }

        return {
            'recognized': True,
            **decision,
            'topPatterns': top_patterns[:3],
            'ocrText': ocr_text,
            'ocrConfidence': round(ocr_conf, 4),
        }

    def recognize(self, raw_strokes, *, closed_hint: bool = False, fallback_strokes=None, fallback_closed_hint: bool = False, scene_hint=None):
        started = time.perf_counter()
        strokes = _normalize_strokes(raw_strokes)
        fallback = _normalize_strokes(fallback_strokes) if fallback_strokes is not None else None

        self._ensure_loaded()
        if not (self._qd_sess or self._ocr_sess) and scene_hint not in SCENE_HINTS:
            return {
                'recognized': False,
                'usedFallback': False,
                'reason': self._error or 'Sketch ONNX models are not downloaded',
                'elapsedMs': round((time.perf_counter() - started) * 1000.0, 2),
            }

        result = self._recognize_single(strokes, closed_hint, scene_hint=scene_hint)
        used_fallback = False
        if fallback is not None and not result.get('recognized'):
            fb_result = self._recognize_single(fallback, fallback_closed_hint, scene_hint=scene_hint)
            if fb_result.get('recognized'):
                result = fb_result
                used_fallback = True

        if scene_hint in SCENE_HINTS and result.get('kind') == 'pattern':
            # Keep the workshop's shape IDs. The scene supplies the species
            # and material names for its own cards and feedback.
            scene_names = {'sphere': '游鱼', 'pyramid': '飞鸟', 'cube': '提灯', 'hexagon': '冰晶'}
            result['displayName'] = scene_names.get(result['type'], result['displayName'])
        return {
            **result,
            'usedFallback': used_fallback,
            'elapsedMs': round((time.perf_counter() - started) * 1000.0, 2),
        }

    def _arbitrate(self, clean_strokes, top_patterns, qd_probs, ocr_text, ocr_conf,
                   stats, stroke_count, closed_hint, scene_hint=None):
        relaxed = scene_hint in SCENE_HINTS
        top1_qd = top_patterns[0] if top_patterns else {'label': '', 'prob': 0.0}
        # Sakuramachi low-difficulty structural detectors (snowflake, lightning, umbrella).
        if relaxed:
            snow_conf = _detect_snowflake(clean_strokes, stats)
            if snow_conf is not None:
                return {
                    'kind': 'pattern', 'type': 'snowflake', 'char': None, 'label': 'snowflake',
                    'displayName': DISPLAY_NAMES['snowflake'], 'confidence': snow_conf, 'model': 'geometric-snowflake',
                }
            bolt_conf = _detect_simple_lightning(clean_strokes, stats)
            if bolt_conf is not None:
                return {
                    'kind': 'pattern', 'type': 'lightning', 'char': None, 'label': 'lightning',
                    'displayName': DISPLAY_NAMES['lightning'], 'confidence': bolt_conf, 'model': 'geometric-lightning',
                }
            umb_conf = _detect_simple_umbrella(clean_strokes, stats)
            if umb_conf is not None:
                return {
                    'kind': 'pattern', 'type': 'umbrella', 'char': None, 'label': 'umbrella',
                    'displayName': DISPLAY_NAMES['umbrella'], 'confidence': umb_conf, 'model': 'geometric-umbrella',
                }

        # 1. Extract best QuickDraw pattern candidate with targeted shape aliases.
        best_pattern = None
        if top_patterns:
            top1_label, top1_prob = top1_qd['label'], top1_qd['prob']
            top1_thresh = 0.24 if relaxed else 0.34
            if top1_label in QUICKDRAW_TYPE_MAP and top1_prob >= top1_thresh:
                best_pattern = (top1_label, QUICKDRAW_TYPE_MAP[top1_label], top1_prob)
            elif relaxed and top1_label in SAKURAMACHI_ALIASES and top1_prob >= 0.24:
                mapped = SAKURAMACHI_ALIASES[top1_label]
                best_pattern = (mapped, mapped, min(0.84, max(top1_prob, 0.45)))
            elif top1_label in ('bracelet', 'necklace') and _is_circular_outline(clean_strokes, stats):
                circle_prob = float(qd_probs[self._label2id['circle']]) if (qd_probs is not None and 'circle' in self._label2id) else 0.0
                if circle_prob >= 0.04 or top1_prob >= 0.55:
                    best_pattern = ('circle', 'sphere', max(circle_prob, min(top1_prob, 0.78)))
            elif qd_probs is not None and 'tree' in self._label2id and top1_label in ('floor lamp', 'broccoli', 'lollipop', 'mushroom', 'palm tree'):
                tree_prob = float(qd_probs[self._label2id['tree']])
                if tree_prob >= 0.08:
                    best_pattern = ('tree', 'tree', tree_prob)
            elif qd_probs is not None and 'moon' in self._label2id:
                moon_prob = float(qd_probs[self._label2id['moon']])
                crescent_alias = top1_label in ('banana', 'boomerang', 'string bean', 'canoe')
                is_closed_crescent = closed_hint or stats['closed_ratio'] <= 0.30
                if moon_prob >= 0.28 or (crescent_alias and (moon_prob >= 0.075 or is_closed_crescent)):
                    best_pattern = ('moon', 'moon', max(moon_prob, min(top1_prob, 0.72)))

            if best_pattern is None:
                cand_limit = 5 if relaxed else 4
                cand_thresh = 0.14 if relaxed else 0.22
                for cand in top_patterns[1:cand_limit]:
                    lbl, prb = cand['label'], cand['prob']
                    if lbl in QUICKDRAW_TYPE_MAP and prb >= cand_thresh:
                        best_pattern = (lbl, QUICKDRAW_TYPE_MAP[lbl], prb)
                        break
                    if relaxed and lbl in SAKURAMACHI_ALIASES and prb >= 0.18:
                        mapped = SAKURAMACHI_ALIASES[lbl]
                        best_pattern = (mapped, mapped, prb)
                        break

        # 2. Only the workshop accepts a single handwritten character.
        clean_ocr = ocr_text.upper() if len(ocr_text) == 1 and ocr_text.isalnum() else ''
        aspect = stats['span_x'] / max(stats['span_y'], 1e-4)
        valid_letter = False
        if not relaxed and clean_ocr and ocr_conf >= 0.48:
            if clean_ocr in ('O', '0') and stats['closed_ratio'] <= 0.22:
                valid_letter = False
            elif clean_ocr == 'I' and stroke_count == 1 and aspect < 0.28:
                valid_letter = ocr_conf >= 0.78 and aspect >= 0.16
            else:
                valid_letter = True

        # Reject ambiguous scene sketches even when QuickDraw offers a close match.
        if relaxed and best_pattern is not None:
            _, kind, _ = best_pattern
            if ((kind in ('lightning', 'hourglass') and _is_horizontal_z(clean_strokes, stats))
                    or (kind == 'moon' and stats['closed_ratio'] > 0.36 and not closed_hint)
                    or (kind == 'butterfly' and stroke_count == 1 and aspect < 1.12)):
                return None

        # 3. Arbitrate between QuickDraw sketch pattern and PP-OCRv4 letter.
        if best_pattern is not None:
            qd_label, qd_type, qd_prob = best_pattern
            if scene_hint == 'lake' and qd_type == 'tree':
                # A generic QuickDraw tree cannot substitute for the two tiers.
                return None
            if valid_letter and qd_type in ('lightning', 'hourglass') and clean_ocr == 'Z' and ocr_conf >= 0.50:
                if _is_horizontal_z(clean_strokes, stats):
                    return self._letter_result('Z', ocr_conf)
            if valid_letter and qd_type == 'pyramid' and stroke_count == 1 and clean_ocr == '4' and qd_prob >= 0.65:
                valid_letter = False
            if valid_letter and qd_type == 'tree' and clean_ocr == '4' and ocr_conf < 0.85:
                valid_letter = False
            if valid_letter and qd_type == 'moon' and not closed_hint and stats['closed_ratio'] > 0.30 and clean_ocr in ('C', 'G') and ocr_conf >= 0.48:
                return self._letter_result(clean_ocr, ocr_conf)
            if valid_letter and qd_type in ('pyramid', 'house', 'cube') and ocr_conf >= 0.84 and qd_prob < 0.65:
                return self._letter_result(clean_ocr, ocr_conf)
            if valid_letter and ocr_conf >= 0.86 and qd_prob < 0.72 and qd_type not in (
                'star', 'lightning', 'cloud', 'sun', 'crown', 'flower', 'umbrella', 'smiley', 'pyramid',
            ):
                return self._letter_result(clean_ocr, ocr_conf)
            return {
                'kind': 'pattern',
                'type': qd_type,
                'char': None,
                'label': qd_label,
                'displayName': DISPLAY_NAMES.get(qd_type, qd_type),
                'confidence': round(float(qd_prob), 4),
                'model': 'quickdraw-mobilevit-small',
            }

        if valid_letter:
            return self._letter_result(clean_ocr, ocr_conf)

        return None

    @staticmethod
    def _letter_result(ch: str, conf: float):
        kind_label = '数字' if ch.isdigit() else '字母'
        return {
            'kind': 'letter',
            'type': 'letter',
            'char': ch,
            'label': ch,
            'displayName': f'{kind_label} {ch}',
            'confidence': round(float(conf), 4),
            'model': 'en_PP-OCRv4_rec',
        }


_DEFAULT_RECOGNIZER = SketchRecognizer()


def get_sketch_recognizer() -> SketchRecognizer:
    return _DEFAULT_RECOGNIZER
