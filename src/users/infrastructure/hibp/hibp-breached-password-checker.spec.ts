import { createHash } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { HibpBreachedPasswordChecker } from './hibp-breached-password-checker';

const PASSWORD = 'correct horse battery';
const SHA1 = createHash('sha1').update(PASSWORD).digest('hex').toUpperCase();
const PREFIX = SHA1.slice(0, 5);
const SUFFIX = SHA1.slice(5);

describe('HibpBreachedPasswordChecker', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let checker: HibpBreachedPasswordChecker;

  const answer = (body: string, status = 200) =>
    fetchMock.mockResolvedValue(new Response(body, { status }));

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    checker = new HibpBreachedPasswordChecker({
      getOrThrow: () => 1500,
    } as unknown as ConfigService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should send only the 5-char SHA-1 prefix, with padding and the timeout (PWD-03.1)', async () => {
    answer('');
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    await checker.isBreached(PASSWORD);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${PREFIX}`);
    expect(url).not.toContain(SUFFIX);
    expect(JSON.stringify(init)).not.toContain(PASSWORD);
    expect(init.headers).toMatchObject({ 'Add-Padding': 'true' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(1500);
  });

  it('should be breached when the suffix is listed with a count', async () => {
    answer(`0000000000000000000000000000000000A:3\r\n${SUFFIX}:42\r\n`);
    await expect(checker.isBreached(PASSWORD)).resolves.toBe(true);
  });

  it('should not be breached when the suffix is only padding (count 0)', async () => {
    answer(`${SUFFIX}:0\r\n`);
    await expect(checker.isBreached(PASSWORD)).resolves.toBe(false);
  });

  it('should not be breached when the suffix is absent', async () => {
    answer('0000000000000000000000000000000000A:3\r\n');
    await expect(checker.isBreached(PASSWORD)).resolves.toBe(false);
  });

  it('should reject on a non-2xx answer', async () => {
    answer('', 503);
    await expect(checker.isBreached(PASSWORD)).rejects.toThrow(
      'Pwned Passwords answered 503',
    );
  });

  it('should reject when the request fails or times out', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    await expect(checker.isBreached(PASSWORD)).rejects.toThrow('timed out');
  });
});
