import { redactQueryValues, redactUrlQuery } from './redact-query.helper';

describe('redact-query.helper', () => {
  it('should hide every value outside the allowlist and keep the keys', () => {
    expect(
      redactQueryValues('search=admin%40admin.com&search=x&email=a%40b.com'),
    ).toBe('search=REDACTED&email=REDACTED');
  });

  it('should keep the pagination and sorting values', () => {
    expect(
      redactQueryValues(
        'page=2&limit=10&sort=name&order=asc&sortBy=email&sortOrder=desc&search=a%40b.com',
      ),
    ).toBe(
      'page=2&limit=10&sort=name&order=asc&sortBy=email&sortOrder=desc&search=REDACTED',
    );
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
