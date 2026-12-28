import { isOtelEnabled } from './otel.config';

describe('isOtelEnabled', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it.each([
    ['true', 'development', true],
    ['TRUE', 'test', true],
    ['false', 'production', false],
    ['no', 'production', false],
  ])('uses OTEL_ENABLED=%s over NODE_ENV=%s', (flag, nodeEnv, expected) => {
    process.env.OTEL_ENABLED = flag;
    process.env.NODE_ENV = nodeEnv;
    expect(isOtelEnabled()).toBe(expected);
  });

  it.each([
    ['production', true],
    ['development', false],
    ['test', false],
  ])('defaults to on only in production (NODE_ENV=%s)', (nodeEnv, expected) => {
    delete process.env.OTEL_ENABLED;
    process.env.NODE_ENV = nodeEnv;
    expect(isOtelEnabled()).toBe(expected);
  });

  it('treats an empty OTEL_ENABLED as unset', () => {
    process.env.OTEL_ENABLED = '';
    process.env.NODE_ENV = 'production';
    expect(isOtelEnabled()).toBe(true);
  });
});
