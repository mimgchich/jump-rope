import { footPoint } from "./counter.js";

const HOLD_GAP = 0.2;

function pointsOf(sample) {
  return {
    left: footPoint(sample, "left"),
    right: footPoint(sample, "right"),
  };
}

function mixPoint(from, to, mix) {
  if (from && to) return [from[0] + (to[0] - from[0]) * mix, from[1] + (to[1] - from[1]) * mix];
  return from || to;
}

export function footTextSign(key, points) {
  const self = points?.[key];
  const other = points?.[key === "left" ? "right" : "left"];
  if (self && other && Math.abs(other[0] - self[0]) >= 0.04) {
    return other[0] > self[0] ? -1 : 1;
  }
  return key === "right" ? -1 : 1;
}

export function footTextLayout({ x, sign, labelWidth, countWidth, gap, space }) {
  const labelX = x + sign * gap;
  const numberX = countWidth > 0 ? labelX + sign * (labelWidth + space) : null;
  return { labelX, numberX, align: sign > 0 ? "left" : "right" };
}

export function poseAt(samples, time) {
  if (!samples?.length || !Number.isFinite(time)) return null;
  if (time <= samples[0].t) return pointsOf(samples[0]);
  const last = samples.length - 1;
  if (time >= samples[last].t) return pointsOf(samples[last]);
  let lo = 1;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t < time) lo = mid + 1;
    else hi = mid;
  }
  const next = samples[lo];
  const prev = samples[lo - 1];
  const span = next.t - prev.t;
  if (!(span > 0) || span > HOLD_GAP) {
    return pointsOf(time - prev.t <= next.t - time ? prev : next);
  }
  const mix = (time - prev.t) / span;
  const from = pointsOf(prev);
  const to = pointsOf(next);
  return {
    left: mixPoint(from.left, to.left, mix),
    right: mixPoint(from.right, to.right, mix),
  };
}

export function successCounts(run, reviews, time) {
  const counts = { left: run?.method === "both" ? 0 : null, right: 0 };
  if (!run?.groups?.length || !Number.isFinite(time)) return counts;
  for (let index = 0; index < run.groups.length; index += 1) {
    const group = run.groups[index];
    const at = run.samples?.[group.end]?.t;
    if (!Number.isFinite(at) || at > time) continue;
    const ok = reviews?.[index] ?? !group.reason;
    if (!ok) continue;
    if (group.foot === "left") {
      if (counts.left != null) counts.left += 1;
    } else counts.right += 1;
  }
  return counts;
}
