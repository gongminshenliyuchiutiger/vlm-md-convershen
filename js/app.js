/**
 * VLM-MD ConverShen 主程式入口
 * 負責狀態管理、UI 綁定、深淺主題切換、Gemini 設定與批次轉換流程
 */

import { initMascot } from "./mascot.js";
import { processUploadedFiles, rotateImageDataUrl } from "./file-handler.js";
import {
  PROMPT_PRESETS,
  convertImageToMarkdown,
  testGeminiConnection,
  fetchAvailableGeminiModels,
} from "./vlm-client.js";
import {
  renderMarkdownToElement,
  downloadSingleMarkdown,
  downloadMergedMarkdown,
  downloadZipMarkdown,
} from "./markdown-renderer.js";

const STORAGE_KEYS = {
  SETTINGS: "vlm_md_convershen_settings_v1",
  HISTORY: "vlm_md_convershen_history_v1",
  THEME: "vlm_md_convershen_theme_v1",
};

const DEFAULT_SETTINGS = {
  apiKey: "",
  model: "gemini-2.5-flash",
  customModel: "",
  temperature: 0.1,
  pdfScale: 2.0,
  promptMode: "standard",
  customPrompt: "",
};

// 應用程式全域狀態
const state = {
  settings: loadSettings(),
  history: loadHistory(),
  items: [],
  activeId: null,
  zoom: 1,
  viewMode: "preview", // preview | raw | split
  isConverting: false,
};

// DOM 節點快取
const el = {
  html: document.documentElement,
  hljsDark: document.getElementById("hljs-theme-dark"),
  hljsLight: document.getElementById("hljs-theme-light"),

  // 頂部導覽
  activeModelPill: document.getElementById("activeModelPill"),
  activeModelLabel: document.getElementById("activeModelLabel"),
  btnHistory: document.getElementById("btnHistory"),
  btnSettings: document.getElementById("btnSettings"),
  btnThemeToggle: document.getElementById("btnThemeToggle"),
  themeIcon: document.getElementById("themeIcon"),

  // 工具列
  btnUploadTrigger: document.getElementById("btnUploadTrigger"),
  fileInput: document.getElementById("fileInput"),
  btnPasteHint: document.getElementById("btnPasteHint"),
  promptModeSelect: document.getElementById("promptModeSelect"),
  btnConvertCurrent: document.getElementById("btnConvertCurrent"),
  btnConvertAll: document.getElementById("btnConvertAll"),
  btnClearAll: document.getElementById("btnClearAll"),

  // 行動版分頁
  mobileTabs: document.querySelectorAll(".mobile-tab"),
  paneInput: document.getElementById("paneInput"),
  paneOutput: document.getElementById("paneOutput"),

  // 左欄：原圖與佇列
  queueCountBadge: document.getElementById("queueCountBadge"),
  btnZoomOut: document.getElementById("btnZoomOut"),
  zoomIndicator: document.getElementById("zoomIndicator"),
  btnZoomIn: document.getElementById("btnZoomIn"),
  btnRotateRight: document.getElementById("btnRotateRight"),
  btnFullscreenImg: document.getElementById("btnFullscreenImg"),
  dropzone: document.getElementById("dropzone"),
  imageViewerWrap: document.getElementById("imageViewerWrap"),
  activePreviewImg: document.getElementById("activePreviewImg"),
  convertingOverlay: document.getElementById("convertingOverlay"),
  convertingStatusText: document.getElementById("convertingStatusText"),
  activeItemName: document.getElementById("activeItemName"),
  activeItemStatus: document.getElementById("activeItemStatus"),
  queueStrip: document.getElementById("queueStrip"),

  // 右欄：Markdown 輸出
  viewBtns: document.querySelectorAll(".view-btn"),
  btnCopyMd: document.getElementById("btnCopyMd"),
  btnDownloadMd: document.getElementById("btnDownloadMd"),
  btnExportMerged: document.getElementById("btnExportMerged"),
  btnExportZip: document.getElementById("btnExportZip"),
  mdWorkspace: document.getElementById("mdWorkspace"),
  mdEmptyState: document.getElementById("mdEmptyState"),
  btnOpenSettingsFromEmpty: document.getElementById("btnOpenSettingsFromEmpty"),
  mdRawPane: document.getElementById("mdRawPane"),
  mdTextarea: document.getElementById("mdTextarea"),
  mdPreviewPane: document.getElementById("mdPreviewPane"),
  mdPreviewContent: document.getElementById("mdPreviewContent"),
  mdStatsChars: document.getElementById("mdStatsChars"),
  mdStatsLines: document.getElementById("mdStatsLines"),
  mdStatsDuration: document.getElementById("mdStatsDuration"),

  // 設定抽屜
  settingsBackdrop: document.getElementById("settingsBackdrop"),
  settingsDrawer: document.getElementById("settingsDrawer"),
  btnCloseSettings: document.getElementById("btnCloseSettings"),
  apiKeyInput: document.getElementById("apiKeyInput"),
  btnToggleApiKey: document.getElementById("btnToggleApiKey"),
  apiGuideBox: document.getElementById("apiGuideBox"),
  modelSelect: document.getElementById("modelSelect"),
  customModelInput: document.getElementById("customModelInput"),
  btnFetchModels: document.getElementById("btnFetchModels"),
  temperatureInput: document.getElementById("temperatureInput"),
  pdfScaleInput: document.getElementById("pdfScaleInput"),
  customPromptInput: document.getElementById("customPromptInput"),
  btnTestConnection: document.getElementById("btnTestConnection"),
  btnSaveSettings: document.getElementById("btnSaveSettings"),

  // 歷史紀錄抽屜
  historyBackdrop: document.getElementById("historyBackdrop"),
  historyDrawer: document.getElementById("historyDrawer"),
  btnCloseHistory: document.getElementById("btnCloseHistory"),
  historyList: document.getElementById("historyList"),
  btnClearHistory: document.getElementById("btnClearHistory"),

  // 燈箱、通知、吉祥物
  imageLightbox: document.getElementById("imageLightbox"),
  lightboxImg: document.getElementById("lightboxImg"),
  btnCloseLightbox: document.getElementById("btnCloseLightbox"),
  toastContainer: document.getElementById("toastContainer"),
  mascotContainer: document.getElementById("mascotContainer"),
};

