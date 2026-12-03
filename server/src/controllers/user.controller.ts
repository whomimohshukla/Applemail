import { z } from "zod";
import type { RequestHandler } from "express";
import { userModel } from "../models/user.model.js";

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
    res.json({ user: { id: user.id, email: user.email, name: user.name } });
  } catch (error) {
    next(error);
  }
};

export const deleteAccount: RequestHandler = async (req, res, next) => {
  try {
    await userModel.delete(req.session.userId!);
    req.session.destroy((error) => {
      if (error) {
        next(error);
        return;
      }
      res.clearCookie("applemail.sid");
      res.status(204).end();
    });
  } catch (error) {
    next(error);
  }
};
