import assert from "node:assert/strict";
import { test } from "node:test";
import { videoDownloadName } from "./download.js";

test("download name keeps the method and the start second", () => {
  assert.equal(
    videoDownloadName({ method: "both", start: 12.34, video: { type: "video/mp4" } }),
    "jump-rope-both-start-12.3.mp4",
  );
  assert.equal(
    videoDownloadName({ method: "right", start: 0, video: { type: "video/webm;codecs=vp8" } }),
    "jump-rope-right-start-0.0.webm",
  );
});
