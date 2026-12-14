"""Running-step counter. Time is in seconds, image coordinates are fractions."""
from dataclasses import dataclass
import numpy as np


Point = tuple[float, float] | None
ALGORITHM = "running-v2"
MAX_GAP = .105       # seconds without an observed toe
HALF_WINDOW = .42    # search separately for ground on each side of a lift
MIN_SPACING = .18    # two crests closer than this are one right-foot action


@dataclass(frozen=True)
class Sample:
    frame: int
    t: float
    toe: Point
    left: Point
    right: Point
    knee_y: float | None = None
    weak_toe: bool = False


@dataclass(frozen=True)
class Group:
    begin: int      # index in the samples, previous landing or start
    takeoff: int
    end: int
    left_cycles: int | None
    right_cycles: int | None
    reason: str     # empty iff accepted by the algorithm
    ground: float | None = None  # local landing height, absent on v1 records
    assisted: bool = False


def calibration(samples):
    """Standing reference for the preview; tracking a wrist is optional."""
    if len(samples) < 5 or any(not s.toe or s.weak_toe for s in samples):
        return None
    y = [s.toe[1] for s in samples]
    if max(y) - min(y) > .018:
        return None
    return float(np.median(y))


def smooth(values):
    return np.convolve(np.pad(values, 1, mode="edge"), [.2, .6, .2], mode="valid")


def _arcs(t, y, threshold):
    """Find a crest with a real rise AND return, in one visible segment.

    Image y increases downwards. A high toe is a local minimum. Bound the
    search by time, not a fixed number of frames or a global ground line.
    """
    minima = np.flatnonzero((y[1:-1] < y[:-2]) & (y[1:-1] <= y[2:])) + 1
    candidates = []
    for p in minima:
        lo = np.searchsorted(t, t[p] - HALF_WINDOW)
        hi = np.searchsorted(t, t[p] + HALF_WINDOW, side="right")
        lift = min(y[lo:p+1].max(), y[p:hi].max()) - y[p]
        if lift < .65 * threshold:
            continue
        # Reject a single-frame tracking glitch, even if it is very tall.
        if min(y[p-1], y[p+1]) - y[p] > .6 * lift:
            continue
        if candidates and t[p] - t[candidates[-1]] < MIN_SPACING:
            if y[p] < y[candidates[-1]]:
                candidates[-1] = p
        else:
            candidates.append(p)

    for j, p in enumerate(candidates):
        # Adjacent steps must share a valley, never borrow a landing from
        # beyond the neighbouring peak. Each side has its own ground level.
        lo = max(np.searchsorted(t, t[p] - HALF_WINDOW), candidates[j-1] if j else 0)
        hi = min(np.searchsorted(t, t[p] + HALF_WINDOW, side="right"),
                 candidates[j+1] if j+1 < len(candidates) else len(t))
        left = lo + np.argmax(y[lo:p+1])
        right = p + np.argmax(y[p:hi])
        lift = min(y[left], y[right]) - y[p]
        if lift < .65 * threshold:
            continue
        # Subtract the local ground slope. Otherwise a moving camera can
        # shift the apparent landing well into the next standing phase.
        floor = np.interp(t[left:right+1], [t[left], t[right]], [y[left], y[right]])
        lift = floor[p-left] - y[p]
        contact = floor - y[left:right+1] <= .14 * lift
        takeoff = left + np.flatnonzero(contact[:p-left])[-1] + 1
        landing = p + np.flatnonzero(contact[p-left:])[0]
        if t[landing] - t[takeoff-1] >= .08:
            yield int(takeoff), int(p), int(landing), float(floor[landing-left]), lift


def _knee_confirms(samples, apex_time, threshold):
    """Only corroborate an existing weak toe arc; never invent a step."""
    visible = [s for s in samples if s.knee_y is not None]
    if len(visible) < 3:
        return False
    y = np.array([s.knee_y for s in visible])
    top = int(np.argmin(y))
    if abs(visible[top].t - apex_time) > .08:
        return False
    return bool(min(max(y[:top+1]), max(y[top:])) - y[top] >= threshold * .5)


def wrist_cycles(window, hand):
    """Approximate turns by vertical oscillations; never infer rope clearance."""
    points = [getattr(s, hand) for s in window]
    if any(p is None for p in points) or len(points) < 7:
        return None
    y = smooth([p[1] for p in points])
    lo, hi = np.percentile(y, [5, 95])
    if hi - lo < .008:
        return 0
    # Count alternating visits to opposite sides of the centre. A cycle
    # can begin mid-stroke, so include the partial strokes at both ends.
    z = np.clip((y - lo) / (hi - lo), 0, 1)
    turns = []
    for v in z:
        side = 1 if v >= .72 else 0 if v <= .28 else None
        if side is not None and (not turns or turns[-1] != side):
            turns.append(side)
    if len(turns) < 2:
        return 0
    strokes = len(turns) - 1 + abs(z[0] - turns[0]) + abs(z[-1] - turns[-1])
    return int((strokes + .55) / 2)


def count(samples, baseline, shoe, start, stop):
    """Return complete right-foot cycles in [start, stop), with weak lifts for review.

    baseline is the original preview reference, not a condition for landing.
    shoe is the minimum local excursion in fractions of the image height.
    """
    if not samples:
        return []
    times = np.array([s.t for s in samples])
    if (not np.isfinite(times).all() or np.any(np.diff(times) <= 0)
            or not shoe > 0 or not stop > start):
        raise ValueError("時間或最小起伏設定無效")
    y = np.array([s.toe[1] if s.toe else np.nan for s in samples])
    known = np.flatnonzero(np.isfinite(y))
    breaks = np.flatnonzero(np.diff(times[known]) > MAX_GAP) + 1
    groups = []
    for ids in np.split(known, breaks):
        if len(ids) < 4:
            continue
        previous = max(int(ids[0]), int(np.searchsorted(times, start)))
        for a, p, b, ground, lift in _arcs(times[ids], smooth(y[ids]), shoe):
            takeoff, end = int(ids[a]), int(ids[b])
            if times[takeoff] < start or times[end] >= stop:
                continue
            begin = max(previous, int(np.searchsorted(times, times[takeoff] - .6)))
            window = samples[begin:end+1]
            reason = "起伏高度偏小" if lift < shoe else ""
            arc = samples[ids[a-1]:end+1]
            weak = any(s.weak_toe for s in arc)
            assisted = weak and _knee_confirms(arc, times[ids[p]], shoe)
            if weak and not assisted:
                reason = "腳尖不清，右膝未能確認"
            groups.append(Group(begin, takeoff, end, wrist_cycles(window, "left"),
                                wrist_cycles(window, "right"), reason, ground, assisted))
            previous = end
    return groups
