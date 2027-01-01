import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
} from "@codemirror/view";
import { defaultHighlightStyle, syntaxHighlighting, bracketMatching } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { java } from "@codemirror/lang-java";
import { cpp } from "@codemirror/lang-cpp";
import { go } from "@codemirror/lang-go";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { html } from "@codemirror/lang-html";
import { markdown } from "@codemirror/lang-markdown";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { searchKeymap, openSearchPanel, highlightSelectionMatches } from "@codemirror/search";
import { defaultKeymap } from "@codemirror/commands";
import { oneDark } from "@codemirror/theme-one-dark";
import type { AnalyzedFile } from "@/types/repository";
function language(file: AnalyzedFile) {
  if (file.fullyAnalyzed)
    return javascript({ jsx: file.kind.endsWith("x"), typescript: file.kind.startsWith("t") });
  const languages: Record<string, () => ReturnType<typeof javascript>> = {
    CSS: css,
    SCSS: css,
    Python: python,
    Java: java,
    C: cpp,
    "C++": cpp,
    Go: go,
    Rust: rust,
    HTML: html,
    SQL: sql,
    Markdown: markdown,
    JSON: json,
  };
  return languages[file.language]?.() ?? [];
}
export default function Editor({
  text,
  file,
  line,
  wrap,
  font,
  theme,
  find,
}: {
  text: string;
  file: AnalyzedFile;
  line: number;
  wrap: boolean;
  font: number;
  theme: string;
  find: number;
}) {
  const parent = useRef<HTMLDivElement>(null),
    ref = useRef<EditorView | null>(null);
  useEffect(() => {
    const view = new EditorView({
      parent: parent.current!,
      doc: text,
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({ tabindex: "0", "aria-label": "Source code" }),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        bracketMatching(),
        language(file),
        highlightSelectionMatches(),
        keymap.of([...searchKeymap, ...defaultKeymap]),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        theme === "light" ||
        (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches)
          ? []
          : oneDark,
        wrap ? EditorView.lineWrapping : [],
        EditorView.theme({
          "&": { height: "100%", fontSize: font + "px", backgroundColor: "var(--background)" },
          ".cm-scroller": { fontFamily: "var(--font-mono)", overflow: "auto" },
          ".cm-gutters": { backgroundColor: "var(--muted)", border: "none" },
        }),
      ],
    });
    ref.current = view;
    return () => view.destroy();
  }, [text, file, wrap, font, theme]);
  useEffect(() => {
    const view = ref.current!;
    const pos = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines))).from;
    view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
    });
  }, [line, text, file, wrap, font, theme]);
  useEffect(() => {
    if (find) openSearchPanel(ref.current!);
  }, [find]);
  return <div className="editor" ref={parent} />;
}
