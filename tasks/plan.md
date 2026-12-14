# Implementation Plan: 跳繩計次手機網頁

Source spec: `spec/SPEC-phone.md`

## Overview

在現有 Windows 桌面版之外，新增一個靜態手機網頁。iPhone 用 Safari 或 Google Chrome 打開公開網址後，可以鏡頭錄影或從相簿選影片，依 `running-v2` 數出右腳完整起落，並保留倒數、中文語音、回看和人工改判。影片和次數留在該瀏覽器。完成後建立公開 GitHub 儲存庫，用 GitHub Pages 發布。

## Architecture Decisions

- 網頁放在 `web/`，只用 HTML、CSS、JavaScript。GitHub Pages 直接發布這個資料夾，不加建置步驟。
- 計次從 `counter.py` 逐條移植到 `web/counter.js`。同一組樣本的計入結果必須與 Python 相同。
- 姿勢用 `@mediapipe/tasks-vision`，模型用現有的 Pose Landmarker Full。模型與授權文字放進 `web/models/`，分析時不依賴臨時下載。
- 鏡頭預覽使用 `getUserMedia` 和 `playsinline`。錄影使用 `MediaRecorder`，優先 `video/mp4`。
- 相簿使用 `accept="video/*"`，不加 `capture`。
- 紀錄存在 IndexedDB。影片以 Blob 留在本機，供回放。
- 語音用 `speechSynthesis`，`zh-TW`，第一次發聲放在使用者點擊中。
- 發布前更新 `.gitignore`，讓 `web/models/` 的模型可以進儲存庫。桌面版 `models/*.task` 仍不提交。`.venv`、本機資料庫、使用者影片不提交。
- 儲存庫名稱用 `jump-rope`。若名稱已被使用，改用接近的名稱再試一次。
- 桌面版程式不刪、不改計次規則。

## Dependency Graph

```text
counter.js 規則與測試
    │
    ├── pose.js 取點
    │       │
    │       ├── 相簿分析
    │       │       │
    │       │       └── 結果、回看、改判、紀錄
    │       │
    │       └── 鏡頭定位與錄影
    │
    └── store.js 本機紀錄
            │
            └── 公開發布
```

## Task List

工作項目寫在 `tasks/todo.md`。

### Phase 1: 計次規則
- [ ] Task 1: 移植 running-v2，並用測試對上桌面版

### Checkpoint: 計次
- [ ] `node --test web/counter.test.js` 通過
- [ ] 同一組樣本與 `counter.py` 的計入結果相同
- [ ] `.\.venv\Scripts\python.exe -m unittest -q` 通過

### Phase 2: 手機流程
- [ ] Task 2: 做可打開的手機首頁
- [ ] Task 3: 相簿影片能在瀏覽器內數出右腳次數
- [ ] Task 4: 鏡頭定位、倒數、錄影後自動計次
- [ ] Task 5: 結果頁可回看、改判，重新整理後紀錄仍在

### Checkpoint: 手機流程
- [ ] 本機預覽頁可走完相簿分析
- [ ] 鏡頭流程的畫面狀態齊全
- [ ] 390 像素寬的版面可操作
- [ ] 計次測試與桌面測試仍通過

### Phase 3: 發布
- [ ] Task 6: 建立公開儲存庫並用 GitHub Pages 發布

### Checkpoint: 完成
- [ ] 公開網址可打開
- [ ] 回報網址
- [ ] 實機 iPhone 若尚未測，回報中寫明

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| 網頁計次與 Python 不一致 | High | 先做移植測試，對不上就不做後面流程 |
| iPhone 無法在頁內錄影 | High | 先檢查 MediaRecorder；失敗時說明改從相簿選片 |
| iPhone 預覽只出第一格 | High | 影片加上 `playsinline` 和 `muted` |
| 模型或 wasm 路徑在專案網址下失效 | High | 使用相對路徑，本機與 Pages 都用同一套路徑 |
| `.gitignore` 把網頁模型排除 | High | 發布前確認模型檔會被提交 |
| 手機儲存空間不足 | Medium | 次數仍顯示；不能回放時說明原因 |
| Google App 內建瀏覽器封鎖鏡頭 | Medium | 顯示原因，相簿選片仍可用 |
| 這台電腦沒有 iPhone | Medium | 先驗證本機頁面與公開網址，並寫明實機尚未測 |

## Open Questions

- 公開網址要等儲存庫建立後才能寫出帳號名稱。目前 GitHub CLI 已登入帳號 `mimgchich`。
