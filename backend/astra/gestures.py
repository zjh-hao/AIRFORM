"""Frame-local Astra gestures. No timers or camera/scene state live here.

A capture can be skipped by the latest-frame stream. Return both the entry and
continuation decisions so the browser applies hysteresis to frames it receives.
"""
from math import hypot, isfinite


JOINTS = ((8, 6, 5), (12, 10, 9), (16, 14, 13), (20, 18, 17))
PALM = (0, 5, 9, 13, 17)
ASPECT = 640 / 480  # Astra colour image, mirrored in the preview


def _valid(points, axes):
    return (isinstance(points, (list, tuple)) and len(points) == 21
            and all(isinstance(p, dict) and
                    all(isinstance(p.get(k), (float, int)) and isfinite(p[k]) for k in axes)
                    for p in points))


def _distance(points, a, b, spatial):
    p, q = points[a], points[b]
    return hypot(p['x'] - q['x'], p['y'] - q['y'], p['z'] - q['z'] if spatial else 0)


def finger_metrics(hand, world):
    """Compare finger tips and middle joints to each knuckle's wrist distance."""
    points = world or hand
    ratios = []
    curled, extended = [], []
    for tip, pip, mcp in JOINTS:
        base = _distance(points, mcp, 0, world)
        end = _distance(points, tip, 0, world)
        middle = _distance(points, pip, 0, world)
        valid = base > 1e-6
        ratio = end / base if valid else 1.
        ratios.append(ratio)
        curled.append(valid and (ratio <= 1.32 or end <= middle * 1.10))
        extended.append(valid and ratio >= 1.44 and end > middle * 1.12)
    return {
        'tightFist': all(curled) and not any(extended) and all(map(isfinite, ratios)),
        'holdingFist': sum(curled) >= 3 and sum(extended) < 2,
        'fist': all(curled) or (all(curled[1:]) and ratios[0] <= 1.38),
        'openForRelease': sum(extended) >= 2,
        'backCurled': sum(curled[1:]), 'backExtended': sum(extended[1:]),
        'indexCurled': curled[0], 'indexExtended': extended[0],
        'indexPointing': ratios[0] >= 1.46 and sum(curled[1:]) >= 2 and ratios[1] <= 1.40,
        'indexOpenStop': sum(extended) >= 3 or ratios[0] <= 1.24,
    }


def _pinch(hand, world):
    if world:
        width = _distance(world, 9, 0, True)
        if .015 < width < .25:
            return _distance(world, 8, 4, True) / width
    width = _distance(hand, 9, 0, False)
    return _distance(hand, 8, 4, False) / width if width > .02 else None


def _mean(hand, joints, axis):
    # Keep the detector's ordering and the same arithmetic as the preview.
    total = 0.
    for i in joints:
        total += hand[i][axis]
    return total / len(joints)


def _walking(hand, world):
    # The wrist-to-knuckle axis determines heading, not the palm's position.
    dx = (hand[0]['x'] - _mean(hand, PALM[1:], 'x')) * 4 / 3
    dy = _mean(hand, PALM[1:], 'y') - hand[0]['y']
    width = hypot((hand[5]['x'] - hand[17]['x']) * 4 / 3, hand[5]['y'] - hand[17]['y'])
    facing = ''
    if hypot(dx, dy) > max(.012, width * .45):
        if abs(dx) > abs(dy) * 1.25:
            facing = 'D' if dx > 0 else 'A'
        elif abs(dy) > abs(dx) * 1.25:
            facing = 'W' if dy < 0 else 'S'

    # Project the thumb beyond the index knuckle onto the rotating palm axis.
    tip, index, pinky = ((world or hand)[i] for i in (4, 5, 17))
    scale = 1 if world else ASPECT
    x = (index['x'] - pinky['x']) * scale
    y = index['y'] - pinky['y']
    z = index['z'] - pinky['z'] if world else 0
    width_sq = x*x + y*y + z*z
    reach = None
    if width_sq >= 1e-8:
        reach = ((tip['x'] - index['x']) * scale * x + (tip['y'] - index['y']) * y
                 + ((tip['z'] - index['z']) * z if world else 0)) / width_sq

    m = finger_metrics(hand, world)
    pose = None
    if m['backCurled'] == 3:
        if m['indexCurled']:
            pose = 'fist'
        elif m['indexExtended'] and reach is not None and reach < .32:
            pose = 'point'
    if m['backExtended'] == 3:
        if m['indexExtended']:
            pose = 'palm'
        elif m['indexCurled']:
            pose = 'index-in'
    # None keeps the existing speed in the hysteresis band and during a jump.
    sprint = None
    if reach is None or reach >= .32:
        sprint = False
    elif pose == 'palm' and reach <= .12:
        sprint = True
    return {'pose': pose, 'backOpen': m['backExtended'] == 3, 'facing': facing, 'sprint': sprint}


def _comfort(value, origin, span):
    return max(.02, min(.98, .04 + ((value - origin) / span) * .92))


def _right(index, hand, world, depth, left):
    m = finger_metrics(hand, world)
    pinch = _pinch(hand, world)
    # Every entry is [start, continue]. A right fist always takes priority.
    pen = {}
    if not m['fist']:
        if left:
            pen['two-hand'] = [left['fist'], left['fist'] or not left['openForRelease']]
        pen['index'] = [m['indexPointing'], not m['indexOpenStop']]
        if pinch is not None:
            pen['pinch'] = [pinch <= .42, pinch < .60]
    return {
        'index': index,
        'x': _comfort(1 - hand[8]['x'], .16, .68),
        'y': _comfort(hand[8]['y'], .14, .72),
        'pinch': pinch, 'pen': pen,
        'closed': m['tightFist'], 'holding': m['holdingFist'], 'open': m['openForRelease'],
        'palm': {'x': 1 - _mean(hand, PALM, 'x'), 'y': _mean(hand, PALM, 'y'),
                 'z': (depth or {}).get('palmMm')},
    }


def classify_frame(tracking, depths):
    """Attach decisions to the very same landmarks and aligned depths as the HUD."""
    tracking = tracking if isinstance(tracking, dict) else {}
    hands = tracking.get('landmarks') or []
    worlds = tracking.get('worldLandmarks') or []
    labels = tracking.get('handedness') or []
    result = {'right': None, 'walk': None}
    rights, left = [], None
    for i, hand in enumerate(hands):
        if i >= len(labels) or not labels[i] or not isinstance(labels[i][0], dict) or not _valid(hand, 'xy'):
            continue
        world = worlds[i] if i < len(worlds) and _valid(worlds[i], 'xyz') else None
        side = labels[i][0].get('categoryName')
        if side == 'Right':
            rights.append((i, hand, world))
        elif side == 'Left' and left is None:
            if len(hands) == 1:
                result['walk'] = _walking(hand, world)
            else:
                left = finger_metrics(hand, world)
    if len(rights) == 1:
        i, hand, world = rights[0]
        result['right'] = _right(i, hand, world, depths[i] if i < len(depths) else None, left)
    return result
