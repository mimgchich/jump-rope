"""Local history. Algorithm labels are immutable; reviews are append-only."""
from dataclasses import asdict, dataclass
import json
import sqlite3

from counter import ALGORITHM, Group, Sample


@dataclass
class Run:
    video: str
    start: float
    stop: float
    baseline: float
    shoe: float
    samples: list[Sample]
    groups: list[Group]
    algorithm: str = ALGORITHM


class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            PRAGMA foreign_keys=ON;
            CREATE TABLE IF NOT EXISTS runs(
                id INTEGER PRIMARY KEY, created TEXT DEFAULT(datetime('now','localtime')),
                video TEXT, start REAL, stop REAL, baseline REAL, shoe REAL,
                samples TEXT NOT NULL, algorithm TEXT DEFAULT 'running-v1');
            CREATE TABLE IF NOT EXISTS groups_(
                run_id INTEGER REFERENCES runs(id), idx INTEGER, detail TEXT,
                auto_ok INTEGER NOT NULL, PRIMARY KEY(run_id,idx));
            CREATE TABLE IF NOT EXISTS reviews(
                id INTEGER PRIMARY KEY, run_id INTEGER, idx INTEGER, ok INTEGER,
                created TEXT DEFAULT(datetime('now','localtime')),
                FOREIGN KEY(run_id,idx) REFERENCES groups_(run_id,idx));
            CREATE INDEX IF NOT EXISTS review_idx ON reviews(run_id,idx,id);
        """)

    def save(self, run):
        with self.db:
            key = self.db.execute(
                "INSERT INTO runs(video,start,stop,baseline,shoe,samples,algorithm) VALUES(?,?,?,?,?,?,?)",
                (run.video, run.start, run.stop, run.baseline, run.shoe,
                 json.dumps([asdict(s) for s in run.samples], separators=(",", ":")), run.algorithm)
            ).lastrowid
            self.db.executemany("INSERT INTO groups_ VALUES(?,?,?,?)", (
                (key, i, json.dumps(asdict(g), ensure_ascii=False), not g.reason)
                for i, g in enumerate(run.groups)))
        return key

    def history(self):
        return self.db.execute("""
            SELECT r.id, r.created, r.video, r.algorithm, r.stop-r.start AS duration,
                   count(g.idx) AS total,
                   coalesce(sum(coalesce((SELECT ok FROM reviews v
                       WHERE v.run_id=g.run_id AND v.idx=g.idx ORDER BY id DESC LIMIT 1),
                       g.auto_ok)), 0) AS counted FROM runs r
            LEFT JOIN groups_ g ON g.run_id=r.id GROUP BY r.id ORDER BY r.id DESC
        """).fetchall()

    def load(self, key):
        row = self.db.execute("SELECT * FROM runs WHERE id=?", (key,)).fetchone()
        groups = self.db.execute(
            "SELECT detail FROM groups_ WHERE run_id=? ORDER BY idx", (key,))
        run = Run(row["video"], row["start"], row["stop"], row["baseline"], row["shoe"],
                  [Sample(**s) for s in json.loads(row["samples"])],
                  [Group(**json.loads(g["detail"])) for g in groups], row["algorithm"])
        reviews = {r["idx"]: bool(r["ok"]) for r in self.db.execute(
            "SELECT idx,ok FROM reviews WHERE run_id=? ORDER BY id", (key,))}
        return run, reviews

    def review(self, key, index, ok):
        with self.db:
            self.db.execute("INSERT INTO reviews(run_id,idx,ok) VALUES(?,?,?)",
                            (key, index, bool(ok)))
