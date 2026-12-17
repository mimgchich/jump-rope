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

export const LANDING_FLASH = 0.4;

const FOOT_LABELS = { left: "左腳", right: "右腳" };
const FOOT_COLORS = { left: "#ff8ad4", right: "#6effbd" };

export function fixedFootPlaces(width) {
  const scale = width / 360;
  return {
    y: 28 * scale,
    leftEdge: 16 * scale,
    rightEdge: width - 16 * scale,
    gap: 8 * scale,
    scale,
  };
}

export function footReadout(edge, align, countWidth, gap) {
  const hasCount = countWidth > 0;
  if (align === "left") {
    return {
      numberX: hasCount ? edge : null,
      labelX: edge + (hasCount ? countWidth + gap : 0),
      numberAlign: "left",
      labelAlign: "left",
    };
  }
  return {
    numberX: hasCount ? edge : null,
    labelX: edge - (hasCount ? countWidth + gap : 0),
    numberAlign: "right",
    labelAlign: "right",
  };
}

export function footVerdicts(run, reviews, time) {
  const verdicts = { left: null, right: null };
  if (!run?.groups?.length || !Number.isFinite(time)) return verdicts;
  for (let index = 0; index < run.groups.length; index += 1) {
    const group = run.groups[index];
    const at = run.samples?.[group.end]?.t;
    if (!Number.isFinite(at) || time < at || time >= at + LANDING_FLASH) continue;
    const foot = group.foot === "left" ? "left" : "right";
    const point = footPoint(run.samples[group.end], foot);
    if (!point) continue;
    verdicts[foot] = { ok: reviews?.[index] ?? !group.reason, point };
  }
  return verdicts;
}

function drawBurst(ctx, x, y, scale, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3 * scale;
  ctx.lineCap = "round";
  for (let i = 0; i < 12; i += 1) {
    const angle = (Math.PI * 2 * i) / 12 - Math.PI / 2;
    const inner = 5 * scale;
    const outer = (i % 2 === 0 ? 24 : 15) * scale;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 6 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#102b37";
  ctx.lineWidth = 2 * scale;
  ctx.stroke();
  ctx.restore();
}

function drawCross(ctx, x, y, scale) {
  const arm = 13 * scale;
  ctx.strokeStyle = "#ff4b4b";
  ctx.lineWidth = 4 * scale;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - arm, y - arm);
  ctx.lineTo(x + arm, y + arm);
  ctx.moveTo(x + arm, y - arm);
  ctx.lineTo(x - arm, y + arm);
  ctx.stroke();
}

export function paintFootMarks(ctx, width, height, points, counts, verdicts = {}) {
  const places = fixedFootPlaces(width);
  const { scale } = places;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const key of ["left", "right"]) {
    const label = FOOT_LABELS[key];
    const color = FOOT_COLORS[key];
    const tally = counts?.[key];
    const text = typeof tally === "number" ? String(tally) : "";
    ctx.font = `700 ${Math.round(28 * scale)}px sans-serif`;
    const countWidth = text ? ctx.measureText(text).width : 0;
    const edge = key === "left" ? places.leftEdge : places.rightEdge;
    const placed = footReadout(edge, key === "left" ? "left" : "right", countWidth, places.gap);
    ctx.lineWidth = 4 * scale;
    ctx.strokeStyle = "#102b37";
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(16 * scale)}px sans-serif`;
    ctx.textAlign = placed.labelAlign;
    ctx.strokeText(label, placed.labelX, places.y);
    ctx.fillText(label, placed.labelX, places.y);
    if (text && placed.numberX != null) {
      ctx.font = `700 ${Math.round(28 * scale)}px sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = placed.numberAlign;
      ctx.strokeText(text, placed.numberX, places.y);
      ctx.fillText(text, placed.numberX, places.y);
    }
    const verdict = verdicts[key];
    if (verdict?.point) {
      const x = verdict.point[0] * width;
      const y = verdict.point[1] * height;
      if (verdict.ok) drawBurst(ctx, x, y, scale, color);
      else drawCross(ctx, x, y, scale);
      continue;
    }
    const point = points?.[key];
    if (!point) continue;
    ctx.fillStyle = color;
    ctx.strokeStyle = "#102b37";
    ctx.lineWidth = 3 * scale;
    ctx.beginPath();
    ctx.arc(point[0] * width, point[1] * height, 7 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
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
