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
    right_knee: sample.toe,
  }));
  const confirmed = evaluate(samples);
  assert.equal(confirmed.length, 3);
  assert.ok(confirmed.every((group) => group.reason === "" && group.assisted));

  const rejected = evaluate(samples.map((sample) => ({ ...sample, knee_y: null, right_knee: null })));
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

const TOGETHER_FAIL = "雙腳同時落地";
const BOTH_JUMP = "雙腳跳";

function toeY(t, lands, air = 0.18, height = 0.08) {
  let y = 0.9;
  for (const land of lands) {
    const takeoff = land - air;
    if (t < takeoff || t >= land) continue;
    const u = (t - takeoff) / air;
    y = Math.min(y, 0.9 - height * Math.sin(u * Math.PI));
  }
  return y;
}

function landSeries({ frames = 150, right = [], left = [], air = 0.18 } = {}) {
  return Array.from({ length: frames }, (_, frame) => {
    const t = frame / 60;
    return {
      frame,
      t,
      toe: [0.55, toeY(t, right, air)],
      left_toe: [0.42, toeY(t, left, air)],
      weak_toe: false,
      left_weak: false,
    };
  });
}

test("alternating lowest-point intervals count each foot and do not overlap", () => {
  const samples = landSeries({
    frames: 140,
    right: [0.4, 0.72, 1.04, 1.36, 1.68],
    left: [0.56, 0.88, 1.2, 1.52, 1.84],
    air: 0.22,
  }).map((sample) => {
    const toe = sample.t >= 1.78 ? [0.55, 0.82] : sample.toe;
    const leftToe = sample.t >= 1.96 ? [0.42, 0.82] : sample.left_toe;
    return { ...sample, toe, left_toe: leftToe };
  });
  const groups = countLandings(samples, 0.02, 0.2, 2.05);
  const left = groups.filter((group) => group.foot === "left");
  const right = groups.filter((group) => group.foot === "right");
  assert.equal(left.length, 5);
  assert.equal(right.length, 5);
  assert.ok(groups.every((group) => group.reason === ""));
  assert.ok(groups.every((group) => group.holdEnd > group.holdStart));
  for (const one of left) {
    assert.ok(right.every((other) => one.holdEnd <= other.holdStart || other.holdEnd <= one.holdStart));
  }
});

test("a landing is counted while the foot is still on the ground", () => {
  const samples = landSeries({ frames: 40, right: [0.58], left: [], air: 0.18 });
  const falling = samples.filter((sample) => sample.t <= 0.55);
  assert.equal(countLandings(falling, 0.02, 0.2, falling.at(-1).t + 0.001).filter((group) => group.foot === "right").length, 0);
  const grounded = samples.filter((sample) => sample.t <= 0.62);
  const last = grounded.at(-1);
  assert.equal(last.toe[1], 0.9);
  const groups = countLandings(grounded, 0.02, 0.2, last.t + 0.001);
  const right = groups.filter((group) => group.foot === "right");
  assert.equal(right.length, 1);
  assert.ok(right[0].holdStart >= 0.58 - 1e-9);
  assert.ok(right[0].holdStart < 0.62);
  assert.ok(right[0].holdEnd > last.t);
});

test("a lowest point counts even when it lasts only 0.05 seconds", () => {
  const samples = landSeries({ frames: 80, right: [0.5], left: [], air: 0.18 }).map((sample) => {
    if (sample.t >= 0.55) return { ...sample, toe: [0.55, 0.82] };
    return sample;
  });
  const groups = countLandings(samples, 0.02, 0.2, 1.2);
  const right = groups.filter((group) => group.foot === "right");
  assert.equal(right.length, 1);
  assert.equal(right[0].reason, "");
  assert.ok(right[0].holdEnd > right[0].holdStart);
});

test("an early dip is dropped when the same foot lands lower within 0.40 seconds", () => {
  const samples = Array.from({ length: 90 }, (_, frame) => {
    const t = frame / 60;
    let y = 0.9;
    if (t >= 0.34 && t < 0.48) y = 0.74;
    else if (t >= 0.48 && t < 0.52) y = 0.84;
    else if (t >= 0.52 && t < 0.60) y = 0.74;
    else if (t >= 0.60 && t < 0.72) y = 0.74 + (0.91 - 0.74) * ((t - 0.60) / 0.12);
    else if (t >= 0.72) y = 0.91;
    return {
      frame, t, toe: [0.55, 0.9], left_toe: [0.42, y], weak_toe: false,
    };
  });
  const groups = countLandings(samples, 0.01, 0.2, 1.3);
  const left = groups.filter((group) => group.foot === "left" && !group.reason);
  assert.equal(left.length, 1);
  assert.ok(left[0].holdStart >= 0.70 - 1e-9);
});

