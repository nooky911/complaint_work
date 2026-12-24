import { useLayoutEffect, useRef } from "react";

export function useTaskCenterLayout() {
  const createButtonAnchorRef = useRef(null);
  const toolbarRef = useRef(null);
  const statusColumnRef = useRef(null);
  const taskColumnRef = useRef(null);
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    const statusColumnHeader = statusColumnRef.current;
    const taskColumnHeader = taskColumnRef.current;
    const table = statusColumnHeader.closest("table");
    const updateHeight = () => {
      toolbar.parentElement.style.setProperty(
        "--task-toolbar-height",
        `${toolbar.getBoundingClientRect().height}px`,
      );
    };
    const anchor = createButtonAnchorRef.current;
    const createButton = anchor.firstElementChild;
    const scroller = toolbar
      .closest(".tasks-page")
      ?.closest("main");
    let dockingAnimation;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateScrollEffects = () => {
      const scrollTop = scroller?.scrollTop ?? 0;
      toolbar.toggleAttribute("data-scrolled", scrollTop > 0);
      const bounds = anchor.getBoundingClientRect();
      const viewport = scroller?.getBoundingClientRect();
      const docked = scrollTop > 0 && bounds.top <= (viewport?.top ?? 0);
      const dockingChanged = docked !== anchor.hasAttribute("data-docked");
      const previous =
        dockingChanged && !reducedMotion.matches
          ? createButton.getBoundingClientRect()
          : null;
      if (dockingChanged) dockingAnimation?.cancel();
      // A translated in-flow button can keep the scroll area tall after the list shrinks.
      if (docked) {
        anchor.style.inlineSize = `${createButton.offsetWidth}px`;
        const insetRight = document.documentElement.clientWidth - bounds.right;
        const insetBottom =
          window.innerHeight - (viewport?.bottom ?? window.innerHeight);
        anchor.style.setProperty("--create-task-right", `${insetRight}px`);
        anchor.style.setProperty(
          "--create-task-bottom",
          `calc(1.5rem + ${insetBottom}px)`,
        );
      } else {
        anchor.style.removeProperty("inline-size");
      }
      anchor.toggleAttribute("data-docked", docked);
      if (previous) {
        const next = createButton.getBoundingClientRect();
        dockingAnimation = createButton.animate(
          [
            {
              transform: `translate(${previous.left - next.left}px, ${previous.top - next.top}px)`,
            },
            { transform: "translate(0, 0)" },
          ],
          { duration: 220, easing: "ease-out" },
        );
      }
    };
    const updateLayout = () => {
      updateHeight();
      updateScrollEffects();
      table.style.setProperty(
        "--task-status-column-width",
        `${statusColumnHeader.getBoundingClientRect().width}px`,
      );
      table.style.setProperty(
        "--task-description-column-width",
        `${taskColumnHeader.getBoundingClientRect().width}px`,
      );
    };
    updateLayout();
    const observer = new ResizeObserver(updateLayout);
    observer.observe(toolbar);
    observer.observe(anchor);
    observer.observe(createButton);
    observer.observe(statusColumnHeader);
    observer.observe(taskColumnHeader);
    if (scroller) observer.observe(scroller);
    scroller?.addEventListener("scroll", updateScrollEffects, {
      passive: true,
    });
    return () => {
      dockingAnimation?.cancel();
      observer.disconnect();
      scroller?.removeEventListener("scroll", updateScrollEffects);
    };
  }, []);

  return { createButtonAnchorRef, toolbarRef, statusColumnRef, taskColumnRef };
}
