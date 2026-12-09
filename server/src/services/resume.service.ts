import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI } from "@langchain/openai";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { env, getGeminiApiKey } from "../config/env.js";
import { modelIdSchema, resumeProfileSchema, type ResumeProfile } from "./research.schemas.js";

const maximumResumeCharacters = 60_000;

type ModelOptions = { temperature?: number };

const providerOptions = [
  {
    id: "openai/gpt-4.1-mini",
    label: "GPT-4.1 mini",
    provider: "OpenAI",
    configured: () => Boolean(env.OPENAI_API_KEY),
    model: (options: ModelOptions = {}) => new ChatOpenAI({
      model: "gpt-4.1-mini",
      apiKey: env.OPENAI_API_KEY,
      temperature: options.temperature ?? 0
    })
  },
  {
    id: "google/gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    provider: "Google",
    configured: () => Boolean(getGeminiApiKey()),
    model: (options: ModelOptions = {}) => new ChatGoogleGenerativeAI({
      model: "gemini-2.5-flash",
      apiKey: getGeminiApiKey(),
      temperature: options.temperature ?? 0
    })
  }
] as const;

export function getConfiguredModels() {
  return providerOptions
    .filter((provider) => provider.configured())
    .map(({ id, label, provider }) => ({ id, label, provider }));
}

export function isModelConfigured(modelId: string) {
  return getConfiguredModels().some((model) => model.id === modelId);
}

export function getConfiguredModel(modelId: string) {
  const parsedModelId = modelIdSchema.safeParse(modelId);
  if (!parsedModelId.success) {
    throw new Error("Select a supported OpenAI or Gemini model.");
  }
  const provider = providerOptions.find((option) => option.id === parsedModelId.data);
  if (!provider?.configured()) {
    throw new Error(`The API key for ${provider?.provider ?? "the selected AI model"} is not configured in server/.env.`);
  }
  return provider.model();
}

/**
 * Slightly warmer model used for outreach copy. Research stays deterministic
 * (temperature 0), while writing gets enough variation that two drafts for the
 * same person are never copy-pasted boilerplate.
 */
export function getWritingChatModel(modelId: string): BaseChatModel {
  const parsedModelId = modelIdSchema.safeParse(modelId);
  if (!parsedModelId.success) {
    throw new Error("Select a supported OpenAI or Gemini model.");
  }
  const provider = providerOptions.find((option) => option.id === parsedModelId.data);
  if (!provider?.configured()) {
    throw new Error(`The API key for ${provider?.provider ?? "the selected AI model"} is not configured in server/.env.`);
  }
  return provider.model({ temperature: 0.7 });
}

export function getModelReadiness() {
  const models = getConfiguredModels();
  return {
    models,
    aiConfigured: models.length > 0,
    searchConfigured: Boolean(env.TAVILY_API_KEY)
  };
}

export function assertAiConfigured() {
  if (getConfiguredModels().length === 0) {
    throw new Error("No AI model is configured. Add OPENAI_API_KEY or GEMINI_API_KEY to server/.env.");
  }
}

export async function extractResumeText(buffer: Buffer, mimeType: string) {
  let parsedText: string;
  if (mimeType === "application/pdf") {
    const parser = new PDFParse({ data: buffer });
    try {
      parsedText = (await parser.getText()).text;
    } catch (error) {
      throw new Error("The resume file could not be read. Check that it is a valid PDF or DOCX.", { cause: error });
    } finally {
      await parser.destroy();
    }
  } else {
    try {
      parsedText = (await mammoth.extractRawText({ buffer })).value;
    } catch (error) {
      throw new Error("The resume file could not be read. Check that it is a valid PDF or DOCX.", { cause: error });
    }
  }
  const text = parsedText.replace(/\u0000/g, "").replace(/\r\n/g, "\n").trim();
  if (text.length < 80) {
    throw new Error("We could not find enough readable text in that resume file.");
  }
  return text.slice(0, maximumResumeCharacters);
}

export async function analyzeResume(text: string, modelId: string): Promise<ResumeProfile> {
  assertAiConfigured();
  const model = getConfiguredModel(modelId).withStructuredOutput(resumeProfileSchema);
  const profile = await model.invoke([
      "Extract a professional profile from this resume.",
      "Use only information stated in the resume. Do not infer missing facts.",
      "Use empty strings and arrays when information is absent. Use null for unknown yearsExperience.",
      "Keep the summary concise and preserve skill and role names.",
      "Extract a few concrete projects and measurable achievements when they are stated; do not invent metrics.",
      "Extract the candidate's portfolio, personal website, GitHub and LinkedIn URLs into links when they appear in the resume. Use an empty string when a link is absent.",
      "Do not include email addresses or phone numbers anywhere in the profile.",
      `RESUME TEXT:\n${text.slice(0, maximumResumeCharacters)}`
    ].join("\n\n")
  );
  return resumeProfileSchema.parse(profile);
}

