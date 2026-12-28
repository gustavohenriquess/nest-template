/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { GetRolesUseCase } from './get-roles.use-case';

describe('GetRolesUseCase', () => {
  let useCase: GetRolesUseCase;
  let roleRepository: any;

  beforeEach(() => {
    roleRepository = { findAll: jest.fn() };
    useCase = new GetRolesUseCase(roleRepository);
  });

  it('should return the requested page of roles', async () => {
    const page = { items: [{ id: '1', name: 'Test' }], total: 11 };
    roleRepository.findAll.mockResolvedValue(page);

    await expect(useCase.execute(2, 10)).resolves.toEqual(page);
    expect(roleRepository.findAll).toHaveBeenCalledWith(2, 10, undefined);
  });
});
