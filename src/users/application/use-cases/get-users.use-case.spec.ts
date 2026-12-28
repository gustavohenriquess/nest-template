/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { GetUsersUseCase } from './get-users.use-case';

describe('GetUsersUseCase', () => {
  let useCase: GetUsersUseCase;
  let userRepository: any;

  beforeEach(() => {
    userRepository = { findAll: jest.fn() };
    useCase = new GetUsersUseCase(userRepository);
  });

  it('should return the requested page of users', async () => {
    const page = { items: [{ id: '1', name: 'Test' }], total: 11 };
    userRepository.findAll.mockResolvedValue(page);

    await expect(useCase.execute(2, 10)).resolves.toEqual(page);
    expect(userRepository.findAll).toHaveBeenCalledWith(2, 10, undefined);
  });
});
