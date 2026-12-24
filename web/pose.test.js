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
  marks[25] = mark(0.42, 0.7);
  marks[26] = mark(0.55, 0.7);
  marks[29] = mark(0.42, 0.86);
  marks[30] = mark(0.55, 0.86);
  return marks;
}

test("samples keep toes, heels, knees, and wrists", () => {
  const sample = sampleFromMarks(body(), 3, 0.1);
  assert.deepEqual(sample.left_toe, [0.42, 0.9]);
  assert.deepEqual(sample.toe, [0.55, 0.9]);
  assert.deepEqual(sample.left_heel, [0.42, 0.86]);
  assert.deepEqual(sample.right_heel, [0.55, 0.86]);
  assert.deepEqual(sample.left_knee, [0.42, 0.7]);
  assert.deepEqual(sample.right_knee, [0.55, 0.7]);
  assert.equal(sample.knee_y, 0.7);
  assert.deepEqual(sample.left, [0.7, 0.4]);
  assert.deepEqual(sample.right, [0.3, 0.4]);
});
