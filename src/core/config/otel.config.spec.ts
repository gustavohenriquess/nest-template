import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isOtelEnabled, otelResourceAttributes } from './otel.config';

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

// Debt 154: version and environment on spans and logs alike
describe('otelResourceAttributes', () => {
  const originalEnv = { ...process.env };
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as {
    version: string;
  };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('takes the version from package.json and the environment from NODE_ENV', () => {
    delete process.env.OTEL_RESOURCE_ATTRIBUTES;
    // As in the production image: node dist/main, no npm
    delete process.env.npm_package_version;
    process.env.NODE_ENV = 'production';

    expect(otelResourceAttributes()).toEqual({
      'service.version': version,
      'deployment.environment.name': 'production',
    });
  });

  it('defaults the environment to development, like env.schema', () => {
    delete process.env.NODE_ENV;

    expect(otelResourceAttributes()).toMatchObject({
      'deployment.environment.name': 'development',
    });
  });

  it('leaves out the keys set in OTEL_RESOURCE_ATTRIBUTES', () => {
    process.env.NODE_ENV = 'production';
    process.env.OTEL_RESOURCE_ATTRIBUTES = 'team=core, service.version=9.9.9';

    expect(otelResourceAttributes()).toEqual({
      'deployment.environment.name': 'production',
    });
  });

  describe('service.version', () => {
    let dir: string;

    beforeEach(() => {
      delete process.env.OTEL_RESOURCE_ATTRIBUTES;
      delete process.env.npm_package_version;
      dir = mkdtempSync(join(tmpdir(), 'otel-version-'));
      vi.spyOn(process, 'cwd').mockReturnValue(dir);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    });

    it('prefers npm_package_version under npm run', () => {
      process.env.npm_package_version = '2.3.4';

      expect(otelResourceAttributes()['service.version']).toBe('2.3.4');
    });

    it('reads package.json in the working directory when used, not at import', () => {
      writeFileSync(join(dir, 'package.json'), '{"version":"5.6.7"}');

      expect(otelResourceAttributes()['service.version']).toBe('5.6.7');
    });

    it.each([
      ['there is no package.json', undefined],
      ['package.json has no version', '{}'],
    ])('falls back to unknown when %s', (_, content) => {
      if (content) writeFileSync(join(dir, 'package.json'), content);

      expect(otelResourceAttributes()['service.version']).toBe('unknown');
    });
  });
});
