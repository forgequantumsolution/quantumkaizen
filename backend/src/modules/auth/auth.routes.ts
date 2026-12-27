import { Router } from 'express';
import * as ctrl from './auth.controller';
import * as ssoCtrl from './sso.controller';
import {
  ChangePasswordSchema, ChangeExpiredPasswordSchema, LoginSchema, RegisterSchema,
  MfaConfirmSchema, MfaEnrollSchema, MfaReauthSchema, MfaUserParamSchema, MfaVerifySchema, SsoExchangeSchema,
} from './auth.schema';
import { authLimiter } from '../../middleware/rate-limit';
import { requirePermission } from '../../middleware/permissions';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();

// Slows password guessing from one address; the per-account lock handles the rest.
// Limits come from config/env.ts (AUTH_RATE_LIMIT_*).
const loginLimiter = authLimiter;

router.post('/register', loginLimiter, validate(RegisterSchema), asyncHandler(ctrl.register));
router.post('/login', loginLimiter, validate(LoginSchema), asyncHandler(ctrl.login));
router.post('/change-expired-password', loginLimiter, validate(ChangeExpiredPasswordSchema), asyncHandler(ctrl.changeExpiredPassword));
router.get('/me', requireAuth, asyncHandler(ctrl.me));
router.post('/change-password', requireAuth, validate(ChangePasswordSchema), asyncHandler(ctrl.changePassword));


// Session: what the web application needs for the idle timeout, and the token swap that keeps an active user signed in.
router.get('/session-policy', asyncHandler(ctrl.sessionPolicy));
router.post('/refresh', requireAuth, asyncHandler(ctrl.refresh));
// Server-side sign-out: ends this session for every copy of its token.
router.post('/logout', requireAuth, asyncHandler(ctrl.logout));

// MFA (authenticator app). /mfa/verify is the second step of sign-in and has no session yet.
router.post('/mfa/verify', loginLimiter, validate(MfaVerifySchema), asyncHandler(ctrl.mfaVerify));
router.get('/mfa/status', requireAuth, asyncHandler(ctrl.mfaStatus));
router.post('/mfa/enroll', loginLimiter, requireAuth, validate(MfaEnrollSchema), asyncHandler(ctrl.mfaEnroll));
router.post('/mfa/confirm', loginLimiter, requireAuth, validate(MfaConfirmSchema), asyncHandler(ctrl.mfaConfirm));
router.post('/mfa/disable', loginLimiter, requireAuth, validate(MfaReauthSchema), asyncHandler(ctrl.mfaDisable));
router.post('/mfa/recovery-codes', loginLimiter, requireAuth, validate(MfaReauthSchema), asyncHandler(ctrl.mfaRecoveryCodes));
// An administrator removes MFA from an account whose owner lost the phone and the recovery codes.
router.delete('/mfa/users/:userId', requireAuth, requirePermission('user.update'), validate(MfaUserParamSchema, 'params'), asyncHandler(ctrl.mfaAdminReset));

// Single sign-on (OpenID Connect). All public — there is no session yet — and all behind the sign-in limiter.
// /sso/config is read by the login page on every visit, so it only carries the general API limit.
router.get('/sso/config', asyncHandler(ssoCtrl.ssoConfig));
router.get('/sso/start', loginLimiter, asyncHandler(ssoCtrl.ssoStart));
router.get('/sso/callback', loginLimiter, asyncHandler(ssoCtrl.ssoCallback));
router.post('/sso/exchange', loginLimiter, validate(SsoExchangeSchema), asyncHandler(ssoCtrl.ssoExchange));

export default router;
