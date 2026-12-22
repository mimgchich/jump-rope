import { BOTH_ALGORITHM, calibration, calibrationBoth, count, countLandings, footPoint } from "./counter.js?v=land-4";
import { loadPose, readPose, resetPoseClock } from "./pose.js?v=heel-1";
import { isVideoFile, playableDuration, scoringWindowText, videoDownloadName, videoWindowFromName } from "./download.js?v=download-3";
import { footVerdicts, paintFootMarks, poseAt, successCounts } from "./marks.js?v=count-1";
import { deleteRun, listRuns, loadRun, saveReview, saveRun } from "./store.js?v=toe-1";
import { OPENING, announcement, closingCue, openingHold, scoredWindow } from "./cue.js?v=clock-1";
import { cameraVideo, openCapture, recorderMime } from "./record.js?v=camera-1";
import { say, setAfterSpeech, setVoiceEnabled, speakAndWait, unlockVoice } from "./voice.js?v=clock-1";

const $ = (id) => document.getElementById(id);
const home = $("home");
const session = $("session");
const results = $("results");
const preview = $("preview");
const replay = $("replay");
const overlay = $("overlay");

let duration = 30;
let method = "right";
let facing = "environment";
let shoe = 0.01;
let offset = 0;
let stream = null;
let recorder = null;
let chunks = [];
let samples = [];
let recent = [];
let baseline = null;
let recording = false;
let cancelled = false;
let frameId = 0;
let current = null;
let selected = 0;
let replayUrl = "";
let replayWatch = 0;
let liveCounts = null;
let liveGroups = [];
let liveCountAt = 0;
let markHandle = 0;
let markKind = "";

function show(page) {
  home.hidden = page !== "home";
  session.hidden = page !== "session";
  results.hidden = page !== "results";
}

function banner(text) {
  $("banner").hidden = !text;
  $("banner").textContent = text || "";
}

function bothMode(run = null) {
  return (run?.method || method) === "both";
}

function syncMethodCopy() {
  const both = document.querySelector("input[name=method]:checked")?.value === "both";
  $("mode-sub").textContent = both ? "一迴旋跑步跳 · 左右腳落地都計" : "一迴旋跑步跳 · 只計右腳完整起落";
  $("method-note").textContent = both
    ? "左右腳都穩定後會自動開始錄影。腳尖看不到時改看腳跟，並另起一段軌跡。抬起至少達到最小起伏，再落到最低點，才算一次落地。最低點區間到這隻腳向上達到最小起伏才結束。同一隻腳兩次落地相距不到 0.15 秒時，只計第一次。兩腳最低點區間重疊判雙腳同時落地，兩腳一起上下判雙腳跳。"
    : "把手機架好後站到鏡頭前。右腳尖穩定後會自動開始錄影，並播放倒數語音。";
  $("wrist-note").textContent = both
    ? "定位左右腳尖、腳跟和膝蓋。最低點區間內成功時，在腳邊顯示累加次數，失敗顯示✖。雙腳同時落地時，先落地的腳顯示 -1 並扣回 1 次。"
    : "影片留在這支手機，不會上傳。定位左右腳尖、腳跟和膝蓋。左腳、右腳和數字固定在畫面上方。成功時在腳邊顯示累加次數，失敗顯示✖。";
  $("session-hint").textContent = both
    ? "左右腳尖穩定後會自動開始，不必走回手機按鍵。"
    : "右腳尖穩定後會自動開始，不必走回手機按鍵。";
}

function settings() {
  duration = Number(document.querySelector("input[name=duration]:checked").value);
  method = document.querySelector("input[name=method]:checked").value;
  shoe = Number($("shoe").value) / 100;
  offset = Number($("offset").value);
  if (!(shoe >= 0.001 && shoe <= 0.1 && offset >= 0)) {
    throw new Error("最小起伏請填 0.1 至 10，起算秒數請填非負數。");
  }
}

let jumpStart = null;
let jumpStop = null;

function showCue(phase, spoken) {
  $("session-status").textContent = `${phase}  ${spoken}`.trim();
  $("cue").textContent = spoken || phase;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}


function footMarks(sample) {
  if (!sample) return null;
  return {
    left: footPoint(sample, "left"),
    right: footPoint(sample, "right"),
  };
}

