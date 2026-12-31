import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Mailer, MailMessage } from '@/core/mail/mailer.port';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const RESEND_TIMEOUT_MS = 10000;

/** MAIL_DRIVER=resend: sends through the Resend HTTP API. */
@Injectable()
export class ResendMailer implements Mailer {
  constructor(private readonly configService: ConfigService) {}

  async send(message: MailMessage): Promise<void> {
    const response = await fetch(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.configService.getOrThrow<string>('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.configService.getOrThrow<string>('MAIL_FROM'),
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Resend refused the e-mail: HTTP ${response.status}`);
    }
  }
}
