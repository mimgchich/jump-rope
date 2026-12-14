"""Windows desktop entry point for the single-rope running-step counter."""
from pathlib import Path
from queue import Empty, Queue
from threading import Event, Thread
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
import traceback

from display import (BG, CARD, DARK, FONT, INK, RED, SUB, TEAL, Replay, Screen,
                     Traces, button, label, legend)
from setup_model import ROOT, MODEL
from store import Store
from video import Camera, Cancelled, analyze


def voice_engine():
    try:
        from win32com.client import Dispatch
        voice = Dispatch("SAPI.SpVoice")
        voices = list(voice.GetVoices())
        for code in ("404", "804"):
            for token in voices:
                if code in token.GetAttribute("Language").lower().split(";"):
                    voice.Voice = token
                    voice.Rate = 2
                    return voice
    except Exception:
        traceback.print_exc()
    return None


def card(parent, bg=CARD):
    return tk.Frame(parent, bg=bg, padx=20, pady=16)


def list_box(parent):
    wrap = tk.Frame(parent, bg=CARD)
    wrap.pack(fill="both", expand=True)
    box = tk.Listbox(wrap, height=3, font=(FONT, 11), bg="#F3F7F8", fg=INK,
                     highlightthickness=0, bd=0, selectbackground="#C8ECE4",
                     selectforeground=INK, activestyle="none", exportselection=False)
    scroll = ttk.Scrollbar(wrap, command=box.yview)
    box.configure(yscrollcommand=scroll.set)
    scroll.pack(side="right", fill="y")
    box.pack(side="left", fill="both", expand=True)
    return box


