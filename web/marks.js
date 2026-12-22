import { footPoint } from "./counter.js?v=land-4";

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

export function footScreenSide(key) {
  return key === "left" ? "right" : "left";
}

export function fixedFootPlaces(width, height) {
  const scale = width / 360;
  const margin = 28 * scale;
  return {
    y: margin,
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
    const foot = group.foot === "left" ? "left" : "right";
    const reviewed = reviews?.[index];
    if (run.method === "both" && Number.isFinite(group.holdStart) && Number.isFinite(group.holdEnd)) {
      if (time < group.holdStart || time >= group.holdEnd) continue;
      const point = footPoint(run.samples[group.end], foot);
      const live = poseAt(run.samples, time)?.[foot] || point;
      if (!live) continue;
      if (reviewed === false || (reviewed == null && group.reason)) {
        verdicts[foot] = { ok: false, point: live, mark: "x" };
      } else if (reviewed == null && group.adjust === -1 && time >= group.adjustAt) {
        verdicts[foot] = { ok: false, point: live, mark: "-1" };
      } else {
        verdicts[foot] = { ok: true, point: live, mark: "count" };
      }
      continue;
    }
    const at = run.samples?.[group.end]?.t;
    if (!Number.isFinite(at) || time < at || time >= at + LANDING_FLASH) continue;
    const point = footPoint(run.samples[group.end], foot);
    if (!point) continue;
    verdicts[foot] = { ok: reviewed ?? !group.reason, point };
  }
  return verdicts;
}

function strokeMark(ctx, draw, color, scale) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#102b37";
  ctx.lineWidth = 8 * scale;
  draw();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4 * scale;
  draw();
  ctx.stroke();
}

export function besideFoot(point, other, width, height, gap) {
  const x = point[0] * width;
  const y = point[1] * height;
  let dir = point[0] < 0.5 ? -1 : 1;
  if (other) dir = point[0] <= other[0] ? -1 : 1;
  let nx = x + dir * gap;
  if (nx < gap * 0.6) nx = x + gap;
  if (nx > width - gap * 0.6) nx = x - gap;
  nx = Math.min(width - gap * 0.5, Math.max(gap * 0.5, nx));
  const ny = Math.min(height - gap * 0.4, Math.max(gap * 0.4, y - gap * 0.25));
  return [nx, ny];
}

function drawCount(ctx, x, y, scale, color, text) {
  ctx.font = `700 ${Math.round(28 * scale)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 5 * scale;
  ctx.strokeStyle = "#102b37";
  ctx.fillStyle = color;
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

function drawMinus(ctx, x, y, scale) {
  ctx.font = `700 ${Math.round(18 * scale)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 4 * scale;
  ctx.strokeStyle = "#102b37";
  ctx.fillStyle = "#ff4b4b";
  ctx.strokeText("-1", x, y - 16 * scale);
  ctx.fillText("-1", x, y - 16 * scale);
}

function drawCross(ctx, x, y, scale) {
  const arm = 12 * scale;
  strokeMark(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(x - arm, y - arm);
    ctx.lineTo(x + arm, y + arm);
    ctx.moveTo(x + arm, y - arm);
    ctx.lineTo(x - arm, y + arm);
  }, "#ff4b4b", scale);
}

export function paintFootMarks(ctx, width, height, points, counts, verdicts = {}) {
  const places = fixedFootPlaces(width, height);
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
    const side = footScreenSide(key);
    const edge = side === "left" ? places.leftEdge : places.rightEdge;
    const placed = footReadout(edge, side, countWidth, places.gap);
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
    if (!verdict?.point) continue;
    const other = points?.[key === "left" ? "right" : "left"] || null;
    const [x, y] = besideFoot(verdict.point, other, width, height, 36 * scale);
    if (verdict.mark === "-1") drawMinus(ctx, x, y, scale);
    else if (verdict.ok) drawCount(ctx, x, y, scale, color, text || "1");
    else drawCross(ctx, x, y, scale);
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
    const reviewed = reviews?.[index];
    const landedAt = Number.isFinite(group.holdStart) ? group.holdStart : at;
    if (!Number.isFinite(landedAt) || landedAt > time) continue;
    let delta = 0;
    if (reviewed === true) delta = 1;
    else if (reviewed === false || group.reason) delta = 0;
    else {
      delta = 1;
      if (group.adjust === -1 && Number.isFinite(group.adjustAt) && time >= group.adjustAt) delta = 0;
    }
    if (!delta) continue;
    if (group.foot === "left") {
      if (counts.left != null) counts.left += delta;
    } else counts.right += delta;
  }
  return counts;
}