function drawSample(sample) {
  const ctx = overlay.getContext("2d");
  const width = preview.videoWidth || 360;
  const height = preview.videoHeight || 640;
  if (overlay.width !== width || overlay.height !== height) {
    overlay.width = width;
    overlay.height = height;
  }
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  if (!sample) return;
  paintFootMarks(
    ctx,
    overlay.width,
    overlay.height,
    footMarks(sample),
    liveCounts,
    footVerdicts({ method, samples, groups: liveGroups }, {}, sample.t),
  );
  if (typeof baseline === "number") {
    ctx.strokeStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, baseline * overlay.height);
    ctx.lineTo(overlay.width, baseline * overlay.height);
    ctx.stroke();
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(0, (baseline - shoe) * overlay.height);
    ctx.lineTo(overlay.width, (baseline - shoe) * overlay.height);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function stopStream() {
  if (frameId) cancelAnimationFrame(frameId);
  frameId = 0;
  const current = stream;
  stream = null;
  current?.getTracks().forEach((track) => track.stop());
  preview.srcObject = null;
}

function attachPreview(source) {
  const tracks = source.getVideoTracks();
  preview.srcObject = new MediaStream(tracks.length ? tracks : source.getTracks());
  preview.muted = true;
  return preview.play();
}

function fail(message) {
  stopStream();
  recording = false;
  show("home");
  banner(message);
  say("");
}

async function refreshHistory() {
  const runs = await listRuns();
  $("history").replaceChildren();
  $("history-empty").hidden = runs.length > 0;
  for (const run of runs) {
    const item = document.createElement("li");
    item.className = "history-row";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "open-run";
    const label = `${run.created} · ${run.duration.toFixed(1)} 秒 · ${run.method === "both" ? "左右腳" : "右腳"} ${run.counted} 次`;
    button.textContent = label;
    button.addEventListener("click", () => openRun(run.id));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-run";
    remove.textContent = "刪除";
    remove.setAttribute("aria-label", `刪除 ${label}`);
    remove.addEventListener("click", () => removeRun(run.id, label));
    item.append(button, remove);
    $("history").append(item);
  }
}

async function removeRun(id, label) {
  if (!window.confirm(`要刪除這筆紀錄嗎？\n${label}\n影片和次數都會刪掉。`)) return;
  try {
    await deleteRun(id);
    if (current?.id === id) {
      if (replayUrl) URL.revokeObjectURL(replayUrl);
      replayUrl = "";
      replay.removeAttribute("src");
      replay.load();
      current = null;
    }
    banner("已刪除這筆紀錄。");
    await refreshHistory();
  } catch (error) {
    banner(error.message || "無法刪除這筆紀錄。");
  }
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p / 100;
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (1 - (index - lo)) + sorted[hi] * (index - lo);
}

async function finish(run) {
  run.method = run.method || method;
  const toes = run.samples.filter((sample) => sample.t >= run.start && sample.t < run.stop && sample.toe);
  if (toes.length < 5) throw new Error("右腳尖定位不足。請固定鏡頭，讓全身與鞋尖入鏡。");
  if (bothMode(run)) {
    const leftToes = run.samples.filter((sample) => sample.t >= run.start && sample.t < run.stop && footPoint(sample, "left"));
    if (leftToes.length < 5) throw new Error("左腳尖定位不足。請固定鏡頭，讓兩腳鞋尖都入鏡。");
    run.algorithm = BOTH_ALGORITHM;
    run.groups = countLandings(run.samples, run.shoe, run.start, run.stop);
  } else {
    if (run.baseline == null) {
      const still = run.samples.filter((sample) => sample.t >= run.start - 0.6 && sample.t < run.start);
      run.baseline = calibration(still);
      if (run.baseline == null) run.baseline = percentile(toes.map((sample) => sample.toe[1]), 94);
    }
    run.groups = count(run.samples, run.baseline, run.shoe, run.start, run.stop);
  }
  let id = null;
  try {
    id = await saveRun(run);
  } catch (error) {
    banner("這次次數已算出，但手機儲存失敗，因此不能回放或留下紀錄。");
  }
  await openRun(id, run, true);
}

function selectedFacing() {
  return document.querySelector("input[name=camera]:checked")?.value === "user" ? "user" : "environment";
}

function syncCameraButton() {
  const button = $("switch-camera");
  button.hidden = recording;
  button.textContent = facing === "user" ? "改用後鏡頭" : "改用前鏡頭";
}

async function requestCamera(mode) {
  const request = (constraints) => navigator.mediaDevices.getUserMedia(constraints);
  try {
    return await openCapture(request, cameraVideo(mode, true));
  } catch (error) {
    if (error.name !== "OverconstrainedError" && error.name !== "NotFoundError") throw error;
    return openCapture(request, cameraVideo(mode, false));
  }
}

function watchCamera() {
  const loop = () => {
    if (cancelled || !stream) return;
    if (preview.readyState >= 2) {
      const sample = readPose(preview, frameId, performance.now() / 1000);
      recent.push(sample);
      if (recent.length > 8) recent.shift();
      const ready = bothMode() ? calibrationBoth(recent) : calibration(recent);
      if (!recording) {
        if (ready == null) {
          $("session-status").textContent = bothMode()
            ? "請重新站穩，確認左右腳尖都在畫面內"
            : "請重新站穩，確認右腳尖在畫面內";
        } else {
          baseline = ready;
          drawSample(sample);
          startRecord();
          return;
        }
      }
      drawSample(sample);
    }
    frameId = requestAnimationFrame(loop);
  };
  loop();
}

async function openCamera() {
  banner("");
  try {
    settings();
  } catch (error) {
    banner(error.message);
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    banner("這個瀏覽器不能開啟鏡頭。請改用 Safari 或 Chrome，或從相簿選影片。");
    return;
  }
  facing = selectedFacing();
  show("session");
  $("session-status").textContent = "正在載入模型與鏡頭…";
  $("cue").textContent = "";
  $("progress").value = 0;
  cancelled = false;
  recording = false;
  samples = [];
  recent = [];
  baseline = null;
  liveCounts = null;
  liveGroups = [];
  syncCameraButton();
  unlockVoice();
  const opening = requestCamera(facing);
  try {
    await loadPose();
    resetPoseClock();
    stream = await opening;
    await attachPreview(stream);
  } catch (error) {
    opening.then((late) => late.getTracks().forEach((track) => track.stop())).catch(() => {});
    fail(error.name === "NotAllowedError"
      ? "需要允許相機權限，才能在頁面裡錄影。你仍可從相簿選影片。"
      : error.name === "NotFoundError"
        ? "找不到可用鏡頭。請確認相機權限，或從相簿選影片。"
        : "無法開啟鏡頭。請改用 Safari 或 Chrome，或從相簿選影片。");
    return;
  }
  $("session-status").textContent = bothMode() ? "等候左右腳尖定位…" : "等候右腳尖定位…";
  watchCamera();
}

async function switchCamera() {
  if (recording || cancelled || !stream) return;
  const next = facing === "user" ? "environment" : "user";
  $("switch-camera").disabled = true;
  stopStream();
  recent = [];
  baseline = null;
  $("session-status").textContent = "正在切換鏡頭…";
  try {
    stream = await requestCamera(next);
    facing = next;
    const choice = document.querySelector(`input[name=camera][value="${next}"]`);
    if (choice) choice.checked = true;
    await attachPreview(stream);
    syncCameraButton();
    $("session-status").textContent = bothMode() ? "等候左右腳尖定位…" : "等候右腳尖定位…";
    watchCamera();
  } catch (error) {
    fail(error.name === "NotAllowedError"
      ? "需要允許相機權限，才能在頁面裡錄影。你仍可從相簿選影片。"
      : "無法切換鏡頭。請改選另一個鏡頭，或從相簿選影片。");
  } finally {
    $("switch-camera").disabled = false;
  }
}

function createRecorder(source) {
  const mime = recorderMime(source.getAudioTracks().length > 0);
  if (!mime) return new MediaRecorder(source);
  try {
    return new MediaRecorder(source, { mimeType: mime });
  } catch {
    return new MediaRecorder(source);
  }
}

function armRecorder(source, shouldFinish = () => true) {
  const created = createRecorder(source);
  recorder = created;
  let closed = false;
  const finishOnce = () => {
    if (closed || recorder !== created) return;
    if (!shouldFinish()) return;
    closed = true;
    finishRecording().catch((error) => fail(error.message));
  };
  created.ondataavailable = (event) => {
    if (event.data?.size) chunks.push(event.data);
  };
  created.onstop = finishOnce;
  created.onerror = () => {
    if (recorder !== created) return;
    if (created.state !== "inactive") {
      try {
        created.stop();
      } catch {
        finishOnce();
      }
    }
  };
  try {
    created.start(1000);
  } catch {
    try {
      created.start();
    } catch (error) {
      if (recorder === created) recorder = null;
      throw error;
    }
  }
  return created;
}

function updateLiveCounts(elapsed) {
  liveCountAt = elapsed;
  if (jumpStart == null || samples.length < 4) {
    liveCounts = null;
    return;
  }
  const last = samples[samples.length - 1].t;
  const stop = Math.min(jumpStop ?? last + 0.001, last + 0.001);
  if (!(stop > jumpStart)) {
    liveCounts = null;
    return;
  }
  try {
    const groups = bothMode()
      ? countLandings(samples, shoe, jumpStart, stop)
      : count(samples, baseline, shoe, jumpStart, stop);
    liveGroups = groups;
    liveCounts = successCounts({ method, samples, groups }, {}, last);
  } catch {
    // 這段樣本還沒形成可計的起落，沿用上一次顯示的次數。
  }
}

function startRecord() {
  if (!baseline || recording) return;
  if (!window.MediaRecorder) {
    banner("這個瀏覽器不能在頁面裡錄影。請改從相簿選已拍好的影片。");
    return;
  }
  chunks = [];
  samples = [];
  liveCounts = null;
  liveGroups = [];
  liveCountAt = 0;
  const began = performance.now();
  const elapsedNow = () => (performance.now() - began) / 1000;
  const timeToStop = () => cancelled || (jumpStop != null && elapsedNow() >= jumpStop + 1 - 0.05);
  let recorderRestarts = 0;
  try {
    recorder = armRecorder(stream, timeToStop);
  } catch {
    fail("這個瀏覽器不能在頁面裡錄影。請改從相簿選已拍好的影片。");
    return;
  }
  recording = true;
  syncCameraButton();
  jumpStart = null;
  jumpStop = null;
  let closingSpoken = "";
  const tick = () => {
    if (cancelled) return;
    const elapsed = elapsedNow();
    if (jumpStart == null) {
      $("session-hint").textContent = "準備階段不計入。聽到「開始」後才計算這一段。";
    } else {
      const spoken = closingCue(elapsed, jumpStart, jumpStop);
      const remaining = Math.max(0, jumpStop - elapsed);
      $("session-status").textContent = spoken === "停"
        ? "收尾錄影  停"
        : `計時中  ${String(Math.ceil(remaining)).padStart(2, "0")} 秒`;
      if (spoken) $("cue").textContent = spoken;
      $("session-hint").textContent = bothMode()
        ? "只計「開始」到「停」之間的左右腳落地。"
        : "只計「開始」到「停」之間完整的右腳起落。";
      if (spoken && spoken !== closingSpoken) {
        say(spoken);
        closingSpoken = spoken;
      }
    }
    if (preview.readyState >= 2) {
      const sample = readPose(preview, samples.length, elapsed);
      if (!samples.length || sample.t > samples[samples.length - 1].t) samples.push(sample);
      if (jumpStart != null && elapsed - liveCountAt >= 0.1) updateLiveCounts(elapsed);
      drawSample(sample);
    }
    const end = jumpStop == null ? duration + 12 : jumpStop + 1;
    $("progress").value = Math.min(100, 100 * elapsed / end);
    if (recorder?.state !== "recording" && !timeToStop()) {
      const live = stream?.getVideoTracks().some((track) => track.readyState === "live");
      if (live && recorderRestarts < 2) {
        recorderRestarts += 1;
        try {
          recorder = armRecorder(stream, timeToStop);
        } catch {
          // 鏡頭還在，這一段仍等到「開始」之後的預定時間才結束。
        }
      }
    }
    if (timeToStop() && jumpStop != null) {
      try {
        if (recorder && recorder.state !== "inactive") recorder.stop();
        else finishRecording().catch((error) => fail(error.message));
      } catch {
        finishRecording().catch((error) => fail(error.message));
      }
      return;
    }
    frameId = requestAnimationFrame(tick);
  };
  if (frameId) cancelAnimationFrame(frameId);
  tick();
  speakOpening(elapsedNow);
}

async function speakOpening(elapsedNow) {
  showCue("準備", announcement(duration));
  await speakAndWait(announcement(duration), { minimumMs: 2200, maximumMs: 5000 });
  for (const word of OPENING) {
    if (cancelled || !recording) return;
    showCue(word === "開始" ? "開始" : "預備倒數", word);
    await speakAndWait(word, { minimumMs: openingHold(word), maximumMs: 2000 });
    if (word !== "開始" || cancelled || !recording) continue;
    const window = scoredWindow(elapsedNow(), duration);
    jumpStart = window.start;
    jumpStop = window.stop;
    return;
  }
}

async function finishRecording() {
  recording = false;
  if (cancelled) {
    stopStream();
    show("home");
    return;
  }
  stopStream();
  $("session-status").textContent = "錄影完成，正在整理次數…";
  const blob = new Blob(chunks, { type: recorder.mimeType || "video/mp4" });
  if (jumpStart == null) {
    fail("還沒聽到「開始」，這段準備不計入。");
    return;
  }
  await finish({
    name: "鏡頭錄影",
    start: jumpStart,
    stop: jumpStop,
    baseline,
    shoe,
    method,
    samples,
    groups: [],
    video: blob,
  });
}

function waitFor(video, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      video.removeEventListener(event, ok);
      video.removeEventListener("error", bad);
      reject(new Error("影片讀取逾時。請改選手機相簿裡可播放的影片。"));
    }, 8000);
    const ok = () => {
      clearTimeout(timer);
      video.removeEventListener(event, ok);
      video.removeEventListener("error", bad);
      resolve();
    };
    const bad = () => {
      clearTimeout(timer);
      video.removeEventListener(event, ok);
      video.removeEventListener("error", bad);
      reject(new Error("影片無法解碼。請改選手機相簿裡的影片。"));
    };
    video.addEventListener(event, ok, { once: true });
    video.addEventListener("error", bad, { once: true });
  });
}

