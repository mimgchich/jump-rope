import assert from "node:assert/strict";
import test from "node:test";
import { openCapture, recorderMime } from "./record.js";

test("recording takes the camera picture and leaves the microphone off", async () => {
  const video = { facingMode: "environment" };
  const calls = [];
  const stream = await openCapture((constraints) => {
    calls.push(constraints);
    return { ok: true };
  }, video);
  assert.deepEqual(calls, [{ audio: false, video }]);
  assert.equal(stream.ok, true);
});

test("a clip with a microphone uses a type that can store audio", () => {
  const mime = recorderMime(true, (type) => type === "video/webm;codecs=vp8,opus");
  assert.equal(mime, "video/webm;codecs=vp8,opus");
});

test("video without a microphone can still use mp4", () => {
  const mime = recorderMime(false, (type) => type === "video/mp4");
  assert.equal(mime, "video/mp4");
});
