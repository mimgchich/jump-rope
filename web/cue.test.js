import assert from "node:assert/strict";
import { test } from "node:test";
import { count } from "./counter.js";
import { OPENING, announcement, closingCue, openingHold, scoredWindow } from "./cue.js";

function step(i, t) {
  const u = (i % 36) / 36;
  const rise = u >= 0.4 ? 0.06 * Math.max(0, Math.sin((u - 0.4) * Math.PI / 0.54)) : 0;
  const wrist = (x, k) => [x, 0.5 + 0.025 * Math.sin(2 * Math.PI * k * u)];
  return {
    frame: i,
    t,
    toe: [0.4, 0.9 - rise],
    left: wrist(0.7, 2),
    right: wrist(0.3, 2),
    knee_y: null,
    weak_toe: false,
  };
}

function block(origin, frameOffset) {
  return Array.from({ length: 109 }, (_, i) => step(i, origin + i / 60));
}

test("opening countdown is five, four, three, two, one, then start", () => {
  assert.deepEqual(OPENING, ["5", "4", "3", "2", "1", "開始"]);
  assert.equal(announcement(30), "三十秒一迴旋跑步跳");
});

test("the 30 second clock starts after 開始 has been spoken", () => {
  assert.equal(openingHold("5"), 1000);
  assert.equal(openingHold("開始"), 1100);
  assert.deepEqual(scoredWindow(12.5, 30), { start: 12.5, stop: 42.5 });
});

test("the scored window begins at 開始 and lasts the chosen duration", () => {
  assert.deepEqual(scoredWindow(8.4, 30), { start: 8.4, stop: 38.4 });
  assert.equal(closingCue(8.3, 8.4, 38.4), null);
  assert.equal(closingCue(33.5, 8.4, 38.4), "5");
  assert.equal(closingCue(38.4, 8.4, 38.4), "停");
});

test("jumps during preparation are not inside the 30 second count", () => {
  const samples = [...block(0, 0), ...block(10, 1000)];
  const { start, stop } = scoredWindow(10, 30);
  const groups = count(samples, 0.9, 0.02, start, stop);
  assert.equal(groups.length, 3);
  assert.ok(groups.every((group) => samples[group.takeoff].t >= start && samples[group.end].t < stop));
  assert.equal(count(samples, 0.9, 0.02, 0, 2).length > 0, true);
});
