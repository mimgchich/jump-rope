import assert from "node:assert/strict";
import test from "node:test";
import { poseAt, successCounts } from "./marks.js";

test("the foot mark moves between samples instead of waiting for the next one", () => {
  const samples = [
    { t: 0, right_foot: [0.5, 0.8], left_foot: [0.2, 0.7] },
    { t: 0.1, right_foot: [0.5, 0.4], left_foot: [0.2, 0.9] },
  ];
  const mid = poseAt(samples, 0.05);
  assert.ok(Math.abs(mid.right[1] - 0.6) < 1e-9);
  assert.ok(Math.abs(mid.left[1] - 0.8) < 1e-9);
});

test("a gap where the foot was lost holds the nearer point", () => {
  const samples = [
    { t: 0, right_foot: [0.4, 0.8] },
    { t: 0.5, right_foot: [0.8, 0.2] },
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

test("right-foot mode only accumulates the right foot", () => {
  const run = {
    method: "right",
    samples: [{ t: 0.4 }, { t: 1.2 }],
    groups: [{ end: 1, reason: "" }],
  };
  assert.deepEqual(successCounts(run, {}, 1), { left: null, right: 0 });
  assert.deepEqual(successCounts(run, {}, 1.2), { left: null, right: 1 });
});
