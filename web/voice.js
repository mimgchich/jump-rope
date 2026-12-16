let enabled = true;

function chineseVoice() {
  const voices = speechSynthesis.getVoices();
  return voices.find((voice) => voice.lang === "zh-TW")
    || voices.find((voice) => voice.lang.startsWith("zh"));
}

export function setVoiceEnabled(value) {
  enabled = value;
  if (!value && "speechSynthesis" in globalThis) speechSynthesis.cancel();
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
  spoken.volume = 1;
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
