/** Edits a file as text, with Monaco, the editor from VS Code. */
import "./monaco-setup";
import Editor from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import {
  useImperativeHandle,
  useRef,
  useSyncExternalStore,
  type Ref,
} from "react";
import type { EditorHandle } from "./handle";

const dark = window.matchMedia("(prefers-color-scheme: dark)");
const useDark = () =>
  useSyncExternalStore(
    (onChange) => {
      dark.addEventListener("change", onChange);
      return () => dark.removeEventListener("change", onChange);
    },
    () => dark.matches,
  );

export function Raw({
  initial,
  language,
  ref,
}: {
  initial: string;
  language: "markdown" | "json";
  ref: Ref<EditorHandle>;
}) {
  const instance = useRef<editor.IStandaloneCodeEditor>(null);
  const saved = useRef(initial);
  const isDark = useDark();

  useImperativeHandle(ref, () => {
    const getValue = () => instance.current?.getValue() ?? initial;
    return {
      getValue,
      isChanged: () => getValue() !== saved.current,
      markSaved: (value) => {
        saved.current = value;
      },
    };
  }, [initial]);

  return (
    <Editor
      className="raw"
      defaultLanguage={language}
      defaultValue={initial}
      theme={isDark ? "vs-dark" : "light"}
      onMount={(mounted) => {
        instance.current = mounted;
      }}
      options={{
        wordWrap: "on",
        minimap: { enabled: false },
        fontSize: 14,
        scrollBeyondLastLine: false,
        automaticLayout: true,
      }}
    />
  );
}
