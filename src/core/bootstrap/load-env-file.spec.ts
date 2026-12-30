import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvFileIfPresent } from './load-env-file';

describe('loadEnvFileIfPresent', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'load-env-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('loads an existing file', () => {
    const path = join(dir, '.env');
    writeFileSync(path, 'SOME_VAR=from-file\n');
    const loadEnvFile = jest.fn();

    loadEnvFileIfPresent(path, loadEnvFile);

    expect(loadEnvFile).toHaveBeenCalledWith(path);
  });

  it('does nothing when the file does not exist', () => {
    const loadEnvFile = jest.fn();

    loadEnvFileIfPresent(join(dir, '.env'), loadEnvFile);

    expect(loadEnvFile).not.toHaveBeenCalled();
  });

  // Jest gives each test file its own copy of process.env, so the default
  // loader is checked by spying on Node's process.loadEnvFile
  it('uses process.loadEnvFile by default', () => {
    const path = join(dir, '.env');
    writeFileSync(path, 'SOME_VAR=from-file\n');
    const spy = jest
      .spyOn(process, 'loadEnvFile')
      .mockImplementation(() => undefined);

    loadEnvFileIfPresent(path);

    expect(spy).toHaveBeenCalledWith(path);
    spy.mockRestore();
  });
});
