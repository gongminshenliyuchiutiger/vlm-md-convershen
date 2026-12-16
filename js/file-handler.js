/**
 * 檔案匯入與影像處理模組
 * 支援圖片上傳、剪貼簿貼上截圖、PDF 逐頁轉圖與影像旋轉
 */

// 設定 PDF.js Worker CDN 路徑
if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

/**
 * 產生唯一項目識別碼
 */
function createId() {
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 將 File/Blob 讀取為 DataURL
 */
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`無法讀取檔案：${file.name}`));
    reader.readAsDataURL(file);
  });
}

/**
 * 將影像轉為適合 API 傳輸的 DataURL（必要時自動壓縮過大解析度以加快傳輸）
 */
export function normalizeImageDataUrl(dataUrl, maxDimension = 2400) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      const scale = Math.min(1, maxDimension / Math.max(width, height));
      width = Math.round(width * scale);
      height = Math.round(height * scale);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      // 使用 PNG 保留文字與公式清晰度；若圖檔過大改用高品質 JPEG
      let outputUrl = canvas.toDataURL("image/png");
      if (outputUrl.length > 4.5 * 1024 * 1024) {
        outputUrl = canvas.toDataURL("image/jpeg", 0.92);
      }
      resolve(outputUrl);
    };
    img.onerror = () => reject(new Error("圖片解碼失敗，請確認檔案格式是否正確。"));
    img.src = dataUrl;
  });
}

/**
 * 順時針旋轉圖片 90 度並回傳新的 DataURL
 */
export function rotateImageDataUrl(dataUrl, degrees = 90) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const radians = (degrees * Math.PI) / 180;
      const swap = Math.abs(degrees) % 180 === 90;
      const canvas = document.createElement("canvas");
      canvas.width = swap ? img.height : img.width;
      canvas.height = swap ? img.width : img.height;

      const ctx = canvas.getContext("2d");
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(radians);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);

      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("旋轉圖片失敗"));
    img.src = dataUrl;
  });
}

/**
 * 將 PDF 檔案逐頁渲染為高解析度圖片項目清單
 */
async function convertPdfToItems(file, pdfScale = 2.0, onProgress) {
  if (!window.pdfjsLib) {
    throw new Error("PDF.js 尚未載入完成，請檢查網路連線後重試。");
  }

  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const totalPages = pdfDoc.numPages;
  const items = [];
  const baseName = file.name.replace(/\.pdf$/i, "");

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    if (typeof onProgress === "function") {
      onProgress(`正在解析 PDF：${file.name}（第 ${pageNum} / ${totalPages} 頁）`);
    }

    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: Number(pdfScale) || 2.0 });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    await page.render({ canvasContext: ctx, viewport }).promise;
    const dataUrl = canvas.toDataURL("image/png");

    items.push({
      id: createId(),
      name: `${baseName}_第${pageNum}頁.png`,
      dataUrl,
      status: "pending",
      markdown: "",
      durationMs: null,
      errorMessage: "",
    });
  }

  return items;
}

/**
 * 處理使用者上傳或拖放的多個檔案（圖片與 PDF）
 */
export async function processUploadedFiles(fileList, { pdfScale = 2.0, onProgress } = {}) {
  const files = Array.from(fileList || []);
  const results = [];

  for (const file of files) {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    const isImage = file.type.startsWith("image/");

    if (isPdf) {
      const pdfItems = await convertPdfToItems(file, pdfScale, onProgress);
      results.push(...pdfItems);
    } else if (isImage) {
      if (typeof onProgress === "function") {
        onProgress(`正在載入圖片：${file.name}`);
      }
      const rawUrl = await readFileAsDataUrl(file);
      const dataUrl = await normalizeImageDataUrl(rawUrl);
      results.push({
        id: createId(),
        name: file.name || `截圖_${new Date().toLocaleTimeString("zh-TW", { hour12: false })}.png`,
        dataUrl,
        status: "pending",
        markdown: "",
        durationMs: null,
        errorMessage: "",
      });
    }
  }

  return results;
}
