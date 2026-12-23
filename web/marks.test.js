import assert from "node:assert/strict";
import test from "node:test";
import { LANDING_FLASH, besideFoot, fixedFootPlaces, footReadout, footScreenSide, footVerdicts, poseAt, successCounts } from "./marks.js";

test("foot labels and counts sit at the top, with the feet swapped on screen", () => {
  const places = fixedFootPlaces(360, 480);
  assert.equal(places.y, 28);
  assert.equal(places.leftEdge, 16);
  assert.equal(places.rightEdge, 344);
  assert.equal(footScreenSide("right"), "left");
  assert.equal(footScreenSide("left"), "right");
  const left = footReadout(places.leftEdge, "left", 18, places.gap);
  assert.equal(left.numberX, 16);
  assert.equal(left.labelX, 16 + 18 + places.gap);
  const right = footReadout(places.rightEdge, "right", 18, places.gap);
  assert.equal(right.numberX, 344);
  assert.ok(right.labelX < right.numberX);
  assert.equal(footReadout(places.leftEdge, "left", 0, places.gap).numberX, null);
});

test("the foot mark moves between samples instead of waiting for the next one", () => {
  const samples = [
    { t: 0, toe: [0.5, 0.8], left_toe: [0.2, 0.7] },
    { t: 0.1, toe: [0.5, 0.4], left_toe: [0.2, 0.9] },
  ];
  const mid = poseAt(samples, 0.05);
  assert.ok(Math.abs(mid.right[1] - 0.6) < 1e-9);
  assert.ok(Math.abs(mid.left[1] - 0.8) < 1e-9);
});

test("a gap where the foot was lost holds the nearer point", () => {
  const samples = [
    { t: 0, toe: [0.4, 0.8] },
    { t: 0.5, toe: [0.8, 0.2] },
  ];
  assert.equal(poseAt(samples, 0.1).right[1], 0.8);
  assert.equal(poseAt(samples, 0.4).right[1], 0.2);
});

test("success counts appear when playback reaches that landing", () => {
  const run = {
    method: "both",
    samples: [{ t: 0.2 }, { t: 1 }, { t: 2 }],
    groups: [
      { end: 1, foot: "left", reason: "" },
      { end: 2, foot: "right", reason: "雙腳在 0.5 秒內一起落地，且落地後到下一次落地明顯變慢" },
    ],
  };
  assert.deepEqual(successCounts(run, {}, 0.5), { left: 0, right: 0 });
  assert.deepEqual(successCounts(run, {}, 1), { left: 1, right: 0 });
  assert.deepEqual(successCounts(run, { 1: true }, 2), { left: 1, right: 1 });
  assert.deepEqual(successCounts(run, { 0: false }, 2), { left: 0, right: 0 });
});

test("a success count sits beside the foot and stays inside the frame", () => {
  const left = besideFoot([0.2, 0.8], [0.7, 0.8], 360, 480, 36);
  const right = besideFoot([0.7, 0.8], [0.2, 0.8], 360, 480, 36);
  assert.ok(left[0] < 0.2 * 360);
  assert.ok(right[0] > 0.7 * 360);
  assert.ok(Math.abs(left[0] - 0.2 * 360) >= 28);
  assert.ok(Math.abs(right[0] - 0.7 * 360) >= 28);
  const edge = besideFoot([0.02, 0.9], [0.2, 0.9], 360, 480, 36);
  assert.ok(edge[0] >= 18);
  assert.ok(edge[0] <= 342);
});

test("a both-foot landing shows the running count through the lowest-point interval", () => {
  const run = {
    method: "both",
    samples: [
      { t: 1, left_toe: [0.3, 0.8], toe: [0.7, 0.82] },
      { t: 1.2, left_toe: [0.31, 0.81], toe: [0.7, 0.45] },
    ],
    groups: [
      { end: 0, foot: "left", reason: "", holdStart: 1, holdEnd: 1.3 },
      { end: 0, foot: "right", reason: "雙腳同時落地", holdStart: 1, holdEnd: 1.3 },
    ],
  };
  assert.deepEqual(footVerdicts(run, {}, 0.9), { left: null, right: null });
  const atLanding = footVerdicts(run, {}, 1.1);
  assert.equal(atLanding.left.mark, "count");
  assert.equal(atLanding.right.mark, "x");
  assert.deepEqual(atLanding.left.point, [0.3, 0.8]);
  assert.deepEqual(footVerdicts(run, {}, 1.2).left.point, [0.3, 0.8]);
  assert.deepEqual(footVerdicts(run, {}, 1.3), { left: null, right: null });
  assert.equal(successCounts(run, {}, 1).left, 1);
  assert.equal(successCounts(run, {}, 1).right, 0);
  assert.equal(footVerdicts(run, { 0: false }, 1.1).left.mark, "x");
});

test("the earlier foot shows -1 and loses the count when the other foot lands later", () => {
  const run = {
    method: "both",
    samples: [{ t: 1, toe: [0.7, 0.9] }, { t: 1.2, toe: [0.7, 0.9], left_toe: [0.3, 0.9] }],
    groups: [
      { end: 0, foot: "right", reason: "", holdStart: 1, holdEnd: 1.4, adjust: -1, adjustAt: 1.2 },
      { end: 1, foot: "left", reason: "雙腳同時落地", holdStart: 1.2, holdEnd: 1.5 },
    ],
  };
  assert.equal(successCounts(run, {}, 1.1).right, 1);
  assert.equal(footVerdicts(run, {}, 1.1).right.mark, "count");
  assert.equal(successCounts(run, {}, 1.2).right, 0);
  assert.equal(footVerdicts(run, {}, 1.2).right.mark, "-1");
  assert.equal(footVerdicts(run, {}, 1.2).left.mark, "x");
});

test("right-foot mode only accumulates the right foot", () => {
  const run = {
    method: "right",
    samples: [{ t: 0.4 }, { t: 1.2, toe: [0.6, 0.9] }],
    groups: [{ end: 1, reason: "" }],
  };
  assert.deepEqual(successCounts(run, {}, 1), { left: null, right: 0 });
  assert.deepEqual(successCounts(run, {}, 1.2), { left: null, right: 1 });
  const verdict = footVerdicts(run, {}, 1.2);
  assert.equal(verdict.left, null);
  assert.equal(verdict.right.ok, true);
  assert.deepEqual(verdict.right.point, [0.6, 0.9]);
});
