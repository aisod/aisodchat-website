// Document conversion + export helpers for the Canvas editor.
// Documents are stored as markdown internally, but users only ever see a
// formatted page (edit in place) and export to PDF / Word / HTML / text.

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineToHtml(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, "$1<em>$2</em>");
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  return out;
}

export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  let table: string[][] | null = null;
  let code: string[] | null = null;
  let para: string[] = [];

  const flushPara = () => {
    if (para.length) html.push(`<p>${para.map(inlineToHtml).join("<br>")}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) html.push(`<${list.tag}>${list.items.map((i) => `<li>${inlineToHtml(i)}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  const flushTable = () => {
    if (table && table.length) {
      const [head, ...rows] = table;
      html.push(
        `<table><thead><tr>${head.map((c) => `<th>${inlineToHtml(c)}</th>`).join("")}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${inlineToHtml(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`
      );
    }
    table = null;
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushTable();
  };

  for (const raw of lines) {
    if (code) {
      if (/^```/.test(raw.trim())) {
        html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
        code = null;
      } else code.push(raw);
      continue;
    }
    const line = raw.trim();
    if (/^```/.test(line)) {
      flushAll();
      code = [];
      continue;
    }
    if (!line) {
      flushPara();
      continue;
    }
    if (/^\|.*\|$/.test(line)) {
      flushPara();
      flushList();
      const cells = line.slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      (table ??= []).push(cells);
      continue;
    }
    flushTable();
    const isListLine = /^([-•*]|\d+[.)])\s+/.test(line);
    if (!isListLine) flushList();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushPara();
      flushList();
      html.push(`<h${h[1].length}>${inlineToHtml(h[2])}</h${h[1].length}>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushPara();
      flushList();
      html.push("<hr>");
      continue;
    }
    if (line.startsWith("> ")) {
      flushPara();
      flushList();
      html.push(`<blockquote>${inlineToHtml(line.slice(2))}</blockquote>`);
      continue;
    }
    const ul = line.match(/^[-•*]\s+(.*)$/);
    const ol = line.match(/^\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      flushPara();
      const tag = ul ? "ul" : "ol";
      if (list && list.tag !== tag) flushList();
      (list ??= { tag, items: [] }).items.push((ul ?? ol)![1]);
      continue;
    }
    flushList();
    para.push(line);
  }
  if (code) html.push(`<pre><code>${escapeHtml((code as string[]).join("\n"))}</code></pre>`);
  flushAll();
  return html.join("\n") || "<p><br></p>";
}

function inlineToMd(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/ /g, " ");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const inner = Array.from(el.childNodes).map(inlineToMd).join("");
  switch (el.tagName) {
    case "STRONG":
    case "B":
      return inner.trim() ? `**${inner.trim()}**` : "";
    case "EM":
    case "I":
      return inner.trim() ? `*${inner.trim()}*` : "";
    case "CODE":
      return `\`${inner}\``;
    case "A":
      return `[${inner}](${el.getAttribute("href") ?? ""})`;
    case "BR":
      return "\n";
    default:
      return inner;
  }
}

/** Converts the edited page back to markdown for storage / the AI. */
export function htmlToMarkdown(root: HTMLElement): string {
  const out: string[] = [];
  const block = (el: Element) => {
    const tag = el.tagName;
    if (/^H[1-6]$/.test(tag)) {
      const level = Math.min(4, Number(tag[1]));
      out.push(`${"#".repeat(level)} ${inlineToMd(el).trim()}`);
    } else if (tag === "UL" || tag === "OL") {
      // One block per list so items stay in the same list (and numbering continues)
      const items = Array.from(el.children).map(
        (li, i) => `${tag === "OL" ? `${i + 1}.` : "-"} ${inlineToMd(li).trim().replace(/\n+/g, " ")}`
      );
      if (items.length) out.push(items.join("\n"));
    } else if (tag === "TABLE") {
      const rows = Array.from(el.querySelectorAll("tr")).map((tr) =>
        Array.from(tr.children).map((c) => inlineToMd(c).trim().replace(/\|/g, "/").replace(/\n+/g, " "))
      );
      if (rows.length) {
        out.push(
          [
            `| ${rows[0].join(" | ")} |`,
            `| ${rows[0].map(() => "---").join(" | ")} |`,
            ...rows.slice(1).map((r) => `| ${r.join(" | ")} |`),
          ].join("\n")
        );
      }
    } else if (tag === "HR") {
      out.push("---");
    } else if (tag === "BLOCKQUOTE") {
      out.push(`> ${inlineToMd(el).trim()}`);
    } else if (tag === "PRE") {
      out.push("```\n" + (el.textContent ?? "") + "\n```");
    } else {
      const text = inlineToMd(el).trim();
      if (text) out.push(text);
    }
  };
  root.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n.textContent ?? "").trim();
      if (t) out.push(t);
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      block(n as Element);
    }
  });
  return out.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

