import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import type { TailoredResume } from "@/lib/ai/schemas";

// Letter-style ATS layout: single column, no tables, no icons.
const PAGE = { width: 612, height: 792 };
const MARGIN = { top: 56, right: 56, bottom: 56, left: 56 };
const COLOR = {
  text:    rgb(0.10, 0.10, 0.12),
  muted:   rgb(0.40, 0.40, 0.45),
  rule:    rgb(0.78, 0.78, 0.82),
};
const FONT_SIZE = { name: 18, contact: 9.5, h2: 11, body: 10.5, small: 9.5 };

interface Cursor { y: number; pages: PDFPage[]; current: PDFPage; pdf: PDFDocument; reg: PDFFont; bold: PDFFont; italic: PDFFont; }

export async function generateResumePdf(t: TailoredResume): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(t.contact.fullName ? `${t.contact.fullName} — Resume` : "Resume");
  pdf.setProducer("ApplyPilot India");
  pdf.setCreator("ApplyPilot India");

  const reg    = await pdf.embedFont(StandardFonts.Helvetica);
  const bold   = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);

  const firstPage = pdf.addPage([PAGE.width, PAGE.height]);
  const cur: Cursor = {
    y: PAGE.height - MARGIN.top,
    pages: [firstPage],
    current: firstPage,
    pdf, reg, bold, italic,
  };

  const c = t.contact;
  const contactBits = [c.email, c.phone, c.location, c.linkedin, c.github, c.portfolio].filter(Boolean) as string[];

  if (c.fullName) {
    drawCentered(cur, c.fullName, FONT_SIZE.name, bold, COLOR.text);
    cur.y -= 4;
  }
  if (contactBits.length) {
    drawCentered(cur, contactBits.join("  •  "), FONT_SIZE.contact, reg, COLOR.muted);
    cur.y -= 8;
  }

  if (t.professionalSummary) {
    section(cur, "Professional Summary");
    paragraph(cur, t.professionalSummary);
  }

  if (t.keySkills.length) {
    section(cur, "Key Skills");
    paragraph(cur, t.keySkills.join("  •  "));
  }

  if (t.toolsAndTechnologies.length) {
    section(cur, "Tools & Technologies");
    paragraph(cur, t.toolsAndTechnologies.join("  •  "));
  }

  if (t.workExperience.length) {
    section(cur, "Work Experience");
    for (const w of t.workExperience) {
      ensureSpace(cur, 30);
      drawText(cur, `${w.title} — ${w.company}`, FONT_SIZE.body, bold, COLOR.text);
      const dates = `${w.range.start ?? ""}${(w.range.start || w.range.end || w.range.current) ? " – " : ""}${w.range.current ? "Present" : (w.range.end ?? "")}${w.location ? `  •  ${w.location}` : ""}`;
      if (dates.trim()) {
        drawText(cur, dates, FONT_SIZE.small, italic, COLOR.muted);
      }
      for (const b of w.bullets) bullet(cur, b);
      cur.y -= 4;
    }
  }

  if (t.projects.length) {
    section(cur, "Projects");
    for (const p of t.projects) {
      ensureSpace(cur, 28);
      drawText(cur, p.name, FONT_SIZE.body, bold, COLOR.text);
      if (p.description) paragraph(cur, p.description);
      for (const b of p.bullets) bullet(cur, b);
      if (p.technologies.length) {
        drawText(cur, `Tech: ${p.technologies.join(", ")}`, FONT_SIZE.small, italic, COLOR.muted);
      }
      cur.y -= 4;
    }
  }

  if (t.education.length) {
    section(cur, "Education");
    for (const e of t.education) {
      ensureSpace(cur, 24);
      const detail = [e.degree, e.field].filter(Boolean).join(", ");
      const dates  = (e.range.start || e.range.end) ? `  •  ${e.range.start ?? ""}–${e.range.end ?? ""}` : "";
      drawText(cur, `${e.institution}${detail ? ` — ${detail}` : ""}`, FONT_SIZE.body, bold, COLOR.text);
      if (dates || e.grade) {
        drawText(cur, `${dates}${e.grade ? `  •  ${e.grade}` : ""}`.trim(), FONT_SIZE.small, italic, COLOR.muted);
      }
    }
  }

  if (t.certifications.length) {
    section(cur, "Certifications");
    for (const cert of t.certifications) {
      bullet(cur, `${cert.name}${cert.issuer ? `, ${cert.issuer}` : ""}${cert.year ? ` (${cert.year})` : ""}`);
    }
  }

  if (t.achievements.length) {
    section(cur, "Achievements");
    for (const a of t.achievements) bullet(cur, a);
  }

  return pdf.save();
}

