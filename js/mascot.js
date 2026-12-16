/**
 * 吉祥物自由拖曳、視窗邊界限制與雙擊回原位模組
 * 支援滑鼠與觸控裝置（Pointer Events）
 */

export function initMascot(mascotEl) {
  if (!mascotEl) return;

  let isDragging = false;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let initialLeft = 0;
  let initialTop = 0;
  let hasMoved = false;

  /**
   * 將座標限制在目前可視視窗範圍內，避免吉祥物跑出螢幕
   */
  function clampPosition(left, top) {
    const padding = 8;
    const width = mascotEl.offsetWidth || 100;
    const height = mascotEl.offsetHeight || 100;
    const maxLeft = Math.max(padding, window.innerWidth - width - padding);
    const maxTop = Math.max(padding, window.innerHeight - height - padding);

    return {
      left: Math.min(Math.max(padding, left), maxLeft),
      top: Math.min(Math.max(padding, top), maxTop),
    };
  }

  /**
   * 套用固定定位座標（轉為 left/top 模式以支援任意位置移動）
   */
  function setPosition(left, top) {
    const clamped = clampPosition(left, top);
    mascotEl.style.left = `${clamped.left}px`;
    mascotEl.style.top = `${clamped.top}px`;
    mascotEl.style.bottom = "auto";
    mascotEl.style.right = "auto";
  }

  /**
   * 平滑回到左下角預設位置
   */
  function resetToBottomLeft() {
    const margin = window.innerWidth <= 767 ? 12 : 20;
    const height = mascotEl.offsetHeight || 100;
    const targetTop = Math.max(8, window.innerHeight - height - margin);

    mascotEl.classList.add("is-resetting");
    setPosition(margin, targetTop);

    window.setTimeout(() => {
      mascotEl.classList.remove("is-resetting");
    }, 420);
  }

  mascotEl.addEventListener("pointerdown", (e) => {
    // 僅處理主要按鍵或觸控
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const rect = mascotEl.getBoundingClientRect();
    isDragging = true;
    hasMoved = false;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    initialLeft = rect.left;
    initialTop = rect.top;

    // 切換為 left/top 定位，避免後續拖曳跳動
    setPosition(initialLeft, initialTop);
    mascotEl.classList.remove("is-resetting");
    mascotEl.classList.add("is-dragging");

    try {
      mascotEl.setPointerCapture(pointerId);
    } catch {
      // 略過不支援的情境
    }
  });

  mascotEl.addEventListener("pointermove", (e) => {
    if (!isDragging || e.pointerId !== pointerId) return;

    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      hasMoved = true;
    }

    setPosition(initialLeft + dx, initialTop + dy);
  });

  function finishDrag(e) {
    if (!isDragging || e.pointerId !== pointerId) return;

    isDragging = false;
    mascotEl.classList.remove("is-dragging");

    try {
      mascotEl.releasePointerCapture(pointerId);
    } catch {
      // 略過
    }
    pointerId = null;

    if (hasMoved) {
      e.preventDefault();
    }
  }

  mascotEl.addEventListener("pointerup", finishDrag);
  mascotEl.addEventListener("pointercancel", finishDrag);

  // 雙擊回到左下角預設位置
  mascotEl.addEventListener("dblclick", () => {
    resetToBottomLeft();
  });

  // 鍵盤 Enter/Space 也能復位
  mascotEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      resetToBottomLeft();
    }
  });

  // 視窗縮放時自動校正位置，確保吉祥物不超出可視區域
  window.addEventListener("resize", () => {
    if (mascotEl.style.top && mascotEl.style.top !== "auto") {
      const rect = mascotEl.getBoundingClientRect();
      setPosition(rect.left, rect.top);
    }
  });
}
