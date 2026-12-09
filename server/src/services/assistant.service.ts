import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { getConfiguredModels, getResearchChatModel } from "./resume.service.js";

export type AssistantMessage = { role: "user" | "assistant"; content: string };

export type AssistantUser = { name: string; headline?: string | null } | null;

const MAX_HISTORY = 10;
const MAX_MESSAGE_CHARS = 2_000;

const PRODUCT_CONTEXT = `
ApplyEmail is an outreach copilot for job seekers and networkers.
The flow is five steps:
1. Resume: upload a PDF or DOCX (up to 8 MB) on the Research page. ApplyEmail extracts headline, skills, roles, industries and achievements.
2. Research: describe the companies you want and optional filters (industry, location, max team size, remote). It searches the live web, cites sources, ranks companies by fit from 0-100, and saves matches.
3. People: open a company to discover decision-makers, founders and senior people, then find verified work emails with ContactOut.
4. Email: the AI writes a personalized email and a cover letter from your resume. You can edit everything. Sending uses your connected Gmail and attaches your resume and cover letter.
5. Follow-up: one polite follow-up is scheduled automatically. It is skipped if the person replied, and you can cancel it.
Pages: Research (/workspace), Companies (/companies), Campaigns (/campaigns), Contacts (/contacts), Billing (/billing), Settings (/settings).
Pricing: research is free. Full Access is $19/month and unlocks verified emails, contact details, sending and follow-ups. Billing may offer a free/demo activation when card payments are not configured.
Settings is where you connect Gmail, save a ContactOut API key, edit your profile, or delete your account.
Your resume is stored privately against your account and only used for your own matches and emails.
`.trim();

function assistantModelId(): string | null {
  const models = getConfiguredModels();
  return models.find((model) => model.id === "google/gemini-2.5-flash")?.id ?? models[0]?.id ?? null;
}

export function isAssistantConfigured() {
  return assistantModelId() !== null;
}

function modelText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => {
    if (typeof part === "string") return [part];
    if (typeof part === "object" && part !== null && "text" in part && typeof part.text === "string") {
      return [part.text];
    }
    return [];
  }).join("");
}

export async function replyToAssistant(input: {
  messages: AssistantMessage[];
  user?: AssistantUser;
}): Promise<{ reply: string; model: string }> {
  const modelId = assistantModelId();
  if (!modelId) {
    throw new Error("The assistant is not configured yet.");
  }

  const history = input.messages
    .slice(-MAX_HISTORY)
    .map((message) => ({
      role: message.role,
      content: message.content.slice(0, MAX_MESSAGE_CHARS)
    }));

  const system = [
    "You are Ava, the ApplyEmail product assistant.",
    "Answer in 2-4 short sentences. Be friendly, concrete and honest; no emojis, no markdown headings.",
    "Use only the product facts below. Never invent features, prices or integrations. If something is unknown, say you are not sure and point to Settings or support.",
    "If the question is unrelated to ApplyEmail or careers, answer briefly and steer back to how ApplyEmail can help.",
    "When the user seems stuck, suggest the exact page or next action.",
    input.user
      ? `The signed-in user is ${input.user.name}${input.user.headline ? ` (${input.user.headline})` : ""}.`
      : "The visitor is not signed in; do not assume any account data.",
    "",
    "ApplyEmail product facts:",
    PRODUCT_CONTEXT
  ].join("\n");

  const model: BaseChatModel = getResearchChatModel(modelId);
  const response = await model.invoke([
    { role: "system", content: system },
    ...history
  ]);
  const reply = modelText(response.content).trim();
  if (!reply) throw new Error("The assistant returned an empty reply.");
  return { reply, model: modelId };
}
