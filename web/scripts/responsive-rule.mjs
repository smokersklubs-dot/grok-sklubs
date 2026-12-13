// Runs inside Chromium. A table may exceed its bounded scrolling region, provided its last column stays reachable.
export function horizontalOverflow(scrollers) {
  const vw = window.innerWidth;
  const scrollableTables = new Set();
  for (const wrap of document.querySelectorAll(".table-wrap")) {
    const box = wrap.getBoundingClientRect();
    const style = getComputedStyle(wrap);
    if (!["auto", "scroll"].includes(style.overflowX) || box.width <= 0 || box.left < -1 || box.right > vw + 1) continue;
    const table = wrap.querySelector("table");
    const cells = table ? [...table.rows].map(row => row.cells[row.cells.length - 1]).filter(Boolean) : [];
    const max = wrap.scrollWidth - wrap.clientWidth;
    if (!cells.length || max <= 1) continue;
    const before = wrap.scrollLeft;
    try {
      wrap.scrollTo({ left: style.direction === "rtl" ? -max : max, behavior: "instant" });
      const left = box.left + wrap.clientLeft, right = left + wrap.clientWidth;
      const reachable = Math.abs(wrap.scrollLeft) >= max - 1 && cells.every(cell => {
        const rect = cell.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0 || rect.left < left - 1 || rect.right > right + 1) return false;
        // A clipped ancestor, inside or outside the frame, must not hide an apparently reachable cell.
        for (let parent = cell.parentElement; parent; parent = parent.parentElement) {
          if (!["auto", "scroll", "hidden", "clip"].includes(getComputedStyle(parent).overflowX)) continue;
          const bounds = parent.getBoundingClientRect();
          const innerLeft = bounds.left + parent.clientLeft, innerRight = innerLeft + parent.clientWidth;
          if (rect.left < innerLeft - 1 || rect.right > innerRight + 1) return false;
        }
        return true;
      });
      if (reachable) scrollableTables.add(table);
    } finally { wrap.scrollTo({ left: before, behavior: "instant" }); }
  }
  const out = [];
  for (const el of document.querySelectorAll("body *")) {
    if (el.closest(scrollers) && !el.matches(scrollers)) continue;
    // Only the verified table and its cells are exempt; its frame and surrounding controls are still checked.
    if (scrollableTables.has(el.closest("table"))) continue;
    const style = getComputedStyle(el);
    if (style.position === "fixed" || style.visibility === "hidden") continue;
    if (el.closest(".sidebar:not(.is-mobile-open)") && vw <= 720) continue;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    if (rect.right > vw + 1 || rect.left < -1) out.push(`${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).join(".")} [${Math.round(rect.left)}..${Math.round(rect.right)}]`);
  }
  return { scrollWidth: document.documentElement.scrollWidth, vw, out: out.slice(0, 5) };
}
