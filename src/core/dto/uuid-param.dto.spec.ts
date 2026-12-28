import { UuidParamSchema } from './uuid-param.dto';

describe('UuidParamSchema', () => {
  it('should accept a UUID', () => {
    const id = 'b3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
    expect(UuidParamSchema.parse({ id })).toEqual({ id });
  });

  it('should reject anything else', () => {
    expect(UuidParamSchema.safeParse({ id: '1' }).success).toBe(false);
  });
});
