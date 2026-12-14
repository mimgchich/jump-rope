let enabled = true;

function chineseVoice() {
  const voices = speechSynthesis.getVoices();
  return voices.find((voice) => voice.lang === "zh-TW")
    || voices.find((voice) => voice.lang.startsWith("zh"));
}

export function setVoiceEnabled(value) {
  enabled = value;
  if (!value) speechSynthesis.cancel();
}

export function unlockVoice() {
  if (!("speechSynthesis" in window)) return;
  const utterance = new SpeechSynthesisUtterance(" ");
  utterance.lang = "zh-TW";
  const voice = chineseVoice();
  if (voice) utterance.voice = voice;
  speechSynthesis.speak(utterance);
}

export function say(text) {
  if (!enabled || !text || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "zh-TW";
  const voice = chineseVoice();
  if (voice) utterance.voice = voice;
  speechSynthesis.speak(utterance);
}
