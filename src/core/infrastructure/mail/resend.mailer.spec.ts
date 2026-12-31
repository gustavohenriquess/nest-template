import { type ConfigService } from '@nestjs/config';
import { ResendMailer } from './resend.mailer';

describe('ResendMailer', () => {
  const config = {
    getOrThrow: vi.fn((key: string) =>
      key === 'RESEND_API_KEY' ? 're_test' : 'Acme <no-reply@acme.com>',
    ),
  };
  const mailer = new ResendMailer(config as unknown as ConfigService);
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should post the e-mail to the Resend API', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    await mailer.send({ to: 'john@example.com', subject: 'Hi', text: 'Body' });
    expect(fetchMock).toHaveBeenCalledWith('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer re_test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'Acme <no-reply@acme.com>',
        to: ['john@example.com'],
        subject: 'Hi',
        text: 'Body',
      }),
      signal: expect.any(AbortSignal) as AbortSignal,
    });
  });

  it('should throw when Resend refuses the e-mail', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 422 });
    await expect(
      mailer.send({ to: 'john@example.com', subject: 'Hi', text: 'Body' }),
    ).rejects.toThrow('Resend refused the e-mail: HTTP 422');
  });
});
