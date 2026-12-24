import { useEffect, useState } from "react";

export function useAnimatedPresence(open) {
  const [leaving, setLeaving] = useState(open);

  useEffect(() => {
    if (open === leaving) return;
    const delay = open || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180;
    const timer = window.setTimeout(setLeaving, delay, open);
    return () => window.clearTimeout(timer);
  }, [leaving, open]);

  return open || leaving;
}
