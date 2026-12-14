"""Prepare a complete scene drawing before calling the shared ONNX recognizer."""
from dataclasses import dataclass
from math import atan2, floor, hypot, isfinite


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and abs(value) < 1e12 and isfinite(value)


def _round_js(x):
    # Math.round breaks ties toward +infinity, including negative coordinates.
    lower = floor(x)
    return lower + (x - lower >= .5)


def prepare_strokes(strokes, viewport=None):
    """Preserve the original screen aspect, upward Y axis and 64 point sampling."""
    if not isinstance(strokes, list) or not 1 <= len(strokes) <= 16:
        raise ValueError('Expected 1..16 strokes')
    if viewport is not None:
        if not (isinstance(viewport, list) and len(viewport) == 2
                and all(_number(v) and v >= 1 for v in viewport)):
            raise ValueError('Invalid viewport')
        width, height = viewport
        aspect = width / height
    result = []
    for points in strokes:
        if not isinstance(points, list) or not 2 <= len(points) <= 512:
            raise ValueError('Expected 2..512 points per stroke')
        if not all(isinstance(p, list) and len(p) == 2 and _number(p[0]) and _number(p[1]) for p in points):
            raise ValueError('Expected finite [x, y] coordinates')
        if viewport is not None:
            if len(points) > 64:
                step = (len(points) - 1) / 63
                points = [points[_round_js(i * step)] for i in range(64)]
            points = [[_round_js((x / width * 2 - 1) * aspect * 1000) / 1000,
                       _round_js((1 - y / height * 2) * 1000) / 1000] for x, y in points]
        result.append(points)
    return result


def _gap(p, q):
    return hypot(p[0] - q[0], p[1] - q[1])


def is_closed(strokes):
    xs, ys = zip(*(p for line in strokes for p in line))
    diagonal = hypot(max(xs) - min(xs), max(ys) - min(ys))
    return diagonal >= 1e-4 and _gap(strokes[0][0], strokes[-1][-1]) <= .25 * diagonal


@dataclass(frozen=True)
class _Arc:
    start: list
    end: list
    span: float
    vertical: float
    bend: float
    rounded: bool


def _arc(points):
    """Measure an arc in its chord's frame at equal distances along the ink."""
    if len(points) < 3:
        return None
    if len(points) >= 10:
        points = [points[0]] + [
            [.5*b + .25*(a+c) for a, b, c in zip(prev, point, nxt)]
            for prev, point, nxt in zip(points, points[1:], points[2:])
        ] + [points[-1]]
    a, b = points[0], points[-1]
    span = _gap(a, b)
    if span < .01:
        return None
    ux, uy = (b[0]-a[0])/span, (b[1]-a[1])/span
    lengths = [0.]
    for prev, point in zip(points, points[1:]):
        lengths.append(lengths[-1] + _gap(prev, point))
    if lengths[-1] > 3.85*span:
        return None
    path = []
    j = 1
    for i in range(13):
        distance = lengths[-1]*i/12
        while j < len(points)-1 and lengths[j] < distance:
            j += 1
        t = (distance-lengths[j-1]) / (lengths[j]-lengths[j-1] or 1.)
        x, y = ((p+(q-p)*t-origin)/span for p, q, origin in zip(points[j-1], points[j], a))
        path.append((x*ux+y*uy, y*ux-x*uy))
    bend = sum(p[1] for p in path[5:8])/3
    sign = (bend > 0) - (bend < 0)
    backwards = peak = 0.
    corners = 0
    for (x0, y0), (x, y), (x1, y1) in zip(path, path[1:], path[2:]):
        if y*sign < -.065:
            return None
        peak = max(peak, y*sign)
        turn = sign*atan2((x-x0)*(y1-y)-(y-y0)*(x1-x), (x-x0)*(x1-x)+(y-y0)*(y1-y))
        backwards += max(0., turn)
        corners += abs(turn) > 1.12
    if peak > abs(bend)*1.32+.035 or backwards > 1.05 or corners > 1:
        return None
    rounded = len(points) >= 5 and not corners and min(path[3][1]*sign, path[9][1]*sign) > abs(bend)*.40
    return _Arc(a, b, span, uy, bend, rounded)


def _crescent(first, second):
    if not first or not second:
        return False
    outer, inner = (first, second) if abs(first.bend) > abs(second.bend) else (second, first)
    if not outer.rounded or abs(outer.bend) < .24:
        return False
    same = max(_gap(outer.start, inner.start), _gap(outer.end, inner.end))
    reverse = max(_gap(outer.start, inner.end), _gap(outer.end, inner.start))
    # Opposing bows form a closed fish outline rather than a crescent.
    return (min(same, reverse) < .39*outer.span
            and inner.bend*(1 if outer.bend > 0 else -1)*(1 if same < reverse else -1) >= -.035)


def is_moon(strokes):
    if not 1 <= len(strokes) <= 3 or any(len(s) < 2 for s in strokes):
        return False
    if len(strokes) == 2 and _crescent(_arc(strokes[0]), _arc(strokes[1])):
        return True
    line = [p for stroke in strokes for p in stroke]
    if len(line) < 5:
        return False
    distances = [_gap(line[0], p) for p in line]
    # A brief tracking loss may split a single curve. Never join separate symbols.
    if len(strokes) > 1:
        tolerance = .17 * max(distances)
        if any(_gap(prev[-1], nxt[0]) > tolerance for prev, nxt in zip(strokes, strokes[1:])):
            return False
    bow = _arc(line)
    if bow and bow.rounded and abs(bow.vertical) > .76 and abs(bow.bend) >= .24:
        return True
    tip = distances.index(max(distances))
    if tip < 2 or tip > len(line)-3 or distances[-1] > .42*distances[tip]:
        return False
    return _crescent(_arc(line[:tip+1]), _arc(line[tip:]))


def recognize_scene(recognizer, body):
    """The moon shortcut applies only to a complete sketch, never its last stroke."""
    viewport = body.get('viewport')
    strokes = prepare_strokes(body.get('strokes'), viewport)
    if is_moon(strokes):
        return {'recognized': True, 'kind': 'pattern', 'type': 'moon', 'label': 'moon',
                'displayName': '月亮', 'model': 'geometric-moon', 'confidence': .9, 'usedFallback': False}
    fallback = [strokes[-1]] if viewport is not None and len(strokes) > 1 else None
    return recognizer.recognize(
        strokes, scene_hint='lake' if body.get('sceneHint') == 'lake' else 'sakuramachi',
        closed_hint=bool(body['closedHint']) if 'closedHint' in body else is_closed(strokes),
        fallback_strokes=fallback, fallback_closed_hint=is_closed(fallback) if fallback else False,
    )
