/** Running-step counter. Time is in seconds, image coordinates are fractions. */

export const ALGORITHM = "running-v2";
const MAX_GAP = 0.105;
const HALF_WINDOW = 0.42;
const MIN_SPACING = 0.15;

export const BOTH_ALGORITHM = "both-land-v9";
const HAND_UP = 0.02;
const LAND_LIFT = 0.06;
const OTHER_LIFT = 0.06;
const HAND_WINDOW = 0.42;
const LEAVE_GROUND = 0.06;
const LOWER_SOON = 0.03;
const LOWER_WINDOW = 0.40;
const TOGETHER_FAIL = "雙腳同時落地";
const BOTH_JUMP = "雙腳跳";

export function footPoint(sample, side) {
  if (!sample) return null;
  if (side === "left") return sample.left_toe || sample.left_heel || null;
  return sample.toe || sample.right_heel || null;
}

function trackPoint(sample, side) {
  return footPoint(sample, side);
}

function footTrack(sample, side) {
  if (!sample) return null;
  if (side === "left") {
    if (sample.left_toe) return { point: sample.left_toe, track: "toe" };
    if (sample.left_heel) return { point: sample.left_heel, track: "heel" };
    return null;
  }
  if (sample.toe) return { point: sample.toe, track: "toe" };
  if (sample.right_heel) return { point: sample.right_heel, track: "heel" };
  return null;
}

function trackSegments(samples, side) {
  const parts = [];
  for (const track of ["toe", "heel"]) {
    const indexes = [];
    samples.forEach((sample, index) => {
      const found = footTrack(sample, side);
      if (found?.track === track) indexes.push(index);
    });
    for (const ids of gapSegments(samples, indexes)) parts.push({ ids, track });
  }
  return parts;
}

export function judgedPoint(sample, side) {
  return footPoint(sample, side);
}

function gapSegments(samples, indexes) {
  const breaks = [];
  for (let i = 1; i < indexes.length; i++) {
    if (samples[indexes[i]].t - samples[indexes[i - 1]].t > MAX_GAP) breaks.push(i);
  }
  const parts = [];
  let offset = 0;
  for (const cut of [...breaks, indexes.length]) {
    const ids = indexes.slice(offset, cut);
    offset = cut;
    if (ids.length >= 4) parts.push(ids);
  }
  return parts;
}

function clearerSegments(samples, side) {
  const known = [];
  samples.forEach((sample, index) => {
    if (trackPoint(sample, side)) known.push(index);
  });
  return gapSegments(samples, known).map((ids) => ({ ids, track: "toe" }));
}

export function calibration(samples) {
  if (samples.length < 5 || samples.some((sample) => !sample.toe || sample.weak_toe)) {
    return null;
  }
  const y = samples.map((sample) => sample.toe[1]);
  if (Math.max(...y) - Math.min(...y) > 0.018) return null;
  return median(y);
}

export function calibrationBoth(samples) {
  if (samples.length < 5 || samples.some((sample) => !footPoint(sample, "left") || !footPoint(sample, "right"))) {
    return null;
  }
  const right = samples.map((sample) => footPoint(sample, "right")[1]);
  const left = samples.map((sample) => footPoint(sample, "left")[1]);
  if (Math.max(...right) - Math.min(...right) > 0.018) return null;
  if (Math.max(...left) - Math.min(...left) > 0.018) return null;
  return { left: median(left), right: median(right) };
}

