export function videoDownloadName(run) {
  const type = run?.video?.type || "";
  const ext = type.includes("webm") ? "webm" : type.includes("quicktime") ? "mov" : "mp4";
  const method = run?.method === "both" ? "both" : "right";
  const start = Number.isFinite(Number(run?.start)) ? Number(run.start).toFixed(2) : "0.00";
  const stop = Number.isFinite(Number(run?.stop)) ? Number(run.stop).toFixed(2) : start;
  return `jump-rope-${method}-start-${start}-end-${stop}.${ext}`;
}

export function videoWindowFromName(name) {
  const match = /jump-rope-(both|right)-start-(\d+(?:\.\d+)?)-end-(\d+(?:\.\d+)?)/.exec(name || "");
  if (!match) return null;
  const start = Number(match[2]);
  const stop = Number(match[3]);
  if (!(stop > start)) return null;
  return { method: match[1], start, stop };
}

export function scoringWindowText(run) {
  const start = Number(run?.start);
  const stop = Number(run?.stop);
  if (!Number.isFinite(start) || !Number.isFinite(stop)) return "";
  return `計時開始 ${start.toFixed(2)} 秒，計時結束 ${stop.toFixed(2)} 秒`;
}
