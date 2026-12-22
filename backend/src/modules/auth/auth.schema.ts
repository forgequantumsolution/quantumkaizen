import { z } from 'zod';
import { NewPassword } from '../../lib/password-policy';

export const RegisterSchema = z.object({
  email: z.string().email(),
  password: NewPassword,
  name: z.string().min(1).max(120),
  // No role or department here: a self-registered account starts with no access
  // and is given a role by an administrator.
});

export const ChangePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: NewPassword,
});

export const ChangeExpiredPasswordSchema = z.object({
  email: z.string().email(),
  current_password: z.string().min(1),
  new_password: NewPassword,
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type ChangePasswordInput = z.infer<typeof ChangePasswordSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