/* =========================================================
   本機儲存讀寫
   ========================================================= */
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettingsToStorage() {
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
  } catch {
    showToast("無法將設定寫入瀏覽器儲存空間。", "warning");
  }
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistoryToStorage() {
  try {
    // 最多保留最近 30 筆轉換紀錄，避免超出 localStorage 容量
    const trimmed = state.history.slice(0, 30);
    state.history = trimmed;
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(trimmed));
  } catch {
    // 忽略儲存容量上限錯誤
  }
}

/* =========================================================
   Toast 通知系統（全面使用 Font Awesome 圖示）
   ========================================================= */
function showToast(message, type = "info") {
  const iconMap = {
    success: "fa-solid fa-circle-check",
    error: "fa-solid fa-circle-exclamation",
    warning: "fa-solid fa-triangle-exclamation",
    info: "fa-solid fa-circle-info",
  };

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;

  const icon = document.createElement("i");
  icon.className = iconMap[type] || iconMap.info;

  const text = document.createElement("span");
  text.textContent = message;

  toast.appendChild(icon);
  toast.appendChild(text);
  el.toastContainer.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-8px)";
    toast.style.transition = "opacity 0.25s ease, transform 0.25s ease";
    window.setTimeout(() => toast.remove(), 260);
  }, 3600);
}

/* =========================================================
   深淺雙主題切換
   ========================================================= */
function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  el.html.setAttribute("data-theme", next);

  if (next === "light") {
    el.themeIcon.className = "fa-solid fa-moon";
    el.hljsDark.disabled = true;
    el.hljsLight.disabled = false;
  } else {
    el.themeIcon.className = "fa-solid fa-sun";
    el.hljsDark.disabled = false;
    el.hljsLight.disabled = true;
  }

  try {
    localStorage.setItem(STORAGE_KEYS.THEME, next);
  } catch {
    // 略過
  }
}

function initTheme() {
  let saved = "dark";
  try {
    saved = localStorage.getItem(STORAGE_KEYS.THEME) || "dark";
  } catch {
    saved = "dark";
  }
  applyTheme(saved);
}

/* =========================================================
   取得目前啟用中的模型名稱與提示詞
   ========================================================= */
function getEffectiveModel() {
  if (state.settings.model === "__custom__") {
    return (state.settings.customModel || "gemini-2.5-flash").trim();
  }
  return (state.settings.model || "gemini-2.5-flash").trim();
}

function getEffectivePrompt() {
  const mode = state.settings.promptMode;
  if (mode === "custom" && state.settings.customPrompt.trim()) {
    return state.settings.customPrompt.trim();
  }
  return PROMPT_PRESETS[mode] || PROMPT_PRESETS.standard;
}

