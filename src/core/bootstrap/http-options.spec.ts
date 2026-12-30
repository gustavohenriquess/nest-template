import { corsOptions, listenPort } from './http-options';

describe('corsOptions', () => {
  it.each([['*'], [''], [undefined]])(
    'allows any origin without credentials when ALLOWED_ORIGINS is %p',
    (allowedOrigins) => {
      expect(corsOptions(allowedOrigins)).toEqual({
        origin: '*',
        methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
        credentials: false,
      });
    },
  );

  it('allows only the listed origins, trimmed, with credentials', () => {
    expect(
      corsOptions('https://app.example.com, https://admin.example.com'),
    ).toEqual({
      origin: ['https://app.example.com', 'https://admin.example.com'],
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
      credentials: true,
    });
  });
});

describe('listenPort', () => {
  it('uses the configured port', () => {
    expect(listenPort(8080)).toBe(8080);
  });

  it('falls back to 3000', () => {
    expect(listenPort(undefined)).toBe(3000);
  });
});
