import assert from "node:assert/strict";
import { test } from "node:test";
import { videoDownloadName, videoWindowFromName } from "./download.js";

test("download name keeps the scoring start and end to the hundredth of a second", () => {
  assert.equal(
    videoDownloadName({ method: "both", start: 12.34, stop: 42.34, video: { type: "video/mp4" } }),
    "jump-rope-both-start-12.34-end-42.34.mp4",
  );
  assert.equal(
    videoDownloadName({ method: "right", start: 0, stop: 30, video: { type: "video/webm;codecs=vp8" } }),
    "jump-rope-right-start-0.00-end-30.00.webm",
  );
});

test("a downloaded file name restores the same scoring start and end", () => {
  const run = { method: "both", start: 8.25, stop: 38.25, video: { type: "video/mp4" } };
  assert.deepEqual(videoWindowFromName(videoDownloadName(run)), {
    method: "both",
    start: 8.25,
    stop: 38.25,
  });
  assert.equal(videoWindowFromName("ordinary-video.mp4"), null);
});
