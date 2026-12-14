# 跳繩計次手機網頁

來源規格：`spec/SPEC-phone.md`  
來源計畫：`tasks/plan.md`

## Task 1: 移植 running-v2，並用測試對上桌面版

**Description:** 把 `counter.py` 的計次規則移到 `web/counter.js`。用與桌面測試相同的合成軌跡，確認網頁計次和 Python 得到相同的計入結果。

**Acceptance criteria:**
- [ ] `count`、`calibration`、腳尖偏弱、右膝確認、時限邊界的行為與 `counter.py` 一致
- [ ] 手腕圈數只寫進紀錄，不否決計入
- [ ] 同一組樣本的計入組數與排除理由和 `counter.py` 相同

**Verification:**
- [ ] `node --test web/counter.test.js`
- [ ] `.\.venv\Scripts\python.exe -m unittest -q`

**Dependencies:** None

**Files likely touched:**
- `web/counter.js`
- `web/counter.test.js`
- `web/package.json`

**Estimated scope:** Medium

## Task 2: 做可打開的手機首頁

**Description:** 做出繁體中文首頁。可選 30 秒、1 分鐘、2 分鐘，可改最小起伏，並看到「開啟鏡頭」和「從相簿選影片」。

**Acceptance criteria:**
- [ ] 本機預覽可打開首頁，文字說明只計右腳完整起落，影片不上傳
- [ ] 時長、最小起伏、起算秒數可以設定
- [ ] 390 像素寬時主要按鈕仍可點

**Verification:**
- [ ] `.\.venv\Scripts\python.exe -m http.server 8765 --directory web`
- [ ] 瀏覽器打開 `http://127.0.0.1:8765/`，檢查首頁與窄螢幕

**Dependencies:** None

**Files likely touched:**
- `web/index.html`
- `web/styles.css`
- `web/app.js`

**Estimated scope:** Medium

## Task 3: 相簿影片能在瀏覽器內數出右腳次數

**Description:** 從相簿選影片後，在瀏覽器內用 Pose Landmarker Full 取點，再呼叫 `running-v2` 計次。分析過程不把影片送到伺服器。

**Acceptance criteria:**
- [ ] 選片控制使用 `accept="video/*"`，不加 `capture`
- [ ] 從起算秒數分析所選時長，影片較短時分析到檔尾
- [ ] 分析完成後顯示右腳計入次數
- [ ] 無法解碼、定位不足或起算秒數超出影片時顯示原因，不寫入完成紀錄

**Verification:**
- [ ] 本機用一段測試影片走完選片與分析
- [ ] `node --test web/counter.test.js`

**Dependencies:** Task 1, Task 2

**Files likely touched:**
- `web/pose.js`
- `web/app.js`
- `web/index.html`
- `web/models/pose_landmarker_full.task`
- `web/vendor/`

**Estimated scope:** Medium

## Task 4: 鏡頭定位、倒數、錄影後自動計次

**Description:** 開啟鏡頭後顯示預覽。右腳尖穩定時提示定位完成。開始後依桌面版播報項目、倒數、計時、最後五秒和「停」，停後再錄 1 秒，然後自動計次。

**Acceptance criteria:**
- [ ] 預覽影片使用 `playsinline` 和 `muted`
- [ ] 未定位完成時不能開始錄影
- [ ] 倒數、開始、最後五秒、停止都有文字；有中文語音時同步播報
- [ ] 只計起跳和落地都在計時區間內的完整右腳起落
- [ ] 拒絕權限或不支援錄影時說明原因，相簿選片仍可用

**Verification:**
- [ ] 本機瀏覽器檢查鏡頭權限、定位狀態和倒數畫面
- [ ] 實機 iPhone 若當下沒有，記錄為尚未驗證

**Dependencies:** Task 3

**Files likely touched:**
- `web/app.js`
- `web/voice.js`
- `web/index.html`
- `web/styles.css`

**Estimated scope:** Medium

## Task 5: 結果頁可回看、改判，重新整理後紀錄仍在

**Description:** 結果頁顯示候選、計入、未計入。可點選一組回看、慢速重播，並確認計入或排除。紀錄保存在這支瀏覽器。

**Acceptance criteria:**
- [ ] 改判後次數立即更新，並在重新整理後仍是改判後的次數
- [ ] 回看可看到該組畫面和曲線，並以 0.25 倍慢速重播
- [ ] 右腳尖可見率低於 90% 時提示可能漏計，不自動改次數
- [ ] 儲存失敗時仍顯示這次次數，並說明不能回放的原因

**Verification:**
- [ ] 本機完成一次分析後改判，重新整理再打開該筆紀錄
- [ ] `node --test web/counter.test.js`
- [ ] `.\.venv\Scripts\python.exe -m unittest -q`

**Dependencies:** Task 3

**Files likely touched:**
- `web/store.js`
- `web/app.js`
- `web/index.html`
- `web/styles.css`

**Estimated scope:** Medium

## Checkpoint: 手機流程

- [ ] 本機預覽可走完相簿分析、回看和改判
- [ ] 鏡頭流程的定位、倒數和失敗說明都在
- [ ] 390 像素寬的版面可操作
- [ ] 網頁計次測試與桌面測試通過

## Task 6: 建立公開儲存庫並用 GitHub Pages 發布

**Description:** 把可發布的檔案放進公開 GitHub 儲存庫，開啟 GitHub Pages，確認網址可以打開。

**Acceptance criteria:**
- [ ] `.gitignore` 排除 `.venv`、本機資料庫和使用者影片，但不排除 `web/models/` 的模型
- [ ] 儲存庫公開，GitHub Pages 已開啟
- [ ] 公開網址可以打開手機頁
- [ ] 回報實際網址；實機 iPhone 若尚未測，一併寫明

**Verification:**
- [ ] 打開公開網址，確認首頁載入
- [ ] 確認儲存庫沒有使用者影片或本機資料庫

**Dependencies:** Task 4, Task 5

**Files likely touched:**
- `.gitignore`
- `README.md`
- `web/.nojekyll`

**Estimated scope:** Small

## Checkpoint: 完成

- [ ] 規格中的成功條件都已核對
- [ ] 公開網址已回報
- [ ] 未完成的實機驗證已寫明
