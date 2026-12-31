import {
  findUnknownTracesSampler,
  SUPPORTED_TRACES_SAMPLERS,
} from './traces-sampler';

describe('findUnknownTracesSampler', () => {
  it.each([undefined, '', '  ', ...SUPPORTED_TRACES_SAMPLERS])(
    'accepts %p',
    (value) => {
      expect(findUnknownTracesSampler(value)).toBeUndefined();
    },
  );

  it.each([
    ['parentbased_traceid_ratio', 'parentbased_traceid_ratio'],
    [' TraceIdRatio ', 'TraceIdRatio'],
  ])('flags %p', (value, unknown) => {
    expect(findUnknownTracesSampler(value)).toBe(unknown);
  });
});