function updateActiveModelBadge() {
  const modelId = getEffectiveModel();
  const hasKey = Boolean(state.settings.apiKey.trim());
  el.activeModelLabel.textContent = hasKey
    ? `Gemini · ${modelId}`
    : `尚未設定金鑰 · ${modelId}`;
}

/* =========================================================
   抽屜開關（設定 / 歷史紀錄）
   ========================================================= */
function populateSettingsForm() {
  el.apiKeyInput.value = state.settings.apiKey || "";
  el.temperatureInput.value = state.settings.temperature ?? 0.1;
  el.pdfScaleInput.value = String(state.settings.pdfScale || 2.0);
  el.customPromptInput.value = state.settings.customPrompt || "";

  // 若已有金鑰則預設收合教學，尚未設定金鑰則自動展開方便查看
  el.apiGuideBox.open = !state.settings.apiKey.trim();

  // 檢查模型是否存在於下拉選單中
  const optionExists = Array.from(el.modelSelect.options).some(
    (opt) => opt.value === state.settings.model
  );
  if (optionExists) {
    el.modelSelect.value = state.settings.model;
  } else if (state.settings.model) {
    // 自動插入一個選項以保留已儲存模型
    const opt = document.createElement("option");
    opt.value = state.settings.model;
    opt.textContent = state.settings.model;
    const customOpt = el.modelSelect.querySelector('option[value="__custom__"]');
    el.modelSelect.insertBefore(opt, customOpt);
    el.modelSelect.value = state.settings.model;
  }

  el.customModelInput.value = state.settings.customModel || "";
  el.customModelInput.classList.toggle("hidden", el.modelSelect.value !== "__custom__");
}

function openSettingsDrawer() {
  populateSettingsForm();
  el.settingsBackdrop.classList.remove("hidden");
  el.settingsDrawer.classList.remove("hidden");
}

function closeSettingsDrawer() {
  el.settingsBackdrop.classList.add("hidden");
  el.settingsDrawer.classList.add("hidden");
}

function openHistoryDrawer() {
  renderHistoryList();
  el.historyBackdrop.classList.remove("hidden");
  el.historyDrawer.classList.remove("hidden");
}

function closeHistoryDrawer() {
  el.historyBackdrop.classList.add("hidden");
  el.historyDrawer.classList.add("hidden");
}

