import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";

export function AnimatedCollapse({ open, children, className = "" }) {
  const visible = useAnimatedPresence(open);
  if (!visible) return null;
  return (
    <div className={`animated-collapse ${className}`} data-open={open} inert={!open}>
      <div className="animated-collapse-content">{typeof children === "function" ? children() : children}</div>
    </div>
  );
}
