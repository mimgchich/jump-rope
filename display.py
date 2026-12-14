"""Tk widgets for calibrated video, the frame strip, and movement traces."""
import tkinter as tk

import cv2
from PIL import Image, ImageTk


BG = "#EDF2F3"
CARD = "#FFFFFF"
INK = "#142D38"
SUB = "#506874"
TEAL = "#006F65"
MINT = "#B7F5DE"
RED = "#B73D32"
DARK = "#102B37"
FONT = "Microsoft JhengHei UI"
POINTS = (("toe", "#6EFFBD"), ("left", "#62C6FF"), ("right", "#FFC663"))


def label(parent, text, size=11, color=INK, bold=False, **opts):
    return tk.Label(parent, text=text, font=(FONT, size, "bold" if bold else "normal"),
                    fg=color, bg=parent["bg"], **opts)


def button(parent, text, command, primary=False, **opts):
    return tk.Button(parent, text=text, command=command,
                     font=(FONT, 11, "bold"), relief="flat", bd=0, cursor="hand2",
                     bg=TEAL if primary else "#E5EFEE", fg="white" if primary else TEAL,
                     activebackground=MINT, activeforeground=INK, disabledforeground="#89A09F",
                     padx=12, pady=9, **opts)


def legend(parent):
    row = tk.Frame(parent, bg=DARK)
    row.pack(fill="x")
    for col, (title, (_, color)) in enumerate(zip(("右腳尖", "左手腕", "右手腕"), POINTS)):
        row.columnconfigure(col, weight=1)
        label(row, "●  " + title, 10, color, True).grid(row=0, column=col, pady=7)


