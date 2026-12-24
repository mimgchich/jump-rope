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

export function sampleFromMarks(marks, frame, t) {
  const toe = point(marks, 32, 0.35);
  const leftToe = point(marks, 31, 0.35);
  const rightHeel = point(marks, 30, 0.35);
  const leftHeel = point(marks, 29, 0.35);
  const rightKnee = point(marks, 26, 0.45);
  const leftKnee = point(marks, 25, 0.45);
  // MediaPipe Pose: 15 left_wrist, 16 right_wrist.
  // Source: https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker
  const leftWrist = point(marks, 15);
  const rightWrist = point(marks, 16);
  return {
    frame,
    t,
    toe,
    left_toe: leftToe,
    right_heel: rightHeel,
    left_heel: leftHeel,
    right_knee: rightKnee,
    left_knee: leftKnee,
    right_ankle: null,
    left_ankle: null,
    right_foot: toe || rightHeel,
    left_foot: leftToe || leftHeel,
    left: leftWrist,
    right: rightWrist,
    knee_y: rightKnee ? rightKnee[1] : null,
    weak_toe: toe != null && point(marks, 32) == null,
    left_weak: leftToe != null && point(marks, 31) == null,
  };
}

export function readPose(source, frame, t) {
  const timestamp = Math.max(Math.round(t * 1000), lastMs + 1);
  lastMs = timestamp;
  const marks = landmarker.detectForVideo(source, timestamp).landmarks?.[0];
  return sampleFromMarks(marks, frame, t);
}
