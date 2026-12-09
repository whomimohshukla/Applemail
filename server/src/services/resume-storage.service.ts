import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const resumeDirectory = fileURLToPath(new URL("../../uploads/resumes", import.meta.url));

export function resumeMimeType(fileName: string) {
  return /\.pdf$/i.test(fileName)
    ? "application/pdf"
    : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
}

export async function saveResumeFile(userId: string, fileName: string, content: Buffer) {
  await fs.mkdir(resumeDirectory, { recursive: true });
  const extension = path.extname(fileName).toLowerCase() || ".pdf";
  const filePath = path.join(resumeDirectory, `${userId}${extension}`);
  await fs.writeFile(filePath, content);
  return filePath;
}

export async function deleteResumeFile(filePath: string) {
  await fs.rm(filePath, { force: true });
}

/**
 * Return the user's original resume as an attachment. Older uploads only
 * stored extracted text, so fall back to a plain-text resume for those.
 */
export async function readResumeAttachment(resume: {
  fileName: string;
  filePath: string | null;
  chunks: unknown;
}) {
  if (resume.filePath) {
    try {
      return {
        filename: resume.fileName,
        content: await fs.readFile(resume.filePath),
        mimeType: resumeMimeType(resume.fileName)
      };
    } catch (error) {
      console.error("Could not read the saved resume file; falling back to extracted text.", error);
    }
  }

  const text = Array.isArray(resume.chunks) && typeof resume.chunks[0] === "string"
    ? resume.chunks[0]
    : null;
  if (!text) return null;

  const baseName = resume.fileName.replace(/\.[^.]+$/, "") || "resume";
  return {
    filename: `${baseName}.txt`,
    content: Buffer.from(text, "utf8"),
    mimeType: "text/plain; charset=utf-8"
  };
}
