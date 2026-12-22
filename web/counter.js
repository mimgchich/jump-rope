/** Running-step counter. Time is in seconds, image coordinates are fractions. */

export const ALGORITHM = "running-v2";
const MAX_GAP = 0.105;
const HALF_WINDOW = 0.42;
const MIN_SPACING = 0.15;

export const BOTH_ALGORITHM = "both-land-v1";
const SLOW_RATIO = 1.75;
const SLOW_EXTRA = 0.12;
const TOGETHER = 0.5;
const SAME_STEP = 0.08;
const BOTH_FAIL = "雙腳在 0.5 秒內一起落地，且落地後到下一次落地明顯變慢";
const CLOSE_FAIL = "兩次落地相距不到 0.15 秒，等同雙腳同時落地";

export function footPoint(sample, side) {
  if (!sample) return null;
  if (side === "left") return sample.left_foot || sample.left_toe || sample.left_ankle || null;
  return sample.right_foot || sample.toe || sample.right_ankle || null;
}

function trackPoint(sample, side, track) {
  if (!sample) return null;
  if (side === "left") return track === "ankle" ? sample.left_ankle : sample.left_toe;
  return track === "ankle" ? sample.right_ankle : sample.toe;
}

export function judgedPoint(sample, side, track) {
  return trackPoint(sample, side, track) || footPoint(sample, side);
}

function trackRange(samples, indexes, side, track) {
  let low = Infinity;
  let high = -Infinity;
  let count = 0;
  for (const index of indexes) {
    const point = trackPoint(samples[index], side, track);
    if (!point) continue;
    count += 1;
    low = Math.min(low, point[1]);
    high = Math.max(high, point[1]);
  }
  return count >= 2 ? high - low : -1;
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
    if (trackPoint(sample, side, "toe") || trackPoint(sample, side, "ankle")) known.push(index);
  });
  const segments = [];
  for (const ids of gapSegments(samples, known)) {
    const toeRange = trackRange(samples, ids, side, "toe");
    const ankleRange = trackRange(samples, ids, side, "ankle");
    const track = ankleRange > toeRange ? "ankle" : "toe";
    const present = ids.filter((index) => trackPoint(samples[index], side, track));
    for (const part of gapSegments(samples, present)) segments.push({ ids: part, track });
  }
  return segments;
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
  if (samples.some((sample) => (
    (sample.weak_toe && !sample.right_ankle && !sample.right_foot)
    || (sample.left_weak && !sample.left_ankle && !sample.left_foot)
  ))) {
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

function kneeConfirms(samples, apexTime, threshold) {
  const visible = samples.filter((sample) => sample.knee_y != null);
  if (visible.length < 3) return false;
  const y = visible.map((sample) => sample.knee_y);
  let top = 0;
  for (let i = 1; i < y.length; i++) if (y[i] < y[top]) top = i;
  if (Math.abs(visible[top].t - apexTime) > 0.08) return false;
  return Math.min(Math.max(...y.slice(0, top + 1)), Math.max(...y.slice(top))) - y[top] >= threshold * 0.5;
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
    const segmentY = smooth(ids.map((index) => trackPoint(samples[index], "right", segment.track)[1]));
    for (const [a, p, b, ground, lift] of arcs(segmentTimes, segmentY, shoe)) {
      const takeoff = ids[a];
      const end = ids[b];
      if (times[takeoff] < start || times[end] >= stop) continue;
      const begin = Math.max(previous, searchsorted(times, times[takeoff] - 0.6));
      const window = samples.slice(begin, end + 1);
      let reason = lift < shoe ? "起伏高度偏小" : "";
      const arc = samples.slice(ids[a - 1], end + 1);
      const weak = segment.track === "toe" && arc.some((sample) => sample.weak_toe);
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
        track: segment.track,
      });
      previous = end;
    }
  }
  return groups;
}

function footLandings(samples, side, shoe, start, stop) {
  const times = samples.map((sample) => sample.t);
  const landings = [];
  for (const segment of clearerSegments(samples, side)) {
    const ids = segment.ids;
    const segmentTimes = ids.map((index) => times[index]);
    const segmentY = smooth(ids.map((index) => trackPoint(samples[index], side, segment.track)[1]));
    for (const [a, , b, ground, lift] of arcs(segmentTimes, segmentY, shoe)) {
      const takeoff = ids[a];
      const end = ids[b];
      if (times[end] < start || times[end] >= stop || lift < shoe) continue;
      landings.push({ takeoff, end, ground, lift, track: segment.track });
    }
  }
  return landings;
}

export function countLandings(samples, shoe, start, stop) {
  if (!samples.length) return [];
  const times = samples.map((sample) => sample.t);
  if (times.some((time) => !Number.isFinite(time)) || times.some((time, i) => i && time <= times[i - 1])
      || !(shoe > 0) || !(stop > start)) {
    throw new Error("時間或最小起伏設定無效");
  }
  const found = [
    ...footLandings(samples, "left", shoe, start, stop).map((item) => ({ ...item, foot: "left" })),
    ...footLandings(samples, "right", shoe, start, stop).map((item) => ({ ...item, foot: "right" })),
  ].sort((a, b) => times[a.end] - times[b.end] || a.foot.localeCompare(b.foot));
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
  }));
  const partners = groups.map(() => []);
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const gap = times[groups[j].end] - times[groups[i].end];
      if (gap > TOGETHER) break;
      if (groups[i].foot !== groups[j].foot) {
        partners[i].push(j);
        partners[j].push(i);
      }
    }
  }
  const steps = groups.map((_, index) => {
    const time = times[groups[index].end];
    for (let next = index + 1; next < groups.length; next++) {
      const gap = times[groups[next].end] - time;
      if (gap > SAME_STEP) return gap;
    }
    return null;
  });
  const rhythm = steps.filter((gap) => gap != null);
  const typical = rhythm.length >= 3 ? median(rhythm) : null;
  groups.forEach((group, index) => {
    const gap = steps[index];
    const slow = typical != null && gap > typical * SLOW_RATIO && gap >= typical + SLOW_EXTRA;
    if (!partners[index].length || !slow) return;
    group.reason = BOTH_FAIL;
    for (const other of partners[index]) groups[other].reason = BOTH_FAIL;
  });
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const gap = times[groups[j].end] - times[groups[i].end];
      if (gap + 1e-9 >= MIN_SPACING) break;
      groups[i].reason = CLOSE_FAIL;
      groups[j].reason = CLOSE_FAIL;
    }
  }
  return groups;
}
