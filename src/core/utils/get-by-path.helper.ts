/**
 * Gets the value at any depth of an object based on a path string (e.g. 'a.b.c').
 */
export function getByPath(
  target: Record<string, unknown>,
  path: string,
  defaultValue: unknown = undefined,
): any {
  if (!path) return target;

  const properties = path.split('.');
  let current: any = target;

  for (const property of properties) {
    if (
      current === null ||
      current === undefined ||
      typeof current !== 'object'
    ) {
      return defaultValue;
    }
    current = (current as Record<string, unknown>)[property];
  }

  return current === undefined ? defaultValue : current;
}
