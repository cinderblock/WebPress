/**
 * Runs Monaco from this app's own files. By default @monaco-editor/react loads
 * it from a CDN.
 */
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import JsonWorker from "monaco-editor/language/json/json.worker.js?worker";

self.MonacoEnvironment = {
  getWorker: (_id, language) =>
    language === "json" ? new JsonWorker() : new EditorWorker(),
};

loader.config({ monaco });
