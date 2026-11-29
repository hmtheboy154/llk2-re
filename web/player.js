/* ==========================================================================
   KAWAI連連看2 — WebAssembly Player Controller
   Handles IDBFS persistence, client-side D4s.exe/ZIP/Mod extraction,
   on-demand GeneralUser-GS.sf2 streaming with live progress bar (triggered
   from in-game Settings -> Music Playback Device), Web Audio unlock,
   browser file dialogs, and host website theme/language sync.
   ========================================================================== */
(function () {
  "use strict";

  var DATA_DIR = "/llk2-data";
  var ASSETS_DIR = DATA_DIR + "/assets";
  var SF2_PATH = DATA_DIR + "/GeneralUser-GS.sf2";
  var IS_LOCALHOST = (location.hostname === "localhost" || location.hostname === "127.0.0.1");
  var SF2_URLS = (IS_LOCALHOST ? ["./GeneralUser-GS.sf2"] : []).concat([
    "https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/684543d5e5efaef08d02be50dcda8d552478fa60/GeneralUser-GS.sf2"
  ]);
  var SF2_EXPECTED_BYTES = 32319396;

  var UI_I18N = {
    "en": {
      assetsBtn: "Assets / Mods / OST",
      fullscreenBtn: "Fullscreen",
      resetBtn: "Reset Storage",
      cancelBtn: "Cancel",
      bootHeading: "Loading WebAssembly Engine...",
      bootStatus: "Initializing WASM runtime & browser IndexedDB storage...",
      setupHeading: "Prepare Classic Game Assets (100% Local in Browser)",
      backToGame: "Back to Game",
      setupDesc: "No copyrighted original graphics, sound effects, or MIDI tracks are hosted on any server. Drop your own copy of <code>D4s.exe (v1.02)</code>, <code>lianliankan2.ExE (v1.00-cn)</code>, a <code>.zip</code> archive, a Mod Pack ZIP/folder, or OST audio files (<code>101..103.mp3/.wav/.flac</code>) below. Files unpack locally and stay cached in your browser's <strong>IndexedDB</strong> — you only need to do this once!",
      dropTitle: "Drop <code>D4s.exe</code>, <code>lianliankan2.ExE</code>, <code>.zip</code>, Mod Folder, or OST files here",
      pickFile: "Choose EXE / ZIP / OST / SF2",
      pickFolder: "Choose Extracted Folder",
      extractAnyway: "Extract Unverified EXE Anyway",
      hashesSummary: "Verified Original SHA-256 Hashes",
      footerControls: "Controls: Mouse (Left select / Right cancel) · Keyboard (Arrows / WASD / Enter / Tab / F2 / F11 / F12) · Web Gamepads",
      resetConfirm: "Clear cached game assets, SoundFont, settings, and scores stored in this browser?"
    },
    "zh-TW": {
      assetsBtn: "素材 / 模組 / OST",
      fullscreenBtn: "全螢幕",
      resetBtn: "清除瀏覽器快取",
      cancelBtn: "取消",
      bootHeading: "正在載入 WebAssembly 引擎...",
      bootStatus: "正在初始化 WASM 執行環境與瀏覽器 IndexedDB 儲存空間...",
      setupHeading: "準備經典遊戲素材（100% 瀏覽器本機解包）",
      backToGame: "返回遊戲",
      setupDesc: "本網站不託管任何原版受版權保護的圖片、音效或 MIDI 音樂。請將您自己的 <code>D4s.exe (v1.02)</code>、<code>lianliankan2.ExE (v1.00-cn)</code>、<code>.zip</code> 壓縮檔、模組包資料夾或 OST 音軌（<code>101..103.mp3/.wav/.flac</code>）拖曳至下方。檔案將完全於本機解包並快取於瀏覽器 <strong>IndexedDB</strong>，只需操作一次！",
      dropTitle: "拖曳 <code>D4s.exe</code>、<code>lianliankan2.ExE</code>、<code>.zip</code>、模組資料夾或 OST 音檔至此",
      pickFile: "選擇 EXE / ZIP / OST / SF2",
      pickFolder: "選擇已解包資料夾",
      extractAnyway: "仍要解包未驗證的執行檔",
      hashesSummary: "已驗證原版 SHA-256 雜湊值",
      footerControls: "操作：滑鼠（左鍵選取／右鍵取消）· 鍵盤（方向鍵／WASD／Enter／Tab／F2／F11／F12）· 遊戲手把",
      resetConfirm: "確定清除儲存於此瀏覽器中的遊戲素材、SoundFont、設定與高分紀錄？"
    },
    "zh-CN": {
      assetsBtn: "素材 / 模组 / OST",
      fullscreenBtn: "全屏",
      resetBtn: "清空浏览器缓存",
      cancelBtn: "取消",
      bootHeading: "正在加载 WebAssembly 引擎...",
      bootStatus: "正在初始化 WASM 运行环境与浏览器 IndexedDB 存储...",
      setupHeading: "准备经典游戏素材（100% 浏览器本地解包）",
      backToGame: "返回游戏",
      setupDesc: "本网站不托管任何原版受版权保护的图片、音效或 MIDI 曲目。请将您自己的 <code>D4s.exe (v1.02)</code>、<code>lianliankan2.ExE (v1.00-cn)</code>、<code>.zip</code> 压缩包、模组文件夹或 OST 音轨（<code>101..103.mp3/.wav/.flac</code>）拖放到下方。文件将完全在本地解包并缓存在浏览器 <strong>IndexedDB</strong>，只需操作一次！",
      dropTitle: "拖放 <code>D4s.exe</code>、<code>lianliankan2.ExE</code>、<code>.zip</code>、模组文件夹或 OST 音频至此",
      pickFile: "选择 EXE / ZIP / OST / SF2",
      pickFolder: "选择已解包文件夹",
      extractAnyway: "仍要解包未校验的可执行文件",
      hashesSummary: "已验证原版 SHA-256 哈希值",
      footerControls: "操作：鼠标（左键选中/右键取消）· 键盘（方向键/WASD/Enter/Tab/F2/F11/F12）· 游戏手柄",
      resetConfirm: "确定清除保存在此浏览器中的游戏素材、SoundFont、配置和高分记录？"
    },
    "vi": {
      assetsBtn: "Tài nguyên / Mod / OST",
      fullscreenBtn: "Toàn màn hình",
      resetBtn: "Xóa bộ nhớ trình duyệt",
      cancelBtn: "Hủy",
      bootHeading: "Đang tải nhân WebAssembly...",
      bootStatus: "Đang khởi tạo môi trường WASM & bộ nhớ IndexedDB...",
      setupHeading: "Chuẩn bị tài nguyên game gốc (100% cục bộ trên trình duyệt)",
      backToGame: "Quay lại game",
      setupDesc: "Trang web không lưu trữ hình ảnh, hiệu ứng hay nhạc MIDI bản quyền. Hãy kéo thả bản sao <code>D4s.exe (v1.02)</code>, <code>lianliankan2.ExE (v1.00-cn)</code>, tệp <code>.zip</code>, thư mục Mod hoặc nhạc nền OST (<code>101..103.mp3/.wav/.flac</code>) vào khung bên dưới. Tệp được giải nén hoàn toàn trên máy bạn và lưu vào <strong>IndexedDB</strong> — chỉ cần làm một lần duy nhất!",
      dropTitle: "Kéo thả <code>D4s.exe</code>, <code>lianliankan2.ExE</code>, <code>.zip</code>, thư mục Mod hoặc tệp OST vào đây",
      pickFile: "Chọn EXE / ZIP / OST / SF2",
      pickFolder: "Chọn thư mục đã giải nén",
      extractAnyway: "Vẫn trích xuất EXE chưa xác thực",
      hashesSummary: "Mã kiểm tra SHA-256 bản gốc chuẩn",
      footerControls: "Điều khiển: Chuột (Trái chọn / Phải hủy) · Bàn phím (Mũi tên / WASD / Enter / Tab / F2 / F11 / F12) · Tay cầm",
      resetConfirm: "Xóa toàn bộ tài nguyên game, SoundFont, cài đặt và điểm cao đã lưu trong trình duyệt này?"
    }
  };

  // DOM
  var bootPanel = document.getElementById("boot-panel");
  var bootHeading = document.getElementById("boot-heading");
  var bootStatus = document.getElementById("boot-status");
  var setupPanel = document.getElementById("setup-panel");
  var setupHeading = document.getElementById("setup-heading");
  var setupDesc = document.getElementById("setup-desc");
  var dropTitle = document.getElementById("drop-title");
  var btnPickFile = document.getElementById("btn-pick-file");
  var btnPickFolder = document.getElementById("btn-pick-folder");
  var btnCloseSetup = document.getElementById("btn-close-setup");
  var dropzone = document.getElementById("dropzone");
  var extractStatus = document.getElementById("extract-status");
  var hashOverrideRow = document.getElementById("hash-override-row");
  var btnExtractAnyway = document.getElementById("btn-extract-anyway");
  var hashesSummary = document.getElementById("hashes-summary");
  var footerControls = document.getElementById("footer-controls");
  var canvasShell = document.getElementById("canvas-shell");
  var canvas = document.getElementById("canvas");
  var stageWrap = document.getElementById("stage-wrap");

  var sf2Pill = document.getElementById("sf2-pill");
  var btnAssets = document.getElementById("btn-assets");
  var btnFullscreen = document.getElementById("btn-fullscreen");
  var btnReset = document.getElementById("btn-reset");
  var storageStatus = document.getElementById("storage-status");
  var toastEl = document.getElementById("llk-toast");

  var sf2ProgressPanel = document.getElementById("sf2-progress-panel");
  var sf2ProgressLabel = document.getElementById("sf2-progress-label");
  var sf2ProgressStats = document.getElementById("sf2-progress-stats");
  var sf2ProgressTrack = document.getElementById("sf2-progress-track");
  var sf2ProgressFill = document.getElementById("sf2-progress-fill");
  var btnCancelSf2 = document.getElementById("btn-cancel-sf2");

  var inputAnyFile = document.getElementById("input-any-file");
  var inputFolder = document.getElementById("input-folder");
  var inputDialogHst = document.getElementById("input-dialog-hst");
  var inputDialogSf2 = document.getElementById("input-dialog-sf2");

  var mod = null;
  var gameStarted = false;
  var syncInProgress = false;
  var syncQueued = false;
  var syncTimer = null;
  var sf2AbortController = null;
  var pendingUnverifiedExe = null;
  var toastTimer = null;
  var currentScaleFree = false;
  var currentUiLang = "en";

  function normalizeLang(raw) {
    var s = String(raw || "").trim().toLowerCase().replace(/_/g, "-");
    if (s === "zh-tw" || s === "zh-hk" || s === "zh-mo" || s.indexOf("zh-hant") === 0) return "zh-TW";
    if (s === "zh-cn" || s === "zh-sg" || s.indexOf("zh-hans") === 0 || s === "zh") return "zh-CN";
    if (s === "vi" || s.indexOf("vi-") === 0) return "vi";
    return "en";
  }

  function applyShellLocale(lang) {
    currentUiLang = UI_I18N[lang] ? lang : normalizeLang(lang);
    var t = UI_I18N[currentUiLang] || UI_I18N.en;
    document.documentElement.setAttribute("lang", currentUiLang);
    btnAssets.textContent = t.assetsBtn;
    btnFullscreen.textContent = t.fullscreenBtn;
    btnReset.textContent = t.resetBtn;
    btnCancelSf2.textContent = t.cancelBtn;
    bootHeading.textContent = t.bootHeading;
    setupHeading.textContent = t.setupHeading;
    btnCloseSetup.textContent = t.backToGame;
    setupDesc.innerHTML = t.setupDesc;
    dropTitle.innerHTML = t.dropTitle;
    btnPickFile.textContent = t.pickFile;
    btnPickFolder.textContent = t.pickFolder;
    btnExtractAnyway.textContent = t.extractAnyway;
    hashesSummary.textContent = t.hashesSummary;
    footerControls.textContent = t.footerControls;
  }

  function showToast(msg, ms) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.hidden = true;
    }, ms || 3000);
  }

  function setExtractStatus(msg, kind) {
    extractStatus.hidden = false;
    extractStatus.textContent = msg;
    extractStatus.className = "llk-status-box" + (kind ? " is-" + kind : "");
  }

  function formatMB(bytes) {
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  /* ---- Emscripten Virtual FS + IDBFS Persistence ---- */

  function mkdirp(FS, path) {
    var parts = path.split("/").filter(Boolean);
    var cur = "";
    for (var i = 0; i < parts.length; i++) {
      cur += "/" + parts[i];
      try {
        FS.mkdir(cur);
      } catch (_) {}
    }
  }

  function pathExists(FS, path) {
    try {
      FS.stat(path);
      return true;
    } catch (_) {
      return false;
    }
  }

  function rmTree(FS, dirPath) {
    if (!pathExists(FS, dirPath)) return;
    var entries = FS.readdir(dirPath);
    for (var i = 0; i < entries.length; i++) {
      var name = entries[i];
      if (name === "." || name === "..") continue;
      var full = dirPath + "/" + name;
      var st = FS.stat(full);
      if (FS.isDir(st.mode)) {
        rmTree(FS, full);
        FS.rmdir(full);
      } else {
        FS.unlink(full);
      }
    }
  }

  function syncFromIndexedDB() {
    return new Promise(function (resolve, reject) {
      mod.FS.syncfs(true, function (err) {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  function syncToIndexedDB() {
    if (!mod) return Promise.resolve();
    if (syncInProgress) {
      syncQueued = true;
      return Promise.resolve();
    }
    syncInProgress = true;
    storageStatus.textContent = "Saving to IndexedDB...";
    return new Promise(function (resolve) {
      mod.FS.syncfs(false, function (err) {
        syncInProgress = false;
        if (err) {
          console.error("[llk2-wasm] IDBFS sync error:", err);
          storageStatus.textContent = "IndexedDB save warning";
        } else {
          storageStatus.textContent = "Saved in browser IndexedDB";
        }
        if (syncQueued) {
          syncQueued = false;
          syncToIndexedDB().then(resolve);
        } else {
          resolve();
        }
      });
    });
  }

  function scheduleSyncToIDB() {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      syncTimer = null;
      syncToIndexedDB();
    }, 250);
  }

  function hasRequiredAssets() {
    if (!mod) return false;
    var FS = mod.FS;
    var imgExts = [".bmp", ".jpg", ".gif", ".png", ".BMP", ".JPG", ".GIF", ".PNG"];
    var imgStems = [
      "Pic_Title_Picture", "Pic_Data_Picture", "Pic_MjData_Picture",
      "Pic_Level_0_Picture", "Pic_Level_1_Picture", "Pic_Level_2_Picture",
      "Pic_Level_3_Picture", "Pic_Level_4_Picture", "Pic_Level_5_Picture",
      "Pic_Level_6_Picture", "Form_Explain_Picture", "Form_Author_Picture"
    ];
    for (var i = 0; i < imgStems.length; i++) {
      var found = false;
      for (var e = 0; e < imgExts.length; e++) {
        if (pathExists(FS, ASSETS_DIR + "/images/" + imgStems[i] + imgExts[e])) {
          found = true;
          break;
        }
      }
      if (!found) return false;
    }
    for (var s = 201; s <= 206; s++) {
      if (!pathExists(FS, ASSETS_DIR + "/sfx/" + s + ".wav")) return false;
    }
    for (var m = 101; m <= 103; m++) {
      if (!pathExists(FS, ASSETS_DIR + "/midi/" + m + ".mid")) return false;
    }
    return true;
  }

  function writeAssetMap(fileMap, clearExistingImages) {
    var FS = mod.FS;
    if (clearExistingImages && pathExists(FS, ASSETS_DIR + "/images")) {
      var keys = Object.keys(fileMap);
      var replacedStems = {};
      for (var k = 0; k < keys.length; k++) {
        if (keys[k].indexOf("images/") === 0) {
          var base = keys[k].slice(7).replace(/\.[^.]+$/, "");
          replacedStems[base] = true;
        }
      }
      var curImgs = FS.readdir(ASSETS_DIR + "/images");
      for (var c = 0; c < curImgs.length; c++) {
        var f = curImgs[c];
        if (f === "." || f === "..") continue;
        var stem = f.replace(/\.[^.]+$/, "");
        if (replacedStems[stem]) {
          try { FS.unlink(ASSETS_DIR + "/images/" + f); } catch (_) {}
        }
      }
    }

    var relPaths = Object.keys(fileMap);
    for (var i = 0; i < relPaths.length; i++) {
      var rel = relPaths[i];
      var full = ASSETS_DIR + "/" + rel;
      var dir = full.slice(0, full.lastIndexOf("/"));
      mkdirp(FS, dir);
      FS.writeFile(full, fileMap[rel]);
    }
  }

  /* ---- Web Audio Unlock & SoundFont Status ---- */

  function unlockWebAudio() {
    try {
      var ctx = null;
      if (mod && mod.SDL3 && mod.SDL3.audioContext) ctx = mod.SDL3.audioContext;
      else if (mod && mod.SDL2 && mod.SDL2.audioContext) ctx = mod.SDL2.audioContext;
      else if (window.SDL3 && window.SDL3.audioContext) ctx = window.SDL3.audioContext;
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(function () {});
      }
      if (mod && gameStarted) {
        mod.ccall("llk2_wasm_resume_audio", null, [], []);
      }
    } catch (_) {}
  }

  function refreshSoundFontUI() {
    if (!mod) return;
    var hasCachedSf2 = pathExists(mod.FS, SF2_PATH);
    var activeName = gameStarted
      ? mod.ccall("llk2_wasm_get_soundfont_name", "string", [], [])
      : (hasCachedSf2 ? "GeneralUser-GS.sf2" : "Builtin-GM-Fallback.sf2");

    var isHq = activeName && activeName !== "Builtin-GM-Fallback.sf2" && activeName !== "None";
    sf2Pill.textContent = "Synth: " + activeName + (isHq ? " \u2713" : "");
    sf2Pill.classList.toggle("is-hq", isHq);
  }

  /* ---- On-Demand SoundFont Streaming Download with Progress Bar ---- */

  async function downloadGeneralUserSoundFont() {
    if (sf2AbortController) return;
    sf2AbortController = new AbortController();
    sf2ProgressPanel.hidden = false;
    sf2ProgressLabel.textContent = "Connecting to GeneralUser-GS.sf2...";
    sf2ProgressStats.textContent = "0.0 / 30.8 MB (0%)";
    sf2ProgressFill.style.width = "0%";
    sf2ProgressTrack.setAttribute("aria-valuenow", "0");

    try {
      var response = null;
      var lastErr = null;
      for (var i = 0; i < SF2_URLS.length; i++) {
        try {
          var resp = await fetch(SF2_URLS[i], { signal: sf2AbortController.signal });
          if (resp.ok && resp.body) {
            var ct = (resp.headers.get("content-type") || "").toLowerCase();
            if (ct.indexOf("text/html") === -1) {
              response = resp;
              break;
            }
          }
        } catch (err) {
          if (err && err.name === "AbortError") throw err;
          lastErr = err;
        }
      }
      if (!response) {
        throw lastErr || new Error("Could not download GeneralUser-GS.sf2 from any mirror.");
      }

      var totalBytes = parseInt(response.headers.get("content-length") || "0", 10) || SF2_EXPECTED_BYTES;
      var reader = response.body.getReader();
      var chunks = [];
      var received = 0;
      var startTs = performance.now();

      sf2ProgressLabel.textContent = "Downloading GeneralUser-GS.sf2...";

      while (true) {
        var step = await reader.read();
        if (step.done) break;
        chunks.push(step.value);
        received += step.value.length;

        var pct = Math.min(100, Math.round((received / totalBytes) * 100));
        var elapsedSec = Math.max(0.05, (performance.now() - startTs) / 1000);
        var mbps = (received / (1024 * 1024)) / elapsedSec;
        sf2ProgressFill.style.width = pct + "%";
        sf2ProgressTrack.setAttribute("aria-valuenow", String(pct));
        sf2ProgressStats.textContent =
          formatMB(received) + " / " + formatMB(totalBytes) +
          " (" + pct + "%) \u00B7 " + mbps.toFixed(1) + " MB/s";
      }

      sf2ProgressLabel.textContent = "Installing SoundFont into audio engine & caching...";
      var merged = new Uint8Array(received);
      var offset = 0;
      for (var c = 0; c < chunks.length; c++) {
        merged.set(chunks[c], offset);
        offset += chunks[c].length;
      }

      mkdirp(mod.FS, DATA_DIR);
      mod.FS.writeFile(SF2_PATH, merged);

      if (gameStarted) {
        var ok = mod.ccall("llk2_wasm_load_soundfont", "number", ["string"], [SF2_PATH]);
        if (!ok) {
          throw new Error("Audio engine rejected downloaded SoundFont file.");
        }
      }
      await syncToIndexedDB();
      refreshSoundFontUI();
      showToast("GeneralUser-GS.sf2 loaded & cached in browser!", 4000);
    } catch (err) {
      if (err && err.name === "AbortError") {
        showToast("SoundFont download cancelled.");
      } else {
        console.error("[llk2-wasm] SF2 download error:", err);
        showToast("SoundFont download failed: " + (err ? err.message : err), 5000);
      }
    } finally {
      sf2AbortController = null;
      sf2ProgressPanel.hidden = true;
    }
  }

  /* ---- Start / Reload WASM Game Engine ---- */

  function detectInitialLangArg() {
    var queryLang = new URLSearchParams(location.search).get("lang");
    var savedPortalLang = null;
    try { savedPortalLang = localStorage.getItem("llk2_ur_lang"); } catch (_) {}
    var raw = queryLang || savedPortalLang ||
              (navigator.languages && navigator.languages[0]) ||
              navigator.language || "en";
    var norm = normalizeLang(raw);
    applyShellLocale(norm);
    return queryLang ? ("!" + norm) : norm;
  }

  function startOrReloadGame() {
    bootPanel.hidden = true;
    setupPanel.hidden = true;
    canvasShell.hidden = false;

    if (!gameStarted) {
      var langArg = detectInitialLangArg();
      var rc = mod.ccall("llk2_wasm_start", "number", ["string", "string"], [DATA_DIR, langArg]);
      if (rc !== 0) {
        var errMsg = mod.ccall("llk2_wasm_last_error", "string", [], []);
        canvasShell.hidden = true;
        setupPanel.hidden = false;
        setExtractStatus("Failed to start engine (code " + rc + "): " + errMsg, "err");
        return false;
      }
      gameStarted = true;
      btnCloseSetup.hidden = false;
      refreshSoundFontUI();
      canvas.focus();
      return true;
    }

    var ok = mod.ccall("llk2_wasm_reload_assets", "number", [], []);
    if (!ok) {
      var reloadErr = mod.ccall("llk2_wasm_last_error", "string", [], []);
      showToast("Reload failed: " + reloadErr, 4500);
      return false;
    }
    refreshSoundFontUI();
    canvas.focus();
    showToast("Assets & audio reloaded!", 2500);
    return true;
  }

  /* ---- Drag & Drop / File & Folder Ingestion ---- */

  async function ingestFiles(fileList, allowUnknownHash) {
    if (!fileList || !fileList.length) return;
    hashOverrideRow.hidden = true;
    pendingUnverifiedExe = null;

    var files = Array.prototype.slice.call(fileList);

    if (files.length === 1 && /\.(sf2|sf3)$/i.test(files[0].name)) {
      var sfBytes = new Uint8Array(await files[0].arrayBuffer());
      var dst = DATA_DIR + "/" + files[0].name.replace(/[^a-zA-Z0-9._-]/g, "_");
      mkdirp(mod.FS, DATA_DIR);
      mod.FS.writeFile(dst, sfBytes);
      if (gameStarted) {
        mod.ccall("llk2_wasm_load_soundfont", "number", ["string"], [dst]);
      }
      await syncToIndexedDB();
      refreshSoundFontUI();
      showToast("Loaded custom SoundFont: " + files[0].name);
      if (gameStarted) {
        setupPanel.hidden = true;
        canvasShell.hidden = false;
      }
      return;
    }

    if (files.length === 1 && /\.(exe|zip)$/i.test(files[0].name)) {
      var f = files[0];
      setExtractStatus("Unpacking " + f.name + " locally in browser...", "");
      try {
        var raw = new Uint8Array(await f.arrayBuffer());
        var res = await window.LLK2Extractor.extractFromAnyBytes(f.name, raw, {
          allowUnknownHash: !!allowUnknownHash
        });
        writeAssetMap(res.files, true);
        await syncToIndexedDB();
        if (!hasRequiredAssets()) {
          setExtractStatus(
            "Imported " + res.fileCount + " files from " + res.edition +
            ", but base game assets are still incomplete. Drop original D4s.exe or lianliankan2.ExE first!",
            "err"
          );
          return;
        }
        setExtractStatus(
          "Verified & extracted " + res.edition + " (" + res.fileCount + " files) into IndexedDB!",
          "ok"
        );
        startOrReloadGame();
      } catch (err) {
        if (err && err.code === "HASH_MISMATCH") {
          pendingUnverifiedExe = f;
          hashOverrideRow.hidden = false;
        }
        setExtractStatus("Extraction error: " + (err ? err.message : err), "err");
      }
      return;
    }

    setExtractStatus("Importing " + files.length + " selected files...", "");
    var assetMap = {};
    var ostCount = 0;

    for (var i = 0; i < files.length; i++) {
      var item = files[i];
      var relPath = item.webkitRelativePath || item.name;
      var norm = window.LLK2Extractor.normalizeAssetRelPath(relPath);
      if (norm) {
        assetMap[norm] = new Uint8Array(await item.arrayBuffer());
        continue;
      }
      var lower = item.name.toLowerCase();
      if (/\.(mp3|wav|flac)$/.test(lower)) {
        var ext = lower.slice(lower.lastIndexOf("."));
        var trackNum = null;
        if (/^(101|01\b)/.test(lower)) trackNum = 101;
        else if (/^(102|02\b)/.test(lower)) trackNum = 102;
        else if (/^(103|03\b)/.test(lower)) trackNum = 103;
        if (trackNum) {
          assetMap["ost/" + trackNum + ext] = new Uint8Array(await item.arrayBuffer());
          ostCount++;
        }
      }
    }

    var count = Object.keys(assetMap).length;
    if (count === 0) {
      setExtractStatus("No recognized D4s.exe, ZIP, assets/ files, or OST tracks (101..103) found.", "err");
      return;
    }

    writeAssetMap(assetMap, true);
    await syncToIndexedDB();

    if (!hasRequiredAssets()) {
      setExtractStatus(
        "Imported " + count + " files" + (ostCount ? " (" + ostCount + " OST tracks)" : "") +
        ". Base assets are still missing — drop original D4s.exe or lianliankan2.ExE to play!",
        "err"
      );
      return;
    }

    setExtractStatus("Imported " + count + " files into browser IndexedDB!", "ok");
    startOrReloadGame();
  }

  async function collectDroppedFiles(dataTransfer) {
    var items = dataTransfer.items;
    if (!items || !items.length || !items[0].webkitGetAsEntry) {
      return Array.prototype.slice.call(dataTransfer.files || []);
    }
    var collected = [];
    async function walkEntry(entry, prefix) {
      if (entry.isFile) {
        var file = await new Promise(function (resolve, reject) {
          entry.file(resolve, reject);
        });
        Object.defineProperty(file, "webkitRelativePath", {
          value: prefix + file.name,
          configurable: true
        });
        collected.push(file);
      } else if (entry.isDirectory) {
        var reader = entry.createReader();
        while (true) {
          var batch = await new Promise(function (resolve, reject) {
            reader.readEntries(resolve, reject);
          });
          if (!batch.length) break;
          for (var i = 0; i < batch.length; i++) {
            await walkEntry(batch[i], prefix + entry.name + "/");
          }
        }
      }
    }
    for (var i = 0; i < items.length; i++) {
      var ent = items[i].webkitGetAsEntry();
      if (ent) await walkEntry(ent, "");
    }
    return collected;
  }

  /* ---- Global Bridges Called From C++ via EM_ASM ---- */

  window.llk2OnDataSaved = function () {
    scheduleSyncToIDB();
  };

  window.llk2UnlockAudio = function () {
    unlockWebAudio();
  };

  window.llk2RequestDownloadSoundFont = function () {
    downloadGeneralUserSoundFont();
  };

  window.llk2ExportHst = function (fsPath) {
    try {
      var data = mod.FS.readFile(fsPath);
      var blob = new Blob([data], { type: "application/octet-stream" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "d4s.hst";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      showToast("Downloaded legacy d4s.hst (120 bytes)");
    } catch (err) {
      showToast("Failed to export d4s.hst: " + err.message, 4000);
    }
  };

  window.llk2OpenFileDialog = function (actionId) {
    if (actionId === 0) {
      inputDialogHst.value = "";
      inputDialogHst.click();
    } else if (actionId === 2) {
      inputDialogSf2.value = "";
      inputDialogSf2.click();
    }
  };

  window.llk2OnWindowScale = function (targetW, targetH, isFree, isFullscreen) {
    currentScaleFree = !!isFree || !!isFullscreen;
    canvasShell.classList.toggle("is-free", currentScaleFree);
    if (isFullscreen) {
      if (!document.fullscreenElement && stageWrap.requestFullscreen) {
        stageWrap.requestFullscreen().catch(function () {});
      }
      fitCanvasToStage();
    } else {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
      if (isFree) {
        fitCanvasToStage();
      } else {
        canvas.style.width = targetW + "px";
        canvas.style.height = targetH + "px";
      }
    }
  };

  function fitCanvasToStage() {
    if (!mod || !gameStarted || !currentScaleFree) return;
    var rect = stageWrap.getBoundingClientRect();
    var w = Math.max(320, Math.floor(rect.width - (document.fullscreenElement ? 0 : 20)));
    var h = Math.max(240, Math.floor(rect.height - (document.fullscreenElement ? 0 : 20)));
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    mod.ccall("llk2_wasm_set_canvas_size", null, ["number", "number"], [w, h]);
  }

  /* ---- Parent Portal Sync (theme & language postMessage) ---- */

  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin || !e.data || typeof e.data !== "object") return;
    if (e.data.type === "llk2-theme" && (e.data.theme === "light" || e.data.theme === "dark")) {
      document.documentElement.setAttribute("data-theme", e.data.theme);
    } else if (e.data.type === "llk2-lang" && e.data.lang) {
      var norm = normalizeLang(e.data.lang);
      applyShellLocale(norm);
      if (mod && gameStarted) {
        mod.ccall("llk2_wasm_set_language", null, ["string"], [norm]);
      }
    }
  });

  /* ---- UI Event Wiring ---- */

  window.addEventListener("resize", fitCanvasToStage);
  document.addEventListener("fullscreenchange", function () {
    if (document.fullscreenElement) {
      currentScaleFree = true;
      canvasShell.classList.add("is-free");
      fitCanvasToStage();
    }
  });

  document.addEventListener("pointerdown", unlockWebAudio, { passive: true });
  document.addEventListener("keydown", unlockWebAudio, { passive: true });

  btnCancelSf2.addEventListener("click", function () {
    if (sf2AbortController) sf2AbortController.abort();
  });

  btnAssets.addEventListener("click", function () {
    setupPanel.hidden = false;
    canvasShell.hidden = true;
    btnCloseSetup.hidden = !gameStarted;
  });

  btnCloseSetup.addEventListener("click", function () {
    setupPanel.hidden = true;
    canvasShell.hidden = false;
    canvas.focus();
  });

  btnFullscreen.addEventListener("click", function () {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(function () {});
    } else if (stageWrap.requestFullscreen) {
      stageWrap.requestFullscreen().catch(function () {});
    }
  });

  btnReset.addEventListener("click", async function () {
    var t = UI_I18N[currentUiLang] || UI_I18N.en;
    if (!confirm(t.resetConfirm)) return;
    try {
      rmTree(mod.FS, DATA_DIR);
      await syncToIndexedDB();
      location.reload();
    } catch (err) {
      showToast("Reset error: " + err.message, 4000);
    }
  });

  btnPickFile.addEventListener("click", function () {
    inputAnyFile.value = "";
    inputAnyFile.click();
  });
  btnPickFolder.addEventListener("click", function () {
    inputFolder.value = "";
    inputFolder.click();
  });
  inputAnyFile.addEventListener("change", function () { ingestFiles(inputAnyFile.files, false); });
  inputFolder.addEventListener("change", function () { ingestFiles(inputFolder.files, false); });
  btnExtractAnyway.addEventListener("click", function () {
    if (pendingUnverifiedExe) ingestFiles([pendingUnverifiedExe], true);
  });

  inputDialogHst.addEventListener("change", async function () {
    var f = inputDialogHst.files && inputDialogHst.files[0];
    if (!f || !mod) return;
    var bytes = new Uint8Array(await f.arrayBuffer());
    var dst = DATA_DIR + "/imported.hst";
    mod.FS.writeFile(dst, bytes);
    mod.ccall("llk2_wasm_notify_file_choice", null, ["number", "string"], [0, dst]);
    showToast("Imported " + f.name);
  });

  inputDialogSf2.addEventListener("change", async function () {
    var f = inputDialogSf2.files && inputDialogSf2.files[0];
    if (!f || !mod) return;
    var bytes = new Uint8Array(await f.arrayBuffer());
    var dst = DATA_DIR + "/" + f.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    mod.FS.writeFile(dst, bytes);
    mod.ccall("llk2_wasm_notify_file_choice", null, ["number", "string"], [2, dst]);
    await syncToIndexedDB();
    setTimeout(refreshSoundFontUI, 250);
    showToast("Loaded SoundFont: " + f.name);
  });

  ["dragenter", "dragover"].forEach(function (evName) {
    dropzone.addEventListener(evName, function (e) {
      e.preventDefault();
      dropzone.classList.add("is-dragover");
    });
  });
  ["dragleave", "drop"].forEach(function (evName) {
    dropzone.addEventListener(evName, function (e) {
      e.preventDefault();
      dropzone.classList.remove("is-dragover");
    });
  });
  dropzone.addEventListener("drop", async function (e) {
    var dropped = await collectDroppedFiles(e.dataTransfer);
    ingestFiles(dropped, false);
  });

  /* ---- Bootstrap Emscripten WASM Module ---- */

  async function boot() {
    detectInitialLangArg();
    try {
      bootStatus.textContent = (UI_I18N[currentUiLang] || UI_I18N.en).bootStatus;
      var buildTag = window.LLK2_WASM_BUILD || "";
      mod = await window.createLLK2Module({
        canvas: canvas,
        locateFile: function (path, prefix) {
          var url = (prefix || "") + path;
          return buildTag ? (url + "?v=" + encodeURIComponent(buildTag)) : url;
        },
        print: function (t) { console.log("[llk2-wasm]", t); },
        printErr: function (t) { console.warn("[llk2-wasm]", t); }
      });
      window.LLK2_WASM_MODULE = mod;

      mkdirp(mod.FS, DATA_DIR);
      mod.FS.mount(mod.IDBFS, {}, DATA_DIR);
      await syncFromIndexedDB();
      storageStatus.textContent = "IndexedDB mounted";

      refreshSoundFontUI();
      bootPanel.hidden = true;

      if (hasRequiredAssets()) {
        startOrReloadGame();
      } else {
        setupPanel.hidden = false;
      }
    } catch (err) {
      console.error("[llk2-wasm] Boot error:", err);
      bootStatus.textContent = "Failed to initialize WebAssembly engine: " + (err ? err.message : err);
    }
  }

  boot();
})();
