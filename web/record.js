export const HEARD_AUDIO = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

const WITH_AUDIO = ["video/mp4", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"];
const VIDEO_ONLY = ["video/mp4", "video/webm;codecs=vp8", "video/webm;codecs=vp9", "video/webm"];

export function recorderMime(hasAudio, isSupported) {
  const supported = isSupported || ((type) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type));
  return (hasAudio ? WITH_AUDIO : VIDEO_ONLY).find((type) => supported(type)) || "";
}

export function holdSpeakerWithMic(session = globalThis.navigator?.audioSession) {
  if (!session) return false;
  try {
    session.type = "play-and-record";
    return session.type === "play-and-record";
  } catch {
    return false;
  }
}

export async function openCapture(request, video) {
  try {
    return await request({ audio: HEARD_AUDIO, video });
  } catch {
    try {
      return await request({ audio: true, video });
    } catch {
      return request({ audio: false, video });
    }
  }
}

export function dropAudio(source) {
  source.getAudioTracks().forEach((track) => {
    source.removeTrack(track);
    track.stop();
  });
}
