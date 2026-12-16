/**
 * Markdown 渲染、數學公式、語法高亮與多格式匯出模組
 */

/**
 * 將 Markdown 安全渲染為 HTML，並套用 Highlight.js 語法高亮與 KaTeX 數學公式
 */
export function renderMarkdownToElement(markdownText, targetEl) {
  if (!targetEl) return;

  const text = markdownText || "";
  if (!text.trim()) {
    targetEl.innerHTML = "";
    return;
  }

  // 先保護數學公式區塊，避免 Marked 將底線 _ 或星號 * 誤判為斜體
  const mathPlaceholders = [];
  let protectedMd = text.replace(/\$\$([\s\S]+?)\$\$/g, (match) => {
    const token = `@@MATH_BLOCK_${mathPlaceholders.length}@@`;
    mathPlaceholders.push(match);
    return token;
  });

  protectedMd = protectedMd.replace(/(?<!\$)\$(?!\$)([^\n$]+?)\$(?!\$)/g, (match) => {
    const token = `@@MATH_INLINE_${mathPlaceholders.length}@@`;
    mathPlaceholders.push(match);
    return token;
  });

  // 透過 Marked 轉為 HTML
  let rawHtml = "";
  if (window.marked) {
    window.marked.setOptions({
      gfm: true,
      breaks: true,
    });
    rawHtml = window.marked.parse(protectedMd);
  } else {
    rawHtml = `<pre>${escapeHtml(text)}</pre>`;
  }

  // 還原數學公式佔位符
  rawHtml = rawHtml.replace(/@@MATH_(?:BLOCK|INLINE)_(\d+)@@/g, (_, idx) => {
    return mathPlaceholders[Number(idx)] || "";
  });

  // 使用 DOMPurify 清理潛在 XSS 風險
  const safeHtml = window.DOMPurify
    ? window.DOMPurify.sanitize(rawHtml, { ADD_ATTR: ["target"] })
    : rawHtml;

  targetEl.innerHTML = safeHtml;

  // 套用 Highlight.js 語法高亮
  if (window.hljs) {
    targetEl.querySelectorAll("pre code").forEach((block) => {
      window.hljs.highlightElement(block);
    });
  }

  // 套用 KaTeX 數學公式渲染
  if (window.renderMathInElement) {
    try {
      window.renderMathInElement(targetEl, {
        delimiters: [
          { left: "$$", right: "$$", display: true },
          { left: "$", right: "$", display: false },
          { left: "\\[", right: "\\]", display: true },
          { left: "\\(", right: "\\)", display: false },
        ],
        throwOnError: false,
      });
    } catch {
      // 忽略單一公式語法錯誤，避免中斷整體渲染
    }
  }
}

/**
 * 簡易 HTML 跳脫函式
 */
function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * 觸發瀏覽器下載檔案
 */
function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 將來源檔名轉為乾淨的 .md 檔名
 */
export function toMarkdownFilename(originalName) {
  const base = (originalName || "document")
    .replace(/\.[^.]+$/, "")
    .replace(/[\\/:*?"<>|]/g, "_");
  return `${base}.md`;
}

/**
 * 下載單一 Markdown 檔案
 */
export function downloadSingleMarkdown(markdownText, originalName) {
  const blob = new Blob([markdownText || ""], { type: "text/markdown;charset=utf-8" });
  triggerDownload(blob, toMarkdownFilename(originalName));
}

/**
 * 將多頁轉換結果合併為一份 Markdown 下載
 */
export function downloadMergedMarkdown(items) {
  const doneItems = items.filter((item) => item.markdown && item.markdown.trim());
  if (!doneItems.length) return false;

  const merged = doneItems
    .map((item, idx) => {
      const header = `<!-- Page ${idx + 1}: ${item.name} -->`;
      return `${header}\n\n${item.markdown.trim()}`;
    })
    .join("\n\n---\n\n");

  const blob = new Blob([merged], { type: "text/markdown;charset=utf-8" });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `VLM-MD-ConverShen_${stamp}.md`);
  return true;
}

/**
 * 將多頁轉換結果打包為 ZIP 下載
 */
export async function downloadZipMarkdown(items) {
  if (!window.JSZip) {
    throw new Error("JSZip 套件尚未載入，請檢查網路連線。");
  }

  const doneItems = items.filter((item) => item.markdown && item.markdown.trim());
  if (!doneItems.length) return false;

  const zip = new window.JSZip();
  doneItems.forEach((item, idx) => {
    const prefix = String(idx + 1).padStart(2, "0");
    const fname = `${prefix}_${toMarkdownFilename(item.name)}`;
    zip.file(fname, item.markdown.trim());
  });

  const blob = await zip.generateAsync({ type: "blob" });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `VLM-MD-ConverShen_${stamp}.zip`);
  return true;
}
