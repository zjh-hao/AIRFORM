"""Estimate head orientation independently from the newest Astra color frame."""
import logging
import math
from pathlib import Path
import threading
import time

import cv2
import numpy as np


MODEL = Path(__file__).resolve().parents[2] / '.cache/face_landmarker.task'


def orientation(matrix):
    # Canonical face points toward +Z. Up is +Y. The camera input is unmirrored.
    x, y, z = np.asarray(matrix)[:3, 2]
    if not np.isfinite([x, y, z]).all() or math.hypot(x, y, z) < 1e-6:
        return None
    return {'yaw': math.degrees(math.atan2(x, z)),
            'pitch': math.degrees(math.atan2(y, math.hypot(x, z)))}


class HeadPoseWorker:
    def __init__(self):
        self.changed = threading.Condition()
        self.pending = None
        self.next_sample = 0
        self.result = {'status': 'loading'}
        self.stopped = False
        self.thread = threading.Thread(target=self._run, name='astra-head-pose', daemon=True)
        self.thread.start()

    def submit(self, frame, captured_at):
        with self.changed:
            if self.stopped or captured_at < self.next_sample:
                return
            self.next_sample = captured_at + 1 / 20
            self.pending = (frame, captured_at)
            self.changed.notify()

    def snapshot(self):
        with self.changed:
            result = self.result
            if 'sampleMs' in result and time.monotonic() * 1000 - result['sampleMs'] > 350:
                return {'status': 'lost'}
            return result

    def _run(self):
        try:
            import mediapipe as mp
            vision = mp.tasks.vision
            options = vision.FaceLandmarkerOptions(
                base_options=mp.tasks.BaseOptions(model_asset_buffer=MODEL.read_bytes()),
                running_mode=vision.RunningMode.VIDEO, num_faces=1,
                output_facial_transformation_matrixes=True)
            with vision.FaceLandmarker.create_from_options(options) as detector:
                while True:
                    with self.changed:
                        self.changed.wait_for(lambda: self.stopped or self.pending is not None)
                        if self.stopped:
                            return
                        frame, timestamp = self.pending
                        self.pending = None
                    image = mp.Image(image_format=mp.ImageFormat.SRGB,
                                     data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
                    sample_ms = int(timestamp * 1000)
                    result = detector.detect_for_video(image, sample_ms)
                    matrices = result.facial_transformation_matrixes
                    pose = orientation(matrices[0]) if len(matrices) else None
                    if pose and result.face_landmarks:
                        points = result.face_landmarks[0]
                        xs = [p.x for p in points]
                        ys = [p.y for p in points]
                        pose['bounds'] = [min(xs), min(ys), max(xs), max(ys)]
                    with self.changed:
                        self.result = {'status': 'tracked' if pose else 'lost',
                                       'sampleMs': sample_ms, **(pose or {})}
        except Exception:
            logging.exception('Head pose unavailable')
            with self.changed:
                self.result = {'status': 'unavailable'}
                self.stopped = True
                self.pending = None

    def close(self):
        with self.changed:
            self.stopped = True
            self.pending = None
            self.changed.notify()
        self.thread.join()
