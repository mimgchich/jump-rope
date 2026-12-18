export const OPENING = ["5", "4", "3", "2", "1", "開始"];

export function announcement(duration) {
  return { 30: "三十秒", 60: "一分鐘", 120: "二分鐘" }[duration] + "一迴旋跑步跳";
}

export function openingHold(word) {
  return word === "開始" ? 1100 : 1000;
}

export function scoredWindow(startAt, duration) {
  if (!(startAt >= 0) || !(duration > 0)) throw new Error("計時起點無效");
  return { start: startAt, stop: startAt + duration };
}

export function closingCue(elapsed, start, stop) {
  if (elapsed < start) return null;
  const remaining = stop - elapsed;
  if (remaining <= 0) return "停";
  const second = Math.ceil(remaining);
  return second <= 5 ? String(second) : "";
}
