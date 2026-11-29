import type { PDFDocumentProxy } from "pdfjs-dist";

export interface PageText {
  page: number;
  title: string;
  text: string;
}

export interface Chunk {
  id: string;
  source: string;
  page: number;
  title: string;
  text: string;
}

export async function extractPages(doc: PDFDocumentProxy): Promise<PageText[]> {
  const out: PageText[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    await new Promise((r) => setTimeout(r));
    const content = await (await doc.getPage(i)).getTextContent();
    const lines: string[] = [];
    let lastY: number | null = null;
    for (const item of content.items as { str?: string; transform?: number[]; hasEOL?: boolean }[]) {
      if (typeof item.str !== "string") continue;
      const y = item.transform?.[5] ?? 0;
      if (lastY === null || Math.abs(y - lastY) > 2) lines.push(item.str);
      else lines[lines.length - 1] += (lines[lines.length - 1].endsWith(" ") ? "" : " ") + item.str;
      lastY = y;
    }
    const clean = lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    const title = clean.find((l) => !/^\d+$/.test(l)) ?? `Page ${i}`;
    out.push({ page: i, title, text: clean.filter((l) => !/^\d+$/.test(l)).join("\n") });
  }
  return out;
}

export function chunkPages(source: string, pages: PageText[], maxWords = 120, overlap = 30): Chunk[] {
  const chunks: Chunk[] = [];
  for (const p of pages) {
    const words = p.text.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      chunks.push({ id: `${source}#p${p.page}-0`, source, page: p.page, title: p.title, text: p.title });
      continue;
    }
    for (let start = 0, k = 0; start < words.length; start += maxWords - overlap, k++) {
      const body = words.slice(start, start + maxWords).join(" ");
      chunks.push({ id: `${source}#p${p.page}-${k}`, source, page: p.page, title: p.title, text: k === 0 ? body : `${p.title}: ${body}` });
      if (start + maxWords >= words.length) break;
    }
  }
  return chunks;
}
