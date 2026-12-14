import { z } from "zod";
import type { RequestHandler } from "express";
import { userModel } from "../models/user.model.js";
import { sessionPool } from "../config/database.js";
import { cacheDel } from "../services/cache.service.js";

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(80)
}).strict();

export const updateProfile: RequestHandler = async (req, res, next) => {
  try {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Name must be between 1 and 80 characters" });
      return;
    }
    const user = await userModel.updateName(req.session.userId!, parsed.data.name);
    await cacheDel(`me:${req.session.userId!}`);
    res.json({ user: { id: user.id, email: user.email, name: user.name } });
  } catch (error) {
    next(error);
  }
};

export const deleteAccount: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId!;
    await userModel.delete(userId);
    await cacheDel(`me:${userId}`, `premium:${userId}`, `admin:${userId}`, `billing:${userId}`);
    // Sign out every device, not just the browser that requested deletion.
    await sessionPool.query("DELETE FROM user_sessions WHERE sess->>'userId' = $1", [userId]);
    req.session.destroy((error) => {
      if (error) {
        next(error);
        return;
      }
      res.clearCookie("applyemail.sid");
      res.status(204).end();
    });
  } catch (error) {
    next(error);
  }
};
