/** What the app asks of whichever editor is open. */
export interface EditorHandle {
  /** The text now. Exactly what was opened, if nobody has changed it. */
  getValue(): string;
  isChanged(): boolean;
  /** `value` has been saved, so it no longer counts as a change. */
  markSaved(value: string): void;
}
