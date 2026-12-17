import * as DocumentPicker from "expo-document-picker";
import type { ResumeAsset } from "@/api/client";

/** Opens the native file picker and returns a PDF/DOCX asset, or null if cancelled. */
export async function pickResume(): Promise<ResumeAsset | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ],
    copyToCacheDirectory: true,
    multiple: false
  });
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0]!;
  return {
    uri: asset.uri,
    name: asset.name ?? "resume.pdf",
    mimeType: asset.mimeType,
    size: asset.size
  };
}
