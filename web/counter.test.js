import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { calibration, count } from "./counter.js";

const root = fileURLToPath(new URL("..", import.meta.url));

function step(i, { left = 2, right = 2, height = 0.06, phase = 0 } = {}) {
  const t = i / 60;
  const u = (i % 36) / 36;
  const rise = u >= 0.4 ? height * Math.max(0, Math.sin((u - 0.4) * Math.PI / 0.54)) : 0;
  const wrist = (x, k) => [x, 0.5 + 0.025 * Math.sin(2 * Math.PI * k * u + phase)];
  return {
    frame: i,
    t,
    toe: [0.4, 0.9 - rise],
    left: wrist(0.7, left),
    right: wrist(0.3, right),
    knee_y: null,
    weak_toe: false,
  };
}

function series(options) {
  return Array.from({ length: 109 }, (_, i) => step(i, options));
}

function evaluate(samples) {
  return count(samples, 0.9, 0.02, 0, 1.8);
}

function reasons(groups) {
  return groups.map((group) => group.reason);
}

test("complete right-foot cycles are counted", () => {
  for (const phase of [0, 0.8, 1.57, 2.5]) {
    const groups = evaluate(series({ phase }));
    assert.deepEqual(reasons(groups), ["", "", ""]);
    assert.equal(groups[1].begin, groups[0].end);
  }
});

test("wrist cycles are stored and do not veto a landing", () => {
  for (const hand of ["left", "right"]) {
    for (const cycles of [0, 1, 3]) {
      const groups = evaluate(series({ [hand]: cycles }));
      assert.equal(groups.length, 3);
      assert.deepEqual(reasons(groups), ["", "", ""]);
      assert.equal(groups[0][`${hand}_cycles`], cycles);
    }
  }
});

test("small lifts stay for review and missing wrists do not drop a landing", () => {
  assert.deepEqual(evaluate(series({ height: 0.002 })), []);
  assert.match(evaluate(series({ height: 0.015 }))[0].reason, /高度/);
  for (const key of ["toe", "left", "right"]) {
    const samples = series();
    samples[22] = { ...samples[22], [key]: null };
    assert.deepEqual(reasons(evaluate(samples)), ["", "", ""]);
  }
});

test("only complete cycles inside the timer are counted", () => {
  const samples = series();
  assert.deepEqual(count(samples, 0.9, 0.02, 0.35, 1.0), []);
  const groups = count(samples, 0.9, 0.02, 0.35, 1.3);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].reason, "");
  assert.ok(samples[groups[0].takeoff].t < 1);
  assert.ok(samples[groups[0].end].t > 1);
  assert.deepEqual(count(samples, 0.9, 0.02, 0.35, samples[groups[0].end].t), []);
});

test("a gap longer than 0.105 seconds does not invent a landing", () => {
  const samples = series().map((sample) => (
    sample.t > 0.7 && sample.t < 0.9 ? { ...sample, toe: null } : sample
  ));
  const groups = evaluate(samples);
  assert.ok(groups.every((group) => samples[group.end].t < 0.7 || samples[group.takeoff].t > 0.9));
});

test("weak toe needs right-knee confirmation", () => {
  const samples = series().map((sample) => ({
    ...sample,
    weak_toe: true,
    knee_y: sample.toe[1],
  }));
  const confirmed = evaluate(samples);
  assert.equal(confirmed.length, 3);
  assert.ok(confirmed.every((group) => group.reason === "" && group.assisted));

  const rejected = evaluate(samples.map((sample) => ({ ...sample, knee_y: null })));
  assert.equal(rejected.length, 3);
  assert.ok(rejected.every((group) => group.reason === "腳尖不清，右膝未能確認" && !group.assisted));
});

test("standing calibration needs a stable visible toe", () => {
  assert.equal(calibration(series().slice(0, 8)), 0.9);
  assert.equal(calibration(series().slice(0, 8).map((sample) => ({ ...sample, left: null, right: null }))), 0.9);
  assert.equal(calibration(series().slice(0, 25)), null);
});

test("web count matches the desktop counter on the same samples", () => {
  const samples = series({ phase: 0.8 });
  const script = `
import json, sys
from counter import Sample, count
samples = [Sample(**row) for row in json.load(sys.stdin)]
groups = count(samples, 0.9, 0.02, 0, 1.8)
print(json.dumps([{"reason": g.reason, "end": g.end, "assisted": g.assisted} for g in groups]))
`;
  const python = spawnSync(`${root}.venv\\Scripts\\python.exe`, ["-c", script], {
    cwd: root,
    input: JSON.stringify(samples),
    encoding: "utf8",
  });
  assert.equal(python.status, 0, python.stderr);
  const desktop = JSON.parse(python.stdout);
  const web = evaluate(samples).map((group) => ({
    reason: group.reason,
    end: group.end,
    assisted: group.assisted,
  }));
  assert.deepEqual(web, desktop);
});