export function getResearchChatModel(modelId: string): BaseChatModel {
  return getConfiguredModel(modelId);
}

export function getModelErrorCategory(error: unknown) {
  const message = getErrorSignals(error).join(" ");
  if (/API_KEY_INVALID|api key not valid|invalid api key|incorrect api key|unauthorized/i.test(message)) {
    return "invalid_api_key";
  }
  if (/429|rate.?limit|quota exceeded|resource_exhausted/i.test(message)) {
    return "rate_limited";
  }
  if (/403|permission.?denied|forbidden|not authorized/i.test(message)) {
    return "permission_denied";
  }
  if (/404|model.*not found|not found.*model|unsupported model/i.test(message)) {
    return "model_unavailable";
  }
  if (/400|bad request|invalid.argument|invalid request/i.test(message)) {
    return "request_rejected";
  }
  if (/timeout|timed out|ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed|network/i.test(message)) {
    return "network_error";
  }
  return "provider_error";
}

function getErrorSignals(error: unknown, depth = 0, seen = new Set<object>()): string[] {
  if (depth > 4 || error === null || error === undefined) return [];
  if (typeof error !== "object") return [String(error)];
  if (seen.has(error)) return [];
  seen.add(error);

  const record = error as Record<string, unknown>;
  const signals: string[] = [];
  for (const key of ["name", "message", "code", "status", "statusText", "reason"]) {
    const value = record[key];
    if (typeof value === "string" || typeof value === "number") signals.push(String(value));
  }
  if (record.cause) signals.push(...getErrorSignals(record.cause, depth + 1, seen));
  if (Array.isArray(record.errorDetails)) {
    for (const detail of record.errorDetails) {
      signals.push(...getErrorSignals(detail, depth + 1, seen));
    }
  }
  return signals;
}

export function getModelErrorMessage(error: unknown, modelId: string) {
  const category = getModelErrorCategory(error);
  const keyName = modelId.startsWith("google/") ? "GEMINI_API_KEY" : "OPENAI_API_KEY";

  if (category === "invalid_api_key") {
    return `The selected AI provider rejected ${keyName}. Replace it in server/.env with a valid key, then restart the API.`;
  }
  if (category === "rate_limited") {
    return "The selected AI provider is rate-limiting requests or has reached its quota. Check the provider account and try again later.";
  }
  if (category === "permission_denied") {
    return `The AI provider denied access to the selected model. Check ${keyName}, enable the provider API for this project, and confirm the model is available to your account.`;
  }
  if (category === "model_unavailable") {
    return "The selected AI model was not found or is unavailable to this account. Check the model selection and provider access.";
  }
  if (category === "request_rejected") {
    return `The AI provider rejected this request. Check that ${keyName} is valid, the selected model is available to your account, and the request fits the provider's limits.`;
  }
  if (category === "network_error") {
    return "ApplyEmail could not reach the AI provider. Check your internet connection and provider status, then try again.";
  }
  return "The selected AI provider could not complete this request. Check the API key, account access, and model availability.";
}

export function draftResearchPrompt(profile: ResumeProfile) {
  const experience = profile.headline || profile.roles.slice(0, 3).join(", ") || "an experienced professional";
  const skills = profile.skills.slice(0, 8).join(", ");
  const industries = profile.industries.slice(0, 4).join(", ");
  const focus = industries
    ? `Prioritize ${industries} companies, while including adjacent industries only when the fit is clearly supported.`
    : "Prioritize companies whose products and engineering work clearly match my experience.";
  return [
    `Find at least 10 distinct, real early-stage or growing product companies where my experience as ${experience} could make a practical impact.`,
    skills ? `Prioritize work aligned with my skills in ${skills}.` : "",
    focus,
    "Search official company sites, Wellfound, and relevant job boards; include a company only when public evidence confirms it is real and describes what it builds.",
    "For each company, explain the specific connection between its product or engineering work and my experience, and cite the exact supporting source links.",
    "Report hiring as confirmed only when a source shows a specific current opening; report no open roles only when a source explicitly says so. Otherwise say hiring status is unknown or no public listing was found. No listing does not mean the company is not worth contacting.",
    "Do not require a published opening. Prefer smaller teams when evidence supports it, but do not exclude relevant companies for unknown team size unless I set a maximum.",
    "Do not guess company details, hiring status, team size, location, or technical stack."
  ].filter(Boolean).join(" ");
}
