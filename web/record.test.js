import assert from "node:assert/strict";
import test from "node:test";
import { HEARD_AUDIO, dropAudio, holdSpeakerWithMic, openCapture, recorderMime } from "./record.js";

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

test("the phone keeps the speaker on while the microphone is recording", () => {
  const session = { type: "auto" };
  assert.equal(holdSpeakerWithMic(session), true);
  assert.equal(session.type, "play-and-record");
});

test("a microphone failure still opens the camera so counting can continue", async () => {
  const calls = [];
  const video = { facingMode: "environment" };
  const stream = await openCapture((constraints) => {
    calls.push(constraints.audio);
    if (constraints.audio) throw Object.assign(new Error("mic"), { name: "NotReadableError" });
    return { audio: false };
  }, video);
  assert.deepEqual(calls, [HEARD_AUDIO, true, false]);
  assert.equal(stream.audio, false);
});

test("dropping the microphone leaves only the camera", () => {
  const audio = { kind: "audio", stopped: false, stop() { this.stopped = true; } };
  const camera = { kind: "video" };
  const source = {
    tracks: [camera, audio],
    getAudioTracks() { return this.tracks.filter((track) => track.kind === "audio"); },
    removeTrack(track) { this.tracks = this.tracks.filter((item) => item !== track); },
  };
  dropAudio(source);
  assert.deepEqual(source.tracks, [camera]);
  assert.equal(audio.stopped, true);
});
