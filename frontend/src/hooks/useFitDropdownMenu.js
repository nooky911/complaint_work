import { useLayoutEffect } from "react";

/** Подгоняет ширину меню по видимым вариантам и удерживает его в пределах экрана */
export function useFitDropdownMenu(enabled, anchorRef, menuRef, options, selectedValues) {
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!enabled || !anchor || !menu) return;

    const fit = () => {
      const gutter = 12;
      const viewport = document.documentElement.clientWidth;
      const field = anchor.getBoundingClientRect();
      let widestRow = 0;
      const insetsByParent = new Map();
      for (const row of menu.querySelectorAll("[data-fit-menu-option]")) {
        const { width, whiteSpace } = row.style;
        row.style.width = "max-content";
        row.style.whiteSpace = "nowrap";
        const rowWidth = row.getBoundingClientRect().width;
        row.style.width = width;
        row.style.whiteSpace = whiteSpace;

        const rowParent = row.parentElement;
        if (!insetsByParent.has(rowParent)) {
          let insets = 0;
          for (let parent = rowParent; parent; parent = parent.parentElement) {
            const style = getComputedStyle(parent);
            insets += parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) +
              (parent.offsetWidth - parent.clientWidth);
            if (parent === menu) break;
          }
          insetsByParent.set(rowParent, insets);
        }
        widestRow = Math.max(widestRow, rowWidth + insetsByParent.get(rowParent));
      }
      const width = Math.min(viewport - 2 * gutter, Math.max(field.width, Math.ceil(widestRow)));
      const left = Math.max(gutter, Math.min(field.left, viewport - gutter - width));
      menu.style.width = `${width}px`;
      menu.style.left = `${left - field.left}px`;
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(anchor);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [enabled, anchorRef, menuRef, options, selectedValues]);
}
