import { useId, useLayoutEffect, useRef, useState } from "react";

const outlineClassName = "pointer-events-none absolute inset-0 -z-10 h-full w-full overflow-visible";

// The parent supplies an in-flow header marked data-card-tab; the outline follows both boxes.
export function TabbedCardOutline({ color, visible = true, tabOnly = false }) {
  const outlineRef = useRef(null);
  const shadowId = useId();
  const [dimensions, setDimensions] = useState(null);

  useLayoutEffect(() => {
    const card = outlineRef.current?.parentElement;
    const tab = card?.querySelector(":scope > [data-card-tab]");
    if (!visible || !card || !tab) return;
    const measure = () => {
      const outer = card.getBoundingClientRect();
      const inner = tab.getBoundingClientRect();
      // A hidden pane has no layout; keep the last valid outline until it is visible again.
      if (!outer.width || !outer.height || !inner.width || !inner.height) return;
      const next = {
        width: outer.width,
        height: outer.height,
        shoulderX: inner.right - outer.left,
        shoulderY: inner.bottom - outer.top,
      };
      setDimensions((previous) =>
        previous && Object.keys(next).every((key) => previous[key] === next[key])
          ? previous : next
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    observer.observe(tab);
    return () => observer.disconnect();
  }, [visible]);

  if (!dimensions) return <svg ref={outlineRef} aria-hidden="true" className={outlineClassName} />;
  const { width, height, shoulderX, shoulderY } = dimensions;
  const right = width - 0.5;
  const bottom = height - 0.5;
  const radius = 8;
  const shoulder = Math.min(shoulderX, right - radius);
  const base = shoulderY - 0.5;
  // Both outlines meet at their endpoints. Only one 3 px stroke draws the accent.
  const accent = `M ${radius} ${bottom} Q 1.5 ${bottom} 1.5 ${bottom - radius} V ${radius} Q 1.5 1.5 ${radius} 1.5 H ${shoulder - 16} L ${shoulder} ${base}`;
  const neutral = `H ${right - radius} Q ${right} ${base} ${right} ${base + radius} V ${bottom - radius} Q ${right} ${bottom} ${right - radius} ${bottom} H ${radius}`;
  const tab = `M 1.5 ${base} V ${radius} Q 1.5 1.5 ${radius} 1.5 H ${shoulder - 20} Q ${shoulder - 16} 1.5 ${shoulder - 13} 5 L ${shoulder} ${base}`;
  const baseOutline = tabOnly ? `${neutral} H 1.5 V ${base}` : neutral;
  const shape = `${tabOnly ? tab : accent} ${baseOutline} Z`;
  return (
    <svg ref={outlineRef} aria-hidden="true" className={outlineClassName}>
      <defs>
        <filter id={shadowId} filterUnits="userSpaceOnUse" x={-6} y={-6} width={width + 12} height={height + 12}>
          <feGaussianBlur in="SourceAlpha" stdDeviation="1.25" />
          <feOffset dy="1.5" />
          {/* Keep the shadow outside the silhouette so the translucent fill stays unchanged. */}
          <feComposite in2="SourceAlpha" operator="out" />
        </filter>
      </defs>
      <path d={shape} fill="black" opacity={0.13} filter={`url(#${shadowId})`} />
      <path d={shape} className="fill-slate-200/60" />
      <path d={`M ${tabOnly ? 1.5 : 3} ${base} ${baseOutline}`} fill="none" className="stroke-slate-200" />
      <path d={tabOnly ? tab : accent} fill="none" strokeWidth={3} strokeLinejoin="round" className={color} />
    </svg>
  );
}