async function analyzeFile(file) {
  banner("");
  unlockVoice();
  const namedWindow = videoWindowFromName(file?.name);
  if (namedWindow) {
    const methodInput = document.querySelector(`input[name=method][value="${namedWindow.method}"]`);
    if (methodInput) methodInput.checked = true;
    $("offset").value = namedWindow.start.toFixed(2);
    const span = namedWindow.stop - namedWindow.start;
    const choices = [...document.querySelectorAll("input[name=duration]")];
    const nearest = choices.reduce((best, input) => (
      Math.abs(Number(input.value) - span) < Math.abs(Number(best.value) - span) ? input : best
    ));
    nearest.checked = true;
    syncMethodCopy();
  }
  try {
    settings();
  } catch (error) {
    banner(error.message);
    return;
  }
  if (!isVideoFile(file)) {
    banner("請選擇一段影片。下載回來的檔若在「檔案」裡，請從檔案選取。");
    return;
  }
  show("session");
  $("session-status").textContent = "正在載入模型與影片…";
  $("session-hint").textContent = "正在這支手機裡逐格分析，影片不會上傳。";
  $("cue").textContent = "";
  cancelled = false;
  const url = URL.createObjectURL(file);
  preview.srcObject = null;
  preview.src = url;
  preview.muted = true;
  preview.playsInline = true;
  preview.load();
  const videoReady = preview.play().catch(() => {});
  try {
    await videoReady;
    if (preview.readyState < 1) await waitFor(preview, "loadedmetadata");
    preview.pause();
    await loadPose();
    resetPoseClock();
    const start = namedWindow ? namedWindow.start : offset;
    const stop = namedWindow ? namedWindow.stop : offset + duration;
    const length = playableDuration(preview.duration, stop + 1);
    if (start >= length) throw new Error("起算時間超出影片，請調整起算秒數。");
    const scoredStop = Math.min(stop, length);
    const from = Math.max(0, start - 0.8);
    const collected = [];
    const until = Math.min(length, scoredStop + 1);
    const step = 1 / 30;
    for (let t = from; t <= until + 0.001; t += step) {
      if (cancelled) break;
      const target = Math.min(t, length);
      if (Math.abs(preview.currentTime - target) > 0.001) {
        preview.currentTime = target;
        await waitFor(preview, "seeked");
      }
      const at = preview.currentTime;
      if (!collected.length || at > collected[collected.length - 1].t) {
        collected.push(readPose(preview, collected.length, at));
      }
      $("session-status").textContent = `分析影片 · ${at.toFixed(1)} / ${until.toFixed(1)} 秒`;
      $("progress").value = Math.min(100, 100 * at / Math.max(until, 0.001));
    }
    if (cancelled) {
      URL.revokeObjectURL(url);
      show("home");
      return;
    }
    await finish({
      name: file.name || "相簿影片",
      start,
      stop: scoredStop,
      baseline: null,
      shoe,
      method,
      samples: collected,
      groups: [],
      video: file,
    });
  } catch (error) {
    fail(error.message || "無法完成分析。");
  } finally {
    preview.removeAttribute("src");
    preview.load();
    URL.revokeObjectURL(url);
  }
}

