import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleFromMarks } from "./pose.js";

function mark(x, y) {
  return { x, y, visibility: 0.9, presence: 0.9 };
}

function body() {
  const marks = Array.from({ length: 33 }, () => mark(0.5, 0.5));
  marks[15] = mark(0.7, 0.4);
  marks[16] = mark(0.3, 0.4);
  marks[31] = mark(0.42, 0.9);
  marks[32] = mark(0.55, 0.9);
  marks[27] = mark(0.42, 0.82);
  marks[28] = mark(0.55, 0.82);
  marks[26] = mark(0.55, 0.7);
  return marks;
}

test("samples keep both toes and do not locate ankles, knees, or hands", () => {
  const sample = sampleFromMarks(body(), 3, 0.1);
  assert.deepEqual(sample.left_toe, [0.42, 0.9]);
  assert.deepEqual(sample.toe, [0.55, 0.9]);
  assert.equal(sample.left_ankle, null);
  assert.equal(sample.right_ankle, null);
  assert.equal(sample.knee_y, null);
  assert.equal(sample.left, null);
  assert.equal(sample.right, null);
});
