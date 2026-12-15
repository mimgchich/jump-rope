const CUES = {
  "三十秒一迴旋跑步跳": "30.wav",
  "一分鐘一迴旋跑步跳": "60.wav",
  "二分鐘一迴旋跑步跳": "120.wav",
  "5": "5.wav",
  "4": "4.wav",
  "3": "3.wav",
  "2": "2.wav",
  "1": "1.wav",
  "開始": "start.wav",
  "停": "stop.wav",
};

let enabled = true;
let player = null;

export function cueFile(text) {
  return CUES[text] || "";
}

function cueUrl(text) {
  const file = cueFile(text);
  return file ? new URL(`./cues/${file}`, import.meta.url).href : "";
}

export function unlockCues() {
  const url = cueUrl("1");
  if (!url) return;
  if (!player) player = new Audio();
  player.src = url;
  player.muted = true;
  const restore = () => {
    player.pause();
    player.currentTime = 0;
    player.muted = false;
  };
  const started = player.play();
  if (started && typeof started.then === "function") started.then(restore).catch(restore);
  else restore();
}

export function stopCues() {
  if (!player) return;
  player.onended = null;
  player.pause();
  player.currentTime = 0;
}

export function playCue(text) {
  const url = enabled ? cueUrl(text) : "";
  if (!url) return;
  if (!player) player = new Audio();
  player.muted = false;
  player.pause();
  player.src = url;
  const started = player.play();
  if (started && typeof started.catch === "function") started.catch(() => {});
}

export function playCueAndWait(text) {
  if (!enabled || !cueFile(text)) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    playCue(text);
    if (!player) {
      finish();
      return;
    }
    player.onended = finish;
    player.onerror = finish;
    setTimeout(finish, 4000);
  });
}

function chineseVoice() {
  const voices = speechSynthesis.getVoices();
  return voices.find((voice) => voice.lang === "zh-TW")
    || voices.find((voice) => voice.lang.startsWith("zh"));
}

export function setVoiceEnabled(value) {
  enabled = value;
  if (!value) {
    stopCues();
    if ("speechSynthesis" in globalThis) speechSynthesis.cancel();
  }
}

export function unlockVoice() {
  if (!("speechSynthesis" in window)) return;
  const utterance = new SpeechSynthesisUtterance(" ");
  utterance.lang = "zh-TW";
  const voice = chineseVoice();
  if (voice) utterance.voice = voice;
  speechSynthesis.speak(utterance);
}

function utterance(text) {
  const spoken = new SpeechSynthesisUtterance(text);
  spoken.lang = "zh-TW";
  const voice = chineseVoice();
  if (voice) spoken.voice = voice;
  return spoken;
}

export function say(text) {
  if (!enabled || !text || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance(text));
}

export function speakAndWait(text) {
  if (!enabled || !text || !("speechSynthesis" in window)) return Promise.resolve();
  speechSynthesis.cancel();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const spoken = utterance(text);
    spoken.onend = finish;
    spoken.onerror = finish;
    speechSynthesis.speak(spoken);
    setTimeout(finish, Math.min(8000, Math.max(1600, text.length * 280)));
  });
}
