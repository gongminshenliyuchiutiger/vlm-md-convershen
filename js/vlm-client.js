/**
 * Google Gemini VLM API 串接模組
 * 支援圖片轉 Markdown、測試連線、動態同步可用 Gemini 模型清單
 */

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

/**
 * 內建預設的系統提示詞（依使用者選擇的轉換模式套用）
 */
export const PROMPT_PRESETS = {
  standard: [
    "你是一位專業的文件版面還原與 Markdown 轉換專家。",
    "請仔細辨識這張圖片中的所有文字、標題階層、清單、粗體斜體、引用區塊與表格，並轉換為乾淨、結構嚴謹的標準 Markdown。",
    "規則：",
    "1. 保持原文語言與內容忠實度，不可自行腦補或刪減重要資訊。",
    "2. 表格請完整轉為標準 Markdown Table 語法。",
    "3. 若包含數學公式，請使用標準 LaTeX 語法（行內用 $...$，獨立區塊用 $$...$$）。",
    "4. 嚴禁輸出無效的假圖片語法（例如 ![插圖](image.png)）。若圖片中沒有文字、或包含插圖／人物／圖表，請改用繁體中文以 Markdown 標題與條列清楚描述其畫面內容與細節。",
    "5. 直接輸出轉換後的 Markdown 內容即可，不要加上額外的開場白、解釋，也不要在最外層包裹 ```markdown 圍欄。",
  ].join("\n"),

  academic: [
    "你是一位專精於學術論文、教材與數學公式辨識的 VLM-Markdown 專家。",
    "請將圖片內容精準還原為結構化 Markdown 與標準 LaTeX 公式。",
    "規則：",
    "1. 所有行內變數與公式務必以 $...$ 包裹；獨立多行公式與方程式以 $$...$$ 包裹。",
    "2. 保留章節編號、定理/證明區塊、圖表標題與參考文獻格式。",
    "3. 表格請轉為標準 Markdown 表格，數據務必精準核對。",
    "4. 切勿輸出無效的本地圖片連結（如 image.png）；若遇到示意圖或曲線圖，請以引用區塊（>）簡要說明圖表內容。",
    "5. 直接輸出最終 Markdown，不要額外說明或包裹外層程式碼圍欄。",
  ].join("\n"),

  code: [
    "你是一位資深軟體工程師，專門將圖片中的程式碼、終端機輸出與技術文件精準轉為 Markdown。",
    "規則：",
    "1. 正確辨識程式語言並使用對應的 fenced code block（例如 ```python、```javascript、```html 等）。",
    "2. 嚴格保留縮排、符號、引號與大小寫。",
    "3. 程式碼以外的解說文字與標題以標準 Markdown 呈現。",
    "4. 直接輸出最終 Markdown 結果，不要附加多餘前言或結語。",
  ].join("\n"),

  table: [
    "你是一位精準的資料與表格擷取專家。",
    "請將圖片中的表格與相關標題、備註轉換為乾淨的標準 Markdown 表格。",
    "規則：",
    "1. 確保欄位對齊、標題列與分隔線（| --- |）格式完全正確。",
    "2. 遇到合併儲存格時，請以最清晰易讀的方式展開或標註。",
    "3. 數字、單位與百分比請逐字核對，不可遺漏。",
    "4. 直接輸出 Markdown 內容，不要加上額外解釋或最外層 ```markdown 圍欄。",
  ].join("\n"),

  describe: [
    "你是一位專業的視覺內容分析與 Markdown 文件撰寫專家。",
    "請使用繁體中文，將這張圖片（插畫、角色、照片、介面或資訊圖表）整理成結構化的 Markdown 說明文件。",
    "規則：",
    "1. 包含：圖片主題標題、整體畫面摘要、主要元素／人物外觀與風格細節、以及圖片中出現的任何文字（若有）。",
    "2. 善用標題階層、重點粗體與項目符號提升可讀性。",
    "3. 嚴禁輸出無效的假圖片連結（如 ![...](image.png)）。",
    "4. 直接輸出 Markdown 內容，不要加上額外的開場白或外層 ```markdown 圍欄。",
  ].join("\n"),
};

/**
 * 解析 DataURL，拆分為 mimeType 與純 base64 字串
 */
function parseDataUrl(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new Error("無效的圖片資料格式，請重新匯入圖片。");
  }
  return {
    mimeType: match[1],
    base64Data: match[2],
  };
}

/**
 * 清理模型偶爾在最外層多加的 ```markdown ... ``` 包裹
 */
