import { useFitDropdownMenu } from "../../hooks/useFitDropdownMenu";
import { useRef, useState } from "react";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import { ACTION_LABELS, FEEDBACK_LABELS } from "../../constants/labels";
import { ChevronDown } from "lucide-react";
import { useSearchableSelect } from "../../hooks/useSearchableSelect";

export const SearchableSelect = ({
  options = [],
  value,
  onChange,
  placeholder,
  isDisabled,
  label,
  ariaLabel = label,
  labelClassName = "ml-1 text-xs font-bold tracking-wider text-slate-500 uppercase",
  error,
  onSearchChange,
  onOpen,
  isLoading = false,
  loadError = false,
  loadErrorMessage = "Не удалось загрузить номера",
  emptyMessage = "Нет совпадений",
  onRetry,
  className = "",
  optionClassName = "font-bold",
  menuWidthClassName = "w-full",
  fitOptionsWidth = false,
  searchable = true,
  allowClear = true,
  onCreate,
  createMaxLength,

}) => {
  const {
    isOpen,
    setIsOpen,
    containerRef,
    searchTerm,
    setSearchTerm,
    selectedOption,
    filteredOptions,
    toggleDropdown,
    handleSelect,
    handleClear,
  } = useSearchableSelect(options, value, onChange);

  const [createName, setCreateName] = useState(null);
  const confirmCreate = () => {
    const name = createName?.trim();
    if (!name) return;
    onCreate(name);
    setCreateName(null);
    setIsOpen(false);
  };

  const handleToggle = () => {
    if (isDisabled) return;
    if (!isOpen) {
      setCreateName(null);
      onOpen?.();
    }
    toggleDropdown();
  };

  const menuOpen = isOpen && !isDisabled;
  const menuVisible = useAnimatedPresence(menuOpen);
  const menuRef = useRef(null);
  useFitDropdownMenu(fitOptionsWidth && menuVisible, containerRef, menuRef, filteredOptions, value);

  return (
    <div
      className={`flex flex-col gap-1 ${className}`}
      ref={containerRef}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}
      onKeyDown={(event) => {
        if (!menuOpen || event.target.closest("[data-create-name]")) return;
        const input = event.currentTarget.querySelector("input");
        if (event.key === "Escape") {
          event.stopPropagation();
          setIsOpen(false);
          input.focus();
          return;
        }
        if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
        const options = [...event.currentTarget.querySelectorAll("[data-option]")];
        if (!options.length) return;
        event.preventDefault();
        const index = options.indexOf(event.target);
        if (event.key === "ArrowUp") {
          (index < 0 ? options.at(-1) : options[index - 1] ?? input).focus();
        } else {
          (options[index + 1] ?? input).focus();
        }
      }}
    >
      {label && (
        <label className={labelClassName}>
          {label}
        </label>
      )}
      <div className="relative">
        <input
          type="text"
          className={`w-full rounded-lg border px-3 py-2 pr-10 text-sm font-bold transition-all outline-none ${
            isDisabled
              ? "cursor-not-allowed border-gray-100 bg-gray-50 text-gray-400"
              : error
                ? "border-red-500 bg-white text-slate-900 shadow-sm ring-1 ring-red-100 focus:border-red-600"
                : "cursor-pointer border-gray-200 bg-white text-slate-900 shadow-sm focus:border-indigo-500"
          }`}
          placeholder={placeholder}
          value={isOpen && searchable ? searchTerm : selectedOption?.name || ""}
          readOnly={!searchable}
          disabled={isDisabled}
          aria-label={ariaLabel}
          aria-expanded={isOpen && !isDisabled}
          aria-invalid={!!error}
          autoComplete="off"
          onClick={handleToggle}
          onChange={(e) => {
            if (!isOpen) handleToggle();
            setSearchTerm(e.target.value);
            onSearchChange?.(e.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && isOpen) {
              event.stopPropagation();
              setIsOpen(false);
            }
            if (!isOpen && (event.key === "ArrowDown" || event.key === "Enter")) {
              event.preventDefault();
              handleToggle();
              return;
            }
            if (event.key === "Enter" && isOpen) {
              event.preventDefault();
              if (!isLoading && !loadError && filteredOptions.length === 1) {
                handleSelect(filteredOptions[0].id, filteredOptions[0].name);
              }
            }
          }}
        />
        <div
          className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-3"
          onClick={(e) => {
            e.stopPropagation();
            handleToggle();
          }}
        >
          <ChevronDown
            className={`h-4 w-4 stroke-[2.5] text-slate-400 transition-transform duration-200 ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </div>
        {menuVisible && (
          <div ref={menuRef} data-open={menuOpen} inert={!menuOpen} className={`dropdown-reveal absolute z-110 mt-1 max-h-60 overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl ${fitOptionsWidth ? "w-full" : menuWidthClassName}`}>
            {allowClear && (
              <button
                type="button"
                className="mb-1 w-full cursor-pointer rounded-lg border-b border-gray-50 px-3 py-2 text-left text-xs font-bold text-red-500 uppercase transition-colors hover:bg-red-50"
                onClick={handleClear}
              >
                — Сбросить выбор —
              </button>
            )}
            {onCreate && !isLoading && !loadError && (
              createName === null ? (
                <button
                  type="button"
                  className="w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-indigo-700 hover:bg-indigo-50"
                  onClick={() => setCreateName(searchTerm)}
                >
                  Создать новое
                </button>
              ) : (
                <div className="grid gap-1 p-1">
                  <input
                    data-create-name
                    autoFocus
                    aria-label="Название подразделения"
                    placeholder="Название подразделения"
                    maxLength={createMaxLength}
                    value={createName}
                    className="w-full rounded-lg border border-slate-300 px-2 py-1 text-sm"
                    onChange={(event) => setCreateName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        confirmCreate();
                      }
                      if (event.key === "Escape") {
                        event.stopPropagation();
                        setCreateName(null);
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={!createName.trim()}
                    className="rounded-lg px-2 py-1 text-left text-xs font-bold text-indigo-700 hover:bg-indigo-50 disabled:text-slate-400"
                    onClick={confirmCreate}
                  >
                    Выбрать новое подразделение
                  </button>
                </div>
              )
            )}
            {isLoading ? (
              <div className="px-3 py-3 text-center text-xs text-slate-500">
                {FEEDBACK_LABELS.loading}
              </div>
            ) : loadError ? (
              <div className="px-3 py-3 text-center text-xs text-red-700">
                {loadErrorMessage}
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="ml-2 underline"
                  >
                    {ACTION_LABELS.retry}
                  </button>
                )}
              </div>
            ) : filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => (
                <button
                  type="button"
                  data-option
                  data-fit-menu-option={fitOptionsWidth ? "" : undefined}
                  key={opt.id}
                  className={`w-full cursor-pointer rounded-lg px-3 py-2 text-left text-xs transition-colors ${optionClassName} ${
                    value === opt.id
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-900 hover:bg-slate-50"
                  }`}
                  onClick={() => {
                    containerRef.current?.querySelector("input")?.focus({ preventScroll: true });
                    handleSelect(opt.id, opt.name);
                  }}
                >
                  {opt.name}
                  {opt.note && <span className="ml-1 text-xs font-medium text-slate-500">{opt.note}</span>}
                </button>
              ))
            ) : (
              <div className="px-3 py-2 text-center text-xs text-slate-400 italic">
                {emptyMessage}
              </div>
            )}
          </div>
        )}
      </div>
      {typeof error === "string" && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
};
