import type { Request, Response } from 'express';
import * as authService from './auth.service';
import * as mfaService from './mfa.service';
import { NotFound, Unauthorized } from '../../lib/httpError';

export const register = async (req: Request, res: Response) => {
  const result = await authService.registerUser(req.body);
  res.status(201).json(result);
};

export const login = async (req: Request, res: Response) => {
  const result = await authService.loginUser(req.body);
  res.json(result);
};

export const me = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  const user = await authService.getCurrentUser(req.user.userId);
  if (!user) throw NotFound('User not found');
  res.json({ user });
};

export const changeExpiredPassword = async (req: Request, res: Response) => {
  await authService.changeExpiredPassword(req.body);
  res.json({ ok: true });
};

export const changePassword = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  await authService.changePassword(req.user.userId, req.body);
  res.status(204).send();
};

// ── Session ──

export const logout = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  res.json(await authService.logoutUser(req.user));
};

export const sessionPolicy = async (_req: Request, res: Response) => {
  res.json(authService.sessionPolicy());
};

export const refresh = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  res.json(await authService.refreshSession(req.user));
};

// ── MFA ──

export const mfaVerify = async (req: Request, res: Response) => {
  res.json(await authService.completeMfaLogin(req.body));
};

export const mfaStatus = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  res.json(await mfaService.getMfaStatus(req.user.userId));
};

export const mfaEnroll = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  // The secret is in this answer once: it must not be kept by a cache on the way.
  res.setHeader('Cache-Control', 'no-store');
  res.json(await mfaService.startEnrollment(req.user.userId, req.body.password));
};

export const mfaConfirm = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  res.setHeader('Cache-Control', 'no-store');
  res.json(await mfaService.confirmEnrollment(req.user.userId, req.body.code));
};

export const mfaDisable = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  await mfaService.disableMfa(req.user.userId, req.body.password, req.body.code);
  res.status(204).send();
};

export const mfaRecoveryCodes = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  res.setHeader('Cache-Control', 'no-store');
  res.json(await mfaService.regenerateRecoveryCodes(req.user.userId, req.body.password, req.body.code));
};

export const mfaAdminReset = async (req: Request, res: Response) => {
  if (!req.user) throw Unauthorized();
  await mfaService.adminResetMfa(String(req.params.userId), req.user.userId);
  res.status(204).send();
};
