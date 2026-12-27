import { useId, useState, type ReactNode } from "react";

/** A question in the page, where `prompt()` would have put up a dialog. */
export function AskName({
  question,
  initial,
  action,
  busy,
  onAnswer,
  onCancel,
}: {
  question: ReactNode;
  initial: string;
  /** What the button says. */
  action: string;
  busy: boolean;
  onAnswer: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  const id = useId();
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault();
        onAnswer(name.trim());
      }}
    >
      <label htmlFor={id}>{question}</label>
      <input
        id={id}
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" disabled={busy || !name.trim()}>
        {action}
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}