test("a landing stays counted when the next hop lands lower after the foot has left the ground", () => {
  const samples = Array.from({ length: 120 }, (_, frame) => {
    const t = frame / 60;
    let y = 0.94;
    if (t >= 0.30 && t < 0.48) y = 0.94 - 0.27 * Math.sin(((t - 0.30) / 0.18) * Math.PI);
    else if (t >= 0.48 && t < 0.56) y = 0.93;
    else if (t >= 0.56 && t < 0.78) y = 0.93 - 0.13 * Math.sin(((t - 0.56) / 0.22) * Math.PI);
    else if (t >= 0.78 && t < 1.08) y = 0.80 + (0.96 - 0.80) * ((t - 0.78) / 0.30);
    else if (t >= 1.08) y = 0.96;
    return {
      frame, t, toe: [0.55, 0.9], left_toe: [0.42, y], weak_toe: false,
    };
  });
  const groups = countLandings(samples, 0.01, 0.2, 1.6);
  const left = groups.filter((group) => group.foot === "left" && !group.reason);
  assert.equal(left.length, 2);
  assert.ok(left[0].holdStart >= 0.48 - 1e-9);
  assert.ok(left[0].holdStart < 0.56);
  assert.ok(left[1].holdStart >= 1.06 - 1e-9);
});

test("an airborne dip is not a landing and does not keep a premature count", () => {
  const samples = Array.from({ length: 80 }, (_, frame) => {
    const t = frame / 60;
    let y = 0.9;
    if (t >= 0.40 && t < 0.52) y = 0.74;
    else if (t >= 0.52 && t < 0.56) y = 0.78;
    else if (t >= 0.56 && t < 0.60) y = 0.74;
    else if (t >= 0.60 && t < 0.78) y = 0.74 + (0.9 - 0.74) * ((t - 0.60) / 0.18);
    return {
      frame, t, toe: [0.55, 0.9], left_toe: [0.42, y], weak_toe: false,
    };
  });
  const groups = countLandings(samples, 0.02, 0.2, 1.15);
  const left = groups.filter((group) => group.foot === "left");
  assert.equal(left.length, 1);
  assert.ok(left[0].holdStart >= 0.76 - 1e-9);
  assert.equal(left[0].reason, "");
});

test("a toe lift smaller than the minimum-lift setting does not count", () => {
  const samples = landSeries({ frames: 80, right: [0.5], left: [] }).map((sample) => ({
    ...sample,
    toe: [0.55, 0.9 - (0.9 - sample.toe[1]) * 0.1],
  }));
  const groups = countLandings(samples, 0.02, 0.2, 1.1);
  assert.equal(groups.filter((group) => group.foot === "right").length, 0);
});

test("a toe lift of at least the minimum-lift setting counts", () => {
  const samples = landSeries({ frames: 80, right: [0.5], left: [] });
  const groups = countLandings(samples, 0.02, 0.2, 1.1);
  assert.equal(groups.filter((group) => group.foot === "right").length, 1);
});

test("a toe that never rises is not a landing", () => {
  const samples = landSeries({ frames: 80, right: [], left: [] });
  assert.equal(countLandings(samples, 0.02, 0.2, 1.1).length, 0);
});

test("a small rebound still keeps the first foot down when the other foot lands", () => {
  const samples = landSeries({
    frames: 90,
    right: [0.55],
    left: [0.62],
    air: 0.12,
  }).map((sample) => {
    let toe = sample.toe;
    let leftToe = sample.left_toe;
    if (sample.t >= 0.55 && sample.t < 0.567) toe = [0.55, 0.9];
    if (sample.t >= 0.567 && sample.t < 0.8) toe = [0.55, 0.892];
    if (sample.t >= 0.8) toe = [0.55, 0.86];
    if (sample.t >= 0.62 && sample.t < 0.9) leftToe = [0.42, 0.9];
    return { ...sample, toe, left_toe: leftToe };
  });
  const groups = countLandings(samples, 0.02, 0.2, 1.2);
  const right = groups.find((group) => group.foot === "right");
  const left = groups.find((group) => group.foot === "left");
  assert.ok(right && left);
  assert.ok(right.holdEnd > left.holdStart);
  assert.ok(left.reason || right.reason || left.adjust === -1 || right.adjust === -1);
  assert.ok(!(left.reason === "" && right.reason === "" && left.adjust == null && right.adjust == null));
});