function outcomes(run, reviews) {
  return run.groups.map((group, index) => reviews[index] ?? (!group.reason && group.adjust !== -1));
}

function drawTraces(run, group) {
  const canvas = $("traces");
  const ctx = canvas.getContext("2d");
  canvas.width = canvas.clientWidth || 360;
  canvas.height = 120;
  ctx.fillStyle = "#102b37";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!group) return;
  const slice = run.samples.slice(group.begin, group.end + 1);
  const series = [
    [slice.map((sample) => footPoint(sample, "left")?.[1]), "#ff8ad4"],
    [slice.map((sample) => footPoint(sample, "right")?.[1]), "#6effbd"],
  ];
  series.forEach(([values, color], row) => {
    const known = values.filter((value) => value != null);
    if (known.length < 2) return;
    const min = Math.min(...known);
    const max = Math.max(...known);
    ctx.strokeStyle = color;
    ctx.beginPath();
    values.forEach((value, index) => {
      if (value == null) return;
      const x = 8 + (canvas.width - 16) * index / Math.max(values.length - 1, 1);
      const y = 12 + row * 36 + 28 * (max === min ? 0.5 : (value - min) / (max - min));
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });
}

function failureReason(group, review) {
  if (review === false) return group.reason ? `${group.reason}；人工確認失敗` : "人工確認失敗";
  if (group.adjust === -1) return "雙腳同時落地，次數扣1";
  return group.reason || "未達成功條件";
}

function syncReplayButton(run) {
  const button = $("replay-group");
  if (!run?.groups.length) {
    button.hidden = true;
    return;
  }
  button.hidden = false;
  button.disabled = !replayUrl;
  button.textContent = replayUrl
    ? `重播第 ${selected + 1} 組影片`
    : "這次沒有可重播的影片";
}

function renderResults() {
  const { run, reviews } = current;
  const ok = outcomes(run, reviews);
  const counted = ok.filter(Boolean).length;
  const both = bothMode(run);
  $("score-single").hidden = both;
  $("score-both").hidden = !both;
  if (both) {
    const tally = (foot, success) => run.groups.filter((group, index) => group.foot === foot && ok[index] === success).length;
    $("ok-left").textContent = String(tally("left", true));
    $("ok-right").textContent = String(tally("right", true));
    $("ok-total").textContent = String(counted);
    $("bad-left").textContent = String(tally("left", false));
    $("bad-right").textContent = String(tally("right", false));
    $("bad-total").textContent = String(run.groups.length - counted);
  } else {
    $("score-total").textContent = String(run.groups.length);
    $("score-counted").textContent = String(counted);
    $("score-held").textContent = String(run.groups.length - counted);
  }
  const active = run.samples.filter((sample) => sample.t >= run.start && sample.t < run.stop);
  $("result-title").textContent = bothMode(run) ? "左右腳計次" : "右腳計次";
  const seen = bothMode(run)
    ? active.filter((sample) => footPoint(sample, "left") && footPoint(sample, "right")).length
    : active.filter((sample) => sample.toe).length;
  const coverage = seen / Math.max(active.length, 1);
  const toeName = bothMode(run) ? "左右腳尖" : "右腳尖";
  $("coverage").textContent = `${toeName}可見率 ${Math.round(coverage * 100)}% · ${coverage < 0.9 ? "可能漏計，請覆核" : "點選組別查看曲線"}`;
  $("groups").replaceChildren();
  run.groups.forEach((group, index) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const kept = ok[index];
    button.className = kept ? "kept" : "held";
    const status = kept ? "成功" : reviews[index] === false || group.reason ? "失敗" : "待確認";
    const reason = kept ? "" : ` · ${failureReason(group, reviews[index])}`;
    const foot = group.foot === "left" ? "左腳  " : group.foot === "right" ? "右腳  " : "";
    button.textContent = `#${String(index + 1).padStart(3, "0")}  ${foot}${run.samples[group.end].t.toFixed(2)} 秒  ${status}${reason}`;
    button.addEventListener("click", () => {
      selected = index;
      renderResults();
    });
    item.append(button);
    $("groups").append(item);
  });
  syncReplayButton(run);
  const group = run.groups[selected];
  const detail = $("group-detail");
  if (!group) {
    detail.classList.remove("failed");
    detail.textContent = "沒有辨識到完整的右腳起落。請檢查入鏡範圍、起算時間及最小起伏。";
    drawTraces(run, null);
    return counted;
  }
  const kept = ok[selected];
  const reason = kept ? "" : `失敗原因：${failureReason(group, reviews[selected])}。`;
  detail.classList.toggle("failed", !kept);
  const foot = group.foot === "left" ? "左腳 · " : group.foot === "right" ? "右腳 · " : "";
  detail.textContent = bothMode(run)
    ? `第 ${selected + 1} 組 · ${foot}落地 ${run.samples[group.end].t.toFixed(2)} 秒。原判：${group.reason || "成功"}。${reason}`
    : `第 ${selected + 1} 組 · ${run.samples[group.begin].t.toFixed(2)} – ${run.samples[group.end].t.toFixed(2)} 秒。起跳 ${run.samples[group.takeoff].t.toFixed(2)} 秒。原判：${group.reason || "成功"}。${reason}`;
  drawTraces(run, group);
  showGroupFrame(run, group);
  return counted;
}

