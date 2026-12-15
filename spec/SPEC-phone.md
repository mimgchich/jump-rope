# Spec: 跳繩計次手機網頁 — V1

來源需求：`docs/intent/jump-rope-phone.md`

## Objective

做一個公開網址。iPhone 用 Safari 或 Google Chrome 打開後，可以用鏡頭錄一段一迴旋跑步跳，錄完自動數次數；也可以從相簿選已拍好的影片來數。可選只計右腳完整起落，或左右腳都計。左右腳模式分別定位兩腳，腳尖看不到時改用腳踝。每次落地算一下，不把右腳次數乘二。雙腳在 0.5 秒內一起落地，而且落地後到下一次落地明顯變慢，兩項同時成立才判失敗，其餘落地算成功。左右腳模式不定位左右手，完成組只看兩腳離地與落地，失敗仍是雙腳在 0.5 秒內一起落地且明顯變慢。回看與定位畫面只標左腳、右腳，不定位左右手。成功與失敗各列出左腳、右腳和合計。結果頁顯示計時開始與結束秒數，下載檔名使用同樣的兩個秒數；電腦選到該檔會自動沿用。倒數、中文語音、回看和人工改判都保留。

成功的樣子：使用者不必安裝 App，打開網址就能完成一次計次，並在同一支手機上回看、改判。影片和次數留在這支手機的瀏覽器裡。

## Assumptions

寫規格前先列出假設。若其中一項不對，先改規格再做網頁。

1. 「Google」指 iPhone 上的 Google Chrome。Google App 內建瀏覽器若允許鏡頭，同一網址也要能用；若該瀏覽器封鎖鏡頭，頁面顯示原因，相簿選片仍可用。
2. 計次規則沿用目前桌面版 `running-v2`：右腳尖第 32 點為主，右膝只確認腳尖偏弱的既有起落，手腕只供回看。
3. 網頁是靜態檔，用 GitHub Pages 發布。GitHub Pages 只提供靜態檔，而且免費方案的儲存庫必須公開。
4. 專案網址格式是 `https://帳號.github.io/儲存庫名稱/`。帳號名稱要到建立儲存庫時才知道。
5. Windows 桌面版保留。手機網頁是另外一條使用路徑。
6. 錄影只收畫面，不開麥克風。
7. 這台電腦沒有 iPhone。完成條件包含公開網址可打開，以及電腦瀏覽器走完錄影以外的流程。實機鏡頭、相簿和語音要在 iPhone 上打開網址確認。

## Tech Stack

- 靜態網頁：HTML、CSS、JavaScript。不另加前端框架。
- 姿勢：`@mediapipe/tasks-vision` 的 Pose Landmarker，模型用 Pose Landmarker Full，與桌面版同一份 `pose_landmarker_full.task`。
- 執行模式：`VIDEO`。影片逐格 `detectForVideo`，時間戳單調遞增。即時預覽用 `requestAnimationFrame` 取最新畫面。
- 鏡頭：`navigator.mediaDevices.getUserMedia`，預覽 `<video playsinline muted autoplay>`。
- 錄影：`MediaRecorder`。先檢查 `video/mp4`，不支援時改用瀏覽器實際選到的格式。
- 相簿：`<input type="file" accept="video/*">`，不加 `capture`，讓 iPhone 開相簿而不是直接開相機。
- 語音：`speechSynthesis`，語言 `zh-TW`，並指定對應語音。第一次發聲放在使用者點擊裡。
- 紀錄：IndexedDB。保存次數、座標、組別、人工改判，以及回放所需的影片 Blob。
- 發布：公開 GitHub 儲存庫，GitHub Pages，HTTPS。

MediaPipe 網頁說明要求影片模式使用單調時間戳，並逐格處理。來源：https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js

鏡頭只能在 HTTPS 或 localhost 使用。來源：https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia

iPhone 預覽影片需要 `playsinline`，否則可能只顯示第一格或進入全螢幕。來源：https://developer.apple.com/documentation/webkit/delivering-video-content-for-safari

iOS Safari 從 14.5 起支援 MediaRecorder，輸出可為 MP4。來源：https://webkit.org/blog/11353/mediarecorder-api/ 與 https://caniuse.com/mediarecorder

