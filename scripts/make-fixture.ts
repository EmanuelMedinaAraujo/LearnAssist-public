import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const pdf = await PDFDocument.load(readFileSync("public/sample-worksheet.pdf"));
const page = pdf.getPages()[0];
const font = await pdf.embedFont(StandardFonts.HelveticaOblique);
const blue = rgb(0.12, 0.37, 0.82);
page.drawText("-3x > 12", { x: 90, y: 700, size: 16, font, color: blue });
page.drawText("x > -4", { x: 90, y: 676, size: 16, font, color: blue });
page.drawEllipse({ x: 115, y: 681, xScale: 42, yScale: 14, borderColor: rgb(0.88, 0.07, 0.62), borderWidth: 5, borderOpacity: 0.5 });
writeFileSync("tmp/fixture.pdf", await pdf.save());
execFileSync("pdftoppm", ["-r", "110", "-f", "1", "-l", "1", "-jpeg", "-jpegopt", "quality=82", "-singlefile", "tmp/fixture.pdf", "tests/fixtures/page"]);
const s = 110 / 72;
execFileSync("pdftoppm", ["-r", "220", "-f", "1", "-l", "1", "-jpeg", "-singlefile", "-x", String(Math.round(40 * s * 2)), "-y", String(Math.round(110 * s * 2)), "-W", String(Math.round(260 * s * 2)), "-H", String(Math.round(90 * s * 2)), "tmp/fixture.pdf", "tests/fixtures/focus"]);
console.log("wrote tests/fixtures/page.jpg, focus.jpg");
