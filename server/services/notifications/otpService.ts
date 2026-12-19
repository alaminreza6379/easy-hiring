import crypto from 'node:crypto';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import { otpVerifications } from '../../../src/db/schema.ts';
import { generateSixDigitOtp, hashOtpCode, verifyOtpCode } from '../security/cryptoAuth.ts';

export type OtpChannel = 'email' | 'sms';
export type OtpPurpose = 'company_register' | 'applicant_email' | 'applicant_phone' | 'password_reset';

const OTP_TTL_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 30;

export function isDemoOtpModeEnabled(): boolean {
  if (process.env['NODE_ENV'] === 'production') return false;
  return process.env['DEMO_OTP_MODE'] !== 'false';
}

export async function sendEmailViaResend(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<{ delivered: boolean; error?: string }> {
  const apiKey = process.env['RESEND_API_KEY'];
  const from = process.env['RESEND_FROM_EMAIL'] || 'EasyHiring <no-reply@easyhiring.local>';
  if (!apiKey) {
    return { delivered: false, error: 'RESEND_API_KEY is not configured.' };
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      return { delivered: false, error: `Email delivery failed (${res.status}): ${body.slice(0, 120)}` };
    }
    return { delivered: true };
  } catch (err) {
    return { delivered: false, error: err instanceof Error ? err.message : 'Email provider error.' };
  }
}

export async function sendSmsViaTwilio(params: {
  to: string;
  body: string;
}): Promise<{ delivered: boolean; error?: string }> {
  const sid = process.env['TWILIO_ACCOUNT_SID'];
  const token = process.env['TWILIO_AUTH_TOKEN'];
  const from = process.env['TWILIO_FROM_NUMBER'];
  if (!sid || !token || !from) {
    return {
      delivered: false,
      error: 'SMS provider (Twilio) credentials are not configured.',
    };
  }
  try {
    const form = new URLSearchParams({ To: params.to, From: from, Body: params.body });
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    if (!res.ok) {
      const text = await res.text();
      return { delivered: false, error: `SMS delivery failed (${res.status}): ${text.slice(0, 120)}` };
    }
    return { delivered: true };
  } catch (err) {
    return { delivered: false, error: err instanceof Error ? err.message : 'SMS provider error.' };
  }
}

export async function issueOtp(params: {
  target: string;
  channel: OtpChannel;
  purpose: OtpPurpose;
}): Promise<{
  ok: boolean;
  deliveryMode: 'email' | 'sms' | 'demo_mode';
  expiresInSeconds: number;
  demoOtpCode?: string;
  error?: string;
}> {
  const normalizedTarget = params.target.trim().toLowerCase();

  // Check resend cooldown
  const recent = await db
    .select()
    .from(otpVerifications)
    .where(and(eq(otpVerifications.target, normalizedTarget), eq(otpVerifications.purpose, params.purpose)))
    .orderBy(desc(otpVerifications.createdAt))
    .limit(1);

  if (recent.length > 0) {
    const elapsedSec = (Date.now() - recent[0].createdAt.getTime()) / 1000;
    if (elapsedSec < RESEND_COOLDOWN_SECONDS) {
      const wait = Math.ceil(RESEND_COOLDOWN_SECONDS - elapsedSec);
      return {
        ok: false,
        deliveryMode: params.channel,
        expiresInSeconds: 0,
        error: `Please wait ${wait} seconds before requesting another verification code.`,
      };
    }
  }

  const code = generateSixDigitOtp();
  const salt = crypto.randomBytes(16).toString('hex');
  const codeHash = hashOtpCode(code, salt);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  let deliveryStatus: 'sent' | 'demo_mode' | 'failed' = 'failed';
  let deliveryError: string | undefined;

  if (params.channel === 'email') {
    const mail = await sendEmailViaResend({
      to: normalizedTarget,
      subject: 'Your EasyHiring verification code',
      text: `Your EasyHiring verification code is ${code}. It expires in ${OTP_TTL_MINUTES} minutes. Do not share this code with anyone.`,
    });
    if (mail.delivered) {
      deliveryStatus = 'sent';
    } else {
      deliveryError = mail.error;
    }
  } else {
    const sms = await sendSmsViaTwilio({
      to: normalizedTarget,
      body: `EasyHiring verification code: ${code}. Expires in ${OTP_TTL_MINUTES} min.`,
    });
    if (sms.delivered) {
      deliveryStatus = 'sent';
    } else {
      deliveryError = sms.error;
    }
  }

  if (deliveryStatus === 'failed') {
    if (!isDemoOtpModeEnabled()) {
      return {
        ok: false,
        deliveryMode: params.channel,
        expiresInSeconds: 0,
        error:
          deliveryError ||
          `Real ${params.channel.toUpperCase()} OTP delivery is not configured on this server.`,
      };
    }
    deliveryStatus = 'demo_mode';
  }

  await db.insert(otpVerifications).values({
    target: normalizedTarget,
    channel: params.channel,
    purpose: params.purpose,
    codeHash,
    salt,
    attempts: 0,
    maxAttempts: 5,
    expiresAt,
    deliveryStatus,
  });

  if (deliveryStatus === 'demo_mode') {
    return {
      ok: true,
      deliveryMode: 'demo_mode',
      expiresInSeconds: OTP_TTL_MINUTES * 60,
      demoOtpCode: code,
    };
  }

  return {
    ok: true,
    deliveryMode: params.channel,
    expiresInSeconds: OTP_TTL_MINUTES * 60,
  };
}

export async function consumeOtp(params: {
  target: string;
  purpose: OtpPurpose;
  code: string;
}): Promise<{ ok: boolean; error?: string }> {
  const normalizedTarget = params.target.trim().toLowerCase();
  const cleanCode = params.code.trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, error: 'Please enter a valid 6-digit verification code.' };
  }

  const [record] = await db
    .select()
    .from(otpVerifications)
    .where(
      and(
        eq(otpVerifications.target, normalizedTarget),
        eq(otpVerifications.purpose, params.purpose),
        isNull(otpVerifications.consumedAt),
        gt(otpVerifications.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(otpVerifications.createdAt))
    .limit(1);

  if (!record) {
    return { ok: false, error: 'Verification code is missing or expired. Please request a new code.' };
  }

  if (record.attempts >= record.maxAttempts) {
    return { ok: false, error: 'Maximum verification attempts exceeded. Please request a new code.' };
  }

  const match = verifyOtpCode(cleanCode, record.salt, record.codeHash);
  if (!match) {
    await db
      .update(otpVerifications)
      .set({ attempts: record.attempts + 1 })
      .where(eq(otpVerifications.id, record.id));
    const left = Math.max(0, record.maxAttempts - (record.attempts + 1));
    return {
      ok: false,
      error: left > 0 ? `Incorrect code. ${left} attempt(s) remaining.` : 'Incorrect code. Maximum attempts reached.',
    };
  }

  await db
    .update(otpVerifications)
    .set({ consumedAt: new Date() })
    .where(eq(otpVerifications.id, record.id));

  return { ok: true };
}
