/** Self-contained SVG/PNG output of a mounted SysMLDiagramCanvas. */

const INLINED = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linejoin",
  "stroke-linecap",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "white-space",
];

export interface DiagramExportOptions {
  /** `full` covers the whole scene; `viewport` matches the screen. */
  scope: "full" | "viewport";
  title?: string;
}

export function serializeDiagramSvg(svg: SVGSVGElement, { scope, title }: DiagramExportOptions): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;

  // Resolve theme variables while both trees still match node for node.
  const originals = svg.querySelectorAll<SVGElement>("*");
  const copies = clone.querySelectorAll<SVGElement>("*");
  originals.forEach((original, index) => {
    const computed = getComputedStyle(original);
    const copy = copies[index];
    copy.removeAttribute("class");
    copy.removeAttribute("tabindex");
    copy.setAttribute(
      "style",
      INLINED.map((property) => [property, computed.getPropertyValue(property)])
        .filter(([, value]) => value && value !== "normal")
        .map(([property, value]) => `${property}:${value}`)
        .join(";"),
    );
  });
  clone.querySelectorAll('[data-export="omit"]').forEach((element) => element.remove());

  let box = { x: 0, y: 0, width: svg.clientWidth, height: svg.clientHeight };
  const bounds = svg.dataset.sceneBounds?.split(" ").map(Number);
  if (scope === "full" && bounds?.length === 4) {
    const margin = 24;
    box = { x: bounds[0] - margin, y: bounds[1] - margin, width: bounds[2] + margin * 2, height: bounds[3] + margin * 2 };
    clone.querySelector("[data-scene]")?.removeAttribute("transform");
  }

  const namespace = "http://www.w3.org/2000/svg";
  const background = document.createElementNS(namespace, "rect");
  background.setAttribute("x", String(box.x));
  background.setAttribute("y", String(box.y));
  background.setAttribute("width", String(box.width));
  background.setAttribute("height", String(box.height));
  background.setAttribute("fill", getComputedStyle(svg).getPropertyValue("--diagram-canvas").trim() || "#ffffff");
  clone.insertBefore(background, clone.firstChild);
  if (title) {
    const element = document.createElementNS(namespace, "title");
    element.textContent = title;
    clone.insertBefore(element, clone.firstChild);
  }

  for (const name of ["class", "style", "tabindex", "data-scene-bounds"]) clone.removeAttribute(name);
  clone.setAttribute("xmlns", namespace);
  clone.setAttribute("width", String(box.width));
  clone.setAttribute("height", String(box.height));
  clone.setAttribute("viewBox", `${box.x} ${box.y} ${box.width} ${box.height}`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}

const MAX_CANVAS_SIDE = 16_000;

export async function renderSvgToPng(svgText: string, scale = 2): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const ratio = Math.min(scale, MAX_CANVAS_SIDE / image.naturalWidth, MAX_CANVAS_SIDE / image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * ratio);
    canvas.height = Math.round(image.naturalHeight * ratio);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas rendering is unavailable");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG encoding failed"))), "image/png"),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