相簿選片使用 `accept="video/*"`。來源：https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/file

GitHub Pages 專案網址是 `https://<user>.github.io/<repository>/`。免費帳號的 Pages 儲存庫必須公開。來源：https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site 與 https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages

## Commands

```text
桌面測試：.\.venv\Scripts\python.exe -m unittest -q
網頁計次測試：node --test web/counter.test.js
本機預覽：.\.venv\Scripts\python.exe -m http.server 8765 --directory web
```

本機預覽網址是 `http://127.0.0.1:8765/`。`localhost` 可視為安全來源，鏡頭才能在本機測試。

## Project Structure

```text
web/index.html          手機頁入口
web/styles.css          手機直向版面
web/app.js              畫面流程：首頁、錄影、分析、結果、紀錄
web/counter.js          從 counter.py 移植的 running-v2
web/counter.test.js     計次規則測試
web/pose.js             MediaPipe 取點
web/store.js            IndexedDB
web/voice.js            中文語音
web/models/             Full 模型與授權文字
web/vendor/             固定版本的 MediaPipe 網頁檔
docs/intent/            已確認需求
spec/SPEC-phone.md      本規格
tasks/plan.md           實作計畫
tasks/todo.md           工作清單
```

桌面版的 `app.py`、`counter.py`、`video.py`、`store.py` 繼續留著。

## Code Style

計次函式的輸入輸出對齊桌面版。時間用秒，座標用畫面比例。

```javascript
export function count(samples, baseline, shoe, start, stop) {
  // 只回傳起跳和落地都在 [start, stop) 內的右腳完整起落。
  // reason 空白代表系統計入。手腕圈數只寫進紀錄。
}
```

- 檔名小寫。函式用動詞開頭。
- 畫面文字用繁體中文。
- 次數文案寫「右腳計入」，不寫成左右腳總步數。

## Behavior

### 首頁

- 可選 30 秒、1 分鐘、2 分鐘。
- 最小起伏預設畫面高度 1.5%，可改 0.2% 到 10%。
- 兩個主按鈕：「開啟鏡頭」和「從相簿選影片」。
- 選影片時可填起算秒數，預設 0。
- 顯示最近紀錄。點進去可回看。
- 說明影片不上傳。

### 鏡頭錄影

1. 使用者點「開啟鏡頭」後才要求相機權限。
2. 右腳尖穩定後立即開始錄影，並播放倒數語音。不需要走回手機按開始。
3. 先播完項目，例如「三十秒一迴旋跑步跳」。
4. 項目播完後才倒數「5、4、3、2、1、開始」。
5. 30 秒、1 分鐘或 2 分鐘從「開始」才起算。準備階段的起落不計入。
6. 計時期間顯示剩餘秒數。最後五秒倒數。
7. 播報「停」。停後再錄 1 秒。
8. 自動分析，顯示右腳成功次數並播報。

定位完成的條件沿用 `calibration`：最近樣本都有穩定右腳尖，且不是腳尖偏弱。

錄影時間軸：項目語音播完後倒數「5、4、3、2、1、開始」。起算點是說出「開始」的時刻，之後才計所選時長，再多錄 1 秒。準備階段的起落不計入。只計起跳和落地都在計時區間內的完整動作。

### 相簿影片

- 使用者選一段影片。
- 從起算秒數開始，分析所選時長。影片較短時分析到檔尾。
- 分析在手機瀏覽器內完成，不把影片送到伺服器。

### 計次

與 `counter.py` 的 `running-v2` 相同：

- 右腳尖可見度至少 0.35、存在度至少 0.5 才採用。可見度低於 0.5 時標成腳尖偏弱。
- 右膝可見度至少 0.45。
- 左右手腕可見度至少 0.5，只供回看。
- 右腳尖中斷超過 0.105 秒就分段，不補次數。
- 局部地面、斜率修正、0.18 秒合併、單格尖峰排除、騰空至少 0.08 秒。
- 起伏低於最小起伏：待確認，預設不計入。
- 腳尖偏弱且右膝未能確認：待確認，預設不計入。
- 右膝確認成功可以計入，並標示右膝輔助。右膝不新增次數。
- 右腳尖可見率低於 90% 時提示可能漏計，不自動改次數。

