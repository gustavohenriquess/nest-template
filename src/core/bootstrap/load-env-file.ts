import { existsSync } from 'node:fs';

/**
 * Loads the file into process.env when it exists. Variables already set in
 * the shell take precedence (process.loadEnvFile keeps them).
 */
export function loadEnvFileIfPresent(
  path: string,
  loadEnvFile: (path: string) => void = (file) => process.loadEnvFile(file),
): void {
  if (existsSync(path)) {
    loadEnvFile(path);
  }
}
