/**
 * Outgoing e-mail. Off until SMTP_HOST and MAIL_FROM are set; everything that
 * sends checks `mailEnabled()` or simply calls `sendMail`, which then does
 * nothing. A message that cannot be sent is logged and never fails its caller:
 * the same news is always in the in-app notifications.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from './logger';

let transport: Transporter | null = null;

export const mailEnabled = (): boolean => !!env.SMTP_HOST && !!env.MAIL_FROM;

const getTransport = (): Transporter => {
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE === 'true',
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
    connectionTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transport;
};

/** Header values must not carry line breaks (a ticket title is user input). */
const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').slice(0, 200);

export const sendMail = async (m: { to: string; subject: string; text: string }): Promise<boolean> => {
  if (!mailEnabled()) return false;
  try {
    await getTransport().sendMail({ from: env.MAIL_FROM, to: m.to, subject: oneLine(m.subject), text: m.text });
    return true;
  } catch (err) {
    logger.warn({ err }, 'e-mail could not be sent');
    return false;
  }
};

/** Link to a ticket for a message. Without APP_URL the message says where to look. */
export const ticketLink = (ticketId: string): string =>
  env.APP_URL ? `${env.APP_URL.replace(/\/+$/, '')}/tickets/${ticketId}` : 'Open Quantum Kaizen to see it.';
