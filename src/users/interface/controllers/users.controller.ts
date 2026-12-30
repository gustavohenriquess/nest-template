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
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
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
} from '@/users/interface/dto/user.dto';
import { UuidParamDto } from '@/core/dto/uuid-param.dto';
import { PaginatedResponseDto } from '@/core/dto/paginated-response.dto';
import { ErrorResponseDto } from '@/core/dto/api-response.dto';
import { ApiPaginatedResponse } from '@/core/decorators/api-paginated-response.decorator';
import { ApiEnvelopedResponse } from '@/core/decorators/api-enveloped-response.decorator';
import { CreateUserUseCase } from '@/users/application/use-cases/create-user.use-case';
import { GetUsersUseCase } from '@/users/application/use-cases/get-users.use-case';
import { GetUserUseCase } from '@/users/application/use-cases/get-user.use-case';
import { UpdateUserUseCase } from '@/users/application/use-cases/update-user.use-case';
import { DeleteUserUseCase } from '@/users/application/use-cases/delete-user.use-case';
import { Roles } from '@/core/auth/decorators/roles.decorator';
import { CurrentUser } from '@/core/auth/decorators/current-user.decorator';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';
import { authCookieOptions, clearAuthCookies } from '@/core/auth/auth-cookies';
import { Cache } from '@/core/cache/decorators/cache.decorator';
import { InvalidateCache } from '@/core/cache/decorators/invalidate-cache.decorator';

@ApiTags('Users')
@ApiBearerAuth()
@ApiCookieAuth()
@ApiResponse({
  status: 400,
  description: 'Validation failed',
  type: ErrorResponseDto,
})
@ApiResponse({
  status: 401,
  description: 'Unauthorized',
  type: ErrorResponseDto,
})
@ApiResponse({
  status: 403,
  description: 'Requires the ADMIN role',
  type: ErrorResponseDto,
})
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
    private readonly configService: ConfigService,
  ) {}

  @Post()
  @InvalidateCache('users')
  @ApiOperation({ summary: 'Create a new user' })
  @ApiEnvelopedResponse(UserResponseDto, HttpStatus.CREATED)
  @ApiResponse({
    status: 409,
    description: 'Email is already in use',
    type: ErrorResponseDto,
  })
  async create(@Body() createUserDto: CreateUserDto): Promise<UserResponseDto> {
    return new UserResponseDto(
      await this.createUserUseCase.execute(createUserDto),
    );
  }

  @Get()
  @Cache('users')
  @ApiOperation({ summary: 'Get paginated list of users' })
  @ApiPaginatedResponse(UserResponseDto)
  async findAll(
    @Query() query: UsersQueryDto,
  ): Promise<PaginatedResponseDto<UserResponseDto>> {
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
  @ApiEnvelopedResponse(UserResponseDto)
  @ApiResponse({
    status: 404,
    description: 'User not found',
    type: ErrorResponseDto,
  })
  async findOne(@Param() { id }: UuidParamDto): Promise<UserResponseDto> {
    return new UserResponseDto(await this.getUserUseCase.execute(id));
  }

  @Patch(':id')
  @InvalidateCache('users')
  @ApiOperation({ summary: 'Update a user' })
  @ApiEnvelopedResponse(UserResponseDto)
  @ApiResponse({
    status: 404,
    description: 'User not found',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Email is already in use',
    type: ErrorResponseDto,
  })
  async update(
    @Param() { id }: UuidParamDto,
    @Body() updateUserDto: UpdateUserDto,
    @CurrentUser() currentUser: UserSession,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UserResponseDto> {
    const user = await this.updateUserUseCase.execute(id, updateUserDto);
    // The password change revoked every session of the caller too
    if (updateUserDto.password && currentUser.sub === id) {
      clearAuthCookies(
        res,
        authCookieOptions(this.configService.get<string>('NODE_ENV')),
      );
    }
    return new UserResponseDto(user);
  }

  @Delete(':id')
  @InvalidateCache('users')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Soft delete a user' })
  @ApiResponse({ status: 204, description: 'User deleted successfully' })
  @ApiResponse({
    status: 404,
    description: 'User not found',
    type: ErrorResponseDto,
  })
  async remove(@Param() { id }: UuidParamDto): Promise<void> {
    await this.deleteUserUseCase.execute(id);
  }
}
