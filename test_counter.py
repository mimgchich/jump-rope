import math
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from threading import Event
from unittest.mock import patch

import cv2
import numpy as np

from counter import Sample, calibration, count
from store import Run, Store
from video import analyze, cue_at


def step(i, left=2, right=2, height=.06, phase=0):
    t = i / 60
    u = (i % 36) / 36
    lift = height * max(0, math.sin((u - .40) * math.pi / .54)) if u >= .40 else 0

    def wrist(x, k):
        return (x, .5 + .025 * math.sin(2 * math.pi * k * u + phase))
    return Sample(i, t, (.4, .9 - lift), wrist(.7, left), wrist(.3, right))


def series(**kwargs):
    return [step(i, **kwargs) for i in range(109)]


def evaluate(samples):
    return count(samples, .9, .02, 0, 1.8)


class CounterTests(unittest.TestCase):
    def test_success_and_phase(self):
        for phase in (0, .8, 1.57, 2.5):
            groups = evaluate(series(phase=phase))
            self.assertEqual([g.reason for g in groups], [""] * 3)
            self.assertEqual(groups[1].begin, groups[0].end)

    def test_wrist_counts_are_descriptive_not_a_veto(self):
        for name in ("left", "right"):
            for k in (0, 1, 3):
                groups = evaluate(series(**{name: k}))
                self.assertEqual(len(groups), 3)
                self.assertEqual([g.reason for g in groups], [""] * 3)
                self.assertEqual(getattr(groups[0], f"{name}_cycles"), k)

    def test_foot_and_visibility(self):
        self.assertEqual(evaluate(series(height=.002)), [])
        self.assertIn("高度", evaluate(series(height=.015))[0].reason)
        for key in ("toe", "left", "right"):
            samples = series()
            samples[22] = replace(samples[22], **{key: None})
            self.assertEqual([g.reason for g in evaluate(samples)], [""] * 3)
        samples = series()
        for i in (23, 24, 25):
            samples[i] = replace(samples[i], toe=(.4, .883))
        self.assertEqual(len(evaluate(samples)), 3)

    def test_timer_edges(self):
        samples = series()
        # Only complete cycles count. Post-stop observations are context only.
        self.assertEqual(count(samples, .9, .02, .35, 1.0), [])
        groups = count(samples, .9, .02, .35, 1.3)
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0].reason, "")
        self.assertLess(samples[groups[0].takeoff].t, 1)
        self.assertGreater(samples[groups[0].end].t, 1)
        self.assertEqual(count(samples, .9, .02, .35, samples[groups[0].end].t), [])
        self.assertEqual(count(samples[:25], .9, .02, 0, 1), [])
        self.assertEqual(count(samples, .9, .02, 0, .1), [])

    def test_slow_foot_and_missing_landings(self):
        samples = [replace(s, t=2*s.t) for s in series()]
        groups = count(samples, .9, .02, 0, 3.6)
        self.assertEqual([g.reason for g in groups], [""] * 3)
        self.assertEqual(evaluate([replace(s, toe=None) for s in series()]), [])

    def test_thirty_fps_and_delayed_recording(self):
        samples = [replace(s, t=s.t+13) for s in series()[::2]]
        groups = count(samples, .9, .02, 13, 14.8)
        self.assertEqual([g.reason for g in groups], [""] * 3)

    def test_cues_and_calibration(self):
        for length in (30, 60, 120):
            self.assertEqual([cue_at(i, length)[1] for i in range(3, 14)],
                             [str(n) for n in range(10, 0, -1)] + ["開始"])
            self.assertEqual([cue_at(i + length, length)[1] for i in range(8, 14)],
                             ["5", "4", "3", "2", "1", "停"])
        self.assertAlmostEqual(calibration(series()[:8]), .9)
        self.assertAlmostEqual(calibration([replace(s, left=None, right=None)
                                            for s in series()[:8]]), .9)
        self.assertIsNone(calibration(series()[:25]))

    def test_reviews_survive_reopening_without_relabelling(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "runs.db"
            store = Store(path)
            run = Run("test.mp4", 0, 1.8, .9, .02, series(), evaluate(series()))
            key = store.save(run)
            store.review(key, 1, True)
            store.review(key, 1, False)
            store.db.close()
            store = Store(path)
            saved, overrides = store.load(key)
            self.assertEqual(overrides, {1: False})
            self.assertEqual(saved.groups, run.groups)
            self.assertEqual(saved.algorithm, "running-v2")
            self.assertEqual(store.history()[0]["total"], 3)
            self.assertEqual(store.history()[0]["counted"], 2)
            self.assertEqual(store.db.execute("SELECT count(*) FROM reviews").fetchone()[0], 2)
            store.db.close()

    def test_legacy_label_and_review_survive_v2(self):
        store = Store(":memory:")
        self.addCleanup(store.db.close)
        key = store.save(Run("old.mp4", 0, 1.8, .9, .02, series(), [], "running-v1"))
        store.db.execute("INSERT INTO groups_ VALUES(?,?,?,?)", (
            key, 0, '{"begin":0,"takeoff":16,"end":34,"left_cycles":1,'
                    '"right_cycles":2,"reason":"手腕擺動不足兩次"}', 0))
        store.review(key, 0, True)
        new = store.save(Run("new.mp4", 0, 1.8, .9, .02, series(), evaluate(series())))
        old, reviews = store.load(key)
        self.assertIsNone(old.groups[0].ground)
        self.assertEqual(old.groups[0].reason, "手腕擺動不足兩次")
        self.assertEqual(reviews, {0: True})
        self.assertEqual(store.load(new)[1], {})
        self.assertEqual([(r["algorithm"], r["counted"]) for r in store.history()],
                         [("running-v2", 3), ("running-v1", 1)])

    def test_mp4_decode_no_image_files(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "test.mp4"
            writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), 60, (160, 120))
            self.assertTrue(writer.isOpened())
            for _ in series():
                writer.write(np.zeros((120, 160, 3), np.uint8))
            writer.release()
            with patch("video.Tracker") as tracker:
                tracker.return_value.read.side_effect = lambda img, i, t: replace(step(i), t=t)
                run = analyze(path, 0, 30, .02, lambda *_: None, Event())
            self.assertEqual([g.reason for g in run.groups], [""] * 3)
            self.assertEqual(list(Path(d).iterdir()), [path])


if __name__ == "__main__":
    unittest.main()