test("the lowest-point interval ends once that foot rises by the minimum lift", () => {
  const samples = landSeries({
    frames: 100,
    right: [0.5],
    left: [0.78],
    air: 0.12,
  }).map((sample) => {
    let toe = sample.toe;
    let leftToe = sample.left_toe;
    if (sample.t >= 0.5 && sample.t < 0.58) toe = [0.55, 0.9];
    if (sample.t >= 0.58) toe = [0.55, 0.86];
    if (sample.t >= 0.78 && sample.t < 0.95) leftToe = [0.42, 0.9];
    return { ...sample, toe, left_toe: leftToe };
  });
  const groups = countLandings(samples, 0.02, 0.2, 1.3);
  const right = groups.find((group) => group.foot === "right");
  const left = groups.find((group) => group.foot === "left");
  assert.ok(right && left);
  assert.ok(right.holdEnd <= left.holdStart);
  assert.equal(right.reason, "");
  assert.equal(left.reason, "");
  assert.equal(right.adjust, null);
});

test("the later foot fails when the two lowest-point intervals overlap", () => {
  const samples = landSeries({
    frames: 120,
    right: [0.5],
    left: [0.7],
  }).map((sample) => {
    if (sample.t >= 0.5 && sample.t < 0.95) return { ...sample, toe: [0.55, 0.9] };
    if (sample.t >= 0.7 && sample.t < 1.05) return { ...sample, left_toe: [0.42, 0.9] };
    return sample;
  });
  const groups = countLandings(samples, 0.02, 0.2, 1.2);
  const right = groups.find((group) => group.foot === "right");
  const left = groups.find((group) => group.foot === "left");
  assert.ok(right && left);
  assert.equal(left.reason, TOGETHER_FAIL);
  assert.equal(right.reason, "");
  assert.equal(right.adjust, -1);
  assert.ok(right.adjustAt >= left.holdStart - 1e-6);
  assert.ok(right.holdStart < left.holdStart);
});

test("a foot that already failed stays failed and is not deducted again", () => {
  const samples = landSeries({
    frames: 140,
    right: [0.4, 0.8],
    left: [0.6],
    air: 0.12,
  }).map((sample) => {
    let toe = sample.toe;
    let leftToe = sample.left_toe;
    if (sample.t >= 0.4 && sample.t < 0.72) toe = [0.55, 0.9];
    if (sample.t >= 0.8 && sample.t < 1.1) toe = [0.55, 0.9];
    if (sample.t >= 0.6 && sample.t < 0.95) leftToe = [0.42, 0.9];
    return { ...sample, toe, left_toe: leftToe };
  });
  const groups = countLandings(samples, 0.02, 0.2, 1.3);
  const firstRight = groups.find((group) => group.foot === "right" && group.holdStart < 0.6);
  const left = groups.find((group) => group.foot === "left");
  const secondRight = groups.find((group) => group.foot === "right" && group.holdStart > 0.7);
  assert.ok(firstRight && left && secondRight);
  assert.equal(firstRight.adjust, -1);
  assert.equal(left.reason, TOGETHER_FAIL);
  assert.equal(left.adjust, null);
  assert.equal(secondRight.reason, TOGETHER_FAIL);
});

