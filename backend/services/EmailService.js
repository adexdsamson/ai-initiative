const axios = require('axios');
const { logger } = require('../lib/logger');
const { toBoolean } = require('./llmChatHelpers');
const sterlingEmailService = require('./sterlingEmailService');

const MAX_RETRIES = 3;
const INITIAL_DELAY_MS = 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class EmailService {
    constructor() {
        this.apiKey = process.env.BREVO_API_KEY;
        this.apiUrl = 'https://api.brevo.com/v3/smtp/email';
        this.senderName = process.env.SENDER_NAME || 'Mosaic';
        this.senderEmail = process.env.SENDER_EMAIL || null;
    }

    isBrevoFallbackEnabled() {
        return toBoolean(process.env.USE_BREVO, false);
    }

    getSender() {
        if (!this.senderEmail) {
            throw new Error('SENDER_EMAIL is required when USE_BREVO=true.');
        }
        return { name: this.senderName, email: this.senderEmail };
    }

    async _sendWithRetry(data, label = 'email') {
        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            try {
                const res = await axios.post(this.apiUrl, data, {
                    headers: {
                        'api-key': this.apiKey,
                        'Content-Type': 'application/json'
                    },
                    timeout: 15000
                });
                return { success: true, response: res, transport: 'brevo' };
            } catch (error) {
                const isRetryable = !error.response || (error.response.status >= 500 || error.response.status === 429);
                const errMsg = error.response?.data ? JSON.stringify(error.response.data) : error.message;
                logger.warn({ attempt, maxAttempts: MAX_RETRIES, label, err: errMsg }, 'Brevo email send attempt failed');

                if (attempt < MAX_RETRIES && isRetryable) {
                    const delay = INITIAL_DELAY_MS * Math.pow(2, attempt - 1);
                    logger.info({ delayMs: delay, label }, 'Retrying Brevo email send');
                    await sleep(delay);
                } else {
                    throw error;
                }
            }
        }
    }

    async sendViaBrevo({ to, subject, html, label }) {
        if (!this.isBrevoFallbackEnabled()) {
            throw new Error('Brevo fallback is disabled (USE_BREVO is not true).');
        }
        if (!this.apiKey) {
            throw new Error('BREVO_API_KEY is required when USE_BREVO=true.');
        }
        await this._sendWithRetry({
            sender: this.getSender(),
            to: [{ email: to }],
            subject,
            htmlContent: html
        }, label);
        logger.info({ event: 'email.brevo.sent', to, label }, 'Brevo email sent');
        return { success: true, transport: 'brevo' };
    }

    async sendMail({ to, subject, html, organizationName, label }) {
        const sterlingReady = sterlingEmailService.isSterlingConfigured();
        if (sterlingReady) {
            try {
                const result = await sterlingEmailService.sendEmail({
                    to,
                    subject,
                    html,
                    organizationName: organizationName || this.senderName
                });
                if (result?.disabled) {
                    logger.warn({ event: 'email.sterling.disabled', to, label }, 'Sterling email is disabled');
                } else {
                    return result;
                }
            } catch (error) {
                logger.error({
                    event: 'email.sterling.failed',
                    to,
                    label,
                    err: error.message,
                    code: error.code || null
                }, 'Sterling email send failed');
                if (!this.isBrevoFallbackEnabled()) {
                    throw error;
                }
                logger.warn({
                    event: 'email.fallback_brevo',
                    to,
                    label
                }, 'Falling back to Brevo');
            }
        } else if (!this.isBrevoFallbackEnabled()) {
            logger.warn({
                event: 'email.not_configured',
                to,
                label
            }, 'No email transport configured. Set STERLING_SOAP_URL and/or STERLING_REST_URL, or set USE_BREVO=true.');
            return { success: false, skipped: true };
        }

        return this.sendViaBrevo({ to, subject, html, label });
    }

    async sendOtp(email, otp) {
        const otpHtml = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin: 0; padding: 0; background: #f5f5f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #f5f5f7; padding: 40px 20px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; background: #ffffff; border-radius: 16px; box-shadow: 0 4px 24px rgba(0,0,0,0.08); overflow: hidden;">
<tr>
<td style="background: linear-gradient(135deg, #9B51E0 0%, #7B3FC0 100%); padding: 32px 40px; text-align: center;">
<div style="font-size: 24px; font-weight: 800; color: #ffffff; letter-spacing: 2px;">MOSAIC</div>
<div style="font-size: 14px; color: rgba(255,255,255,0.9); margin-top: 4px;">Verify your account</div>
</td>
</tr>
<tr>
<td style="padding: 40px 40px 32px;">
<p style="margin: 0 0 24px; font-size: 16px; color: #1a1a1a; line-height: 1.6;">Use the code below to verify your email address:</p>
<div style="background: #f8f4ff; border: 2px dashed #9B51E0; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
<span style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #7B3FC0; font-family: 'Courier New', monospace;">${otp}</span>
</div>
<p style="margin: 0; font-size: 14px; color: #6b7280;">This code expires in <strong>10 minutes</strong>. If you didn't request this, you can safely ignore this email.</p>
</td>
</tr>
<tr>
<td style="padding: 24px 40px; background: #fafafa; border-top: 1px solid #eee;">
<p style="margin: 0; font-size: 12px; color: #9ca3af; text-align: center;">© Mosaic · AI initiative approval platform</p>
</td>
</tr>
</table>
</td></tr>
</table>
</body>
</html>`;

        try {
            const result = await this.sendMail({
                to: email,
                subject: 'Your Verification Code',
                html: otpHtml,
                label: `OTP to ${email}`
            });
            if (result?.skipped || result?.disabled) {
                logger.warn({ email, skipped: Boolean(result?.skipped), disabled: Boolean(result?.disabled) }, 'OTP email not sent');
                return;
            }
            logger.info({ email, transport: result?.transport }, 'OTP sent');
        } catch (error) {
            logger.error({ email, err: error.response?.data || error.message }, 'Failed to send OTP');
        }
    }

    async sendInvite(email, orgName, invitedByName, hasAccount = false) {
        const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
        const loginUrl = `${baseUrl}/login`;
        const signupUrl = `${baseUrl}/register`;

        const ctaLabel = hasAccount ? 'Log in' : 'Sign in to join';
        const ctaUrl = loginUrl;
        const ctaSubtext = hasAccount
            ? `You already have an account. Sign in to join ${orgName} — you'll be added automatically.`
            : `Sign in with your work account, or create an account at ${signupUrl}, to join ${orgName}. You'll be added automatically with the role you were invited with.`;

        const inviteHtml = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin: 0; padding: 0; background: #f5f5f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #f5f5f7; padding: 40px 20px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 520px; background: #ffffff; border-radius: 16px; box-shadow: 0 4px 24px rgba(0,0,0,0.08); overflow: hidden;">
<tr>
<td style="background: linear-gradient(135deg, #9B51E0 0%, #7B3FC0 100%); padding: 32px 40px; text-align: center;">
<div style="font-size: 24px; font-weight: 800; color: #ffffff; letter-spacing: 2px;">MOSAIC</div>
<div style="font-size: 14px; color: rgba(255,255,255,0.9); margin-top: 4px;">Organization invite</div>
</td>
</tr>
<tr>
<td style="padding: 40px 40px 32px;">
<div style="background: #f8f4ff; border-radius: 12px; padding: 20px 24px; margin-bottom: 28px; border-left: 4px solid #9B51E0;">
<p style="margin: 0 0 8px; font-size: 12px; color: #7B3FC0; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Invitation</p>
<p style="margin: 0; font-size: 18px; color: #1a1a1a; font-weight: 600;"><strong>${invitedByName}</strong> invited you to join <strong>${orgName}</strong></p>
</div>
<p style="margin: 0 0 28px; font-size: 16px; color: #374151; line-height: 1.6;">${ctaSubtext}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius: 10px; background: linear-gradient(135deg, #9B51E0 0%, #7B3FC0 100%);">
<a href="${ctaUrl}" style="display: inline-block; padding: 16px 32px; color: #ffffff; text-decoration: none; font-size: 16px; font-weight: 600;">${ctaLabel}</a>
</td></tr></table>
<p style="margin: 24px 0 0; font-size: 13px; color: #9ca3af;">This invite expires in <strong>7 days</strong>.</p>
</td>
</tr>
<tr>
<td style="padding: 24px 40px; background: #fafafa; border-top: 1px solid #eee;">
<p style="margin: 0; font-size: 12px; color: #9ca3af; text-align: center;">© Mosaic · AI initiative approval platform</p>
</td>
</tr>
</table>
</td></tr>
</table>
</body>
</html>`;

        try {
            const result = await this.sendMail({
                to: email,
                subject: `You've been invited to join ${orgName} on Mosaic`,
                html: inviteHtml,
                organizationName: orgName,
                label: `Invite to ${email}`
            });
            if (result?.skipped || result?.disabled) {
                logger.warn({ email, orgName, skipped: Boolean(result?.skipped), disabled: Boolean(result?.disabled) }, 'Invite email not sent');
                return;
            }
            logger.info({ email, orgName, transport: result?.transport }, 'Invite sent');
        } catch (error) {
            logger.error({ email, orgName, err: error.response?.data || error.message }, 'Failed to send invite email');
        }
    }

    async sendPasswordReset(email, otp) {
        const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
        const resetUrl = `${baseUrl}/reset-password`;

        const resetHtml = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin: 0; padding: 0; background: #f5f5f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: #f5f5f7; padding: 40px 20px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; background: #ffffff; border-radius: 16px; box-shadow: 0 4px 24px rgba(0,0,0,0.08); overflow: hidden;">
<tr>
<td style="background: linear-gradient(135deg, #9B51E0 0%, #7B3FC0 100%); padding: 32px 40px; text-align: center;">
<div style="font-size: 24px; font-weight: 800; color: #ffffff; letter-spacing: 2px;">MOSAIC</div>
<div style="font-size: 14px; color: rgba(255,255,255,0.9); margin-top: 4px;">Reset your password</div>
</td>
</tr>
<tr>
<td style="padding: 40px 40px 32px;">
<p style="margin: 0 0 24px; font-size: 16px; color: #1a1a1a; line-height: 1.6;">We received a request to reset your password. Use the code below:</p>
<div style="background: #f8f4ff; border: 2px dashed #9B51E0; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
<span style="font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #7B3FC0; font-family: 'Courier New', monospace;">${otp}</span>
</div>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius: 10px; background: linear-gradient(135deg, #9B51E0 0%, #7B3FC0 100%);">
<a href="${resetUrl}" style="display: inline-block; padding: 16px 32px; color: #ffffff; text-decoration: none; font-size: 16px; font-weight: 600;">Or click here to reset password</a>
</td></tr></table>
<p style="margin: 24px 0 0; font-size: 14px; color: #6b7280;">This code expires in <strong>10 minutes</strong>. If you didn't request this, you can safely ignore this email.</p>
</td>
</tr>
<tr>
<td style="padding: 24px 40px; background: #fafafa; border-top: 1px solid #eee;">
<p style="margin: 0; font-size: 12px; color: #9ca3af; text-align: center;">© Mosaic · AI initiative approval platform</p>
</td>
</tr>
</table>
</td></tr>
</table>
</body>
</html>`;

        try {
            const result = await this.sendMail({
                to: email,
                subject: 'Reset your Mosaic password',
                html: resetHtml,
                label: `Password reset to ${email}`
            });
            if (result?.skipped || result?.disabled) {
                logger.warn({ email, skipped: Boolean(result?.skipped), disabled: Boolean(result?.disabled) }, 'Password reset email not sent');
                return;
            }
            logger.info({ email, transport: result?.transport }, 'Password reset email sent');
        } catch (error) {
            logger.error({ email, err: error.response?.data || error.message }, 'Failed to send password reset email');
        }
    }

    /**
     * Generic transactional email for Mosaic notifications.
     * Uses Sterling first; Brevo only when USE_BREVO=true.
     */
    async sendTransactional({ to, subject, htmlBody }) {
        if (!to || !subject || !htmlBody) {
            throw new Error('to, subject and htmlBody are required');
        }

        const safeSubject = String(subject).slice(0, 200);
        const html = `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f7;padding:40px 20px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;">
<tr><td style="background:linear-gradient(135deg,#0f766e 0%,#115e59 100%);padding:28px 36px;text-align:center;">
<div style="font-size:22px;font-weight:800;color:#fff;letter-spacing:2px;">MOSAIC</div>
</td></tr>
<tr><td style="padding:32px 36px;font-size:15px;color:#1a1a1a;line-height:1.55;">${htmlBody}</td></tr>
<tr><td style="padding:20px 36px;background:#fafafa;border-top:1px solid #eee;">
<p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;">© Mosaic · Demand request prioritisation</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;

        const result = await this.sendMail({
            to: String(to).trim(),
            subject: safeSubject,
            html,
            label: `Transactional to ${to}`
        });
        if (result?.skipped || result?.disabled) {
            logger.warn({ to, subject: safeSubject, skipped: Boolean(result?.skipped), disabled: Boolean(result?.disabled) }, 'Transactional email not sent');
            return { skipped: true };
        }
        logger.info({ to, subject: safeSubject, transport: result?.transport }, 'Transactional email sent');
        return { success: true, transport: result?.transport };
    }
}

module.exports = new EmailService();
module.exports.EmailService = EmailService;
