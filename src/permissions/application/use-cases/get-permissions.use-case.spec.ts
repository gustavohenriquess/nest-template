/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { GetPermissionsUseCase } from './get-permissions.use-case';

describe('GetPermissionsUseCase', () => {
  let useCase: GetPermissionsUseCase;
  let permissionRepository: any;

  beforeEach(() => {
    permissionRepository = { findAll: jest.fn() };
    useCase = new GetPermissionsUseCase(permissionRepository);
  });

  it('should return the requested page of permissions', async () => {
    const page = { items: [{ id: '1', name: 'Test' }], total: 11 };
    permissionRepository.findAll.mockResolvedValue(page);

    await expect(useCase.execute(2, 10)).resolves.toEqual(page);
    expect(permissionRepository.findAll).toHaveBeenCalledWith(2, 10, undefined);
  });
});