function showGroupFrame(run, group) {
  const begin = run.samples[group.begin]?.t;
  if (!Number.isFinite(begin) || !replayUrl) {
    drawReplayMarks();
    return;
  }
  const seek = () => {
    if (!replay.paused || replay.readyState < 2) return;
    if (Math.abs(replay.currentTime - begin) > 0.01) replay.currentTime = begin;
    drawReplayMarks();
  };
  if (replay.readyState >= 2) seek();
  else replay.addEventListener("loadeddata", seek, { once: true });
}

function cancelMarkLoop() {
  if (!markHandle) return;
  if (markKind === "video" && replay.cancelVideoFrameCallback) replay.cancelVideoFrameCallback(markHandle);
  else cancelAnimationFrame(markHandle);
  markHandle = 0;
  markKind = "";
}

function drawReplayMarks(mediaTime) {
  const canvas = $("marks");
  const width = replay.clientWidth || replay.videoWidth || 360;
  const height = replay.clientHeight || replay.videoHeight || 480;
  if (!width || !height) return;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const run = current?.run;
  if (!run) return;
  const time = Number.isFinite(mediaTime) ? mediaTime : replay.currentTime;
  paintFootMarks(
    ctx,
    canvas.width,
    canvas.height,
    poseAt(run.samples, time),
    successCounts(run, current.reviews, time),
    footVerdicts(run, current.reviews, time),
  );
}

