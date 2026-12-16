"""Replay the twelve synthetic hand-depth cases from section 6.4."""
import json
from pathlib import Path
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))
from backend.astra.server import _sample_hand_depth_mm


POINTS = {0: (320, 300), 5: (350, 240), 9: (330, 240), 13: (310, 240),
          17: (290, 240), 8: (350, 170)}
CASES = ('wall at tip', 'palm interior only', 'two sites and tip', 'empty')


def sample(mm, case):
    hand = [dict(x=.5, y=.5) for _ in range(21)]
    depth = np.zeros((480, 640), dtype=np.uint16)
    for landmark, (x, y) in POINTS.items():
        hand[landmark] = dict(x=x/640, y=y/480)
        if case == 'wall at tip':
            depth[y-2:y+3, x-2:x+3] = 1650 if landmark == 8 else mm
        elif case == 'two sites and tip' and landmark in (0, 5, 8):
            depth[y-2:y+3, x-2:x+3] = mm
    if case == 'palm interior only':
        depth[264:276, 300:340] = mm
    return _sample_hand_depth_mm(depth, hand, [500, 500, 320, 240])


if __name__ == '__main__':
    expected = json.loads((HERE / 'palms.json').read_text(encoding='utf-8'))
    results = [dict(mm=mm, case=case, result=sample(mm, case))
               for mm in (510, 680, 965) for case in CASES]
    for record, reference in zip(results, expected, strict=True):
        if record != reference:
            raise AssertionError(f'{record} differs from {reference}')
    print(f'{len(results)} synthetic hand-depth cases matched the report.')
