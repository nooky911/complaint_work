export default function DialogHeader({ children, className = "px-5 sm:px-7" }) {
  return (
    <header className={`flex items-center gap-3 border-b border-slate-200 bg-slate-100 py-4 ${className}`}>
      {children}
    </header>
  );
}
