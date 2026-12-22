import { z } from 'zod';

/** New passwords: at least 10 characters with an upper-case letter, a lower-case letter, a digit and a symbol. */
export const NewPassword = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128)
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v) && /[^A-Za-z0-9]/.test(v), {
    message: 'Password needs an upper-case letter, a lower-case letter, a digit and a symbol',
  });
