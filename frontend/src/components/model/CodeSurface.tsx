import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ModelDiagnostic, ModelLanguage } from "@/types/models";
import { cx } from "../ui/Primitives";
import { tokenizeLines } from "./highlight";

const LINE_HEIGHT = 18;
const PADDING = 8;
const OVERSCAN = 12;

export interface CodeSurfaceProps {
  text: string;
  language: ModelLanguage;
  label: string;
  readOnly: boolean;
  onChange?: (text: string) => void;
  diagnostics?: ModelDiagnostic[];
  /** One-based line range matching the canvas selection. */
  selectedLines?: { start: number; end: number } | null;
  /** One-based caret line, for selecting on the canvas. */
  onCaretLineChange?: (line: number) => void;
  /** Change `token` to jump to a position. */
  reveal?: { line: number; col: number; token: number } | null;
}

/**
 * A real textarea over a windowed highlight layer, so selection, copy, find and
 * undo stay native while thousand-element models render only visible lines.
 */
export function CodeSurface({
  text,
  language,
  label,
  readOnly,
  onChange,
  diagnostics,
  selectedLines,
  onCaretLineChange,
  reveal,
}: CodeSurfaceProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [height, setHeight] = useState(480);
  const caretLine = useRef(0);

  const lines = useMemo(() => tokenizeLines(text, language), [text, language]);
  const severities = useMemo(() => {
    const map = new Map<number, ModelDiagnostic["severity"]>();
    const rank = { ERROR: 2, WARNING: 1, INFO: 0 };
    for (const { line, severity } of diagnostics ?? []) {
      const current = map.get(line);
      if (!current || rank[severity] > rank[current]) map.set(line, severity);
    }
    return map;
  }, [diagnostics]);

  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const update = () => setHeight(element.clientHeight || 480);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scrollToLine = (line: number) => {
    const element = area.current;
    if (!element) return;
    const top = PADDING + (line - 1) * LINE_HEIGHT;
    if (top < element.scrollTop || top + LINE_HEIGHT > element.scrollTop + element.clientHeight) {
      element.scrollTop = Math.max(0, top - element.clientHeight / 3);
    }
  };

  const selectedStart = selectedLines?.start;
  useEffect(() => {
    if (selectedStart) scrollToLine(selectedStart);
  }, [selectedStart]);

  useEffect(() => {
    const element = area.current;
    if (!reveal || !element) return;
    const source = element.value;
    let offset = 0;
    for (let line = 1; line < reveal.line; line += 1) {
      const next = source.indexOf("\n", offset);
      if (next < 0) break;
      offset = next + 1;
    }
    const position = Math.min(source.length, offset + Math.max(0, reveal.col - 1));
    element.focus({ preventScroll: true });
    element.setSelectionRange(position, position);
    scrollToLine(reveal.line);
    // `reveal` is a command; its token marks a new one.
  }, [reveal?.token]);

  const reportCaret = () => {
    if (!onCaretLineChange || !area.current) return;
    const before = area.current.value.slice(0, area.current.selectionStart);
    const line = before.split("\n").length;
    if (line === caretLine.current) return;
    caretLine.current = line;
    onCaretLineChange(line);
  };

  const first = Math.max(0, Math.floor((scroll.top - PADDING) / LINE_HEIGHT) - OVERSCAN);
  const last = Math.min(lines.length, Math.ceil((scroll.top + height) / LINE_HEIGHT) + OVERSCAN);
  const digits = String(lines.length).length;
  const gutter = `calc(${Math.max(2, digits)}ch + 20px)`;

  return (
    <div className="code" style={{ "--code-gutter": gutter } as CSSProperties}>
      <div className="code-layer" aria-hidden="true">
        <div className="code-lines" style={{ transform: `translate(${-scroll.left}px, ${PADDING + first * LINE_HEIGHT - scroll.top}px)` }}>
          {lines.slice(first, last).map((tokens, index) => {
            const number = first + index + 1;
            const selected = selectedLines && number >= selectedLines.start && number <= selectedLines.end;
            return (
              <div key={number} className={cx("code-line", selected && "code-line-selected")}>
                {tokens.map((token, tokenIndex) =>
                  token.kind === "plain" ? (
                    token.text
                  ) : (
                    <span key={tokenIndex} className={`code-${token.kind}`}>
                      {token.text}
                    </span>
                  ),
                )}
              </div>
            );
          })}
        </div>
        <div className="code-gutter" style={{ transform: `translateY(${PADDING + first * LINE_HEIGHT - scroll.top}px)` }}>
          {lines.slice(first, last).map((_, index) => {
            const number = first + index + 1;
            const severity = severities.get(number);
            return (
              <div key={number} className={cx("code-number-cell", severity && `code-mark-${severity.toLowerCase()}`)}>
                {number}
              </div>
            );
          })}
        </div>
      </div>
      <textarea
        ref={area}
        className="code-input"
        aria-label={label}
        value={text}
        readOnly={readOnly}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        onChange={(event) => onChange?.(event.target.value)}
        onScroll={(event) => setScroll({ top: event.currentTarget.scrollTop, left: event.currentTarget.scrollLeft })}
        onSelect={reportCaret}
      />
    </div>
  );
}