function cleanMarkdownOutput(text) {
  const trimmed = (text || "").trim();
  const fenced = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

/**
 * 解析 Google Gemini API 回傳的錯誤訊息，轉成易懂的繁體中文提示
 */
async function extractApiError(response) {
  let detail = `HTTP ${response.status}`;
  try {
    const errJson = await response.json();
    if (errJson?.error?.message) {
      detail = errJson.error.message;
    }
  } catch {
    // 保留 HTTP 狀態碼
  }

  if (response.status === 400 && /API key not valid/i.test(detail)) {
    return "Gemini API 金鑰無效，請檢查是否複製完整或前往 Google AI Studio 重新建立。";
  }
  if (response.status === 403) {
    return `權限不足或金鑰受限：${detail}`;
  }
  if (response.status === 404) {
    return `找不到指定的模型，請在設定中切換其他 Gemini 模型或點選「同步最新模型」。(${detail})`;
  }
  if (response.status === 429) {
    return `已達 API 呼叫頻率或免費額度上限，請稍候片刻再試，或切換較輕量的模型。(${detail})`;
  }
  return `Gemini API 請求失敗：${detail}`;
}

/**
 * 呼叫 Google Gemini API 將單張圖片轉換為 Markdown
 */
export async function convertImageToMarkdown({
  apiKey,
  model,
  imageDataUrl,
  prompt,
  temperature = 0.1,
}) {
  const cleanKey = (apiKey || "").trim();
  const cleanModel = (model || "gemini-2.5-flash").trim().replace(/^models\//, "");

  if (!cleanKey) {
    throw new Error("尚未設定 Google Gemini API 金鑰，請先點擊右上角「設定」輸入金鑰。");
  }

  const { mimeType, base64Data } = parseDataUrl(imageDataUrl);
  const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;

  const payload = {
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt || PROMPT_PRESETS.standard },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: Number.isFinite(Number(temperature)) ? Number(temperature) : 0.1,
      maxOutputTokens: 8192,
    },
  };

  const startedAt = performance.now();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await extractApiError(response));
  }

  const data = await response.json();
  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  const rawText = parts.map((p) => p.text || "").join("");

  if (!rawText.trim()) {
    const finishReason = candidate?.finishReason || "未知原因";
    throw new Error(`模型未回傳文字內容（結束原因：${finishReason}）。`);
  }

  const durationMs = Math.round(performance.now() - startedAt);
  return {
    markdown: cleanMarkdownOutput(rawText),
    durationMs,
  };
}

/**
 * 測試 Google Gemini API 金鑰與模型是否連線正常
 */
export async function testGeminiConnection({ apiKey, model }) {
  const cleanKey = (apiKey || "").trim();
  const cleanModel = (model || "gemini-2.5-flash").trim().replace(/^models\//, "");

  if (!cleanKey) {
    throw new Error("請先輸入 Google Gemini API 金鑰再進行測試。");
  }

  const endpoint = `${GEMINI_API_BASE}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "請只回覆 OK" }] }],
      generationConfig: { maxOutputTokens: 16, temperature: 0 },
    }),
  });

  if (!response.ok) {
    throw new Error(await extractApiError(response));
  }

  return true;
}

/**
 * 使用使用者的金鑰向 Google 取得支援 generateContent 的 Gemini 模型清單
 */
export async function fetchAvailableGeminiModels(apiKey) {
  const cleanKey = (apiKey || "").trim();
  if (!cleanKey) {
    throw new Error("請先輸入 Google Gemini API 金鑰，才能同步可用模型清單。");
  }

  const endpoint = `${GEMINI_API_BASE}/models?key=${encodeURIComponent(cleanKey)}`;
  const response = await fetch(endpoint);

  if (!response.ok) {
    throw new Error(await extractApiError(response));
  }

  const data = await response.json();
  const models = (data?.models || [])
    .filter((m) => {
      const name = m.name || "";
      const methods = m.supportedGenerationMethods || [];
      return (
        name.includes("gemini") &&
        methods.includes("generateContent") &&
        !name.includes("embedding") &&
        !name.includes("tts") &&
        !name.includes("imagen")
      );
    })
    .map((m) => ({
      id: m.name.replace(/^models\//, ""),
      displayName: m.displayName || m.name.replace(/^models\//, ""),
    }));

  // 依照版本新舊大致排序（將 2.5 / 2.0 排在前面）
  models.sort((a, b) => b.id.localeCompare(a.id));
  return models;
}
