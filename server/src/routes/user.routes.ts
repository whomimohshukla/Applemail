import { Router } from "express";
import { deleteAccount, updateProfile } from "../controllers/user.controller.js";
import { requireAuth } from "../middleware/require-auth.js";

export const userRouter = Router();

userRouter.patch("/me", requireAuth, updateProfile);
userRouter.delete("/me", requireAuth, deleteAccount);
