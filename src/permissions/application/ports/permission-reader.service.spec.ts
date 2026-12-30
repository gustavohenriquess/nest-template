import type { PermissionRepository } from '@/permissions/domain/repositories/permission.repository';
import { PermissionReaderService } from './permission-reader.service';

describe('PermissionReaderService', () => {
  const findByIds = jest.fn();
  const reader = new PermissionReaderService({
    findByIds,
  } as unknown as PermissionRepository);

  it('should delegate findByIds to the repository', async () => {
    findByIds.mockResolvedValue([]);

    await expect(reader.findByIds(['p-1'])).resolves.toEqual([]);
    expect(findByIds).toHaveBeenCalledWith(['p-1']);
  });

  it('should expose only the reader port methods', () => {
    expect('create' in reader).toBe(false);
    expect('delete' in reader).toBe(false);
  });
});
