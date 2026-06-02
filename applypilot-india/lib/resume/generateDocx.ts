import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
} from "docx";
import type { TailoredResume } from "@/lib/ai/schemas";

export async function generateResumeDocx(t: TailoredResume): Promise<Buffer> {
  const c = t.contact;
  const contactBits = [c.email, c.phone, c.location, c.linkedin, c.github, c.portfolio].filter(Boolean) as string[];

  const children: Paragraph[] = [];

  // Header
  if (c.fullName) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [new TextRun({ text: c.fullName, bold: true, size: 32 })],
    }));
  }
  if (contactBits.length) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      children: [new TextRun({ text: contactBits.join("  •  "), size: 20 })],
    }));
  }

  // Helper for section heading
  const heading = (txt: string) =>
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 240, after: 80 },
      children: [new TextRun({ text: txt.toUpperCase(), bold: true, size: 22 })],
      border: { bottom: { color: "808080", space: 1, style: "single", size: 6 } },
    });

  const para = (text: string, opts: { bold?: boolean; size?: number } = {}) =>
    new Paragraph({
      spacing: { after: 80 },
      children: [new TextRun({ text, ...opts })],
    });

  const bullet = (text: string) =>
    new Paragraph({
      bullet: { level: 0 },
      spacing: { after: 60 },
      children: [new TextRun({ text, size: 22 })],
    });

  if (t.professionalSummary) {
    children.push(heading("Professional Summary"));
    children.push(para(t.professionalSummary, { size: 22 }));
  }

  if (t.keySkills.length) {
    children.push(heading("Key Skills"));
    children.push(para(t.keySkills.join(" • "), { size: 22 }));
  }

  if (t.toolsAndTechnologies.length) {
    children.push(heading("Tools & Technologies"));
    children.push(para(t.toolsAndTechnologies.join(" • "), { size: 22 }));
  }

  if (t.workExperience.length) {
    children.push(heading("Work Experience"));
    for (const w of t.workExperience) {
      children.push(new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({ text: `${w.title} — ${w.company}`, bold: true, size: 22 }),
          new TextRun({
            text: `   ${w.range.start ?? ""}${(w.range.start || w.range.end || w.range.current) ? " – " : ""}${w.range.current ? "Present" : (w.range.end ?? "")}${w.location ? `  •  ${w.location}` : ""}`,
            size: 20,
            color: "606060",
          }),
        ],
      }));
      for (const b of w.bullets) children.push(bullet(b));
    }
  }

  if (t.projects.length) {
    children.push(heading("Projects"));
    for (const p of t.projects) {
      children.push(para(p.name, { bold: true, size: 22 }));
      if (p.description) children.push(para(p.description, { size: 22 }));
      for (const b of p.bullets) children.push(bullet(b));
      if (p.technologies.length) {
        children.push(new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({ text: "Tech: ", italics: true, size: 20, color: "606060" }),
            new TextRun({ text: p.technologies.join(", "), size: 20, color: "606060" }),
          ],
        }));
      }
    }
  }

  if (t.education.length) {
    children.push(heading("Education"));
    for (const e of t.education) {
      const detail = [e.degree, e.field].filter(Boolean).join(", ");
      const dates = (e.range.start || e.range.end) ? `${e.range.start ?? ""}–${e.range.end ?? ""}` : "";
      children.push(new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({ text: e.institution, bold: true, size: 22 }),
          ...(detail ? [new TextRun({ text: ` — ${detail}`, size: 22 })] : []),
          ...(dates  ? [new TextRun({ text: `  •  ${dates}`, size: 20, color: "606060" })] : []),
          ...(e.grade ? [new TextRun({ text: `  •  ${e.grade}`, size: 20, color: "606060" })] : []),
        ],
      }));
    }
  }

  if (t.certifications.length) {
    children.push(heading("Certifications"));
    for (const cert of t.certifications) {
      const text = `${cert.name}${cert.issuer ? `, ${cert.issuer}` : ""}${cert.year ? ` (${cert.year})` : ""}`;
      children.push(bullet(text));
    }
  }

  if (t.achievements.length) {
    children.push(heading("Achievements"));
    for (const a of t.achievements) children.push(bullet(a));
  }

  const doc = new Document({
    creator: "ApplyPilot India",
    title: c.fullName ? `${c.fullName} — Resume` : "Resume",
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 22 } },
      },
    },
    sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 900, right: 900 } } }, children }],
  });

  return Packer.toBuffer(doc);
}
