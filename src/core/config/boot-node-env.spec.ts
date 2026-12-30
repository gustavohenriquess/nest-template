describe('BOOT_NODE_ENV', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([['production'], [undefined]])(
    'should keep NODE_ENV %p as it was when the module loaded',
    async (nodeEnv) => {
      vi.stubEnv('NODE_ENV', nodeEnv);
      vi.resetModules();
      const { BOOT_NODE_ENV } = await import('./boot-node-env.js');

      // ConfigModule writes its default afterwards; the captured value stays
      process.env.NODE_ENV = 'development';
      expect(BOOT_NODE_ENV).toBe(nodeEnv);
    },
  );
});