test("both feet rising and landing together fail as a double jump", () => {
  const samples = landSeries({ frames: 90, right: [0.6], left: [0.6] });
  const groups = countLandings(samples, 0.02, 0.2, 1.1);
  assert.equal(groups.length, 2);
  assert.ok(groups.every((group) => group.reason === BOTH_JUMP));
  assert.ok(groups.every((group) => group.adjust == null));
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

test("same-foot landings closer than 0.15 seconds keep only the first", () => {
  const close = landSeries({ frames: 90, right: [0.5, 0.62], left: [], air: 0.08 });
  const closeGroups = countLandings(close, 0.02, 0.2, 1.2).filter((group) => group.foot === "right");
  assert.equal(closeGroups.length, 1);

  const apart = landSeries({ frames: 90, right: [0.5, 0.72], left: [], air: 0.08 });
  const apartGroups = countLandings(apart, 0.02, 0.2, 1.2).filter((group) => group.foot === "right");
  assert.equal(apartGroups.length, 2);
});

test("a brief switch from toe to heel does not invent a landing", () => {
  const samples = landSeries({ frames: 80, right: [], left: [] }).map((sample) => {
    if (sample.t >= 0.4 && sample.t < 0.45) {
      return { ...sample, toe: null, right_heel: [0.55, 0.82] };
    }
    return { ...sample, right_heel: [0.55, 0.92] };
  });
  const groups = countLandings(samples, 0.02, 0.2, 1.1);
  assert.equal(groups.filter((group) => group.foot === "right").length, 0);
});

test("a heel is used when the toe is missing", () => {
  const samples = landSeries({ frames: 120, right: [0.4, 1.0], left: [0.7, 1.3] }).map((sample) => ({
    ...sample,
    left_toe: null,
    left_heel: sample.left_toe,
  }));
  const groups = countLandings(samples, 0.02, 0.2, 1.6);
  assert.ok(groups.some((group) => group.foot === "left"));
  assert.ok(groups.some((group) => group.foot === "right"));
});

function jumpWithHands({ frames = 120, handsUp = true, footLift = 0.08 } = {}) {
  return Array.from({ length: frames }, (_, frame) => {
    const t = frame / 60;
    const cycle = (shift) => {
      let phase = (frame - shift) % 36;
      if (phase < 0) phase += 36;
      const u = phase / 36;
      return u >= 0.35 ? footLift * Math.max(0, Math.sin((u - 0.35) * Math.PI / 0.55)) : 0;
    };
    const swing = handsUp ? 0.04 * Math.sin(2 * Math.PI * frame / 18) : 0;
    return {
      frame,
      t,
      toe: [0.55, 0.9 - cycle(0)],
      left_toe: [0.42, 0.9 - cycle(18)],
      left: [0.7, 0.52 - swing],
      right: [0.3, 0.52 + swing],
      weak_toe: false,
      left_weak: false,
    };
  });
}

test("walking steps with hands down do not add a count", () => {
  const samples = jumpWithHands({ handsUp: false, footLift: 0.08 });
  const groups = countLandings(samples, 0.01, 0.2, 1.8);
  assert.equal(groups.length, 0);
});

test("raising both hands while feet stay down does not add a count", () => {
  const samples = jumpWithHands({ handsUp: true, footLift: 0.012 });
  const groups = countLandings(samples, 0.01, 0.2, 1.8);
  assert.equal(groups.filter((group) => !group.reason && group.adjust !== -1).length, 0);
});

test("a briefly seen wrist that barely moves does not drop a jump", () => {
  const samples = jumpWithHands({ handsUp: true, footLift: 0.08 }).map((sample) => {
    if (sample.t < 1.20 || sample.t > 1.25) return { ...sample, left: null };
    return { ...sample, left: [0.7, 0.50] };
  });
  const groups = countLandings(samples, 0.01, 0.2, 1.8);
  assert.ok(groups.filter((group) => group.foot === "left" && !group.reason && group.adjust !== -1).length >= 2);
  assert.ok(groups.filter((group) => group.foot === "right" && !group.reason && group.adjust !== -1).length >= 2);
});

test("a jump counts when both hands go up with the feet", () => {
  const samples = jumpWithHands({ handsUp: true, footLift: 0.08 });
  const groups = countLandings(samples, 0.01, 0.2, 1.8);
  assert.ok(groups.filter((group) => group.foot === "left" && !group.reason).length >= 2);
  assert.ok(groups.filter((group) => group.foot === "right" && !group.reason).length >= 2);
});

test("a one-foot step with hands up does not add a count", () => {
  const samples = jumpWithHands({ handsUp: true, footLift: 0.08 }).map((sample) => ({
    ...sample,
    toe: [0.55, 0.9],
  }));
  const groups = countLandings(samples, 0.01, 0.2, 1.8);
  assert.equal(groups.filter((group) => !group.reason && group.adjust !== -1).length, 0);
});

test("a double jump still stays failed when wrists are present", () => {
  const samples = landSeries({ frames: 90, right: [0.6], left: [0.6] }).map((sample, frame) => ({
    ...sample,
    left: [0.7, 0.5 - 0.04 * Math.sin(2 * Math.PI * frame / 18)],
    right: [0.3, 0.5 + 0.04 * Math.sin(2 * Math.PI * frame / 18)],
  }));
  const groups = countLandings(samples, 0.02, 0.2, 1.1);
  assert.equal(groups.length, 2);
  assert.ok(groups.every((group) => group.reason === BOTH_JUMP));
});

test("both-foot counting still works when wrists are missing", () => {
  const samples = bothSeries({ frames: 120 });
  const withHands = countLandings(samples, 0.02, 0.2, 1.8);
  const noHands = countLandings(samples.map((sample) => ({ ...sample, left: null, right: null })), 0.02, 0.2, 1.8);
  assert.ok(noHands.length >= 4);
  assert.equal(withHands.length, 0);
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
