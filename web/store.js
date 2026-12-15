const NAME = "jump-rope";

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("runs", { keyPath: "id", autoIncrement: true });
      const reviews = db.createObjectStore("reviews", { keyPath: "id", autoIncrement: true });
      reviews.createIndex("run", "runId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestOf(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function counted(run, reviews) {
  return run.groups.reduce((total, group, index) => {
    const latest = reviews.filter((item) => item.idx === index).at(-1);
    const ok = latest ? latest.ok : !group.reason;
    return total + (ok ? 1 : 0);
  }, 0);
}

export async function saveRun(run) {
  const db = await openDb();
  const id = await requestOf(db.transaction("runs", "readwrite").objectStore("runs").add({
    ...run,
    created: new Date().toLocaleString("zh-TW"),
    algorithm: "running-v2",
  }));
  db.close();
  return id;
}

export async function listRuns() {
  const db = await openDb();
  const runs = await requestOf(db.transaction("runs").objectStore("runs").getAll());
  const reviews = await requestOf(db.transaction("reviews").objectStore("reviews").getAll());
  db.close();
  return runs.reverse().map((run) => ({
    id: run.id,
    created: run.created,
    duration: run.stop - run.start,
    counted: counted(run, reviews.filter((item) => item.runId === run.id)),
    method: run.method || "right",
    name: run.name,
  }));
}

export async function loadRun(id) {
  const db = await openDb();
  const run = await requestOf(db.transaction("runs").objectStore("runs").get(id));
  const reviews = await requestOf(db.transaction("reviews").objectStore("reviews").index("run").getAll(id));
  db.close();
  const latest = {};
  for (const item of reviews) latest[item.idx] = item.ok;
  return { run, reviews: latest };
}

export async function clearRunVideos() {
  const db = await openDb();
  try {
    const tx = db.transaction("runs", "readwrite");
    const store = tx.objectStore("runs");
    const runs = await requestOf(store.getAll());
    let removed = 0;
    for (const run of runs) {
      if (!run.video) continue;
      run.video = null;
      store.put(run);
      removed += 1;
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("刪除影片失敗"));
    });
    return removed;
  } finally {
    db.close();
  }
}

export async function saveReview(runId, idx, ok) {
  const db = await openDb();
  await requestOf(db.transaction("reviews", "readwrite").objectStore("reviews").add({
    runId,
    idx,
    ok,
    created: new Date().toISOString(),
  }));
  db.close();
}
