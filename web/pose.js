import { FilesetResolver, PoseLandmarker } from "./vendor/vision_bundle.mjs";

let landmarker = null;
let lastMs = -1;

function asset(path) {
  return new URL(path, import.meta.url).href;
}

export async function loadPose() {
  if (landmarker) return landmarker;
  const vision = await FilesetResolver.forVisionTasks(asset("./vendor/wasm"));
  const options = {
    runningMode: "VIDEO",
    numPoses: 1,
    baseOptions: { modelAssetPath: asset("./models/pose_landmarker_full.task") },
  };
  try {
    landmarker = await PoseLandmarker.createFromOptions(vision, {
      ...options,
      baseOptions: { ...options.baseOptions, delegate: "GPU" },
    });
  } catch (error) {
    landmarker = await PoseLandmarker.createFromOptions(vision, {
      ...options,
      baseOptions: { ...options.baseOptions, delegate: "CPU" },
    });
  }
  return landmarker;
}

function point(landmarks, index, minimum = 0.5) {
  const mark = landmarks?.[index];
  if (!mark || mark.visibility < minimum || mark.presence < 0.5) return null;
  if (mark.x < 0 || mark.x > 1 || mark.y < 0 || mark.y > 1) return null;
  return [mark.x, mark.y];
}

export function resetPoseClock() {
  lastMs = -1;
}

export function sampleFromMarks(marks, frame, t, { hands = true } = {}) {
  const toe = point(marks, 32, 0.35);
  const leftToe = point(marks, 31, 0.35);
  const rightAnkle = point(marks, 28, 0.35);
  const leftAnkle = point(marks, 27, 0.35);
  const knee = point(marks, 26, 0.45);
  return {
    frame,
    t,
    toe,
    left_toe: leftToe,
    right_ankle: rightAnkle,
    left_ankle: leftAnkle,
    right_foot: toe || rightAnkle,
    left_foot: leftToe || leftAnkle,
    left: hands ? point(marks, 15) : null,
    right: hands ? point(marks, 16) : null,
    knee_y: knee ? knee[1] : null,
    weak_toe: toe != null && point(marks, 32) == null,
    left_weak: leftToe != null && point(marks, 31) == null,
  };
}

export function readPose(source, frame, t, options = {}) {
  const timestamp = Math.max(Math.round(t * 1000), lastMs + 1);
  lastMs = timestamp;
  const marks = landmarker.detectForVideo(source, timestamp).landmarks?.[0];
  return sampleFromMarks(marks, frame, t, options);
}
