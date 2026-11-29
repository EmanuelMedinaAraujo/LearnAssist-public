import { readFileSync, writeFileSync } from "node:fs";
import { exportAnnotatedPdf } from "../src/doc/export.ts";
import type { DocState } from "../src/doc/types.ts";

const bytes = new Uint8Array(readFileSync("public/sample-worksheet.pdf"));
const line = Array.from({ length: 40 }, (_, i) => [80 + i * 5, 140 + Math.sin(i / 4) * 8, 0.5] as [number, number, number]);
const doc: DocState = {
  name: "sample",
  pdfBytes: bytes,
  pages: [
    { id: 0, source: 0, width: 595.28, height: 841.89 },
    { id: 7, source: null, width: 595.28, height: 841.89 },
  ],
  strokes: [
    { id: "a", page: 0, tool: "pen", color: "#1f5fd1", size: 2.4, points: line, t: 1 },
    { id: "b", page: 0, tool: "pointer", color: "#e0119d", size: 14, points: line, t: 2 },
    { id: "c", page: 7, tool: "pen", color: "#c62828", size: 2.4, points: line, t: 3 },
  ],
};
const out = await exportAnnotatedPdf(doc, { includePointerMarks: true });
writeFileSync(process.argv[2], out);
const blank = await exportAnnotatedPdf({ ...doc, pdfBytes: null }, { includePointerMarks: false });
writeFileSync(process.argv[3], blank);
console.log("ok", out.length, blank.length);
