import { mkdirSync, writeFileSync } from "node:fs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export const SLIDES: { title: string; body: string[] }[] = [
  {
    title: "Lecture 3: Linear inequalities",
    body: ["Today: solving linear inequalities step by step.", "Operations that keep or reverse the direction of the inequality.", "Writing solution sets as intervals and on the number line."],
  },
  {
    title: "Multiplying or dividing by a negative number",
    body: [
      "When both sides of an inequality are multiplied or divided by a negative number,",
      "the direction of the inequality symbol reverses: < becomes > and > becomes <.",
      "Reason: multiplying by -1 mirrors the number line, so the order of numbers is swapped.",
      "Example: -2x < 6, divide both sides by -2, gives x > -3.",
    ],
  },
  {
    title: "Adding and subtracting on both sides",
    body: [
      "Adding or subtracting the same number on both sides keeps the direction.",
      "Example: x + 7 > 19, subtract 7 from both sides, gives x > 12.",
      "This works exactly like with equations.",
    ],
  },
  {
    title: "Interval notation",
    body: [
      "A solution set is written as an interval.",
      "x < -4 is written (-infinity, -4); x >= 2 is written [2, infinity).",
      "A round bracket means the endpoint is excluded, a square bracket means it is included.",
    ],
  },
  { title: "Figure 1", body: [] },
  {
    title: "Quadratic equations",
    body: [
      "The quadratic formula: x = (-b +/- sqrt(b^2 - 4ac)) / (2a).",
      "The discriminant D = b^2 - 4ac decides how many real roots there are:",
      "D > 0 two roots, D = 0 one root, D < 0 no real root.",
    ],
  },
  {
    title: "Absolute value inequalities",
    body: ["|x - 2| < 3 means the distance from x to 2 is less than 3.", "So -3 < x - 2 < 3, which gives -1 < x < 5.", "|x| > a splits into two cases: x > a or x < -a."],
  },
  {
    title: "Common mistakes and how to check",
    body: [
      "Forgetting to reverse the symbol after dividing by a negative coefficient.",
      "Check your answer with a test value: pick a number from your solution set",
      "and put it into the original inequality. If the statement is false, look for the error.",
    ],
  },
];

export async function makeLecture(path = "tests/fixtures/lecture.pdf") {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Mathematics 1 - Lecture 3");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.12, 0.23);
  SLIDES.forEach((s, i) => {
    const page = pdf.addPage([842, 595]);
    page.drawText(s.title, { x: 50, y: 520, size: 26, font: bold, color: ink });
    s.body.forEach((line, k) => page.drawText(line, { x: 50, y: 450 - k * 34, size: 17, font, color: ink }));
    page.drawText(`${i + 1}`, { x: 790, y: 30, size: 10, font, color: rgb(0.5, 0.5, 0.5) });
    if (s.title === "Figure 1") {
      const y = 300, x0 = 100, step = 60;
      page.drawLine({ start: { x: x0 - 20, y }, end: { x: x0 + 10 * step + 20, y }, thickness: 2, color: ink });
      for (let k = 0; k <= 10; k++) {
        page.drawLine({ start: { x: x0 + k * step, y: y - 8 }, end: { x: x0 + k * step, y: y + 8 }, thickness: 1.5, color: ink });
        page.drawText(String(k - 8), { x: x0 + k * step - 6, y: y - 30, size: 14, font, color: ink });
      }
      page.drawLine({ start: { x: x0 - 20, y: y + 20 }, end: { x: x0 + 4 * step - 8, y: y + 20 }, thickness: 5, color: rgb(0.2, 0.45, 0.85) });
      page.drawCircle({ x: x0 + 4 * step, y: y + 20, size: 8, borderColor: rgb(0.2, 0.45, 0.85), borderWidth: 3 });
    }
  });
  mkdirSync(path.replace(/\/[^/]+$/, ""), { recursive: true });
  writeFileSync(path, await pdf.save());
  return path;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log("wrote", await makeLecture(process.argv[2]));
