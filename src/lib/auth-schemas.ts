import { z } from "zod";
import "./zod-config";

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")).pipe(z.string().max(254));
export const passwordSchema = z.string().min(8, "Use at least 8 characters").max(200, "Use at most 200 characters");

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Tell us your name").max(100),
  email: emailSchema,
  password: passwordSchema,
  timezone: z.string().max(80).optional(),
  inviteCode: z.string().max(200).optional(),
});

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password").max(200) });

export const recoverSchema = z.object({
  email: emailSchema,
  recoveryKey: z.string().trim().min(8, "Enter your recovery key").max(40),
  password: passwordSchema,
});

export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, "Enter your current password").max(200), newPassword: passwordSchema });
export const confirmPasswordSchema = z.object({ password: z.string().min(1, "Enter your password").max(200) });
export const changeEmailSchema = z.object({ password: z.string().min(1).max(200), email: emailSchema });