class App:
    def __init__(self, root, db_path=None, voice=True):
        self.root = root
        root.title("繩律  ·  跑步跳計次")
        root.configure(bg=BG)
        w, h = min(1160, root.winfo_screenwidth()-40), min(820, root.winfo_screenheight()-90)
        root.geometry(f"{w}x{h}")
        root.minsize(930, 648)
        root.protocol("WM_DELETE_WINDOW", self.quit)
        if db_path is None:
            (ROOT / "data").mkdir(exist_ok=True)
            db_path = ROOT / "data" / "sessions.sqlite3"
        self.store = Store(db_path)
        self.voice = voice_engine() if voice else None
        self.audio = tk.BooleanVar(value=self.voice is not None)
        self.duration = tk.IntVar(value=30)
        self.device = tk.StringVar(value="0")
        self.shoe = tk.StringVar(value="1.5")
        self.offset = tk.StringVar(value="0")
        self.replay = self.worker = None
        self.closing = False

        bar = tk.Frame(root, bg=INK, padx=24, pady=12)
        bar.pack(fill="x")
        label(bar, "繩律", 17, "white", True).pack(side="left")
        label(bar, "   /   一迴旋跑步跳", 12, "#C8DCDD").pack(side="left")
        tk.Checkbutton(bar, text="中文語音" if self.voice else "無中文語音",
                       variable=self.audio, command=lambda: self.say(""),
                       state="normal" if self.voice else "disabled", font=(FONT, 10),
                       bg=INK, fg="white", activebackground=INK, activeforeground="white",
                       selectcolor=TEAL, disabledforeground="#BCC9CD").pack(side="right")
        label(bar, "本機分析  ·  影片不上傳     ", 10, "#94E3CB").pack(side="right")
        self.body = tk.Frame(root, bg=BG)
        self.body.pack(fill="both", expand=True, padx=20, pady=16)
        self.home()

    def say(self, text):
        if self.voice:
            try:
                self.voice.Speak(text if self.audio.get() else "", 3)  # async + purge
            except Exception:
                self.audio.set(False)

    def clear(self):
        self.root.unbind("<space>")
        if self.replay:
            self.replay.close()
            self.replay = None
        for widget in self.body.winfo_children():
            widget.destroy()

    def quit(self):
        self.say("")
        if self.worker:
            self.closing = True
            self.abort()
            return
        self.clear()
        self.store.db.close()
        self.root.destroy()

    def home(self):
        self.clear()
        self.say("")
        rail = card(self.body)
        rail.configure(width=360)
        rail.pack(side="right", fill="y", padx=(16, 0))
        rail.pack_propagate(False)
        left = tk.Frame(self.body, bg=BG)
        left.pack(fill="both", expand=True)
        history = card(left)
        history.pack(side="bottom", fill="x", pady=(14, 0))
        top = tk.Frame(history, bg=CARD)
        top.pack(fill="x", pady=(0, 10))
        label(top, "最近紀錄", 13, bold=True).pack(side="left")
        runs = self.store.history()
        if runs:
            box = list_box(history)
            for rec in runs:
                version = "舊版" if rec["algorithm"] == "running-v1" else "V2"
                box.insert("end", f"  {rec['created']}  ·  {rec['duration']:.1f} 秒"
                           f"  ·  {rec['counted']} 次 ({version})  ·  {Path(rec['video']).name}")
            box.selection_set(0)

            def open_run(_=None):
                if box.curselection():
                    self.results(runs[box.curselection()[0]]["id"])

            box.bind("<Double-1>", open_run)
            box.bind("<Return>", open_run)
            button(top, "查看紀錄", open_run).pack(side="right")
        else:
            label(history, "尚無紀錄。分析後可以在這裡回放與改判。", 10, SUB).pack(anchor="w")
        stage = tk.Frame(left, bg=DARK)
        stage.pack(fill="both", expand=True)
        screen = Screen(stage)
        screen.pack(fill="both", expand=True)
        legend(stage)

        label(rail, "開始一組訓練", 18, bold=True).pack(anchor="w")
        label(rail, "追蹤右腳完整起落，手腕僅供回看。", 10, SUB).pack(anchor="w", pady=(5, 16))
        label(rail, "計時長度", bold=True).pack(anchor="w")
        choices = tk.Frame(rail, bg=CARD)
        choices.pack(fill="x", pady=(7, 12))
        for length, name in ((30, "30 秒"), (60, "1 分鐘"), (120, "2 分鐘")):
            tk.Radiobutton(choices, text=name, value=length, variable=self.duration,
                           font=(FONT, 11, "bold"), bg=BG, fg=INK, activebackground=BG,
                           selectcolor="#99E4D2", indicatoron=False, relief="flat",
                           offrelief="flat", bd=0, cursor="hand2", pady=9).pack(
                               side="left", fill="x", expand=True, padx=2)
        self.field(rail, "最小起伏（畫面高度 %）", self.shoe)
        self.field(rail, "攝影機編號", self.device)
        button(rail, "開啟攝影機", self.open_camera, True).pack(fill="x", pady=(12, 5))
        label(rail, "站在基準線上，定位完成後再按開始。", 10, SUB).pack(anchor="w")
        ttk.Separator(rail).pack(fill="x", pady=16)
        self.field(rail, "影片起算秒數", self.offset)
        button(rail, "匯入影片分析", self.open_file).pack(fill="x", pady=(10, 6))
        label(rail, "從指定秒數起算，最長分析所選時長。\n若有倒數，請填入「開始」的時間。", 10,
              SUB, justify="left").pack(anchor="w")

    @staticmethod
    def field(parent, text, var):
        row = tk.Frame(parent, bg=CARD)
        row.pack(fill="x", pady=5)
        label(row, text, 10).pack(side="left")
        ttk.Entry(row, width=7, textvariable=var, justify="center",
                  font=(FONT, 11)).pack(side="right")

    def options(self, camera):
        try:
            shoe = float(self.shoe.get()) / 100
            parameter = int(self.device.get()) if camera else float(self.offset.get())
            if not (.002 <= shoe <= .10 and 0 <= parameter <= (50 if camera else 86400)):
                raise ValueError
        except ValueError:
            messagebox.showwarning("設定有誤", "最小起伏請填 0.2 至 10 %，攝影機編號或起算秒數請填非負數。")
            return None
        if not MODEL.exists():
            messagebox.showerror("缺少模型", "請先執行 install.bat。")
            return None
        return shoe, parameter

    def open_camera(self):
        opts = self.options(True)
        if opts:
            shoe, device = opts
            self.camera = Camera(self.duration.get(), shoe, device)
            self.work(self.camera.record, True)

    def open_file(self):
        opts = self.options(False)
        if not opts:
            return
        path = filedialog.askopenfilename(title="選擇跑步跳影片", filetypes=[
            ("影片", "*.mp4 *.mov *.avi *.mkv *.webm *.m4v"), ("所有檔案", "*.*")])
        if path:
            shoe, offset = opts
            length = self.duration.get()
            self.work(lambda emit, cancel: analyze(path, offset, length, shoe, emit, cancel), False)

    def work(self, task, camera):
        self.clear()
        bottom = card(self.body)
        bottom.pack(side="bottom", fill="x", pady=(0, 0))
        self.cancel_button = button(bottom, "取消", self.abort)
        self.cancel_button.pack(side="right")
        self.record = button(bottom, "開始錄影", self.start_record, True, state="disabled")
        if camera:
            self.record.pack(side="right", padx=10)
            self.root.bind("<space>", self.space_start)
        self.status = label(bottom, "等候右腳尖定位…" if camera else "正在載入模型與影片…", 15, bold=True)
        self.status.pack(anchor="w")
        self.hint = label(bottom, "請保持站立，右腳尖踩在地面基準線上。" if camera else
                          "正在本機逐格分析，無須匯出圖片。", 10, SUB)
        self.hint.pack(anchor="w", pady=(4, 0))
        self.progress = ttk.Progressbar(self.body, mode="determinate")
        self.progress.pack(side="bottom", fill="x")
        stage = tk.Frame(self.body, bg=DARK)
        stage.pack(fill="both", expand=True)
        self.screen = Screen(stage)
        self.screen.pack(fill="both", expand=True)
        legend(stage)
        self.events = Queue()
        self.preview = None
        self.cancel = Event()

        def emit(name, data):
            if name in ("preview", "progress"):
                self.preview = (name, data)  # latest frame only; don't queue raw video
            else:
                self.events.put((name, data))

        def run():
            try:
                emit("result", task(emit, self.cancel))
            except Cancelled:
                emit("cancelled", None)
            except Exception as e:
                traceback.print_exc()
                emit("error", str(e))

        self.worker = Thread(target=run, daemon=True)
        self.worker.start()
        self.root.after(25, self.poll)

    def space_start(self, event):
        if str(self.record["state"]) == "normal" and event.widget != self.cancel_button:
            self.start_record()
            return "break"

    def start_record(self):
        self.record.configure(state="disabled")
        self.camera.start.set()

    def abort(self):
        self.cancel.set()
        self.say("")
        self.record.configure(state="disabled")
        self.cancel_button.configure(state="disabled")
        self.status.configure(text="正在關閉並釋放影片…")

    def poll(self):
        if self.preview is not None and not self.cancel.is_set():
            kind, preview = self.preview
            self.preview = None
            if kind == "preview":
                image, sample, baseline = preview
                self.screen.show(image, sample, baseline, self.camera.shoe)
            else:
                t, end, image, sample = preview
                self.screen.show(image, sample)
                self.status.configure(text=f"分析影片  ·  {t:.1f} / {end:.1f} 秒")
                self.progress["value"] = 100 * t / max(end, .001)
        try:
            while True:
                name, data = self.events.get_nowait()
                if name in ("result", "cancelled", "error"):
                    self.worker = None
                    self.preview = None
                    if self.closing:
                        self.quit()
                    elif self.cancel.is_set():
                        self.home()
                    elif name == "result":
                        try:
                            key = self.store.save(data)
                        except Exception as e:
                            self.home()
                            messagebox.showerror("儲存失敗", str(e))
                            return
                        self.results(key, announce=True)
                    else:
                        self.home()
                        messagebox.showerror("無法完成分析", data)
                    return
                if self.cancel.is_set():
                    continue
                if name == "ready":
                    self.record.configure(state="normal" if data else "disabled")
                    self.status.configure(text="定位完成" if data else "請重新站穩，確認右腳尖在畫面內")
                    self.hint.configure(text="實線為右腳尖位置，虛線標示最小起伏。可按空白鍵開始。")
                    if data:
                        self.say("定位完成")
                elif name == "cue":
                    phase, text = data
                    self.record.pack_forget()
                    self.status.configure(text=f"{phase}  {text}")
                    self.hint.configure(text="錄影中  ·  只計「開始」到「停」之間完整的右腳起落。")
                    if text:
                        self.say(text)
                elif name == "analyzing":
                    self.status.configure(text="錄影完成，正在載入影片…")
                    self.hint.configure(text="正在本機逐格分析，無須匯出圖片。")
        except Empty:
            self.root.after(25, self.poll)

    def results(self, key, announce=False):
        self.clear()
        self.key = key
        self.run, self.reviews = self.store.load(key)
        rail = card(self.body)
        rail.configure(width=380)
        rail.pack(side="right", fill="y", padx=(16, 0))
        rail.pack_propagate(False)
        stage = tk.Frame(self.body, bg=DARK)
        stage.pack(fill="both", expand=True)
        row = tk.Frame(rail, bg=CARD)
        row.pack(fill="x")
        self.legacy = self.run.algorithm == "running-v1"
        label(row, "右腳計次 · 舊版" if self.legacy else "右腳計次 · V2", 15, bold=True).pack(side="left")
        button(row, "回主選單", self.home).pack(side="right")
        self.scores = []
        counts = tk.Frame(rail, bg=CARD)
        counts.pack(fill="x", pady=(14, 10))
        for title, color in (("候選", INK), ("計入", TEAL), ("未計入", RED)):
            col = tk.Frame(counts, bg=BG, pady=5)
            col.pack(side="left", fill="x", expand=True, padx=2)
            score = label(col, "0", 20, color, True)
            score.pack()
            label(col, title, 10, color).pack()
            self.scores.append(score)
        active = [s for s in self.run.samples if self.run.start <= s.t < self.run.stop]
        self.coverage = sum(s.toe is not None for s in active) / max(1, len(active))
        tip = "可能漏計，請覆核" if self.coverage < .90 else "點選組別查看曲線"
        label(rail, f"右腳尖可見率 {self.coverage:.0%}   ·   {tip}",
              10, RED if self.coverage < .90 else SUB).pack(anchor="w", pady=(0, 6))
        self.screen = Screen(stage)
        self.screen.pack(fill="both", expand=True)
        if self.run.groups:
            legend(stage)
            graph = Traces(stage)
            graph.pack(fill="x")
            strip = tk.Canvas(stage, bg=DARK, width=1, height=94, highlightthickness=0)
            strip.pack(fill="x")
            self.replay = Replay(self.screen, strip, graph, self.run)
            self.box = list_box(rail)
            self.box.bind("<<ListboxSelect>>", self.selection)
            self.detail = label(rail, "", 10, SUB, justify="left", wraplength=326)
            self.detail.pack(anchor="w", pady=9)
            button(rail, "慢速重播本組  ·  0.25×", self.replay.play).pack(fill="x")
            buttons = tk.Frame(rail, bg=CARD)
            buttons.pack(fill="x", pady=(6, 0))
            for ok, text in ((True, "確認計入"), (False, "確認排除")):
                button(buttons, text, lambda value=ok: self.review(value), ok).pack(
                    side="left", fill="x", expand=True, padx=2)
        else:
            label(rail, "沒有辨識到完整的右腳起落。\n請檢查入鏡範圍、起算時間及最小起伏。", 11,
                  RED, justify="left").pack(anchor="w", pady=10)
        successes = self.refresh(0)
        if announce:
            self.say(f"右腳計入 {successes} 次" + ("，可能漏計，請覆核" if self.coverage < .90 else ""))

    def refresh(self, selected):
        groups = self.run.groups
        outcomes = [self.reviews.get(i, not g.reason) for i, g in enumerate(groups)]
        successes = sum(outcomes)
        for score, value in zip(self.scores, (len(groups), successes, len(groups)-successes)):
            score.configure(text=str(value))
        if groups:
            self.box.delete(0, "end")
            for i, (g, ok) in enumerate(zip(groups, outcomes)):
                t = self.run.samples[g.end].t
                tag = "人工" if i in self.reviews else "系統"
                status = "計入" if ok else "排除" if i in self.reviews or self.legacy else "待確認"
                self.box.insert("end", f"  #{i+1:03d}    {t:6.2f} 秒    {status}    {tag}")
                self.box.itemconfigure(i, fg=TEAL if ok else RED)
            self.box.selection_set(selected)
            self.box.see(selected)
            self.selection()
        return successes

    def selection(self, _=None):
        if not self.box.curselection():
            return
        i = self.box.curselection()[0]
        group = self.run.groups[i]
        self.replay.select(group)
        s = self.run.samples
        left, right = [v if v is not None else "？" for v in (group.left_cycles, group.right_cycles)]
        self.detail.configure(text=(
            f"第 {i+1} 組   ·   {s[group.begin].t:.2f} – {s[group.end].t:.2f} 秒\n"
            f"起跳 {s[group.takeoff].t:.2f} 秒  ·  腕部參考：左 {left} / 右 {right}\n"
            f"原判：{group.reason or '計入'}"))

    def review(self, ok):
        if self.box.curselection():
            i = self.box.curselection()[0]
            self.store.review(self.key, i, ok)
            self.reviews[i] = ok
            self.refresh(i)


if __name__ == "__main__":
    window = tk.Tk()
    App(window)
    window.mainloop()