function scheduleMarks() {
  cancelMarkLoop();
  const loop = (time) => {
    drawReplayMarks(time);
    if (replay.paused || replay.ended) {
      markHandle = 0;
      markKind = "";
      return;
    }
    queueMarks();
  };
  const queueMarks = () => {
    if (typeof replay.requestVideoFrameCallback === "function") {
      markKind = "video";
      markHandle = replay.requestVideoFrameCallback((_, metadata) => loop(metadata.mediaTime));
    } else {
      markKind = "frame";
      markHandle = requestAnimationFrame(() => loop(replay.currentTime));
    }
  };
  queueMarks();
}

async function openRun(id, fallback = null, announce = false) {
  stopStream();
  let run = fallback;
  let reviews = {};
  if (id != null) {
    const loaded = await loadRun(id);
    run = loaded.run;
    reviews = loaded.reviews;
  }
  current = { id, run, reviews };
  selected = 0;
  if (replayUrl) URL.revokeObjectURL(replayUrl);
  replayUrl = run.video ? URL.createObjectURL(run.video) : "";
  replay.muted = false;
  replay.volume = 1;
  replay.src = replayUrl;
  show("results");
  const counted = renderResults();
  const text = bothMode(run)
    ? `左腳成功 ${$("ok-left").textContent} 次，右腳成功 ${$("ok-right").textContent} 次，共成功 ${$("ok-total").textContent} 次。左腳失敗 ${$("bad-left").textContent} 次，右腳失敗 ${$("bad-right").textContent} 次，共失敗 ${$("bad-total").textContent} 次`
    : `右腳成功 ${counted} 次`;
  $("result-voice").textContent = text;
  syncDownload();
  if (announce) say(text);
}

