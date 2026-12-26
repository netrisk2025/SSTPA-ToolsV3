const APPENDIX = /^Model appendix/;
const STYLE = `
  :root { color-scheme: light; }
  body { max-width: 780px; margin: 0 auto; padding: 32px 40px; color: CanvasText; background: Canvas; font: 13px/1.55 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; overflow-wrap: anywhere; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  h2 { margin: 28px 0 6px; padding-top: 12px; border-top: 1px solid rgba(0, 0, 0, 0.14); font-size: 16px; }
  h3 { margin: 18px 0 4px; font-size: 13px; }
  p { margin: 4px 0; white-space: pre-wrap; }
  p:empty { display: none; }
  .model-text { font: 11px/1.5 ui-monospace, monospace; }
  @media print { body { max-width: none; padding: 0; } h2, h3 { break-after: avoid; } }
`;

/** Adds print and screen styles to the Backend's HTML. The report text is not changed. */
export function styledReport(html: string): string {
  const page = new DOMParser().parseFromString(html, "text/html");
  const style = page.createElement("style");
  style.textContent = STYLE;
  page.head.append(style);
  for (const heading of page.querySelectorAll("h2")) {
    if (!APPENDIX.test(heading.textContent ?? "")) continue;
    for (let next = heading.nextElementSibling; next && next.tagName === "P"; next = next.nextElementSibling) next.classList.add("model-text");
  }
  return `<!doctype html>${page.documentElement.outerHTML}`;
}

/** Opens the system print dialog, which also saves PDF, for a self-contained page. */
export function printReport(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  // Zero-sized rather than display:none, which some engines refuse to print.
  Object.assign(frame.style, { position: "fixed", width: "0", height: "0", border: "0" });
  frame.addEventListener("load", () => {
    const view = frame.contentWindow;
    if (!view) return frame.remove();
    view.addEventListener("afterprint", () => setTimeout(() => frame.remove()));
    view.focus();
    view.print();
  });
  frame.srcdoc = html;
  document.body.append(frame);
}
