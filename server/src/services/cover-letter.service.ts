import PDFDocument from "pdfkit";
import type { ResumeLinks } from "./research.schemas.js";

type CoverLetterInput = {
  body: string;
  fullName: string;
  headline: string;
  location: string;
  links: ResumeLinks;
  email?: string;
  phone?: string;
  companyName: string;
  resumeFileName?: string | null;
};

function safeFileSegment(value: string) {
  const cleaned = value
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return cleaned || "company";
}

function linkLine(links: ResumeLinks, email?: string, phone?: string) {
  return [
    email ? `Email: ${email}` : "",
    phone ? `Phone: ${phone}` : "",
    links.github ? `GitHub: ${links.github}` : "",
    links.linkedin ? `LinkedIn: ${links.linkedin}` : "",
    links.portfolio ? `Portfolio: ${links.portfolio}` : "",
    links.website && links.website !== links.portfolio ? `Website: ${links.website}` : "",
  ].filter(Boolean).join("   |   ");
}

/**
 * Render the AI-written cover letter as a clean one-page (or multi-page) PDF
 * that is attached to the outreach email alongside the resume.
 */
export async function buildCoverLetterPdf(input: CoverLetterInput): Promise<{
  filename: string;
  content: Buffer;
  mimeType: string;
}> {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 64, bottom: 64, left: 64, right: 64 },
    info: {
      Title: `Cover Letter — ${input.fullName || "Candidate"} — ${input.companyName}`,
      Author: input.fullName || "Candidate"
    }
  });

  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const pageLeft = 64;
  const pageRight = doc.page.width - 64;

  doc.font("Helvetica-Bold").fontSize(19).fillColor("#15130F").text(input.fullName || "Candidate");
  const subtitle = [input.headline, input.location].filter(Boolean).join("  ·  ");
  if (subtitle) {
    doc.moveDown(0.15);
    doc.font("Helvetica").fontSize(10).fillColor("#575349").text(subtitle);
  }

  const links = linkLine(input.links, input.email, input.phone);
  if (links) {
    doc.moveDown(0.2);
    doc.font("Helvetica").fontSize(8.5).fillColor("#6B7280").text(links);
  }

  doc.moveDown(0.8);
  doc.strokeColor("#E4E1D8").lineWidth(1).moveTo(pageLeft, doc.y).lineTo(pageRight, doc.y).stroke();
  doc.moveDown(1);

  doc.font("Helvetica").fontSize(11).fillColor("#24211C");
  doc.text(input.body.trim(), {
    align: "left",
    lineGap: 3,
    width: pageRight - pageLeft
  });

  if (input.resumeFileName) {
    doc.moveDown(1);
    doc.font("Helvetica").fontSize(8.5).fillColor("#6B7280").text(`Resume attached: ${input.resumeFileName}`);
  }

  doc.end();
  const content = await finished;

  return {
    filename: `Cover-Letter-${safeFileSegment(input.companyName)}-${safeFileSegment(input.fullName)}.pdf`,
    content,
    mimeType: "application/pdf"
  };
}