const PRINT_CSS = `
  @page { margin: 22mm 20mm; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; line-height: 1.6; font-size: 11.5pt; max-width: 720px; margin: 0 auto; }
  h1 { font-size: 24pt; margin: 0 0 12pt; line-height: 1.2; }
  h2 { font-size: 16pt; margin: 18pt 0 6pt; }
  h3 { font-size: 13pt; margin: 14pt 0 4pt; }
  h4 { font-size: 11.5pt; margin: 12pt 0 4pt; }
  p, li { margin: 0 0 8pt; }
  table { border-collapse: collapse; width: 100%; margin: 10pt 0; font-size: 10.5pt; }
  th, td { border: 1px solid #cbd5e1; padding: 6pt 8pt; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; }
  blockquote { margin: 10pt 0; padding: 8pt 12pt; border-left: 3px solid #0066ff; background: #f0f7ff; }
  pre { background: #f1f5f9; padding: 10pt; border-radius: 6pt; white-space: pre-wrap; font-size: 9.5pt; }
  code { font-family: Consolas, Menlo, monospace; }
  hr { border: none; border-top: 1px solid #e2e8f0; margin: 16pt 0; }
  a { color: #0066ff; }
`;

export function buildDocumentHtml(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${PRINT_CSS}</style></head><body>${bodyHtml}</body></html>`;
}

export function safeFileName(title: string): string {
  return title.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "Document";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export type ExportFormat = "pdf" | "docx" | "html" | "txt" | "md";

/** Exports a markdown document. PDF opens the browser's print dialog set to "Save as PDF". */
export function exportDocument(title: string, markdown: string, format: ExportFormat) {
  const bodyHtml = markdownToHtml(markdown);
  const name = safeFileName(title);

  if (format === "pdf") {
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
    document.body.appendChild(iframe);
    const w = iframe.contentWindow;
    if (!w) return;
    w.document.open();
    w.document.write(buildDocumentHtml(title, bodyHtml));
    w.document.close();
    setTimeout(() => {
      w.focus();
      w.print();
      setTimeout(() => iframe.remove(), 2000);
    }, 250);
    return;
  }

  if (format === "docx") {
    // Word opens HTML documents saved with the msword type natively
    const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${PRINT_CSS}</style></head><body>${bodyHtml}</body></html>`;
    downloadBlob(new Blob(["﻿", wordHtml], { type: "application/msword" }), `${name}.doc`);
    return;
  }

  if (format === "html") {
    downloadBlob(new Blob([buildDocumentHtml(title, bodyHtml)], { type: "text/html;charset=utf-8" }), `${name}.html`);
    return;
  }

  if (format === "md") {
    downloadBlob(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), `${name}.md`);
    return;
  }

  const tmp = document.createElement("div");
  tmp.innerHTML = bodyHtml;
  const text = Array.from(tmp.children)
    .map((el) => (el as HTMLElement).innerText || el.textContent || "")
    .join("\n\n");
  downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), `${name}.txt`);
}
