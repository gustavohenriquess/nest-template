import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiTags,
  ApiOperation,
  ApiResponse,
} from '@nestjs/swagger';
import {
  CreateUserDto,
  UpdateUserDto,
  UserResponseDto,
  UsersQueryDto,
} from '../dto/user.dto';
import { UuidParamDto } from '@/core/dto/uuid-param.dto';
import { PaginatedResponseDto } from '@/core/dto/paginated-response.dto';
import { CreateUserUseCase } from '../../application/use-cases/create-user.use-case';
import { GetUsersUseCase } from '../../application/use-cases/get-users.use-case';
import { GetUserUseCase } from '../../application/use-cases/get-user.use-case';
import { UpdateUserUseCase } from '../../application/use-cases/update-user.use-case';
import { DeleteUserUseCase } from '../../application/use-cases/delete-user.use-case';
import { Roles } from '@/core/auth/decorators/roles.decorator';
import { Cache } from '@/core/cache/decorators/cache.decorator';
import { InvalidateCache } from '@/core/cache/decorators/invalidate-cache.decorator';

@ApiTags('Users')
@ApiBearerAuth()
@ApiCookieAuth()
@Roles('ADMIN')
@Controller({
  path: 'users',
  version: '1',
})
export class UsersController {
  constructor(
    private readonly createUserUseCase: CreateUserUseCase,
    private readonly getUsersUseCase: GetUsersUseCase,
    private readonly getUserUseCase: GetUserUseCase,
    private readonly updateUserUseCase: UpdateUserUseCase,
    private readonly deleteUserUseCase: DeleteUserUseCase,
  ) {}

  @Post()
  @InvalidateCache('users')
  @ApiOperation({ summary: 'Create a new user' })
  @ApiResponse({ status: 201, type: UserResponseDto })
  async create(@Body() createUserDto: CreateUserDto) {
    return new UserResponseDto(
      await this.createUserUseCase.execute(createUserDto),
    );
  }

  @Get()
  @Cache('users')
  @ApiOperation({ summary: 'Get paginated list of users' })
  @ApiResponse({ status: 200, type: PaginatedResponseDto })
  async findAll(@Query() query: UsersQueryDto) {
    const { items, total } = await this.getUsersUseCase.execute(
      query.page,
      query.limit,
      { sortBy: query.sortBy, sortOrder: query.sortOrder },
    );
    return PaginatedResponseDto.create(
      items.map((item) => new UserResponseDto(item)),
      total,
      query.page,
      query.limit,
    );
  }

  @Get(':id')
  @Cache('users')
  @ApiOperation({ summary: 'Get a user by ID' })
  @ApiResponse({ status: 200, type: UserResponseDto })
  async findOne(@Param() { id }: UuidParamDto) {
    return new UserResponseDto(await this.getUserUseCase.execute(id));
  }

  @Patch(':id')
  @InvalidateCache('users')
  @ApiOperation({ summary: 'Update a user' })
  @ApiResponse({ status: 200, type: UserResponseDto })
  async update(
    @Param() { id }: UuidParamDto,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    return new UserResponseDto(
      await this.updateUserUseCase.execute(id, updateUserDto),
    );
  }

  @Delete(':id')
  @InvalidateCache('users')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Soft delete a user' })
  @ApiResponse({ status: 204, description: 'User deleted successfully' })
  async remove(@Param() { id }: UuidParamDto) {
    await this.deleteUserUseCase.execute(id);
  }
}
