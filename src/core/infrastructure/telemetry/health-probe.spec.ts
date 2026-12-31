import { isHealthProbe } from './health-probe';

describe('isHealthProbe', () => {
  it.each(['/api/v1/health', '/api/v1/health/', '/api/v2/health?probe=1'])(
    'matches the probe %s',
    (url) => {
      expect(isHealthProbe(url)).toBe(true);
    },
  );

  it.each([
    '/api/v1/health/integrations',
    '/api/v1/healthz',
    '/api/v1/users?q=/api/v1/health',
    '/health',
    undefined,
  ])('leaves %s alone', (url) => {
    expect(isHealthProbe(url)).toBe(false);
  });
});