### 結果、回看、改判

- 顯示候選、成功、失敗。失敗組用紅字，並寫出失敗原因。
- 重播影片上方有「重播第 N 組影片」，播放目前選取的那一組。
- 可點選一組，看該段畫面、右腳尖與手腕曲線，並以 0.25 倍慢速重播。
- 「確認成功」或「確認失敗」立即更新次數，並追加保存。
- 人工改判只能改已找出的組別，不能新增程式沒找到的起落。
- 最近紀錄顯示改判後的計入次數。

### 失敗時

- 拒絕鏡頭權限：說明要允許相機，並保留相簿選片。
- 瀏覽器不支援錄影：說明改從相簿選已拍影片。
- 影片無法解碼、右腳尖定位不足、起算秒數超出影片：顯示原因，不寫入完成紀錄。
- 手機儲存空間不足：仍顯示這次次數；若無法保存影片，說明這次不能回放。
- 沒有中文語音：倒數和結果仍用文字顯示。

## Testing Strategy

- `web/counter.test.js` 用 Node 內建測試，覆蓋與桌面測試相同的規則：完整起落才計入、時限外不計、腳尖中斷不補數、偏小起伏待確認、腳尖偏弱需右膝確認、手腕不否決。
- 同一組合成軌跡，網頁計次結果要與 `counter.py` 一致。
- 既有 `python -m unittest -q` 必須繼續通過。
- 本機用瀏覽器打開預覽頁，檢查首頁、相簿選片入口、結果頁的改判，以及窄螢幕 390 像素寬的版面。
- 公開後打開 GitHub Pages 網址，確認頁面可載入。
- 實機 iPhone 的 Safari 與 Chrome：鏡頭權限、定位、倒數、錄完出次數、相簿選片、語音、回看、改判。這一段若當下沒有實機，要明白寫出尚未驗證。

合成測試只能證明規則有移植對，不能當成實拍準確率。

## Boundaries

- Always：計次留在瀏覽器；不把影片或座標傳到自己的伺服器；改規格後先改這份文件再改程式；網頁計次測試和桌面測試都要跑。
- Ask first：改計次規則、改公開範圍、改儲存庫名稱、新增付費服務、把桌面版刪掉。
- Never：把影片上傳到 GitHub 或其他伺服器；把 `.venv`、本機資料庫、使用者影片提交進儲存庫；宣稱尚未用實拍逐次標註驗證過的準確率。

## Success Criteria

- 公開網址可以打開，頁面是繁體中文的跳繩計次。
- 首頁可以選時長，並進入鏡頭或相簿兩條路。
- 相簿影片分析後顯示右腳成功次數。
- 鏡頭流程包含定位完成、倒數、開始、最後五秒、停、停後 1 秒、自動計次。
- 結果頁失敗組用紅字並顯示原因；可重播第 N 組、慢速重播、確認成功或失敗，次數跟著更新。
- 重新整理後，最近紀錄仍在這支瀏覽器裡。
- `node --test web/counter.test.js` 通過，且與桌面 `running-v2` 對同一組樣本得到相同計入結果。
- `.\.venv\Scripts\python.exe -m unittest -q` 通過。
- 儲存庫公開，GitHub Pages 已開啟。
- 回報實際網址。若實機 iPhone 尚未測，回報中要寫明。

## Out of Scope (Deferred)

- App Store 或需安裝的 App：已確認不做。
- 左右腳總步數、雙腳跳、二迴旋：目前只做一迴旋跑步跳的右腳起落。
- 帳號、雲端同步、多人共用紀錄：次數留在本機瀏覽器。
- 自動學習並改寫判定規則：人工改判只保存，不自動改規則。
- 自訂網域：先用 GitHub Pages 預設網址。
- 離線安裝成主畫面 App：先做到用網址打開就能用。

## Open Questions

- GitHub 帳號名稱要到登入並建立儲存庫時才確定。網址會依該帳號產生。
- 實機 iPhone 驗證需要使用者用 Safari 和 Chrome 打開公開網址。
