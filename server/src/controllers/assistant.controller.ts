import { z } from "zod";
import type { RequestHandler } from "express";
import { prisma } from "../config/database.js";
import { isAssistantConfigured, replyToAssistant } from "../services/assistant.service.js";

const chatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(2_000)
  })).min(1).max(20)
}).strict();

export const chatWithAssistant: RequestHandler = async (req, res) => {
  const input = chatSchema.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Ask a shorter question (up to 2000 characters)." });
    return;
  }
  if (!isAssistantConfigured()) {
    res.status(503).json({ error: "The assistant is not configured yet. Add an AI API key in server/.env." });
    return;
  }

  try {
    let user: { name: string; headline: string | null } | null = null;
    if (req.session.userId) {
      const record = await prisma.user.findUnique({
        where: { id: req.session.userId },
        include: { resume: { select: { profile: true } } }
      });
      if (record) {
        const profile = record.resume?.profile;
        const headline =
          profile && typeof profile === "object" && !Array.isArray(profile) && typeof (profile as Record<string, unknown>).headline === "string"
            ? (profile as Record<string, string>).headline
            : null;
        user = { name: record.name, headline };
      }
    }

    const result = await replyToAssistant({ messages: input.data.messages, user });
    res.json(result);
  } catch (error) {
    console.error("Assistant reply failed.", error);
    res.status(502).json({ error: "Ava could not answer right now. Please try again." });
  }
};