def picture(image, width, height):
    h, w = image.shape[:2]
    scale = min(width / w, height / h)
    target = (max(1, round(w * scale)), max(1, round(h * scale)))
    resized = cv2.resize(image, target, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
    return ImageTk.PhotoImage(Image.fromarray(cv2.cvtColor(resized, cv2.COLOR_BGR2RGB)))


class Screen(tk.Canvas):
    def __init__(self, parent):
        super().__init__(parent, bg=DARK, highlightthickness=0, width=1, height=1)
        self.current = None
        self.bind("<Configure>", lambda _: self.draw())

    def show(self, image, sample=None, baseline=None, shoe=None):
        self.current = (image, sample, baseline, shoe)
        self.draw()

    def draw(self):
        self.delete("all")
        w, h = self.winfo_width(), self.winfo_height()
        if min(w, h) < 10:
            return
        if self.current is None:
            self.guide(w, h)
            return
        image, sample, ground, shoe = self.current
        self.photo = picture(image, w, h)
        self.create_image(w/2, h/2, image=self.photo)
        iw, ih = self.photo.width(), self.photo.height()
        x, y = (w - iw) / 2, (h - ih) / 2
        if ground is not None:
            line = y + ground * ih
            self.create_line(x, line, x+iw, line, width=2, fill=MINT)
            if shoe:
                self.create_line(x, line-shoe*ih, x+iw, line-shoe*ih, fill=MINT, dash=(5, 4))
        if sample:
            for key, color in POINTS:
                p = getattr(sample, key)
                if p:
                    a, b = x + p[0] * iw, y + p[1] * ih
                    self.create_oval(a-5, b-5, a+5, b+5, fill=color, outline=DARK, width=2)

    def guide(self, w, h):
        # Framing guide, not an inferred pose.
        x, y = w / 2, h * .46
        scale = min(w / 480, h / 390)

        def line(coords, color, thick=6, **kw):
            self.create_line(*[v * scale + (y if i % 2 else x) for i, v in enumerate(coords)],
                             width=thick * scale, fill=color, capstyle="round", **kw)

        for a in (-1, 1):
            for b in (-1, 1):
                line([a*146, b*93, a*146, b*116, a*122, b*116], "#52707A", 2)
        line([-174, 116, 174, 116], "#519986", 1, dash=(6, 5))
        line([-82, 9, -151, -173, 0, -152, 151, -173, 82, 9], "#3D9E90", 3, smooth=True)
        self.create_oval(x-18*scale, y-100*scale, x+18*scale, y-64*scale, fill=MINT, outline="")
        line([0, -46, 0, 19], "#CCE4E6", 22)
        line([-82, 9, -40, -2, -24, -43, 24, -43, 40, -2, 82, 9], "#CCE4E6", 10)
        line([-39, 112, -23, 112, -19, 64, -9, 21, 9, 21, 19, 64, 23, 112, 39, 112], "#CCE4E6", 12)
        for (a, b), (_, color) in zip(((-39, 112), (82, 9), (-82, 9)), POINTS):
            px, py = x + a*scale, y + b*scale
            self.create_oval(px-7, py-7, px+7, py+7, fill=color, outline=DARK, width=2)
        self.create_text(x, h*.90, text="固定鏡頭，讓雙手與右腳尖完整入鏡",
                         fill="white", font=(FONT, 12, "bold"))


class Traces(tk.Canvas):
    def __init__(self, parent):
        super().__init__(parent, width=1, height=128, bg=DARK, highlightthickness=0)
        self.samples = []
        self.bind("<Configure>", lambda _: self.draw())

    def show(self, samples, launch):
        self.samples = samples
        self.launch = launch
        self.draw()

    def x(self, t):
        elapsed = t - self.samples[0].t
        duration = max(.001, self.samples[-1].t - self.samples[0].t)
        return 16 + (self.winfo_width() - 32) * elapsed / duration

    def draw(self):
        self.delete("all")
        if not self.samples:
            return
        w = self.winfo_width()
        for k, (key, color) in enumerate(POINTS):
            top = k * 38 + 9
            self.create_line(16, top+30, w-16, top+30, fill="#2D4C57")
            heights = [getattr(s, key)[1] for s in self.samples if getattr(s, key)]
            if not heights:
                continue
            low, span = min(heights), max(.01, max(heights)-min(heights))
            prev = None
            for sample in self.samples:
                p = getattr(sample, key)
                if not p:
                    prev = None
                    continue
                pos = self.x(sample.t), top + 27 * (p[1]-low) / span
                if prev:
                    self.create_line(*prev, *pos, fill=color, width=2)
                prev = pos
        x = self.x(self.launch)
        self.create_line(x, 0, x, 128, fill="white", dash=(3, 4))

    def cursor(self, t):
        self.delete("cursor")
        x = self.x(t)
        self.create_line(x, 0, x, 128, fill=MINT, width=2, tags="cursor")


class Replay:
    """Seek by the recorded frame indices and decode only the selected group."""
    def __init__(self, screen, strip, graph, run):
        self.screen, self.strip, self.graph = screen, strip, graph
        self.run = run
        self.cap = cv2.VideoCapture(run.video)
        self.job = None
        self.samples = []
        self.strip.bind("<Configure>", lambda _: self.redraw())

    def close(self):
        self.stop()
        self.cap.release()

    def stop(self):
        if self.job is not None:
            self.screen.after_cancel(self.job)
            self.job = None

    def select(self, group):
        self.stop()
        self.ground = group.ground if group.ground is not None else self.run.baseline
        self.samples = self.run.samples[group.begin:group.end+1]
        self.graph.show(self.samples, self.run.samples[group.takeoff].t)
        self.redraw()

    def redraw(self):
        if not self.samples:
            return
        self.stop()
        self.strip.delete("all")
        w = self.strip.winfo_width() / 6
        self.thumbs = []
        if self.cap.isOpened():
            self.cap.set(cv2.CAP_PROP_POS_FRAMES, self.samples[0].frame)
            prev = -1
            image = None
            for i in range(6):
                index = round((len(self.samples)-1) * i / 5)
                for _ in range(index-prev):
                    ok, image = self.cap.read()
                    if not ok:
                        break
                if image is None:
                    break
                prev = index
                thumb = picture(image, max(1, w-3), 65)
                self.thumbs.append(thumb)
                self.strip.create_image(w * (i+.5), 36, image=thumb)
                if i == 0:
                    self.display(image, self.samples[0])
                self.strip.create_text(w * (i+.5), 80, fill="white", font=(FONT, 9),
                                       text=f"{self.samples[index].t:.2f}s")
        if len(self.thumbs) != 6:
            self.screen.current = None
            self.screen.delete("all")
            self.screen.create_text(16, 18, text="無法回放，請確認原始影片仍在原路徑。",
                                    fill="white", anchor="nw", font=(FONT, 11))

    def display(self, image, s):
        self.screen.show(image, s, self.ground, self.run.shoe)
        self.graph.cursor(s.t)

    def play(self):
        self.stop()
        if not self.samples or not self.cap.isOpened():
            return
        self.cap.set(cv2.CAP_PROP_POS_FRAMES, self.samples[0].frame)
        self.advance(0)

    def advance(self, i):
        self.job = None
        ok, image = self.cap.read()
        if not ok:
            return
        self.display(image, self.samples[i])
        if i + 1 < len(self.samples):
            delay = int(4000 * (self.samples[i+1].t - self.samples[i].t))
            self.job = self.screen.after(max(1, delay), self.advance, i+1)
