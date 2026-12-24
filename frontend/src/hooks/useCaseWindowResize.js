import { useLayoutEffect, useRef } from "react";

export function useCaseWindowResize(selection) {
  const snapshot = useRef(null);
  const animation = useRef(null);

  useLayoutEffect(() => {
    const previous = snapshot.current;
    snapshot.current = null;
    if (!previous?.card.isConnected) return;
    const { card, height } = previous;
    const nextHeight = card.getBoundingClientRect().height;
    if (Math.abs(nextHeight - height) <= 1) return;
    animation.current = card.animate(
      [{ height: `${height}px` }, { height: `${nextHeight}px` }],
      { duration: 180, easing: "ease-out" },
    );
  }, [selection]);

  return (element) => {
    const card = element?.closest("[data-case-window]");
    if (!card || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    snapshot.current = { card, height: card.getBoundingClientRect().height };
    animation.current?.cancel();
  };
}
