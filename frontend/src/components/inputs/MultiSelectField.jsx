import { useFitDropdownMenu } from "../../hooks/useFitDropdownMenu";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import { SEARCH_LABELS } from "../../constants/labels";
import {
  Fragment,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Check, Search, X } from "lucide-react";
import { EMPTY_FILTER_VALUE } from "../../constants/filters";
import { useDropdown } from "../../hooks/useDropdown";
import { useSearchFilter } from "../../hooks/useSearchFilter";
import ShortUserName from "../common/ShortUserName";
import { formatFullName, sortOptionsBySelection } from "../../utils/formatters";

const employeeSearchLabel = (option) => {
  const name = typeof option === "object" ? option.label || option.name : option;
  return name ? `${name} ${formatFullName(name)}` : "";
};

export const MultiSelectField = ({
  label,
  ariaLabel = label,
  labelClassName = "mb-1 ml-1 block text-xs font-bold tracking-wider text-slate-500 uppercase antialiased",
  onOpen,
  selectedValues = [],
  options = [],
  onChange,
  placeholder,
  searchPlaceholder = "Поиск...",
  allowClear = false,
  allowEmpty = false,
  disabled = false,
  error = false,
  overlayBoundary,
  searchable = true,
  employeeOptions = false,
  employeePhotoUrl,
  single = false,
  stackSelected = false,
  showSelectedCount = false,
  remoteSearch,
  selectedOptions = [],
  getOptionGroup,
  fitOptionsWidth = false,
}) => {
  const [localSearchTerm, setLocalSearchTerm] = useState("");
  const searchTerm = remoteSearch?.value ?? localSearchTerm;
  const setSearchTerm = remoteSearch?.onChange ?? setLocalSearchTerm;
  const inputRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [boundary, setBoundary] = useState(null);
  const {
    isOpen: dropdownOpen,
    setIsOpen,
    closeDropdown,
    containerRef,
  } = useDropdown(false, () => setSearchTerm(""), menuRef);
  const attachContainer = useCallback(
    (element) => {
      containerRef.current = element;
      if (overlayBoundary)
        setBoundary(element?.closest(overlayBoundary) ?? null);
    },
    [containerRef, overlayBoundary],
  );
  const isOpen = dropdownOpen && !disabled;
  const availableOptions = useMemo(
    () =>
      allowEmpty
        ? [{ id: EMPTY_FILTER_VALUE, name: "(Пустые)" }, ...(options || [])]
        : options,
    [allowEmpty, options],
  );
  const optionsByValue = new Map(
    [...selectedOptions, ...(availableOptions || [])].map((option) => [
      String(typeof option === "object" ? option.value ?? option.id : option),
      option,
    ]),
  );
  const renderName = (option, value, name) =>
    employeeOptions && option && value !== EMPTY_FILTER_VALUE ? (
      <ShortUserName name={name} userId={option.id} photoUrl={employeePhotoUrl?.(option.id)}>
        {option.note && <span className="text-xs text-slate-500">{option.note}</span>}
      </ShortUserName>
    ) : name;
  const filteredOptions = useSearchFilter(
    availableOptions,
    remoteSearch ? "" : searchTerm,
    employeeOptions ? employeeSearchLabel : undefined,
  );

  const sortedOptions = useMemo(() => {
    return getOptionGroup ? filteredOptions : sortOptionsBySelection(filteredOptions, selectedValues);
  }, [filteredOptions, selectedValues, getOptionGroup]);

  useEffect(() => {
    if (isOpen && inputRef.current)
      inputRef.current.focus({ preventScroll: true });
  }, [isOpen]);

  useLayoutEffect(() => {
    const anchor = containerRef.current;
    const menu = menuRef.current;
    if (!isOpen || !boundary || !anchor || !menu) return;

    const positionMenu = () => {
      const field = anchor.getBoundingClientRect();
      const bounds = boundary.getBoundingClientRect();
      const gap = 8;
      const below = bounds.bottom - field.bottom - gap * 2;
      const above = field.top - bounds.top - gap * 2;
      const opensAbove = below < 144 && above > below;
      Object.assign(menu.style, {
        left: `${field.left - bounds.left}px`,
        width: `${field.width}px`,
        maxHeight: `${Math.max(0, opensAbove ? above : below)}px`,
        top: opensAbove ? "auto" : `${field.bottom - bounds.top + gap}px`,
        bottom: opensAbove ? `${bounds.bottom - field.top + gap}px` : "auto",
      });
    };

    positionMenu();
    const observer = new ResizeObserver(positionMenu);
    observer.observe(anchor);
    observer.observe(boundary);
    window.addEventListener("scroll", positionMenu, true);
    window.addEventListener("resize", positionMenu);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", positionMenu, true);
      window.removeEventListener("resize", positionMenu);
    };
  }, [boundary, containerRef, isOpen]);

  const equalValue = (a, b) => remoteSearch ? String(a) === String(b) : a === b;
  const isSelectedValue = (value) => remoteSearch
    ? selectedValues.some((current) => equalValue(current, value))
    : selectedValues.includes(value);
  const toggleValue = (val) => {
    if (single) {
      onChange([val]);
      setSearchTerm("");
      setIsOpen(false);
      return;
    }
    const newSelection = isSelectedValue(val)
      ? selectedValues.filter((value) => !equalValue(value, val))
      : [...selectedValues, val];

    onChange(newSelection);
    if (remoteSearch) inputRef.current?.focus({ preventScroll: true });
    else setSearchTerm("");
  };

  /** Сбрасывает выбранные значения и поиск в этом списке */
  const clearSelection = () => {
    onChange([]);
    setSearchTerm("");
    setIsOpen(false);
  };

  const handleRemoteKeys = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeDropdown();
      triggerRef.current?.focus({ preventScroll: true });
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const buttons = Array.from(menuRef.current?.querySelectorAll("[data-search-option]") ?? []);
      if (!buttons.length) return;
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement);
      const next = event.key === "ArrowDown"
        ? (index + 1) % buttons.length
        : index <= 0 ? buttons.length - 1 : index - 1;
      buttons[next].focus();
    }
  };
  const Option = remoteSearch ? "button" : "div";

  const menuOpen = isOpen;
  const menuVisible = useAnimatedPresence(menuOpen);
  useFitDropdownMenu(fitOptionsWidth && menuVisible && !boundary, containerRef, menuRef, sortedOptions, selectedValues);

  const menu = (
    <div
      ref={menuRef}
      onKeyDown={remoteSearch ? handleRemoteKeys : undefined}
      data-open={menuOpen} inert={!menuOpen} className={`dropdown-reveal absolute z-120 flex flex-col overflow-hidden rounded-xl border border-slate-100 bg-white shadow-2xl ${boundary ? "" : `left-0 mt-2 max-h-80 w-full`}`}
    >
      {searchable && (
        <div className="border-b border-slate-100 p-2">
          <div className="relative">
            <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              placeholder={searchPlaceholder}
              aria-label={remoteSearch ? (ariaLabel ? `Поиск: ${ariaLabel}` : "Поиск вариантов") : undefined}
              maxLength={remoteSearch ? 100 : undefined}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-lg bg-white py-2 pr-3 pl-9 text-sm font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        </div>
      )}

      {allowClear && (
        <button
          type="button"
          onClick={clearSelection}
          data-fit-menu-option={fitOptionsWidth ? "" : undefined}
          className="w-full border-b border-gray-100 px-3 py-2 text-left text-xs font-bold text-red-500 uppercase transition-colors hover:bg-red-50"
        >
          — Сбросить выбор —
        </button>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {remoteSearch?.message && (
          <div
            role={remoteSearch.retry ? "alert" : "status"}
            className="px-2 py-3 text-center text-xs font-medium text-slate-500"
          >
            {remoteSearch.message}
            {remoteSearch.retry && (
              <button type="button" className="ml-1 font-bold underline" onClick={() => remoteSearch.retry()}>
                Повторить
              </button>
            )}
          </div>
        )}
        {sortedOptions.length > 0 ? (
          sortedOptions.map((opt, index) => {
            const isObject = typeof opt === "object";
            const val = isObject ? opt.value || opt.id : opt;
            const name = isObject ? opt.label || opt.name : opt;
            const isSelected = isSelectedValue(val);

            const startsGroup = getOptionGroup && index > 0 &&
              getOptionGroup(opt) !== getOptionGroup(sortedOptions[index - 1]);
            return (
              <Fragment key={`${val}-${index}`}>
                {startsGroup && <div role="separator" className="my-1 border-t border-slate-200" />}
                <Option
                  type={remoteSearch ? "button" : undefined}
                  aria-pressed={remoteSearch ? isSelected : undefined}
                  data-search-option={remoteSearch ? "" : undefined}
                  data-fit-menu-option={fitOptionsWidth ? "" : undefined}
                  onClick={() => toggleValue(val)}
                  className={`flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 transition-colors ${fitOptionsWidth ? "gap-2" : ""} ${remoteSearch ? "w-full text-left focus-visible:bg-indigo-50" : ""} ${
                    isSelected ? "bg-indigo-50" : "hover:bg-slate-50"
                  }`}
                >
                  <span
                    className={`text-xs font-bold ${isSelected ? "text-indigo-900" : "text-slate-900"}`}
                  >
                    {renderName(opt, val, name)}
                  </span>
                  {isSelected && <Check className="h-4 w-4 text-indigo-600" />}
                </Option>
              </Fragment>
            );
          })
        ) : !remoteSearch && (
          <div className="py-4 text-center text-xs font-medium text-slate-400">
            {SEARCH_LABELS.empty}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative w-full" ref={attachContainer}>
      {label && (
        <label className={labelClassName}>
          {label}
        </label>
      )}

      <div
        onClick={disabled ? undefined : () => {
          if (!isOpen) onOpen?.();
          if (remoteSearch && isOpen) closeDropdown();
          else setIsOpen(!isOpen);
        }}
        data-field-invalid={error && !disabled ? "true" : undefined}
        className={`flex min-h-9.5 items-center justify-between gap-2 rounded-lg border bg-white px-2 py-1 shadow-sm transition-all ${
          disabled
            ? "cursor-not-allowed border-slate-200 bg-slate-100 opacity-60"
            : error
              ? "cursor-pointer border-red-500"
              : isOpen
              ? "border-indigo-500 ring-1 ring-indigo-50"
              : "cursor-pointer border-slate-200 hover:border-slate-400"
        }`}
      >
        <div className={`flex min-w-0 gap-1 ${stackSelected ? "flex-col items-start sm:whitespace-nowrap" : "flex-wrap items-center"}`}>
          {selectedValues.length === 0 ? (
            <span className="px-1 text-sm font-bold text-slate-400">
              {placeholder}
            </span>
          ) : showSelectedCount ? (
            <span className="whitespace-nowrap px-1 text-sm font-bold text-slate-900">
              Выбрано: {selectedValues.length}
            </span>
          ) : (
            selectedValues.map((value) => {
              const option = optionsByValue.get(String(value));
              const name = (typeof option === "object" ? option.label || option.name : option) ?? String(value);
              return (
                <span
                  key={value}
                  className={`inline-flex max-w-full items-center gap-1 px-1.5 py-0.5 text-sm font-semibold text-slate-800 ${employeeOptions ? "rounded-full border border-slate-200 bg-white" : "rounded-md bg-slate-100"}`}
                >
                  <span className="truncate" title={name}>
                    {renderName(option, value, name)}
                  </span>
                  {!single && <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Убрать ${name}`}
                    className="shrink-0 rounded text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                    onClick={(event) => {
                      event.stopPropagation();
                      if (!disabled) toggleValue(value);
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>}
                </span>
              );
            })
          )}
        </div>
        <button
          ref={triggerRef}
          type="button"
          aria-label={ariaLabel || "Открыть список"}
          disabled={disabled}
          aria-expanded={isOpen}
          aria-invalid={error || undefined}
          className="shrink-0 rounded p-1"
        >
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {menuVisible && (boundary ? createPortal(menu, boundary) : menu)}
    </div>
  );
};
