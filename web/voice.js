let enabled = true;
let afterSpeech = () => {};
let speaking = 0;
let restoreType = null;

export function setAfterSpeech(fn) {
  afterSpeech = fn;
}

export function beginLoudSpeaker(session) {
  if (!session) return;
  if (speaking === 0) {
    restoreType = session.type || "play-and-record";
    try {
      session.type = "playback";
    } catch {
      restoreType = null;
    }
  }
  speaking += 1;
}

export function endLoudSpeaker(session) {
  if (speaking === 0) return;
  speaking -= 1;
  if (speaking > 0 || !session || !restoreType) return;
  try {
    session.type = restoreType;
  } catch {
    // 這個瀏覽器不能切回錄音模式，語音仍從喇叭播出。
  }
  restoreType = null;
}

function audioSession() {
  return globalThis.navigator?.audioSession;
}

function chineseVoice() {
  const voices = speechSynthesis.getVoices();
  return voices.find((voice) => voice.lang === "zh-TW")
    || voices.find((voice) => voice.lang.startsWith("zh"));
}

function utterance(text) {
  const spoken = new SpeechSynthesisUtterance(text);
  spoken.lang = "zh-TW";
  spoken.volume = 1;
  const voice = chineseVoice();
  if (voice) spoken.voice = voice;
  return spoken;
}

function speak(text) {
  if (!enabled || !text || !("speechSynthesis" in globalThis)) return Promise.resolve();
  const tokens = speak.tokens || (speak.tokens = { current: 0 });
  const token = ++tokens.current;
  beginLoudSpeaker(audioSession());
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      endLoudSpeaker(audioSession());
      if (token === tokens.current) afterSpeech();
      resolve();
    };
    const spoken = utterance(text);
    spoken.onend = done;
    spoken.onerror = done;
    const start = () => {
      if (token !== tokens.current) {
        done();
        return;
      }
      speechSynthesis.resume();
      speechSynthesis.speak(spoken);
    };
    speechSynthesis.resume();
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      speechSynthesis.cancel();
      setTimeout(start, 80);
    } else {
      start();
    }
    setTimeout(done, Math.min(8000, Math.max(1200, String(text).length * 280)));
  });
}

export function setVoiceEnabled(value) {
  enabled = value;
  if (!value && "speechSynthesis" in globalThis) speechSynthesis.cancel();
}

export function unlockVoice() {
  if (!("speechSynthesis" in globalThis)) return;
  const spoken = utterance(" ");
  speechSynthesis.resume();
  speechSynthesis.speak(spoken);
}

export function say(text) {
  speak(text);
}

export function speakAndWait(text) {
  return speak(text);
}
