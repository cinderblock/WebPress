/** Edits Markdown as rich text, with Milkdown's Crepe. */
import { Crepe } from "@milkdown/crepe";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type { EditorHandle } from "./handle";

export function Wysiwyg({
  initial,
  ref,
}: {
  initial: string;
  ref: Ref<EditorHandle>;
}) {
  const host = useRef<HTMLDivElement>(null);
  /** Null until it has loaded, before which nobody can have typed in it. */
  const crepe = useRef<Crepe>(null);
  /**
   * Crepe writes Markdown its own way, so an untouched file can come back
   * different. `written` is how it writes the text nobody has changed since,
   * and `source` is what that text really was.
   */
  const untouched = useRef({ written: "", source: initial });

  useImperativeHandle(ref, () => {
    const now = () => crepe.current?.getMarkdown() ?? untouched.current.written;
    const isChanged = () => now() !== untouched.current.written;
    return {
      isChanged,
      getValue: () => (isChanged() ? now() : untouched.current.source),
      markSaved: (value) => {
        // Saved untouched: what Crepe would write for it hasn't changed.
        if (value === untouched.current.source) return;
        untouched.current = { written: value, source: value };
      },
    };
  }, []);

  useEffect(() => {
    // Creating and destroying both take time, and React mounts twice in
    // development. So each editor has an element of its own, and is destroyed
    // only once it has finished being created.
    const root = host.current!.appendChild(document.createElement("div"));
    const created = new Crepe({ root, defaultValue: initial });
    let gone = false;
    const ready = created.create().then(() => {
      if (gone) return;
      untouched.current = { written: created.getMarkdown(), source: initial };
      crepe.current = created;
    });
    return () => {
      gone = true;
      if (crepe.current === created) crepe.current = null;
      void ready.then(() => created.destroy()).finally(() => root.remove());
    };
  }, [initial]);

  return <div className="wysiwyg" ref={host} />;
}
