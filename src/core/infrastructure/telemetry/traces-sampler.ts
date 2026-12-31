// The values the NodeSDK understands (sdk-node create-from-env). Any other
// value falls back to parentbased_always_on, with only a diag message that
// nothing prints
export const SUPPORTED_TRACES_SAMPLERS = [
  'always_on',
  'always_off',
  'parentbased_always_on',
  'parentbased_always_off',
  'traceidratio',
  'parentbased_traceidratio',
] as const;

/**
 * The OTEL_TRACES_SAMPLER value when the SDK will ignore it, e.g. a typo;
 * undefined when it is unset or valid. Trimmed like the SDK reads it
 */
export const findUnknownTracesSampler = (
  value: string | undefined,
): string | undefined => {
  const sampler = value?.trim();
  if (!sampler) return undefined;
  return (SUPPORTED_TRACES_SAMPLERS as readonly string[]).includes(sampler)
    ? undefined
    : sampler;
};
