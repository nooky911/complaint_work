import { useLayoutEffect, useRef } from "react";

export function UnderlinedTabs({ activeTab, className = "", children }) {
  const trackRef = useRef(null);
  const indicatorRef = useRef(null);

  useLayoutEffect(() => {
    const track = trackRef.current;
    const indicator = indicatorRef.current;
    const updateIndicator = () => {
      const active = track.querySelector(':scope > button[aria-pressed="true"]');
      indicator.style.opacity = active ? "1" : "0";
      if (active) {
        indicator.style.width = `${active.offsetWidth}px`;
        indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop + active.offsetHeight}px)`;
      }
    };
    updateIndicator();
    const observer = new ResizeObserver(updateIndicator);
    observer.observe(track);
    track.querySelectorAll(":scope > button").forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [activeTab, children]);

  return (
    <div ref={trackRef} className={`relative ${className}`}>
      {children}
      <span
        ref={indicatorRef}
        aria-hidden="true"
        className="pointer-events-none absolute -top-0.5 left-0 h-0.5 rounded-full bg-blue-600 opacity-0 motion-safe:transition-[transform,width,opacity] motion-safe:duration-200 motion-safe:ease-out"
      />
    </div>
  );
}
