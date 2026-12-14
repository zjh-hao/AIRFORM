"""Hand and sketch parity checks. No sensor, neural weights or GPU required."""
import json
import math
import unittest
from pathlib import Path
from unittest.mock import Mock

from backend.astra.gestures import classify_frame
from backend.astra.scene_sketch import is_closed, is_moon, prepare_strokes, recognize_scene
from backend.astra.sketch_model import get_sketch_recognizer


ROOT = Path(__file__).resolve().parents[2]


def fingers(index=True, back=True, thumb=True):
    points = [dict(x=0., y=0., z=0.) for _ in range(21)]
    for i, base in enumerate((5, 9, 13, 17)):
        straight = index if i == 0 else back
        for j, y in enumerate((-.09, -.125, -.15, -.18 if straight else -.068)):
            points[base+j].update(x=(1.5-i)*.023, y=y)
    points[4].update(x=.084 if thumb else .018, y=-.067)
    return points


def frame(*hands, turn=0, x=.5, y=.5, spatial=True, depth=640):
    c, s = math.cos(-turn*math.pi/2), math.sin(-turn*math.pi/2)
    worlds = [[dict(x=c*p['x']-s*p['y'], y=s*p['x']+c*p['y'], z=p['z'])
               for p in points] for _, points in hands]
    images = [[dict(x=x+p['x']*.75, y=y+p['y']) for p in hand] for hand in worlds]
    labels = [[{'categoryName': side}] for side, _ in hands]
    return classify_frame(dict(landmarks=images, worldLandmarks=worlds if spatial else [],
                               handedness=labels), [{'palmMm': depth} for _ in hands])


class GestureTests(unittest.TestCase):
    def test_roles_follow_labels_not_detector_order(self):
        for sides, expected in [((), (None, False)), (('Left',), (None, True)),
                                (('Right',), (0, False)), (('Unknown',), (None, False)),
                                (('Right', 'Left'), (0, False)), (('Left', 'Right'), (1, False)),
                                (('Right', 'Right'), (None, False))]:
            result = frame(*[(s, fingers()) for s in sides])
            right = result['right']
            self.assertEqual((right and right['index'], result['walk'] is not None), expected)

    def test_right_palm_does_not_move_when_tip_curls(self):
        hand = fingers()
        before = frame(('Right', hand))['right']
        hand[8].update(x=.3, y=-.1)
        after = frame(('Right', hand))['right']
        self.assertNotEqual(before['x'], after['x'])
        self.assertEqual(before['palm'], after['palm'])
        self.assertIsNone(frame(('Right', hand), depth=None)['right']['palm']['z'])

    def test_direction_jump_and_sprint_in_all_orientations(self):
        for turn, heading in enumerate('WDSA'):
            for spatial in (True, False):
                for x, y in ((.5,.5), (.7,.8)):
                    for index, thumb, pose, speed in [(True,True,'palm',False), (True,False,'palm',True),
                                                       (False,False,'index-in',None)]:
                        sample = frame(('Left', fingers(index, True, thumb)), x=x, y=y,
                                       turn=turn, spatial=spatial)['walk']
                        self.assertEqual(sample, dict(facing=heading, pose=pose, backOpen=True, sprint=speed))
        for index, thumb, pose in [(False,False,'fist'), (True,False,'point'), (True,True,None)]:
            self.assertEqual(frame(('Left', fingers(index, False, thumb)))['walk']['pose'], pose)

    def test_pen_priority_and_thresholds(self):
        fist, palm = fingers(False,False), fingers()
        self.assertEqual(frame(('Left',fist),('Right',palm))['right']['pen']['two-hand'], [True,True])
        self.assertEqual(frame(('Right',palm),('Left',palm))['right']['pen']['two-hand'], [False,False])
        right = frame(('Left',fist),('Right',fist))['right']
        self.assertEqual(right['pen'], {})
        self.assertTrue(right['closed'] and right['holding'] and not right['open'])
        point = fingers(True, False)
        self.assertTrue(frame(('Right',point))['right']['pen']['index'][0])
        for r, flags in [(.40,[True,True]), (.50,[False,True]), (.61,[False,False])]:
            palm[4] = dict(palm[8], x=palm[8]['x']+r*math.hypot(palm[9]['x'],palm[9]['y']))
            self.assertEqual(frame(('Right',palm))['right']['pen']['pinch'], flags)

    def test_bad_or_missing_tracking_is_not_an_action(self):
        for sample in (None, {}, {'landmarks': [[]]}, {'landmarks': [[{}]*21],
                                                      'handedness': [[{'categoryName': 'Right'}]]}):
            self.assertEqual(classify_frame(sample, []), {'right': None, 'walk': None})

    def test_synthetic_replay_handles_dropouts_and_serializes_as_json(self):
        samples = json.loads((ROOT/'research-data/sample/synthetic-hand.json').read_text(encoding='utf8'))
        seen = []
        for packet in samples['frames']:
            result = classify_frame(packet, [])
            json.dumps(result, allow_nan=False)
            seen.append(result['right'] is not None)
            sides = [label[0]['categoryName'] for label in packet['handedness']]
            self.assertEqual(result['walk'] is not None, sides == ['Left'])
            self.assertEqual(result['right'] is not None, sides == ['Right'])
        self.assertEqual(sum(seen), 196)


class SketchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.paths = json.loads((ROOT/'scene/src/gesture-paths.json').read_text(encoding='utf8'))

    def test_lake_spruce_needs_two_stacked_upright_triangles(self):
        model = get_sketch_recognizer()

        def draw(lines, scene='lake'):
            return recognize_scene(model, dict(strokes=lines, viewport=[100,100], sceneHint=scene))

        upper = [[50,8],[23,50],[77,50],[50,8]]
        lower = [[50,39],[10,90],[90,90],[50,39]]
        uneven = [[45,11],[19,51],[73,48],[47,15]]
        for strokes in ([upper,lower], [lower[::-1],upper], [uneven,lower[::-1]]):
            result = draw(strokes)
            self.assertEqual(result.get('type'), 'tree', result)
            self.assertFalse(result['usedFallback'])
        self.assertEqual(draw(self.paths['pyramid'])['type'], 'pyramid')
        self.assertEqual(draw(self.paths['hexagon'])['type'], 'hexagon')
        self.assertEqual(draw(self.paths['tree'], 'sakuramachi')['type'], 'tree')
        for strokes in (self.paths['tree'], [upper,upper], [upper,[[x+60,y] for x,y in upper]],
                        [upper,[[x,130-y] for x,y in lower]]):
            self.assertNotEqual(draw(strokes).get('type'), 'tree')

    def test_moon_matches_guide_and_mirrored_split_arcs(self):
        for kind, strokes in self.paths.items():
            self.assertEqual(is_moon(strokes), kind == 'moon', kind)
        full = self.paths['moon'][0]
        tip = next(i for i, p in enumerate(full) if p[1] == 90)
        outer, inner = full[:tip+1], full[tip:]
        self.assertTrue(is_moon([outer[:10], outer[11:]]))
        self.assertTrue(is_moon([full[:10], full[11:29], full[30:]]))
        for lines in [[outer], [full], [outer, inner[:-4]], [inner[::-1], outer]]:
            for sign in (-1, 1):
                sample = [[[x*sign+.24*y, y-.24*x*sign] for x,y in line[::-1]] for line in lines]
                self.assertTrue(is_moon(sample))
        ring = self.paths['sphere'][0]
        self.assertFalse(is_moon([ring[2:-2]]))
        self.assertFalse(is_moon([ring[:21], ring[20:]]))
        self.assertFalse(is_moon([[[y,x] for x,y in outer]]))

    def test_pixel_normalization_and_sampling(self):
        samples = prepare_strokes([[[i, 50] for i in range(127)]], [200,100])[0]
        self.assertEqual(len(samples),64)
        self.assertEqual(samples[0], [-2.,0.])
        self.assertEqual(samples[-1], [.52,0.])
        self.assertFalse(is_closed([samples]))
        self.assertTrue(is_closed([samples, [samples[-1],samples[0]]]))
        self.assertFalse(is_closed([[[1,1],[1,1]]]))
        # Negative half ties round upwards in JavaScript, including at -1.5.
        self.assertEqual(prepare_strokes([[[1023.232,1024],[1024,1023.232]]], [2048,2048])[0],
                         [[-.001,0.],[0.,.001]])

    def test_only_the_complete_sketch_can_use_the_moon_shortcut(self):
        model = Mock()
        moon = self.paths['moon']
        self.assertEqual(recognize_scene(model, dict(strokes=moon))['type'], 'moon')
        model.recognize.assert_not_called()
        recognize_scene(model, dict(strokes=[[[0,0],[6,6]], *moon], viewport=[100,100]))
        params = model.recognize.call_args.kwargs
        self.assertEqual(params['fallback_strokes'], prepare_strokes(moon, [100,100]))
        self.assertEqual(params['scene_hint'], 'sakuramachi')

    def test_invalid_pixels_fail_before_inference(self):
        for bad in [[], None, [[[0,0]]], [[[0,0], [1,float('nan')]]], [[[0,0], ['a',0]]],
                    [[[0,0]]*513], [[[0,0],[1,1]]]*17]:
            with self.assertRaises(ValueError):
                prepare_strokes(bad, [100,100])
        for invalid in [[0,1], [-1,1], ['1',1], {}, [1,1,2]]:
            with self.assertRaises(ValueError):
                prepare_strokes([[[1,1],[2,2]]], invalid)
