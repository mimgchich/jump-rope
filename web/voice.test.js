import assert from "node:assert/strict";
import test from "node:test";
import { beginLoudSpeaker, endLoudSpeaker } from "./voice.js";

test("system voice uses the loudspeaker and then returns to recording", () => {
  const session = { type: "play-and-record" };
  beginLoudSpeaker(session);
  assert.equal(session.type, "playback");
  beginLoudSpeaker(session);
  endLoudSpeaker(session);
  assert.equal(session.type, "playback");
  endLoudSpeaker(session);
  assert.equal(session.type, "play-and-record");
});
