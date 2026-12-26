import type { CoreNode, ModelLanguage } from "@/types/models";
import { NODE_SCHEMA } from "./schema";

const kernel = new Set(
  "about abstract alias all and as assert assoc behavior binding bool by chains class classifier comment composite conjugate conjugates conjunction connector datatype default dependency derived differences disjoint disjoining doc else end expr false feature featuring filter first flow for from function if import in inout interaction intersects inverse inverting inv language library locale member metadata metaclass namespace nonunique not null of or ordered out package portion predicate private protected public readonly ref redefines redefinition references rep return specialization specializes step struct subclasses subclassifier subsetting subsets succession then to true type typed typing unions var when xor".split(
    " ",
  ),
);
const sysml = new Set([
  ...kernel,
  ..."accept action actor after allocate allocation analysis assign assume at attribute bind calculation case concern connect connection constraint control decide def do exhibit exit expose fork frame include individual interface item join loop merge message objective occurrence parallel part perform port ref render rendering requirement require satisfy send snapshot stakeholder state subject terminate timeslice transition until use variant variation verification verify via view viewpoint while entry calc enum event".split(
    " ",
  ),
]);
const escaped: Record<string, string> = {
  "\\": "\\\\",
  "'": "\\'",
  "\n": "\\n",
  "\r": "\\n",
  "\t": "\\t",
  "\b": "\\b",
  "\f": "\\f",
  '"': '\\"',
};
function unrestricted(name: string) {
  return "'" + name.replace(/\r\n/g, "\n").replace(/[\\'"\n\r\t\b\f]/g, (c) => escaped[c]) + "'";
}
export function quoteSysMLName(name: string, force = false) {
  return !force && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) && !sysml.has(name) ? name : unrestricted(name);
}
export type ModelTokenKind =
  | "keyword"
  | "stereotype"
  | "shortName"
  | "string"
  | "name"
  | "comment"
  | "operator"
  | "number"
  | "identifier"
  | "whitespace"
  | "text";
export interface ModelSpan {
  kind: ModelTokenKind;
  text: string;
  start: number;
  end: number;
}
const pattern =
  /\/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|<'(?:\\.|[^'\\])*'>|#(?:[A-Za-z_]\w*|'(?:\\.|[^'\\])*')|"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|\s+|[A-Za-z_]\w*|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|::>|:>>|::|:>|:=|->|=>|\.\.|==|!=|>=|<=|[{}()[\];,.:<>|=+*@%!?&^~\/-]|./gu;
export function tokenizeModelText(text: string, lang: ModelLanguage = "SYSML"): ModelSpan[] {
  const keywords = lang === "KERML" ? kernel : sysml;
  const spans: ModelSpan[] = [];
  for (const match of text.matchAll(pattern)) {
    const value = match[0],
      start = match.index!;
    const kind: ModelTokenKind =
      value.startsWith("//") || value.startsWith("/*")
        ? "comment"
        : value.startsWith("<'")
          ? "shortName"
          : value.startsWith("#")
            ? "stereotype"
            : value.startsWith('"')
              ? "string"
              : value.startsWith("'")
                ? "name"
                : /^\s/.test(value)
                  ? "whitespace"
                  : keywords.has(value)
                    ? "keyword"
                    : /^\d/.test(value)
                      ? "number"
                      : /^[a-zA-Z_]/.test(value)
                        ? "identifier"
                        : "operator";
    spans.push({ kind, text: value, start, end: start + value.length });
  }
  return spans;
}
export function formatNodeSnippet(node: Pick<CoreNode, "label" | "name" | "hid" | "properties">) {
  const meta = NODE_SCHEMA[node.label];
  if (meta.domain === "NONE") return "";
  const tag = meta.stereotype.match(/#\w+/)?.[0];
  const type = meta.domain === "KERML" && meta.textualKeyword !== "package" ? " : " + meta.label : "";
  const declaration =
    [tag, meta.textualKeyword, node.hid ? "<" + unrestricted(node.hid) + ">" : "", quoteSysMLName(node.name)]
      .filter(Boolean)
      .join(" ") + type;
  const prop = (
    {
      Requirement: "RStatement",
      Constraint: "CStatement",
      Validation: "VStatement",
      Verification: "Procedure",
      UseCase: "UCStatement",
    } as Record<string, string>
  )[node.label];
  const doc = node.properties[prop];
  return (
    declaration + (typeof doc === "string" && doc ? " { doc /* " + doc.replaceAll("*/", "* /") + " */ }" : ";")
  );
}
export const formatNodeText = formatNodeSnippet;

export function escapeCsvCell(value: unknown) {
  let s = String(value ?? "");
  if (/^[\s\u0000-\u001f\ufeff]*[=+@\-＝＋－＠]|^[\t\r\n]/u.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}
export function markdownCell(value: unknown) {
  return String(value ?? "")
    .replaceAll("\\", "\\\\")
    .replaceAll("|", "\\|")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r?\n/g, "<br>");
}
export function tableExport(rows: unknown[][], format: "csv" | "md") {
  if (format === "csv") return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
  return [rows[0], rows[0].map(() => "---"), ...rows.slice(1)]
    .map((row) => "| " + row.map(markdownCell).join(" | ") + " |")
    .join("\n");
}
function download(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function downloadText(content: string, filename: string, mime = "text/plain;charset=utf-8") {
  download(new Blob([content], { type: mime }), filename);
}
const svgNS = "http://www.w3.org/2000/svg";
const styles =
  "fill fill-opacity fill-rule stroke stroke-opacity stroke-width stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin opacity font-family font-size font-weight font-style letter-spacing text-anchor dominant-baseline white-space color visibility display paint-order marker-end marker-start marker-mid clip-path".split(
    " ",
  );
function safeStyle(value: string) {
  return (
    !/url\s*\(/i.test(value.replace(/url\(\s*["']?#[\w:.-]+["']?\s*\)/gi, "")) &&
    !/var\(|@import|javascript:/i.test(value)
  );
}
function size(svg: SVGSVGElement) {
  const box = svg.getBoundingClientRect();
  const [, , vw, vh] = (svg.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return {
    width: box.width || Number(svg.getAttribute("width")) || vw || 1,
    height: box.height || Number(svg.getAttribute("height")) || vh || 1,
  };
}
export function serializeSvgElement(svg: SVGSVGElement, title = "SSTPA Tools") {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const originals = [svg, ...svg.querySelectorAll("*")];
  [clone, ...clone.querySelectorAll("*")].forEach((el, i) => {
    if (
      [
        "script",
        "style",
        "foreignobject",
        "iframe",
        "animate",
        "set",
        "animatetransform",
        "animatemotion",
      ].includes(el.localName.toLowerCase())
    ) {
      el.remove();
      return;
    }
    const original = originals[i],
      css = original.ownerDocument.defaultView?.getComputedStyle(original);
    el.removeAttribute("style");
    for (const attr of Array.from(el.attributes)) {
      if (
        /^on/i.test(attr.name) ||
        !safeStyle(attr.value) ||
        (attr.localName === "href" && !/^#|^data:image\/(?:png|jpeg|webp);base64,/i.test(attr.value))
      )
        el.removeAttributeNode(attr);
    }
    if (css)
      for (const prop of styles) {
        let value = css.getPropertyValue(prop);
        if (value.startsWith("url("))
          value = value.replace(original.ownerDocument.URL.split("#")[0] + "#", "#");
        if (value && safeStyle(value)) el.setAttribute(prop, value);
      }
  });
  clone.querySelector(":scope > title")?.remove();
  const label = document.createElementNS(svgNS, "title");
  label.textContent = title;
  clone.prepend(label);
  const { width, height } = size(svg);
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  if (!clone.hasAttribute("viewBox")) clone.setAttribute("viewBox", "0 0 " + width + " " + height);
  return new XMLSerializer().serializeToString(clone);
}
export async function exportSvgToPng(svg: SVGSVGElement, filename: string) {
  const { width, height } = size(svg),
    image = new Image();
  const url = URL.createObjectURL(
    new Blob([serializeSvgElement(svg, filename)], { type: "image/svg+xml;charset=utf-8" }),
  );
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Cannot decode SVG"));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width);
    canvas.height = Math.ceil(height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(image, 0, 0);
    const png = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Cannot encode PNG"))), "image/png"),
    );
    download(png, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}
