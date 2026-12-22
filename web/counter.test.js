import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { calibration, calibrationBoth, count, countLandings } from "./counter.js";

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

function bothSeries({ leftEvery = 36, rightEvery = 36, leftShift = 18, frames = 180, slowAt = null } = {}) {
  return Array.from({ length: frames }, (_, frame) => {
    const clock = slowAt != null && frame > slowAt ? Math.max(slowAt, frame - 30) : frame;
    const lift = (index, every, shift) => {
      let phase = (index - shift) % every;
      if (phase < 0) phase += every;
      const u = phase / every;
      const rise = u >= 0.35 ? 0.06 * Math.max(0, Math.sin((u - 0.35) * Math.PI / 0.55)) : 0;
      return 0.9 - rise;
    };
    return {
      frame,
      t: frame / 60,
      toe: [0.55, lift(clock, rightEvery, 0)],
      left_toe: [0.42, lift(clock, leftEvery, leftShift)],
      left: [0.7, 0.5],
      right: [0.3, 0.5],
      knee_y: null,
      weak_toe: false,
      left_weak: false,
    };
  });
}

test("both-foot counting records each landing and is not the right-foot count doubled", () => {
  const samples = bothSeries({ leftEvery: 48, rightEvery: 36 });
  const groups = countLandings(samples, 0.02, 0.2, 2.6);
  const left = groups.filter((group) => group.foot === "left").length;
  const right = groups.filter((group) => group.foot === "right").length;
  const rightOnly = count(samples, 0.9, 0.02, 0.2, 2.6).length;
  assert.ok(left >= 2);
  assert.ok(right >= 2);
  assert.notEqual(left, right);
  assert.equal(groups.length, left + right);
  assert.notEqual(groups.length, rightOnly * 2);
  assert.ok(groups.every((group, index) => index === 0 || samples[group.end].t >= samples[groups[index - 1].end].t));
});

const BOTH_FAIL = "雙腳在 0.5 秒內一起落地，且落地後到下一次落地明顯變慢";

function oppositeGap(samples, groups, index) {
  const time = samples[groups[index].end].t;
  const foot = groups[index].foot;
  let nearest = Infinity;
  groups.forEach((group) => {
    if (group.foot === foot) return;
    nearest = Math.min(nearest, Math.abs(samples[group.end].t - time));
  });
  return nearest;
}

test("a slow landing fails only when the other foot also lands within 0.5 seconds", () => {
  const samples = bothSeries({ frames: 220, slowAt: 90 });
  const groups = countLandings(samples, 0.02, 0.2, 3.2);
  assert.ok(groups.length >= 6);
  const failed = groups.filter((group) => group.reason === BOTH_FAIL);
  assert.equal(failed.length, 2);
  assert.equal(new Set(failed.map((group) => group.foot)).size, 2);
  const landed = failed.map((group) => samples[group.end].t).sort((a, b) => a - b);
  assert.ok(landed[1] - landed[0] <= 0.5);
  const slow = failed.find((group) => {
    const index = groups.indexOf(group);
    if (index >= groups.length - 1) return false;
    return samples[groups[index + 1].end].t - samples[group.end].t > 0.5;
  });
  assert.ok(slow);
  assert.ok(groups.every((group) => group.reason === "" || group.reason === BOTH_FAIL));
  assert.equal(groups.filter((group) => !group.reason).length, groups.length - 2);
});

test("a slow landing stays successful when the other foot is more than 0.5 seconds away", () => {
  const samples = bothSeries({ leftEvery: 72, rightEvery: 72, leftShift: 36, frames: 360, slowAt: 150 });
  const groups = countLandings(samples, 0.02, 0.2, 5.5);
  assert.ok(groups.length >= 6);
  const gaps = groups.slice(0, -1).map((group, index) => samples[groups[index + 1].end].t - samples[group.end].t);
  const typical = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  const slowIndex = gaps.findIndex((gap) => gap > typical * 1.75 && gap >= typical + 0.12);
  assert.ok(slowIndex >= 0, `gaps ${gaps.join(",")}`);
  assert.ok(oppositeGap(samples, groups, slowIndex) > 0.5);
  assert.equal(groups[slowIndex].reason, "");
  assert.ok(groups.every((group) => group.reason === ""));
});

test("fast alternating landings keep both feet instead of dropping about half", () => {
  const samples = bothSeries({ leftEvery: 20, rightEvery: 20, leftShift: 10, frames: 150 });
  const groups = countLandings(samples, 0.015, 0.15, 2.2);
  const left = groups.filter((group) => group.foot === "left").length;
  const right = groups.filter((group) => group.foot === "right").length;
  assert.ok(left >= 6, `left ${left}`);
  assert.ok(right >= 6, `right ${right}`);
  assert.ok(Math.abs(left - right) <= 2);
  assert.equal(groups.filter((group) => group.reason).length, 0);
});

const CLOSE_FAIL = "兩次落地相距不到 0.15 秒，等同雙腳同時落地";

