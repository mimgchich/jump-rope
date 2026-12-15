import assert from "node:assert/strict";
import test from "node:test";
import { HEARD_AUDIO, recorderMime } from "./record.js";

test("microphone recording keeps the speaker and rope instead of cancelling them", () => {
  assert.equal(HEARD_AUDIO.echoCancellation, false);
  assert.equal(HEARD_AUDIO.noiseSuppression, false);
  assert.equal(HEARD_AUDIO.autoGainControl, false);
});

test("a clip with a microphone uses a type that can store audio", () => {
  const mime = recorderMime(true, (type) => type === "video/webm;codecs=vp8,opus");
  assert.equal(mime, "video/webm;codecs=vp8,opus");
});

test("video without a microphone can still use mp4", () => {
  const mime = recorderMime(false, (type) => type === "video/mp4");
  assert.equal(mime, "video/mp4");
});