// ─── Layout primitives ───────────────────────────────────────

function section(cur: Cursor, title: string): void {
  cur.y -= 10;
  ensureSpace(cur, 22);
  drawText(cur, title.toUpperCase(), FONT_SIZE.h2, cur.bold, COLOR.text);
  // underline rule
  cur.current.drawLine({
    start: { x: MARGIN.left,                    y: cur.y + 4 },
    end:   { x: PAGE.width - MARGIN.right,      y: cur.y + 4 },
    thickness: 0.5,
    color: COLOR.rule,
  });
  cur.y -= 6;
}

function paragraph(cur: Cursor, text: string): void {
  const maxWidth = PAGE.width - MARGIN.left - MARGIN.right;
  const lines = wrap(text, cur.reg, FONT_SIZE.body, maxWidth);
  for (const line of lines) {
    ensureSpace(cur, 14);
    cur.current.drawText(line, { x: MARGIN.left, y: cur.y, size: FONT_SIZE.body, font: cur.reg, color: COLOR.text });
    cur.y -= 14;
  }
}

function bullet(cur: Cursor, text: string): void {
  const indent = 12;
  const maxWidth = PAGE.width - MARGIN.left - MARGIN.right - indent;
  const lines = wrap(text, cur.reg, FONT_SIZE.body, maxWidth);
  let first = true;
  for (const line of lines) {
    ensureSpace(cur, 14);
    if (first) {
      cur.current.drawText("•", { x: MARGIN.left, y: cur.y, size: FONT_SIZE.body, font: cur.reg, color: COLOR.text });
      first = false;
    }
    cur.current.drawText(line, { x: MARGIN.left + indent, y: cur.y, size: FONT_SIZE.body, font: cur.reg, color: COLOR.text });
    cur.y -= 14;
  }
}

function drawText(cur: Cursor, text: string, size: number, font: PDFFont, color: ReturnType<typeof rgb>): void {
  ensureSpace(cur, size + 4);
  cur.current.drawText(text, { x: MARGIN.left, y: cur.y, size, font, color });
  cur.y -= size + 2;
}

function drawCentered(cur: Cursor, text: string, size: number, font: PDFFont, color: ReturnType<typeof rgb>): void {
  ensureSpace(cur, size + 4);
  const width = font.widthOfTextAtSize(text, size);
  const x = (PAGE.width - width) / 2;
  cur.current.drawText(text, { x, y: cur.y, size, font, color });
  cur.y -= size + 4;
}

function ensureSpace(cur: Cursor, need: number): void {
  if (cur.y - need < MARGIN.bottom) {
    const next = cur.pdf.addPage([PAGE.width, PAGE.height]);
    cur.pages.push(next);
    cur.current = next;
    cur.y = PAGE.height - MARGIN.top;
  }
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const tryLine = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(tryLine, size) > maxWidth) {
      if (line) lines.push(line);
      // Word longer than line — hard-split it.
      if (font.widthOfTextAtSize(w, size) > maxWidth) {
        let cur = "";
        for (const ch of w) {
          if (font.widthOfTextAtSize(cur + ch, size) > maxWidth) {
            lines.push(cur);
            cur = ch;
          } else cur += ch;
        }
        line = cur;
      } else {
        line = w;
      }
    } else {
      line = tryLine;
    }
  }
  if (line) lines.push(line);
  return lines;
}
