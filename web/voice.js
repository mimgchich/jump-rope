let enabled = true;
let afterSpeech = () => {};

export function setAfterSpeech(fn) {
  afterSpeech = fn;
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

function speak(text, options = {}) {
  if (!enabled || !text || !("speechSynthesis" in globalThis)) return Promise.resolve();
  const minimumMs = options.minimumMs || 0;
  const maximumMs = options.maximumMs || Math.min(8000, Math.max(1200, String(text).length * 280));
  const tokens = speak.tokens || (speak.tokens = { current: 0 });
  const token = ++tokens.current;
  const begun = performance.now();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      const remain = minimumMs - (performance.now() - begun);
      if (remain > 30) {
        setTimeout(done, remain);
        return;
      }
      settled = true;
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
    setTimeout(done, Math.max(maximumMs, minimumMs));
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

export function speakAndWait(text, options) {
  return speak(text, options);
}
