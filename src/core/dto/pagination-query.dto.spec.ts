import {
  PaginationQuerySchema,
  PaginationQueryDto,
  createPaginationQuerySchema,
  createPaginationQueryDto,
} from './pagination-query.dto';
import { ZOD_SCHEMA_KEY } from '@/core/decorators/zod.decorator';
import type { ZodType } from 'zod';

describe('PaginationQueryDto', () => {
  it('should instantiate the class correctly', () => {
    const dto = new PaginationQueryDto();
    expect(dto).toBeDefined();
  });

  describe('PaginationQuerySchema', () => {
    it('should validate with default values when empty', () => {
      const result = PaginationQuerySchema.parse({});
      expect(result).toEqual({
        page: 1,
        limit: 10,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      });
    });

    it('should coerce string values to numbers', () => {
      const result = PaginationQuerySchema.parse({
        page: '5',
        limit: '50',
      });
      expect(result).toEqual({
        page: 5,
        limit: 50,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      });
    });

    it('should fail if page is negative', () => {
      const result = PaginationQuerySchema.safeParse({
        page: -1,
      });
      expect(result.success).toBe(false);
    });

    it('should fail if limit is over 100', () => {
      const result = PaginationQuerySchema.safeParse({
        limit: 101,
      });
      expect(result.success).toBe(false);
    });

    it('should validate sortBy and sortOrder correctly', () => {
      const result = PaginationQuerySchema.parse({
        sortBy: 'createdAt',
        sortOrder: 'asc',
      });
      expect(result).toEqual({
        page: 1,
        limit: 10,
        sortBy: 'createdAt',
        sortOrder: 'asc',
      });
    });

    it('should reject a sortBy outside the whitelist', () => {
      const schema = createPaginationQuerySchema(['createdAt', 'name']);
      expect(schema.parse({ sortBy: 'name' }).sortBy).toBe('name');
      expect(schema.safeParse({ sortBy: 'password' }).success).toBe(false);
    });

    it('should fail if sortOrder is invalid', () => {
      const result = PaginationQuerySchema.safeParse({
        sortOrder: 'invalid_order',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('createPaginationQueryDto', () => {
    it('should validate with the shared pagination and the given whitelist', () => {
      class ItemsQueryDto extends createPaginationQueryDto([
        'createdAt',
        'name',
      ]) {}
      const schema = Reflect.getMetadata(
        ZOD_SCHEMA_KEY,
        ItemsQueryDto,
      ) as ZodType;

      expect(schema.parse({})).toEqual({
        page: 1,
        limit: 10,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      });
      expect(schema.safeParse({ sortBy: 'name' }).success).toBe(true);
      expect(schema.safeParse({ sortBy: 'email' }).success).toBe(false);
      expect(schema.safeParse({ limit: 101 }).success).toBe(false);
    });
  });
});
