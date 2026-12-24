import { Router } from 'express';
import * as ctrl from './auth.controller';
import { ChangePasswordSchema, ChangeExpiredPasswordSchema, LoginSchema, RegisterSchema } from './auth.schema';
import { rateLimit } from '../../middleware/rate-limit';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();

// Slows password guessing from one address; the per-account lock handles the rest.
const loginLimiter = rateLimit({ windowMs: 5 * 60_000, max: 30, message: 'Too many sign-in attempts from this address. Try again in a few minutes.' });

router.post('/register', loginLimiter, validate(RegisterSchema), asyncHandler(ctrl.register));
router.post('/login', loginLimiter, validate(LoginSchema), asyncHandler(ctrl.login));
router.post('/change-expired-password', loginLimiter, validate(ChangeExpiredPasswordSchema), asyncHandler(ctrl.changeExpiredPassword));
router.get('/me', requireAuth, asyncHandler(ctrl.me));
router.post('/change-password', requireAuth, validate(ChangePasswordSchema), asyncHandler(ctrl.changePassword));

export default router;