export function smooth(values) {
  const padded = [values[0], ...values, values[values.length - 1]];
  return values.map((_, i) => 0.2 * padded[i] + 0.6 * padded[i + 1] + 0.2 * padded[i + 2]);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p / 100;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  const weight = index - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

function searchsorted(times, value, side = "left") {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const before = side === "left" ? times[mid] < value : times[mid] <= value;
    if (before) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function argmax(values, start, end) {
  let best = start;
  for (let i = start + 1; i < end; i++) {
    if (values[i] > values[best]) best = i;
  }
  return best;
}

function* arcs(times, y, threshold) {
  const candidates = [];
  for (let p = 1; p < y.length - 1; p++) {
    if (!(y[p] < y[p - 1] && y[p] <= y[p + 1])) continue;
    const lo = searchsorted(times, times[p] - HALF_WINDOW);
    const hi = searchsorted(times, times[p] + HALF_WINDOW, "right");
    const lift = Math.min(Math.max(...y.slice(lo, p + 1)), Math.max(...y.slice(p, hi))) - y[p];
    if (lift < 0.65 * threshold) continue;
    if (Math.min(y[p - 1], y[p + 1]) - y[p] > 0.6 * lift) continue;
    if (candidates.length && times[p] - times[candidates[candidates.length - 1]] < MIN_SPACING) {
      if (y[p] < y[candidates[candidates.length - 1]]) candidates[candidates.length - 1] = p;
    } else {
      candidates.push(p);
    }
  }

  for (let j = 0; j < candidates.length; j++) {
    const p = candidates[j];
    const lo = Math.max(searchsorted(times, times[p] - HALF_WINDOW), j ? candidates[j - 1] : 0);
    const hi = Math.min(
      searchsorted(times, times[p] + HALF_WINDOW, "right"),
      j + 1 < candidates.length ? candidates[j + 1] : times.length,
    );
    const left = argmax(y, lo, p + 1);
    const right = argmax(y, p, hi);
    let lift = Math.min(y[left], y[right]) - y[p];
    if (lift < 0.65 * threshold) continue;
    const floor = [];
    for (let i = left; i <= right; i++) {
      const span = times[right] - times[left] || 1;
      const weight = (times[i] - times[left]) / span;
      floor.push(y[left] + weight * (y[right] - y[left]));
    }
    lift = floor[p - left] - y[p];
    const contact = floor.map((level, i) => level - y[left + i] <= 0.14 * lift);
    let takeoff = -1;
    for (let i = 0; i < p - left; i++) {
      if (contact[i]) takeoff = left + i + 1;
    }
    let landing = -1;
    for (let i = p - left; i < contact.length; i++) {
      if (contact[i]) {
        landing = left + i;
        break;
      }
    }
    if (takeoff < 0 || landing < 0) continue;
    if (times[landing] - times[takeoff - 1] >= 0.08) {
      yield [takeoff, p, landing, floor[landing - left], lift];
    }
  }
}

export function wristCycles(window, hand) {
  const points = window.map((sample) => sample[hand]);
  if (points.some((point) => point == null) || points.length < 7) return null;
  const y = smooth(points.map((point) => point[1]));
  const lo = percentile(y, 5);
  const hi = percentile(y, 95);
  if (hi - lo < 0.008) return 0;
  const z = y.map((value) => Math.min(1, Math.max(0, (value - lo) / (hi - lo))));
  const turns = [];
  for (const value of z) {
    const side = value >= 0.72 ? 1 : value <= 0.28 ? 0 : null;
    if (side != null && (!turns.length || turns[turns.length - 1] !== side)) turns.push(side);
  }
  if (turns.length < 2) return 0;
  const strokes = turns.length - 1 + Math.abs(z[0] - turns[0]) + Math.abs(z[z.length - 1] - turns[turns.length - 1]);
  return Math.trunc((strokes + 0.55) / 2);
}

function kneeConfirms(samples, apexTime, threshold) {
  const visible = samples.filter((sample) => sample.knee_y != null);
  if (visible.length < 3) return false;
  const y = visible.map((sample) => sample.knee_y);
  let top = 0;
  for (let i = 1; i < y.length; i++) if (y[i] < y[top]) top = i;
  if (Math.abs(visible[top].t - apexTime) > 0.08) return false;
  return Math.min(Math.max(...y.slice(0, top + 1)), Math.max(...y.slice(top))) - y[top] >= threshold * 0.5;
}

export function count(samples, baseline, shoe, start, stop) {
  if (!samples.length) return [];
  const times = samples.map((sample) => sample.t);
  if (times.some((time) => !Number.isFinite(time)) || times.some((time, i) => i && time <= times[i - 1])
      || !(shoe > 0) || !(stop > start)) {
    throw new Error("時間或最小起伏設定無效");
  }
  const groups = [];
  for (const segment of clearerSegments(samples, "right")) {
    const ids = segment.ids;
    let previous = Math.max(ids[0], searchsorted(times, start));
    const segmentTimes = ids.map((index) => times[index]);
    const segmentY = smooth(ids.map((index) => trackPoint(samples[index], "right")[1]));
    for (const [a, p, b, ground, lift] of arcs(segmentTimes, segmentY, shoe)) {
      const takeoff = ids[a];
      const end = ids[b];
      if (times[takeoff] < start || times[end] >= stop) continue;
      const begin = Math.max(previous, searchsorted(times, times[takeoff] - 0.6));
      const window = samples.slice(begin, end + 1);
      let reason = lift < shoe ? "起伏高度偏小" : "";
      const arc = samples.slice(ids[a - 1], end + 1);
      const weak = arc.some((sample) => sample.weak_toe);
      const assisted = weak && kneeConfirms(arc, times[ids[p]], shoe);
      if (weak && !assisted) reason = "腳尖不清，右膝未能確認";
      groups.push({
        begin,
        takeoff,
        end,
        left_cycles: wristCycles(window, "left"),
        right_cycles: wristCycles(window, "right"),
        reason,
        ground,
        assisted,
        track: samples[end]?.toe ? "toe" : "heel",
      });
      previous = end;
    }
  }
  return groups;
}

function stillDescending(y, from, landedY, shoe) {
  const takeoff = Math.max(shoe, LEAVE_GROUND);
  let apex = landedY;
  for (let k = from; k < y.length; k++) {
    if (y[k] < apex) apex = y[k];
    if (landedY - apex >= takeoff) return false;
    if (y[k] > landedY + shoe) return true;
  }
  return false;
}

function lowerSoon(times, y, from, landedY, holdStart) {
  for (let k = from; k < y.length; k++) {
    if (times[k] > holdStart + LOWER_WINDOW) break;
    if (y[k] >= landedY + LOWER_SOON) return true;
  }
  return false;
}

function toeHolds(samples, side, shoe, start, stop) {
  const times = samples.map((sample) => sample.t);
  const holds = [];
  for (const segment of trackSegments(samples, side)) {
    const ids = segment.ids;
    const y = ids.map((index) => footTrack(samples[index], side).point[1]);
    let ground = y[0];
    let lifted = false;
    let takeoff = 0;
    let bottom = -1;
    let base = y[0];
    let apex = y[0];
    const remember = (landed, began, holdStart, holdEnd, groundY) => {
      if (base - apex < shoe) return;
      if (!(holdEnd > holdStart) || holdStart < start || holdStart >= stop) return;
      holds.push({
        takeoff: began,
        end: landed,
        holdStart,
        holdEnd,
        airStart: times[began],
        ground: groundY,
        track: segment.track,
      });
    };
    for (let i = 1; i < y.length; i++) {
      if (!lifted) {
        if (y[i] > ground) ground = y[i];
        if (y[i] < ground) {
          lifted = true;
          takeoff = i;
          bottom = -1;
          base = ground;
          apex = y[i];
        }
        continue;
      }
      if (y[i] < apex) apex = y[i];
      if (bottom < 0) {
        if (y[i] >= y[i - 1]) bottom = i;
        continue;
      }
      if (y[i] > y[bottom]) {
        bottom = i;
        continue;
      }
      if (y[bottom] - y[i] < shoe) continue;
      const holdStart = times[ids[bottom]];
      const holdEnd = times[ids[i]];
      const landedY = y[bottom];
      if (stillDescending(y, i, landedY, shoe) || lowerSoon(times, y, i, landedY, holdStart)) {
        bottom = -1;
        continue;
      }
      remember(ids[bottom], ids[takeoff], holdStart, holdEnd, landedY);
      bottom = -1;
      lifted = false;
      ground = landedY;
    }
    if (lifted && bottom >= 0) {
      const last = y.length - 1;
      if (last > bottom && !stillDescending(y, last, y[bottom], shoe)
          && !lowerSoon(times, y, last, y[bottom], times[ids[bottom]])) {
        const holdStart = times[ids[bottom]];
        const holdEnd = times[ids[last]] + 0.001;
        remember(ids[bottom], ids[takeoff], holdStart, holdEnd, y[bottom]);
      }
    }
  }
  holds.sort((a, b) => a.holdStart - b.holdStart);
  const kept = [];
  for (const hold of holds) {
    if (kept.length && hold.holdStart - kept[kept.length - 1].holdStart < MIN_SPACING) continue;
    kept.push(hold);
  }
  return kept;
}

function overlaps(a, b) {
  return a.holdStart < b.holdEnd && b.holdStart < a.holdEnd;
}

function airborneTogether(a, b) {
  return a.airStart < b.holdStart && b.airStart < a.holdStart;
}

export function countLandings(samples, shoe, start, stop) {
  if (!samples.length) return [];
  const times = samples.map((sample) => sample.t);
  if (times.some((time) => !Number.isFinite(time)) || times.some((time, i) => i && time <= times[i - 1])
      || !(shoe > 0) || !(stop > start)) {
    throw new Error("時間或最小起伏設定無效");
  }
  const found = [
    ...toeHolds(samples, "left", shoe, start, stop).map((item) => ({ ...item, foot: "left" })),
    ...toeHolds(samples, "right", shoe, start, stop).map((item) => ({ ...item, foot: "right" })),
  ].sort((a, b) => a.holdStart - b.holdStart || a.foot.localeCompare(b.foot));
  const groups = found.map((item, index) => ({
    begin: index ? found[index - 1].end : item.takeoff,
    takeoff: item.takeoff,
    end: item.end,
    foot: item.foot,
    left_cycles: null,
    right_cycles: null,
    reason: "",
    ground: item.ground,
    assisted: false,
    track: item.track,
    holdStart: item.holdStart,
    holdEnd: item.holdEnd,
    airStart: item.airStart,
    adjust: null,
    adjustAt: null,
  }));
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      if (groups[i].foot === groups[j].foot) continue;
      if (!overlaps(groups[i], groups[j]) || !airborneTogether(groups[i], groups[j])) continue;
      groups[i].reason = BOTH_JUMP;
      groups[j].reason = BOTH_JUMP;
      groups[i].adjust = null;
      groups[j].adjust = null;
    }
  }
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      if (groups[i].foot === groups[j].foot || !overlaps(groups[i], groups[j])) continue;
      if (groups[i].reason === BOTH_JUMP || groups[j].reason === BOTH_JUMP) continue;
      const earlier = groups[i].holdStart <= groups[j].holdStart ? groups[i] : groups[j];
      const later = earlier === groups[i] ? groups[j] : groups[i];
      if (earlier.holdStart === later.holdStart) {
        earlier.reason = TOGETHER_FAIL;
        later.reason = TOGETHER_FAIL;
        earlier.adjust = null;
        later.adjust = null;
        continue;
      }
      later.reason = TOGETHER_FAIL;
      later.adjust = null;
      later.adjustAt = null;
      if (earlier.reason) continue;
      earlier.adjust = -1;
      if (earlier.adjustAt == null || later.holdStart < earlier.adjustAt) {
        earlier.adjustAt = later.holdStart;
      }
    }
  }
  if (!samples.some((sample) => sample.left || sample.right)) return groups;
  return groups.filter((group) => group.reason || group.adjust === -1 || jumpConfirmed(samples, group));
}

