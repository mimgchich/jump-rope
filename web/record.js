const WITH_AUDIO = ["video/mp4", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"];
const VIDEO_ONLY = ["video/mp4", "video/webm;codecs=vp8", "video/webm;codecs=vp9", "video/webm"];

export function recorderMime(hasAudio, isSupported) {
  const supported = isSupported || ((type) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type));
  return (hasAudio ? WITH_AUDIO : VIDEO_ONLY).find((type) => supported(type)) || "";
}

export function cameraVideo(facing, exact = true) {
  const mode = facing === "user" ? "user" : "environment";
  return {
    facingMode: exact ? { exact: mode } : { ideal: mode },
    width: { ideal: 1280 },
    height: { ideal: 720 },
  };
}

export function openCapture(request, video) {
  return request({ audio: false, video });
}
