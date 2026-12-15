export function videoDownloadName(run) {
  const type = run?.video?.type || "";
  const ext = type.includes("webm") ? "webm" : type.includes("quicktime") ? "mov" : "mp4";
  const method = run?.method === "both" ? "both" : "right";
  const start = Number.isFinite(Number(run?.start)) ? Number(run.start).toFixed(1) : "0.0";
  return `jump-rope-${method}-start-${start}.${ext}`;
}