function closePairs(samples, groups) {
  const pairs = [];
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const gap = samples[groups[j].end].t - samples[groups[i].end].t;
      if (gap >= 0.15 - 1e-6) break;
      pairs.push([groups[i], groups[j], gap]);
    }
  }
  return pairs;
}

test("landings less than 0.15 seconds apart fail as both feet landing together", () => {
  const samples = bothSeries({ leftShift: 0, frames: 120 });
  const groups = countLandings(samples, 0.02, 0.2, 1.8);
  const pairs = closePairs(samples, groups);
  assert.ok(pairs.length >= 2, `close pairs ${pairs.length}`);
  assert.ok(pairs.every(([, , gap]) => gap < 0.15));
  assert.ok(pairs.every(([left, right]) => left.foot !== right.foot));
  for (const [left, right] of pairs) {
    assert.equal(left.reason, CLOSE_FAIL);
    assert.equal(right.reason, CLOSE_FAIL);
  }
});

test("landings exactly 0.15 seconds apart stay successful", () => {
  const samples = bothSeries({ leftEvery: 18, rightEvery: 18, leftShift: 9, frames: 150 });
  const groups = countLandings(samples, 0.02, 0.2, 2.2);
  assert.ok(groups.length >= 4);
  const gaps = groups.slice(0, -1).map((group, index) => samples[groups[index + 1].end].t - samples[group.end].t);
  assert.ok(gaps.some((gap) => Math.abs(gap - 0.15) < 1e-9), `gaps ${gaps.join(",")}`);
  assert.equal(closePairs(samples, groups).length, 0);
  assert.ok(groups.every((group) => group.reason === ""));
});

test("slowing down alone stays successful when landings are at least 0.15 seconds apart", () => {
  const alternating = countLandings(bothSeries({ frames: 120 }), 0.02, 0.2, 1.8);
  assert.ok(alternating.length >= 4);
  assert.ok(alternating.every((group) => group.reason === ""));
});

test("crests closer than 0.15 seconds merge into one landing", () => {
  const bump = (frame, center, width, height) => {
    const u = (frame - center) / width;
    return Math.abs(u) < 1 ? height * (1 - u * u) : 0;
  };
  const make = (gapFrames) => Array.from({ length: 80 }, (_, frame) => {
    const rise = Math.max(bump(frame, 20, 8, 0.08), bump(frame, 20 + gapFrames, 8, 0.08));
    return {
      frame,
      t: frame / 60,
      toe: [0.4, 0.9 - rise],
      left: [0.7, 0.5],
      right: [0.3, 0.5],
      knee_y: null,
      weak_toe: false,
    };
  });
  assert.equal(count(make(8), 0.9, 0.02, 0, 1.4).length, 1);
  assert.equal(count(make(10), 0.9, 0.02, 0, 1.4).length, 2);
});

test("the clearer lift is used when the ankle rises more than the toe", () => {
  const samples = series().map((sample) => ({
    ...sample,
    toe: [0.4, 0.9],
    right_ankle: sample.toe,
  }));
  const groups = evaluate(samples);
  assert.equal(groups.length, 3);
  assert.ok(groups.every((group) => group.track === "ankle" && group.reason === ""));
});

test("a foot is still counted from the ankle when the toe is missing", () => {
  const samples = bothSeries({ frames: 120 }).map((sample) => ({
    ...sample,
    left_toe: null,
    left_ankle: sample.left_toe,
  }));
  const groups = countLandings(samples, 0.02, 0.2, 1.8);
  assert.ok(groups.some((group) => group.foot === "left"));
  assert.ok(groups.some((group) => group.foot === "right"));
});

test("both-foot counting and calibration ignore missing hands", () => {
  const samples = bothSeries({ frames: 120 });
  const withHands = countLandings(samples, 0.02, 0.2, 1.8);
  const noHands = countLandings(samples.map((sample) => ({ ...sample, left: null, right: null })), 0.02, 0.2, 1.8);
  assert.ok(withHands.length >= 4);
  assert.deepEqual(
    noHands.map((group) => [group.foot, group.end, group.reason]),
    withHands.map((group) => [group.foot, group.end, group.reason]),
  );
  const still = samples.slice(0, 8).map((sample) => ({
    ...sample,
    toe: [0.55, 0.9],
    left_toe: [0.42, 0.9],
    left: null,
    right: null,
  }));
  assert.deepEqual(calibrationBoth(still), { left: 0.9, right: 0.9 });
});

test("both-foot calibration needs both toes stable", () => {
  const still = bothSeries({ frames: 8 }).map((sample) => ({
    ...sample,
    toe: [0.55, 0.9],
    left_toe: [0.42, 0.9],
  }));
  assert.deepEqual(calibrationBoth(still), { left: 0.9, right: 0.9 });
  assert.equal(calibrationBoth(still.map((sample) => ({ ...sample, left_toe: null }))), null);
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