function seriesY(samples, read, t0, t1) {
  const values = [];
  for (const sample of samples) {
    if (sample.t < t0 || sample.t > t1 + 0.02) continue;
    const y = read(sample);
    if (y != null) values.push(y);
  }
  return values;
}

function rose(values, need) {
  if (values.length < 6) return null;
  return Math.max(...values) - Math.min(...values) >= need;
}

function swung(values, need) {
  if (values.length < 3) return null;
  let roseOnce = false;
  let fellOnce = false;
  let lo = values[0];
  let hi = values[0];
  for (const y of values) {
    hi = Math.max(hi, y);
    lo = Math.min(lo, y);
    if (hi - y >= need) roseOnce = true;
    if (y - lo >= need) fellOnce = true;
  }
  return roseOnce && fellOnce;
}

function liftOf(values) {
  if (values.length < 3) return 0;
  return Math.max(...values) - Math.min(...values);
}

function jumpConfirmed(samples, group) {
  const t1 = group.holdStart;
  const t0 = t1 - HAND_WINDOW;
  const leftY = seriesY(samples, (sample) => sample.left?.[1], t0, t1);
  const rightY = seriesY(samples, (sample) => sample.right?.[1], t0, t1);
  const leftUp = rose(leftY, HAND_UP);
  const rightUp = rose(rightY, HAND_UP);
  if (leftUp === false || rightUp === false) return false;
  const leftSwing = swung(leftY, HAND_UP);
  const rightSwing = swung(rightY, HAND_UP);
  if (leftSwing === false && rightSwing === false) return false;
  const landLift = liftOf(seriesY(samples, (sample) => footPoint(sample, group.foot)?.[1], t0, t1));
  if (landLift < LAND_LIFT) return false;
  const other = group.foot === "left" ? "right" : "left";
  const otherY = seriesY(samples, (sample) => footPoint(sample, other)?.[1], t0, t1);
  if (otherY.length >= 3 && liftOf(otherY) < OTHER_LIFT) return false;
  return true;
}
