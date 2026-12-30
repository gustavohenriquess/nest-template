import { SessionIdParamSchema } from './session-id-param.dto';

describe('SessionIdParamSchema', () => {
  it('should accept a UUID', () => {
    const sessionId = 'b3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
    expect(SessionIdParamSchema.parse({ sessionId })).toEqual({ sessionId });
  });

  it('should reject anything else', () => {
    expect(
      SessionIdParamSchema.safeParse({ sessionId: 'not-a-uuid' }).success,
    ).toBe(false);
  });
});
