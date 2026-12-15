import assert from "node:assert/strict";
import test from "node:test";
import { announcement } from "./cue.js";
import { cueFile } from "./voice.js";

test("the countdown played during filming has its own recording", () => {
  assert.equal(cueFile(announcement(30)), "30.wav");
  assert.equal(cueFile(announcement(60)), "60.wav");
  assert.equal(cueFile(announcement(120)), "120.wav");
  for (const word of ["5", "4", "3", "2", "1", "開始", "停"]) {
    assert.ok(cueFile(word));
  }
  assert.equal(cueFile("結果"), "");
});