function renderHistoryList() {
  el.historyList.innerHTML = "";
  if (!state.history.length) {
    el.historyList.innerHTML = `
      <div class="history-empty">
        <i class="fa-solid fa-box-open"></i>
        <p>目前尚無歷程記錄</p>
      </div>
    `;
    return;
  }

  state.history.forEach((record) => {
    const card = document.createElement("div");
    card.className = "history-item";
    card.innerHTML = `
      <div class="history-item-head">
        <span class="history-item-title"><i class="fa-regular fa-file-lines"></i> ${escapeHtml(record.name)}</span>
        <span class="history-item-time">${escapeHtml(record.createdAt)}</span>
      </div>
      <p class="history-item-preview">${escapeHtml(record.markdown.slice(0, 140))}</p>
    `;
    card.addEventListener("click", () => {
      // 將歷史紀錄載入到目前右側工作區預覽
      const activeItem = getActiveItem();
      if (activeItem) {
        activeItem.markdown = record.markdown;
        activeItem.status = "done";
      } else {
        // 若目前沒有任何項目，建立一個純紀錄項目檢視
        const virtualItem = {
          id: `hist_${Date.now()}`,
          name: record.name,
          dataUrl: "",
          status: "done",
          markdown: record.markdown,
          durationMs: record.durationMs || null,
          errorMessage: "",
        };
        state.items.push(virtualItem);
        state.activeId = virtualItem.id;
      }
      renderAll();
      closeHistoryDrawer();
      switchMobilePane("output");
      showToast(`已載入歷程記錄：${record.name}`, "info");
    });
    el.historyList.appendChild(card);
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/* =========================================================
   項目佇列與畫面同步渲染
   ========================================================= */
function getActiveItem() {
  return state.items.find((item) => item.id === state.activeId) || null;
}

function renderQueue() {
  el.queueCountBadge.textContent = String(state.items.length);
  el.queueStrip.innerHTML = "";

  state.items.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = `queue-card ${item.id === state.activeId ? "active" : ""}`;

    const statusIconMap = {
      pending: '<i class="fa-regular fa-clock status-pending" title="待轉換"></i>',
      processing: '<i class="fa-solid fa-circle-notch fa-spin status-processing" title="轉換中"></i>',
      done: '<i class="fa-solid fa-circle-check status-done" title="已完成"></i>',
      error: '<i class="fa-solid fa-circle-exclamation status-error" title="轉換失敗"></i>',
    };

    const thumbHtml = item.dataUrl
      ? `<img src="${item.dataUrl}" alt="${escapeHtml(item.name)}" />`
      : `<div style="height:62px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);"><i class="fa-brands fa-markdown fa-lg"></i></div>`;

    card.innerHTML = `
      ${thumbHtml}
      <div class="queue-card-footer">
        <span>#${index + 1}</span>
        ${statusIconMap[item.status] || statusIconMap.pending}
      </div>
      <button type="button" class="queue-card-remove" title="移除此頁" aria-label="移除此頁">
        <i class="fa-solid fa-xmark"></i>
      </button>
    `;

    card.addEventListener("click", (e) => {
      if (e.target.closest(".queue-card-remove")) return;
      state.activeId = item.id;
      state.zoom = 1;
      renderAll();
    });

    card.querySelector(".queue-card-remove").addEventListener("click", (e) => {
      e.stopPropagation();
      removeItem(item.id);
    });

    el.queueStrip.appendChild(card);
  });
}

function removeItem(id) {
  const idx = state.items.findIndex((i) => i.id === id);
  if (idx === -1) return;
  state.items.splice(idx, 1);

  if (state.activeId === id) {
    const nextItem = state.items[idx] || state.items[idx - 1] || null;
    state.activeId = nextItem ? nextItem.id : null;
    state.zoom = 1;
  }
  renderAll();
}

function renderActiveImagePane() {
  const item = getActiveItem();
  const hasImage = Boolean(item && item.dataUrl);

  el.dropzone.classList.toggle("hidden", state.items.length > 0);
  el.imageViewerWrap.classList.toggle("hidden", state.items.length === 0);

  el.btnZoomIn.disabled = !hasImage;
  el.btnZoomOut.disabled = !hasImage;
  el.btnRotateRight.disabled = !hasImage || state.isConverting;
  el.btnFullscreenImg.disabled = !hasImage;
  el.zoomIndicator.textContent = `${Math.round(state.zoom * 100)}%`;

  if (!item) return;

  if (hasImage) {
    el.activePreviewImg.src = item.dataUrl;
    el.activePreviewImg.style.display = "block";
    el.activePreviewImg.style.transform = `scale(${state.zoom})`;
  } else {
    el.activePreviewImg.style.display = "none";
  }

  el.activeItemName.innerHTML = `<i class="fa-solid fa-file-image"></i> ${escapeHtml(item.name)}`;

  const statusLabels = {
    pending: '<i class="fa-regular fa-clock"></i> 待轉換',
    processing: '<i class="fa-solid fa-circle-notch fa-spin"></i> 轉換中...',
    done: '<i class="fa-solid fa-circle-check"></i> 轉換完成',
    error: '<i class="fa-solid fa-circle-exclamation"></i> 轉換失敗',
  };
  el.activeItemStatus.className = `meta-status status-${item.status}`;
  el.activeItemStatus.innerHTML = statusLabels[item.status] || "";

  el.convertingOverlay.classList.toggle("hidden", item.status !== "processing");
}

function renderMarkdownPane() {
  const item = getActiveItem();
  const mdText = item?.markdown || "";
  const hasContent = Boolean(mdText.trim());
  const hasAnyDone = state.items.some((i) => i.markdown && i.markdown.trim());

  el.btnCopyMd.disabled = !hasContent;
  el.btnDownloadMd.disabled = !hasContent;
  el.btnExportMerged.disabled = !hasAnyDone;
  el.btnExportZip.disabled = !hasAnyDone;

  el.mdEmptyState.classList.toggle("hidden", hasContent);

  // 依據檢視模式顯示原始碼或預覽
  el.mdWorkspace.classList.remove("view-preview", "view-raw", "view-split");
  el.mdWorkspace.classList.add(`view-${state.viewMode}`);

  if (!hasContent) {
    el.mdRawPane.classList.add("hidden");
    el.mdPreviewPane.classList.add("hidden");
  } else if (state.viewMode === "preview") {
    el.mdRawPane.classList.add("hidden");
    el.mdPreviewPane.classList.remove("hidden");
  } else if (state.viewMode === "raw") {
    el.mdRawPane.classList.remove("hidden");
    el.mdPreviewPane.classList.add("hidden");
  } else {
    el.mdRawPane.classList.remove("hidden");
    el.mdPreviewPane.classList.remove("hidden");
  }

  if (el.mdTextarea.value !== mdText) {
    el.mdTextarea.value = mdText;
  }

  renderMarkdownToElement(mdText, el.mdPreviewContent);
  updateMarkdownStats(mdText, item?.durationMs);
}

function updateMarkdownStats(text, durationMs) {
  const chars = text ? text.length : 0;
  const lines = text ? text.split(/\r?\n/).length : 0;
  el.mdStatsChars.innerHTML = `<i class="fa-solid fa-font"></i> ${chars.toLocaleString()} 字元`;
  el.mdStatsLines.innerHTML = `<i class="fa-solid fa-align-left"></i> ${lines.toLocaleString()} 行`;
  el.mdStatsDuration.innerHTML = durationMs
    ? `<i class="fa-solid fa-stopwatch"></i> ${(durationMs / 1000).toFixed(2)} 秒`
    : `<i class="fa-solid fa-stopwatch"></i> --`;
}

function updateToolbarButtons() {
  const activeItem = getActiveItem();
  const hasConvertibleActive = Boolean(activeItem && activeItem.dataUrl);
  const hasAnyImage = state.items.some((i) => Boolean(i.dataUrl));

  el.btnConvertCurrent.disabled = !hasConvertibleActive || state.isConverting;
  el.btnConvertAll.disabled = !hasAnyImage || state.isConverting;
  el.btnClearAll.disabled = state.items.length === 0 || state.isConverting;
}

function renderAll() {
  renderQueue();
  renderActiveImagePane();
  renderMarkdownPane();
  updateToolbarButtons();
}

/* =========================================================
   檔案匯入流程（上傳 / 拖放 / 剪貼簿）
   ========================================================= */
async function handleFilesIncoming(fileList) {
  if (!fileList || !fileList.length) return;

  try {
    const newItems = await processUploadedFiles(fileList, {
      pdfScale: state.settings.pdfScale,
      onProgress: (msg) => {
        el.convertingStatusText.textContent = msg;
      },
    });

    if (!newItems.length) {
      showToast("未偵測到支援的圖片或 PDF 檔案。", "warning");
      return;
    }

    state.items.push(...newItems);
    if (!state.activeId) {
      state.activeId = newItems[0].id;
    }
    state.zoom = 1;
    renderAll();
    showToast(`已成功匯入 ${newItems.length} 頁內容。`, "success");
  } catch (err) {
    showToast(err.message || "檔案匯入失敗。", "error");
  }
}

/* =========================================================
   VLM 轉換執行流程
   ========================================================= */
async function convertSingleItem(item) {
  if (!item || !item.dataUrl) return;

  if (!state.settings.apiKey.trim()) {
    showToast("請先在設定中輸入您的 Google Gemini API 金鑰。", "warning");
    openSettingsDrawer();
    return;
  }

  item.status = "processing";
  item.errorMessage = "";
  el.convertingStatusText.textContent = `正在使用 ${getEffectiveModel()} 轉換「${item.name}」...`;
  renderAll();

  try {
    const result = await convertImageToMarkdown({
      apiKey: state.settings.apiKey,
      model: getEffectiveModel(),
      imageDataUrl: item.dataUrl,
      prompt: getEffectivePrompt(),
      temperature: state.settings.temperature,
    });

    item.markdown = result.markdown;
    item.durationMs = result.durationMs;
    item.status = "done";

    // 寫入歷史紀錄
    state.history.unshift({
      id: `rec_${Date.now()}`,
      name: item.name,
      markdown: item.markdown,
      durationMs: item.durationMs,
      model: getEffectiveModel(),
      createdAt: new Date().toLocaleString("zh-TW", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
    });
    saveHistoryToStorage();

    renderAll();
    return true;
  } catch (err) {
    item.status = "error";
    item.errorMessage = err.message || "轉換失敗";
    renderAll();
    showToast(item.errorMessage, "error");
    return false;
  }
}

async function runConvertCurrent() {
  const item = getActiveItem();
  if (!item || state.isConverting) return;

  state.isConverting = true;
  updateToolbarButtons();
  const ok = await convertSingleItem(item);
  state.isConverting = false;
  renderAll();

  if (ok) {
    showToast(`「${item.name}」轉換完成！`, "success");
    switchMobilePane("output");
  }
}

async function runConvertAll() {
  const targets = state.items.filter((i) => Boolean(i.dataUrl));
  if (!targets.length || state.isConverting) return;

  if (!state.settings.apiKey.trim()) {
    showToast("請先在設定中輸入您的 Google Gemini API 金鑰。", "warning");
    openSettingsDrawer();
    return;
  }

  state.isConverting = true;
  updateToolbarButtons();

  let successCount = 0;
  for (const item of targets) {
    state.activeId = item.id;
    const ok = await convertSingleItem(item);
    if (ok) successCount += 1;
  }

  state.isConverting = false;
  renderAll();

  if (successCount > 0) {
    showToast(`批次轉換結束：成功 ${successCount} / ${targets.length} 頁。`, "success");
    switchMobilePane("output");
  }
}

/* =========================================================
   行動版分頁切換
   ========================================================= */
function switchMobilePane(paneName) {
  el.mobileTabs.forEach((tab) => {
    const isMatch = tab.dataset.mobilePane === paneName;
    tab.classList.toggle("active", isMatch);
    tab.setAttribute("aria-selected", String(isMatch));
  });

  el.paneInput.classList.toggle("active-mobile-pane", paneName === "input");
  el.paneOutput.classList.toggle("active-mobile-pane", paneName === "output");
}

/* =========================================================
   事件綁定與初始化
   ========================================================= */
function bindEvents() {
  // 主題切換
  el.btnThemeToggle.addEventListener("click", () => {
    const current = el.html.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  });

  // 頂部抽屜按鈕
  el.btnSettings.addEventListener("click", openSettingsDrawer);
  el.activeModelPill.addEventListener("click", openSettingsDrawer);
  el.btnOpenSettingsFromEmpty.addEventListener("click", openSettingsDrawer);
  el.btnCloseSettings.addEventListener("click", closeSettingsDrawer);
  el.settingsBackdrop.addEventListener("click", closeSettingsDrawer);

  el.btnHistory.addEventListener("click", openHistoryDrawer);
  el.btnCloseHistory.addEventListener("click", closeHistoryDrawer);
  el.historyBackdrop.addEventListener("click", closeHistoryDrawer);

  el.btnClearHistory.addEventListener("click", () => {
    state.history = [];
    saveHistoryToStorage();
    renderHistoryList();
    showToast("已清除所有歷程記錄。", "info");
  });

  // 設定抽屜表單控制
  el.btnToggleApiKey.addEventListener("click", () => {
    const isPwd = el.apiKeyInput.type === "password";
    el.apiKeyInput.type = isPwd ? "text" : "password";
    el.btnToggleApiKey.innerHTML = isPwd
      ? '<i class="fa-solid fa-eye-slash"></i>'
      : '<i class="fa-solid fa-eye"></i>';
  });

  el.modelSelect.addEventListener("change", () => {
    const isCustom = el.modelSelect.value === "__custom__";
    el.customModelInput.classList.toggle("hidden", !isCustom);
    if (isCustom) el.customModelInput.focus();
  });

  // 同步最新 Gemini 模型清單
  el.btnFetchModels.addEventListener("click", async () => {
    const key = el.apiKeyInput.value.trim();
    const icon = el.btnFetchModels.querySelector("i");
    icon.classList.add("fa-spin");
    el.btnFetchModels.disabled = true;

    try {
      const models = await fetchAvailableGeminiModels(key);
      if (!models.length) {
        showToast("未取得可用的 Gemini 模型，請確認金鑰權限。", "warning");
        return;
      }

      const prevSelected = el.modelSelect.value;
      el.modelSelect.innerHTML = "";
      models.forEach((m) => {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.displayName !== m.id ? `${m.id}（${m.displayName}）` : m.id;
        el.modelSelect.appendChild(opt);
      });

      const customOpt = document.createElement("option");
      customOpt.value = "__custom__";
      customOpt.textContent = "手動輸入其他模型名稱...";
      el.modelSelect.appendChild(customOpt);

      if (models.some((m) => m.id === prevSelected)) {
        el.modelSelect.value = prevSelected;
      }
      el.customModelInput.classList.toggle("hidden", el.modelSelect.value !== "__custom__");
      showToast(`已成功同步 ${models.length} 個可用 Gemini 模型！`, "success");
    } catch (err) {
      showToast(err.message || "同步模型清單失敗。", "error");
    } finally {
      icon.classList.remove("fa-spin");
      el.btnFetchModels.disabled = false;
    }
  });

  // 測試連線
  el.btnTestConnection.addEventListener("click", async () => {
    const apiKey = el.apiKeyInput.value.trim();
    const model =
      el.modelSelect.value === "__custom__"
        ? el.customModelInput.value.trim()
        : el.modelSelect.value;

    el.btnTestConnection.disabled = true;
    const origHtml = el.btnTestConnection.innerHTML;
    el.btnTestConnection.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> <span>測試中...</span>';

    try {
      await testGeminiConnection({ apiKey, model });
      showToast(`連線成功！模型 ${model} 已就緒。`, "success");
    } catch (err) {
      showToast(err.message || "連線測試失敗。", "error");
    } finally {
      el.btnTestConnection.disabled = false;
      el.btnTestConnection.innerHTML = origHtml;
    }
  });

  // 儲存設定
  el.btnSaveSettings.addEventListener("click", () => {
    state.settings.apiKey = el.apiKeyInput.value.trim();
    state.settings.model = el.modelSelect.value;
    state.settings.customModel = el.customModelInput.value.trim();
    state.settings.temperature = Number(el.temperatureInput.value) || 0.1;
    state.settings.pdfScale = Number(el.pdfScaleInput.value) || 2.0;
    state.settings.customPrompt = el.customPromptInput.value;

    saveSettingsToStorage();
    updateActiveModelBadge();
    closeSettingsDrawer();
    showToast("Gemini API 與模型設定已儲存。", "success");
  });

  // 轉換模式快速切換
  el.promptModeSelect.value = state.settings.promptMode || "standard";
  el.promptModeSelect.addEventListener("change", () => {
    state.settings.promptMode = el.promptModeSelect.value;
    saveSettingsToStorage();
    if (state.settings.promptMode === "custom" && !state.settings.customPrompt.trim()) {
      showToast("您已選擇自訂模式，可在「設定」中編輯專屬系統提示詞。", "info");
    }
  });

  // 檔案上傳與拖放
  el.btnUploadTrigger.addEventListener("click", () => el.fileInput.click());
  el.fileInput.addEventListener("change", (e) => {
    handleFilesIncoming(e.target.files);
    el.fileInput.value = "";
  });

  el.dropzone.addEventListener("click", () => el.fileInput.click());
  el.dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      el.fileInput.click();
    }
  });

  // 全域拖放支援
  ["dragenter", "dragover"].forEach((evt) => {
    el.paneInput.addEventListener(evt, (e) => {
      e.preventDefault();
      el.dropzone.classList.add("drag-over");
    });
  });

  ["dragleave", "drop"].forEach((evt) => {
    el.paneInput.addEventListener(evt, (e) => {
      e.preventDefault();
      el.dropzone.classList.remove("drag-over");
    });
  });

  el.paneInput.addEventListener("drop", (e) => {
    const files = e.dataTransfer?.files;
    if (files && files.length) {
      handleFilesIncoming(files);
    }
  });

  // 剪貼簿按鈕直接讀取圖片（同時支援 Ctrl+V 快捷鍵）
  el.btnPasteHint.addEventListener("click", async () => {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== "function") {
      showToast("此瀏覽器不支援按鈕直接讀取剪貼簿，請改按 Ctrl + V 貼上截圖。", "warning");
      return;
    }

    try {
      const clipboardItems = await navigator.clipboard.read();
      const imageFiles = [];
      const timeTag = new Date().toLocaleTimeString("zh-TW", { hour12: false }).replaceAll(":", "");

      for (const clipItem of clipboardItems) {
        const imgType = clipItem.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await clipItem.getType(imgType);
          const ext = imgType.split("/")[1]?.replace("jpeg", "jpg") || "png";
          const file = new File([blob], `剪貼簿截圖_${timeTag}.${ext}`, { type: imgType });
          imageFiles.push(file);
        }
      }

      if (!imageFiles.length) {
        showToast("剪貼簿中目前沒有圖片，請先截圖或複製圖片後再點選。", "warning");
        return;
      }

      await handleFilesIncoming(imageFiles);
    } catch (err) {
      if (err && err.name === "NotAllowedError") {
        showToast("瀏覽器未允許存取剪貼簿，請在網址列允許權限，或直接按 Ctrl + V 貼上。", "warning");
      } else {
        showToast("無法讀取剪貼簿圖片，請改按 Ctrl + V 貼上截圖。", "warning");
      }
    }
  });

  window.addEventListener("paste", (e) => {
    // 若焦點在輸入框中且貼上的是文字則不攔截
    const items = Array.from(e.clipboardData?.items || []);
    const imageFiles = items
      .filter((item) => item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter(Boolean);

    if (imageFiles.length) {
      e.preventDefault();
      handleFilesIncoming(imageFiles);
    }
  });

  // 轉換與清空按鈕
  el.btnConvertCurrent.addEventListener("click", runConvertCurrent);
  el.btnConvertAll.addEventListener("click", runConvertAll);
  el.btnClearAll.addEventListener("click", () => {
    state.items = [];
    state.activeId = null;
    state.zoom = 1;
    renderAll();
    showToast("已清空所有匯入項目。", "info");
  });

  // 原圖縮放、旋轉與燈箱
  el.btnZoomIn.addEventListener("click", () => {
    state.zoom = Math.min(3, Number((state.zoom + 0.25).toFixed(2)));
    renderActiveImagePane();
  });

  el.btnZoomOut.addEventListener("click", () => {
    state.zoom = Math.max(0.5, Number((state.zoom - 0.25).toFixed(2)));
    renderActiveImagePane();
  });

  el.btnRotateRight.addEventListener("click", async () => {
    const item = getActiveItem();
    if (!item || !item.dataUrl) return;
    try {
      item.dataUrl = await rotateImageDataUrl(item.dataUrl, 90);
      renderAll();
    } catch (err) {
      showToast(err.message || "旋轉圖片失敗。", "error");
    }
  });

  el.btnFullscreenImg.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item || !item.dataUrl) return;
    el.lightboxImg.src = item.dataUrl;
    el.imageLightbox.classList.remove("hidden");
  });

  el.btnCloseLightbox.addEventListener("click", () => {
    el.imageLightbox.classList.add("hidden");
  });

  el.imageLightbox.addEventListener("click", (e) => {
    if (e.target === el.imageLightbox) {
      el.imageLightbox.classList.add("hidden");
    }
  });

  // Markdown 檢視模式切換
  el.viewBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.viewMode = btn.dataset.view;
      el.viewBtns.forEach((b) => b.classList.toggle("active", b === btn));
      renderMarkdownPane();
    });
  });

  // 手動編輯 Markdown 即時同步預覽
  el.mdTextarea.addEventListener("input", () => {
    const item = getActiveItem();
    if (!item) return;
    item.markdown = el.mdTextarea.value;
    renderMarkdownToElement(item.markdown, el.mdPreviewContent);
    updateMarkdownStats(item.markdown, item.durationMs);
  });

  // 複製與匯出按鈕
  el.btnCopyMd.addEventListener("click", async () => {
    const item = getActiveItem();
    if (!item || !item.markdown) return;
    try {
      await navigator.clipboard.writeText(item.markdown);
      showToast("已將 Markdown 複製到剪貼簿！", "success");
    } catch {
      showToast("瀏覽器拒絕存取剪貼簿，請手動全選複製。", "warning");
    }
  });

  el.btnDownloadMd.addEventListener("click", () => {
    const item = getActiveItem();
    if (!item || !item.markdown) return;
    downloadSingleMarkdown(item.markdown, item.name);
    showToast("已開始下載 .md 檔案。", "success");
  });

  el.btnExportMerged.addEventListener("click", () => {
    const ok = downloadMergedMarkdown(state.items);
    if (ok) showToast("已合併下載全部頁面 Markdown。", "success");
  });

  el.btnExportZip.addEventListener("click", async () => {
    try {
      const ok = await downloadZipMarkdown(state.items);
      if (ok) showToast("已打包下載全部頁面 ZIP 壓縮檔。", "success");
    } catch (err) {
      showToast(err.message || "打包 ZIP 失敗。", "error");
    }
  });

  // 行動裝置分頁
  el.mobileTabs.forEach((tab) => {
    tab.addEventListener("click", () => switchMobilePane(tab.dataset.mobilePane));
  });

  // ESC 鍵關閉彈窗與抽屜
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeSettingsDrawer();
      closeHistoryDrawer();
      el.imageLightbox.classList.add("hidden");
    }
  });
}

// 啟動應用程式
function bootstrap() {
  initTheme();
  initMascot(el.mascotContainer);
  updateActiveModelBadge();
  bindEvents();
  renderAll();
}

bootstrap();
