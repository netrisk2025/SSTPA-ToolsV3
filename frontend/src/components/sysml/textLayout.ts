/** Text measurement and wrapping for SVG. Nothing here truncates. */

export const FONT_UI = '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif';
export const FONT_MONO = '"SF Mono", "JetBrains Mono", ui-monospace, monospace';

export interface TextStyle {
  family: string;
  size: number;
  weight?: number;
  italic?: boolean;
  lineHeight: number;
}

let context: CanvasRenderingContext2D | null | undefined;
const widthCache = new Map<string, number>();
const CACHE_LIMIT = 20_000;

function measuringContext(): CanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  const headless = typeof document === "undefined" || /jsdom/i.test(globalThis.navigator?.userAgent ?? "");
  context = headless ? null : document.createElement("canvas").getContext("2d");
  return context;
}

export function measureText(text: string, style: TextStyle): number {
  if (!text) return 0;
  const font = `${style.italic ? "italic " : ""}${style.weight ?? 400} ${style.size}px ${style.family}`;
  const key = `${font}|${text}`;
  const cached = widthCache.get(key);
  if (cached !== undefined) return cached;

  const ctx = measuringContext();
  let width: number;
  if (ctx) {
    ctx.font = font;
    // Slack absorbs rounding and small font differences in exported files.
    width = ctx.measureText(text).width * 1.02 + 1;
  } else {
    width = text.length * style.size * (style.family === FONT_MONO ? 0.62 : 0.58);
  }
  if (widthCache.size >= CACHE_LIMIT) widthCache.clear();
  widthCache.set(key, width);
  return width;
}

/** Splits a word wider than the line; HIDs and URIs have no spaces to break at. */
function breakWord(word: string, style: TextStyle, maxWidth: number): string[] {
  const parts: string[] = [];
  let current = "";
  for (const char of word) {
    if (current && measureText(current + char, style) > maxWidth) {
      parts.push(current);
      current = char;
    } else {
      current += char;
    }
  }
  if (current) parts.push(current);
  return parts;
}

export function wrapText(text: string, style: TextStyle, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let current = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureText(candidate, style) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      const pieces = breakWord(word, style, maxWidth);
      current = pieces.pop() ?? "";
      lines.push(...pieces);
    }
    lines.push(current);
  }
  return lines;
}

export function widestLine(lines: string[], style: TextStyle): number {
  return lines.reduce((max, line) => Math.max(max, measureText(line, style)), 0);
}

/** SysML/KerML unrestricted name: `'text'` with `\` and `'` escaped. */
export function quoteName(name: string): string {
  return `'${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

export function resolveToken(token: string | undefined, fallback: string): string {
  if (!token) return fallback;
  if (token.startsWith("var(")) return token;
  return `var(${token.startsWith("--") ? token : `--${token}`}, ${fallback})`;
}
