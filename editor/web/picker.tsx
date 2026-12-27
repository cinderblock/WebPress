/**
 * A button that opens a list to choose from, with a box to filter it: what
 * `<select>` would be if it could be searched.
 *
 * The box keeps the keyboard, and points at the highlighted option with
 * aria-activedescendant (the ARIA combobox pattern).
 */

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export interface PickerOption {
  value: string;
  label: string;
  /** A heading to list it under. */
  group?: string;
}

export function Picker({
  label,
  showLabel = true,
  value,
  options,
  onChange,
  placeholder,
  footer,
  className = "",
}: {
  label: string;
  /** Off when something beside the button already says it. */
  showLabel?: boolean;
  value: string;
  /** Options in the same group have to be next to each other. */
  options: PickerOption[];
  onChange: (value: string) => void;
  placeholder: string;
  /** Goes below the list. */
  footer?: (close: () => void) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const optionId = (i: number) => `${id}-${i}`;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((o) =>
      [o.value, o.label].some((s) => s.toLowerCase().includes(q)),
    );
  }, [options, query]);

  function show() {
    setQuery("");
    setActive(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  }
  function choose(next: string) {
    onChange(next);
    setOpen(false);
    trigger.current?.focus();
  }

  const activeId = open ? optionId(active) : null;
  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  // A click anywhere else closes it, and focus goes where the click went.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function onKeyDown(e: React.KeyboardEvent) {
    const last = shown.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(active + 1, last),
      ArrowUp: Math.max(active - 1, 0),
    };
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (shown[active]) choose(shown[active].value);
    } else if (e.key in moves && last >= 0) {
      e.preventDefault();
      setActive(moves[e.key]);
    }
  }

  return (
    <div
      className={`pick ${className}`}
      ref={wrap}
      onBlur={(e) => {
        if (e.relatedTarget && !wrap.current?.contains(e.relatedTarget))
          setOpen(false);
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="pick__trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={showLabel ? undefined : label}
        onClick={() => (open ? setOpen(false) : show())}
      >
        {showLabel && <span className="pick__label">{label}</span>}
        <span className="pick__value">
          {options.find((o) => o.value === value)?.label ?? value}
        </span>
        <span className="pick__caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <div className="pick__pop" role="dialog" aria-label={label}>
          <input
            autoFocus
            className="pick__filter"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-label={placeholder}
            aria-activedescendant={shown.length ? optionId(active) : undefined}
            placeholder={placeholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
          <div
            className="pick__list"
            role="listbox"
            id={`${id}-list`}
            aria-label={label}
          >
            {!shown.length && <p className="pick__none">Nothing matches.</p>}
            {shown.map((o, i) => (
              <div key={o.value} role="presentation">
                {o.group && o.group !== shown[i - 1]?.group && (
                  <div className="pick__grouphead" aria-hidden="true">
                    {o.group}/
                  </div>
                )}
                <div
                  id={optionId(i)}
                  role="option"
                  aria-selected={o.value === value}
                  className={`pick__opt${i === active ? " is-active" : ""}${
                    o.value === value ? " is-current" : ""
                  }`}
                  // Focus stays in the filter box.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o.value)}
                >
                  <span className="pick__opttext">{o.label}</span>
                </div>
              </div>
            ))}
          </div>
          {footer && (
            <div className="pick__footer">{footer(() => setOpen(false))}</div>
          )}
        </div>
      )}
    </div>
  );
}