function syncDownload() {
  const run = current?.run;
  const video = run?.video;
  const windowNote = $("window-note");
  const text = scoringWindowText(run);
  windowNote.hidden = !text;
  windowNote.textContent = text;
  const button = $("download");
  const note = $("download-note");
  button.hidden = !video;
  note.hidden = !video || !text;
  if (!video || !text) return;
  note.textContent = `${text}。下載檔名使用這兩個秒數。傳回這支手機後，用「從相簿或檔案選影片」選同一個檔，會從同一秒開始、同一秒結束。`;
}

async function downloadVideo() {
  const run = current?.run;
  const video = run?.video;
  if (!video) {
    banner("這次沒有可下載的影片。");
    return;
  }
  const file = new File([video], videoDownloadName(run), { type: video.type || "video/mp4" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function review(ok) {
  if (!current?.run.groups.length) return;
  current.reviews[selected] = ok;
  if (current.id != null) await saveReview(current.id, selected, ok);
  renderResults();
  await refreshHistory();
}

$("voice").addEventListener("change", (event) => setVoiceEnabled(event.target.checked));
document.querySelectorAll("input[name=method]").forEach((input) => {
  input.addEventListener("change", syncMethodCopy);
});
syncMethodCopy();
$("open-camera").addEventListener("click", openCamera);
$("switch-camera").addEventListener("click", switchCamera);
$("cancel").addEventListener("click", () => {
  cancelled = true;
  if (recorder && recorder.state !== "inactive") recorder.stop();
  stopStream();
  preview.pause();
  show("home");
  say("");
});
$("album").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (file) analyzeFile(file);
});
$("back-home").addEventListener("click", async () => {
  replay.pause();
  stopReplayWatch();
  show("home");
  await refreshHistory();
});
setAfterSpeech(() => {
  if (stream) preview.play().catch(() => {});
});
preview.addEventListener("pause", () => {
  if (!stream) return;
  preview.play().catch(() => {});
});
replay.addEventListener("play", scheduleMarks);
replay.addEventListener("seeked", () => drawReplayMarks(replay.currentTime));
replay.addEventListener("pause", () => {
  cancelMarkLoop();
  drawReplayMarks(replay.currentTime);
});
replay.addEventListener("timeupdate", () => {
  if (replay.paused) drawReplayMarks(replay.currentTime);
});
$("download").addEventListener("click", () => downloadVideo().catch((error) => banner(error.message || "無法下載影片。")));
$("accept").addEventListener("click", () => review(true));
$("reject").addEventListener("click", () => review(false));
$("slow").addEventListener("click", () => {
  const group = current?.run.groups[selected];
  if (!group || !replayUrl) return;
  stopReplayWatch();
  replay.playbackRate = 0.25;
  const begin = current.run.samples[group.begin].t;
  const jump = () => {
    if (Math.abs(replay.currentTime - begin) > 0.04) replay.currentTime = begin;
  };
  playReplay();
  if (!replay.paused && replay.readyState >= 2) jump();
  else replay.addEventListener("playing", jump, { once: true });
});

let replayStartHandler = null;

function playReplay() {
  replay.muted = false;
  replay.volume = 1;
  const started = replay.play();
  if (started && typeof started.catch === "function") started.catch(() => {});
}

function stopReplayWatch() {
  if (replayWatch) cancelAnimationFrame(replayWatch);
  replayWatch = 0;
  if (replayStartHandler) {
    replay.removeEventListener("seeked", replayStartHandler);
    replayStartHandler = null;
  }
}

$("replay-group").addEventListener("click", () => {
  const group = current?.run.groups[selected];
  if (!group || !replayUrl) return;
  stopReplayWatch();
  replay.playbackRate = 1;
  const begin = current.run.samples[group.begin].t;
  const stopAt = current.run.samples[group.end].t;
  const startLimit = Math.min(begin + 0.25, (begin + stopAt) / 2);
  let sawStart = false;
  let seekStarted = 0;
  const jump = () => {
    seekStarted = performance.now();
    if (Math.abs(replay.currentTime - begin) > 0.04) replay.currentTime = begin;
  };
  replayStartHandler = () => {
    if (replay.currentTime > startLimit) return;
    sawStart = true;
    if (replay.paused) playReplay();
  };
  replay.addEventListener("seeked", replayStartHandler);
  const watch = () => {
    if (replay.seeking && seekStarted && performance.now() - seekStarted > 900) {
      seekStarted = performance.now();
      playReplay();
      replay.currentTime = begin;
    }
    if (!replay.seeking && replay.currentTime <= startLimit) sawStart = true;
    if (!sawStart || replay.seeking || replay.currentTime < stopAt) {
      replayWatch = requestAnimationFrame(watch);
      return;
    }
    replay.pause();
    stopReplayWatch();
  };
  playReplay();
  if (!replay.paused && replay.readyState >= 2) jump();
  else replay.addEventListener("playing", jump, { once: true });
  replayWatch = requestAnimationFrame(watch);
});

refreshHistory().catch(() => {
  $("history-empty").textContent = "這支瀏覽器目前不能保存紀錄。";
});
