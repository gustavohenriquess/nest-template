// Read straight from process.env: tracing and the logger are set up before
// ConfigModule runs. Unset means on only in production.
export const isOtelEnabled = (): boolean => {
  const flag = process.env.OTEL_ENABLED;
  if (flag !== undefined && flag !== '') {
    return flag.toLowerCase() === 'true';
  }
  return process.env.NODE_ENV === 'production';
};
