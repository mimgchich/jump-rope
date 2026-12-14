"""Known-event tests. Score individual landings, not just the final total."""
from dataclasses import replace
import unittest

import numpy as np

from counter import Sample, count


def recording(fps, periods, *, drift=0, noise=0, dropout=0, seed=17, height=.045):
    """A pause is a negative period. Synthetic ground truth precedes sampling."""
    rng = np.random.default_rng(seed)
    now = .45
    arcs = []
    for period in periods:
        now += abs(period)
        if period > 0:
            arcs.append((now - period * .62, now))
    t = np.arange(0, now + .4, 1 / fps)
    y = .80 + drift * np.sin(t * 1.6) + rng.normal(0, noise, len(t))
    for start, end in arcs:
        phase = np.clip((t - start) / (end - start), 0, 1)
        y -= height * np.sin(phase * np.pi) ** 1.6
    samples = [Sample(i, float(at), (.5, float(y[i])), None, None)
               for i, at in enumerate(t) if rng.random() >= dropout]
    return samples, [end for _, end in arcs]


def score(samples, truth):
    """One-to-one matching: a duplicate cannot offset a missed landing."""
    groups = count(samples, .80, .015, 0, samples[-1].t)
    events = [samples[g.end].t for g in groups if not g.reason]
    i = matches = 0
    for expected in truth:
        while i < len(events) and events[i] < expected - .090:
            i += 1
        if i < len(events) and events[i] <= expected + .090:
            matches += 1
            i += 1
    return len(events) - matches, len(truth) - matches


class AccuracyTests(unittest.TestCase):
    def test_cadence_and_moving_ground(self):
        for fps in (24, 30, 60):
            for rate in (1.5, 2.4, 3.3, 4):
                with self.subTest(fps=fps, rate=rate):
                    clip = recording(fps, [1/rate]*40, drift=.035, noise=.0015)
                    self.assertEqual(score(*clip), (0, 0))

    def test_pauses_acceleration_and_stops(self):
        periods = [1/r for r in np.linspace(1.6, 3.8, 40)]
        periods += [-1.7, -.8] + [.31, .35, .39] * 8 + [-2]
        self.assertEqual(score(*recording(30, periods, drift=.024, noise=.002)), (0, 0))

    def test_still_with_camera_drift_noise_and_single_frame_spikes(self):
        samples, truth = recording(30, [-20], drift=.04, noise=.002)
        for i in (81, 270, 525):
            samples[i] = replace(samples[i], toe=(.5, samples[i].toe[1]-.12))
        self.assertEqual(score(samples, truth), (0, 0))

    def test_irregular_sampling(self):
        clip = recording(30, [.30]*80, drift=.025, noise=.001, dropout=.04)
        fp, fn = score(*clip)
        self.assertEqual(fp, 0)
        self.assertLessEqual(fn, 2)

    def test_hidden_foot_never_extrapolates_from_cadence(self):
        samples, truth = recording(30, [.4]*10)
        samples = [replace(s, toe=None) if 2.1 <= s.t <= 3.3 else s for s in samples]
        visible = [at for at in truth if at < 2.1 or at > 3.6]
        self.assertEqual(score(samples, visible), (0, 0))

    def test_partial_lift_at_the_end_is_not_a_landing(self):
        samples, truth = recording(30, [.4]*5)
        stop = truth[-1] - .1
        groups = count(samples, .8, .015, 0, stop)
        self.assertEqual(len(groups), 4)
        self.assertTrue(all(samples[g.end].t < stop for g in groups))


def benchmark(first_seed=0):
    """Separate stress run: 100 known landings per clip, including a pause."""
    for fps in (24, 30, 60):
        for noise, drop, amp in ((.002, .02, .05), (.003, .05, .035), (.004, .05, .025)):
            errors = []
            for seed in range(first_seed, first_seed+10):
                rng = np.random.default_rng(seed)
                periods = list(rng.uniform(.26, .59, 100))
                periods.insert(50, -1)
                clip = recording(fps, periods, drift=.03, noise=noise, dropout=drop,
                                 seed=seed+100, height=amp)
                errors.append(score(*clip))
            mae = np.mean([abs(fp-fn) for fp, fn in errors])
            fp, fn = np.sum(errors, axis=0)
            print(f"{fps} FPS lift={amp:.3f} noise={noise:.3f} drop={drop:.0%} "
                  f"FP={fp} FN={fn} MAE={mae:.1f}")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Synthetic right-foot stress benchmark")
    parser.add_argument("--seed", type=int, default=0)
    benchmark(parser.parse_args().seed)
