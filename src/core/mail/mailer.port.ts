export const MAILER = Symbol('MAILER');

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** Sends an e-mail; the adapter is picked by MAIL_DRIVER. */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
