"""Desktop smoke tests. No camera, microphone, speakers or personal videos used."""
from dataclasses import replace
from pathlib import Path
import tempfile
from threading import Event
import tkinter as tk
from unittest import TestCase
from unittest.mock import patch

import cv2
import numpy as np

from app import App
from test_counter import step
from video import Camera


class DesktopTests(TestCase):
    def test_capture_cues_record_and_analyze(self):
        camera = Camera(30, .02)
        cues = []
        frame = np.zeros((120, 160, 3), np.uint8)
        cap = cv2.VideoCapture
        ticks = iter(range(2000))

        def listen(name, data):
            if name == "ready" and data:
                camera.start.set()
            if name == "cue" and data[1]:
                cues.append(data[1])

        with tempfile.TemporaryDirectory() as folder, \
                patch("video.ROOT", Path(folder)), \
                patch("video.monotonic", side_effect=lambda: next(ticks)/30), \
                patch("video.Tracker") as tracker, \
                patch("video.cv2.VideoCapture") as capture:
            webcam = capture.return_value
            webcam.read.return_value = (True, frame)
            webcam.get.return_value = 30
            capture.side_effect = lambda src: webcam if src == 0 else cap(src)
            tracker.return_value.read.side_effect = lambda img, i, t: replace(
                step(max(0, round((t-13)*60))), frame=i, t=t)
            run = camera.record(listen, Event())
            self.assertEqual((run.start, run.stop), (13, 43))
            self.assertEqual(len(run.groups), 50)
            self.assertTrue(all(not group.reason for group in run.groups))
            self.assertEqual(cues[1:12], [str(i) for i in range(10, 0, -1)] + ["開始"])
            self.assertEqual(cues[-6:], ["5", "4", "3", "2", "1", "停"])
            webcam.release.assert_called_once()

    def test_import_playback_and_review(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "跑步跳.mp4"
            writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), 60, (160, 120))
            for i in range(109):
                writer.write(np.full((120, 160, 3), i, dtype=np.uint8))
            writer.release()
            root = tk.Tk()
            app = App(root, ":memory:", voice=False)
            root.geometry("930x648+3000+3000")
            root.update()
            errors = []
            root.report_callback_exception = lambda _, exc, tb: errors.append(exc)
            with patch("app.filedialog.askopenfilename", return_value=str(path)), \
                    patch("app.messagebox.showerror", side_effect=lambda *args: errors.append(args)), \
                    patch("video.Tracker") as tracker:
                tracker.return_value.read.side_effect = lambda img, i, t: replace(step(i), t=t)
                app.open_file()
                app.worker.join(5)
                self.assertFalse(app.worker.is_alive())
                root.after(160, root.quit)
                root.mainloop()
                try:
                    self.assertEqual(errors, [])
                    self.assertEqual(len(app.replay.thumbs), 6)
                    self.assertEqual([int(w["text"]) for w in app.scores], [3, 3, 0])
                    app.replay.play()
                    root.update()
                    app.review(False)
                    key = app.key
                    app.home()
                    root.update()
                    app.results(key)
                    root.update()
                    self.assertEqual([int(w["text"]) for w in app.scores], [3, 2, 1])
                    self.assertEqual(errors, [])
                finally:
                    app.quit()
