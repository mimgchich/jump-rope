"""Video input, local pose inference and timed webcam recording."""
from collections import deque
from datetime import datetime
from pathlib import Path
from threading import Event
from time import monotonic

import cv2
import numpy as np

from counter import Sample, calibration, count
from setup_model import MODEL, ROOT
from store import Run


class Cancelled(Exception):
    pass


class Tracker:
    def __init__(self):
        import mediapipe as mp
        self.mp = mp
        vision = mp.tasks.vision
        self.engine = vision.PoseLandmarker.create_from_options(
            vision.PoseLandmarkerOptions(
                base_options=mp.tasks.BaseOptions(model_asset_buffer=MODEL.read_bytes()),
                running_mode=vision.RunningMode.VIDEO, num_poses=1))
        self.last_ms = -1

    def read(self, image, frame, t):
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        img = self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=rgb)
        self.last_ms = max(round(t * 1000), self.last_ms + 1)
        poses = self.engine.detect_for_video(img, self.last_ms).pose_landmarks

        def point(i, minimum=.5):
            if not poses:
                return None
            p = poses[0][i]
            if (p.visibility < minimum or p.presence < .5 or
                    not (0 <= p.x <= 1 and 0 <= p.y <= 1)):
                return None
            return (p.x, p.y)

        toe = point(32, .35)
        knee = point(26, .45)
        return Sample(frame, t, toe, point(15), point(16),
                      knee[1] if knee else None, toe is not None and point(32) is None)

    def close(self):
        self.engine.close()


def analyze(path, start, duration, shoe, emit, cancel, baseline=None, clock=None):
    """Read sequentially; webcam timestamps take precedence over container FPS."""
    cap = cv2.VideoCapture(str(path))
    tracker = None
    samples = []
    stop = start + duration
    try:
        if not cap.isOpened():
            raise ValueError("無法開啟影片，請確認路徑與編碼。")
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not 0 < fps < 1000:
            raise ValueError("無法取得影片的影格率。")
        n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        tracker = Tracker()
        last_t = -1
        frame = 0
        while True:
            if cancel.is_set():
                raise Cancelled()
            ok, image = cap.read()
            if not ok:
                break
            if clock is not None:
                t = clock[frame]
            else:
                t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
                if t <= last_t or not np.isfinite(t):
                    t = max(frame / fps, last_t + 1 / fps)
            last_t = t
            if t > stop + 1:
                break
            if t >= start - .8:
                s = tracker.read(image, frame, t)
                samples.append(s)
                if len(samples) % 8 == 1:
                    emit("progress", (t, min(stop + 1, n / fps) if n and clock is None
                                      else stop + 1, image, s))
            frame += 1
        if not samples or samples[-1].t < start:
            raise ValueError("起算時間超出影片，請調整「起算秒數」。")
        if clock is not None and frame < len(clock) and last_t < stop:
            raise ValueError("攝影檔未能完整讀取，請確認磁碟空間及影片。")
        if clock is None and n and frame + 2 < n and last_t < stop:
            raise ValueError("影片提早中斷，請檢查原始檔案。")
        stop = min(stop, samples[-1].t + 1 / fps)
        active = [s for s in samples if start <= s.t < stop]
        toes = [s.toe[1] for s in active if s.toe]
        if len(toes) < 5:
            raise ValueError("右腳尖定位不足。請固定鏡頭，讓全身、雙手及鞋尖入鏡。")
        if baseline is None:
            still = [s for s in samples if start - .6 <= s.t < start]
            baseline = calibration(still)
            if baseline is None:
                # Imported clips may start in motion. Estimate standing height
                # from the lowest visible toe positions, not from a single frame.
                baseline = float(np.percentile(toes, 94))
        groups = count(samples, baseline, shoe, start, stop)
        return Run(str(Path(path).resolve()), start, stop, baseline, shoe, samples, groups)
    finally:
        cap.release()
        if tracker is not None:
            tracker.close()


def cue_at(elapsed, duration):
    """Seconds from record button. Leave 3 s for the spoken event title."""
    second = int(elapsed)
    if second == 0:
        return "準備", {30: "三十秒", 60: "一分鐘", 120: "二分鐘"}[duration] + "一迴旋跑步跳"
    if second < 3:
        return "準備", ""
    if second < 13:
        return "預備倒數", str(13 - second)
    remaining = duration + 13 - second
    if remaining <= 0:
        return "收尾錄影", "停"
    return f"計時中  {remaining:02d} 秒", (
        "開始" if remaining == duration else str(remaining) if remaining <= 5 else "")


class Camera:
    def __init__(self, duration, shoe, device=0):
        self.duration = duration
        self.shoe = shoe
        self.device = device
        self.start = Event()

    def record(self, emit, cancel):
        cap = cv2.VideoCapture(self.device)
        writer = tracker = None
        try:
            if not cap.isOpened():
                raise ValueError("無法開啟攝影機。請檢查裝置編號、Windows 權限及其他程式。")
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
            tracker = Tracker()
            recent = deque(maxlen=8)
            opened = monotonic()
            ready = False
            while True:
                if cancel.is_set():
                    raise Cancelled()
                ok, image = cap.read()
                if not ok:
                    raise ValueError("攝影機讀取失敗。")
                now = monotonic() - opened
                sample = tracker.read(image, 0, now)
                recent.append(sample)
                baseline = calibration(recent)
                if ready != (baseline is not None):
                    ready = baseline is not None
                    emit("ready", ready)
                emit("preview", (image, sample, baseline))
                if self.start.is_set():
                    if ready:
                        break
                    self.start.clear()
                    emit("ready", False)
            tracker.close()
            tracker = None
            folder = ROOT / "data" / "recordings"
            folder.mkdir(parents=True, exist_ok=True)
            path = folder / datetime.now().strftime("run-%Y%m%d-%H%M%S-%f.mp4")
            h, w = image.shape[:2]
            fps = cap.get(cv2.CAP_PROP_FPS)
            writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"),
                                     fps if 5 <= fps <= 120 else 30, (w, h))
            if not writer.isOpened():
                raise ValueError("無法建立 MP4，請檢查儲存空間。")
            clock = []
            begin = monotonic()
            last_second = -1
            while True:
                if cancel.is_set():
                    raise Cancelled()
                ok, image = cap.read()
                elapsed = monotonic() - begin
                if not ok:
                    raise ValueError("攝影機連線中斷。")
                second = min(int(elapsed), 13 + self.duration)
                if second != last_second:
                    emit("cue", cue_at(second, self.duration))
                    last_second = second
                writer.write(image)
                clock.append(elapsed)
                emit("preview", (image, None, baseline))
                if elapsed >= 13 + self.duration + 1:
                    break
        finally:
            cap.release()
            if writer is not None:
                writer.release()
            if tracker is not None:
                tracker.close()
        emit("analyzing", None)
        return analyze(path, 13, self.duration, self.shoe, emit, cancel, baseline, clock)
