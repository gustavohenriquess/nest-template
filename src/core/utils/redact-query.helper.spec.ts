import { redactQueryValues, redactUrlQuery } from './redact-query.helper';

describe('redact-query.helper', () => {
  it('should hide every value and keep the keys', () => {
    expect(
      redactQueryValues('page=1&limit=10&search=admin%40admin.com&search=x'),
    ).toBe('page=REDACTED&limit=REDACTED&search=REDACTED');
  });

  it('should hide the query values of a url', () => {
    expect(redactUrlQuery('/api/v1/users?search=admin@admin.com')).toBe(
      '/api/v1/users?search=REDACTED',
    );
  });

  it('should keep a url without query as is', () => {
    expect(redactUrlQuery('/api/v1/users')).toBe('/api/v1/users');
  });
});
