import { useCaseWindowResize } from "./useCaseWindowResize";
import { useLayoutEffect, useRef, useState } from "react";

export function useCaseTabs(initialTab) {
  const [{ tab, visited }, setNavigation] = useState(() => ({
    tab: initialTab,
    visited: new Set([initialTab]),
  }));
  const scrollRef = useRef(null);
  const contentRef = useRef(null);
  const positions = useRef(new Map());
  const pendingTop = useRef(null);
  const captureHeight = useCaseWindowResize(tab);

  function selectTab(nextTab) {
    if (nextTab === tab) return;
    captureHeight(scrollRef.current);
    positions.current.set(tab, pendingTop.current ?? scrollRef.current?.scrollTop ?? 0);
    setNavigation({ tab: nextTab, visited: new Set([...visited, nextTab]) });
  }

  useLayoutEffect(() => {
    const scrollArea = scrollRef.current;
    const content = contentRef.current;
    if (!scrollArea || !content) return;

    const top = positions.current.get(tab) ?? 0;
    scrollArea.scrollTop = top;
    if (Math.abs(scrollArea.scrollTop - top) < 1) return;

    // Lazy content can make the saved position unreachable on the first frame.
    pendingTop.current = top;
    const observer = new ResizeObserver(() => {
      if (pendingTop.current == null) return;
      scrollArea.scrollTop = pendingTop.current;
      if (Math.abs(scrollArea.scrollTop - pendingTop.current) < 1) stopRestore();
    });
    const inputEvents = ["wheel", "touchstart", "pointerdown", "keydown"];
    function stopRestore() {
      pendingTop.current = null;
      observer.disconnect();
      inputEvents.forEach((event) => scrollArea.removeEventListener(event, stopRestore));
    }
    observer.observe(content);
    observer.observe(scrollArea);
    inputEvents.forEach((event) => scrollArea.addEventListener(event, stopRestore, { passive: true }));
    return stopRestore;
  }, [tab]);

  return { tab, selectTab, visited, scrollRef, contentRef };
}
