/** Small controls used all over the editor. */

/** On or off. */
export function Switch({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      className={`toggle${on ? " on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <span className="knob" />
    </button>
  );
}

/** A few choices, side by side, of which one or several are on. */
export function Segmented<T extends string | number>({
  label,
  options,
  selected,
  onPress,
}: {
  label: string;
  options: { value: T; label: string }[];
  selected: T[];
  onPress: (value: T) => void;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={selected.includes(o.value)}
          onClick={() => onPress(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
