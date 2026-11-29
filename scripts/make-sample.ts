import { writeFileSync } from "node:fs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const pdf = await PDFDocument.create();
const page = pdf.addPage([595.28, 841.89]);
const font = await pdf.embedFont(StandardFonts.Helvetica);
const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
const ink = rgb(0.1, 0.12, 0.23);

let y = 790;
page.drawText("Mathematics: Exercise Sheet 3", { x: 50, y, size: 18, font: bold, color: ink });
y -= 20;
page.drawText("Show your working. Ask your study buddy if you get stuck.", { x: 50, y, size: 10, font, color: rgb(0.4, 0.4, 0.45) });
y -= 14;
page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.8, color: rgb(0.8, 0.82, 0.88) });

const problems: [string, string, number][] = [
  ["1", "Solve the inequality:   -3x + 7 > 19", 130],
  ["2", "Expand and simplify:   (x + 4)^2", 110],
  ["3", "Add the fractions:   2/3 + 1/4", 110],
  ["4", "Differentiate:   f(x) = x^2 · sin(x)", 120],
  ["5", "Solve the system:   2x + y = 7   and   x - y = 2", 130],
];
y -= 30;
for (const [n, task, space] of problems) {
  page.drawText(`${n}.`, { x: 50, y, size: 13, font: bold, color: ink });
  page.drawText(task, { x: 72, y, size: 13, font, color: ink });
  y -= space;
}
page.drawText("Sample worksheet · LearnAssist demo", { x: 50, y: 30, size: 8, font, color: rgb(0.6, 0.6, 0.65) });

writeFileSync("public/sample-worksheet.pdf", await pdf.save());
console.log("wrote public/sample-worksheet.pdf");
