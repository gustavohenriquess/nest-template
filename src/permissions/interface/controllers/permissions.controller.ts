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
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { PaginatedResponseDto } from '@/core/dto/paginated-response.dto';
import { ErrorResponseDto } from '@/core/dto/api-response.dto';
import { ApiPaginatedResponse } from '@/core/decorators/api-paginated-response.decorator';
import { ApiEnvelopedResponse } from '@/core/decorators/api-enveloped-response.decorator';
import { UuidParamDto } from '@/core/dto/uuid-param.dto';
import { Roles } from '@/core/auth/decorators/roles.decorator';
import { Cache } from '@/core/cache/decorators/cache.decorator';
import { InvalidateCache } from '@/core/cache/decorators/invalidate-cache.decorator';
import {
  CreatePermissionDto,
  UpdatePermissionDto,
  PermissionResponseDto,
  PermissionsQueryDto,
} from '@/permissions/interface/dto/permission.dto';
import { CreatePermissionUseCase } from '@/permissions/application/use-cases/create-permission.use-case';
import { GetPermissionsUseCase } from '@/permissions/application/use-cases/get-permissions.use-case';
import { GetPermissionUseCase } from '@/permissions/application/use-cases/get-permission.use-case';
import { UpdatePermissionUseCase } from '@/permissions/application/use-cases/update-permission.use-case';
import { DeletePermissionUseCase } from '@/permissions/application/use-cases/delete-permission.use-case';

@ApiTags('Permissions')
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
  path: 'permissions',
  version: '1',
})
export class PermissionsController {
  constructor(
    private readonly createPermissionUseCase: CreatePermissionUseCase,
    private readonly getPermissionsUseCase: GetPermissionsUseCase,
    private readonly getPermissionUseCase: GetPermissionUseCase,
    private readonly updatePermissionUseCase: UpdatePermissionUseCase,
    private readonly deletePermissionUseCase: DeletePermissionUseCase,
  ) {}

  @Post()
  @InvalidateCache('permissions')
  @ApiOperation({ summary: 'Create a permission' })
  @ApiEnvelopedResponse(PermissionResponseDto, HttpStatus.CREATED)
  @ApiResponse({
    status: 409,
    description: 'Permission already exists',
    type: ErrorResponseDto,
  })
  async create(
    @Body() createPermissionDto: CreatePermissionDto,
  ): Promise<PermissionResponseDto> {
    return new PermissionResponseDto(
      await this.createPermissionUseCase.execute(createPermissionDto),
    );
  }

  @Get()
  @Cache('permissions')
  @ApiOperation({ summary: 'Get paginated list of permissions' })
  @ApiPaginatedResponse(PermissionResponseDto)
  async findAll(
    @Query() query: PermissionsQueryDto,
  ): Promise<PaginatedResponseDto<PermissionResponseDto>> {
    const { items, total } = await this.getPermissionsUseCase.execute(
      query.page,
      query.limit,
      { sortBy: query.sortBy, sortOrder: query.sortOrder },
    );
    return PaginatedResponseDto.create(
      items.map((item) => new PermissionResponseDto(item)),
      total,
      query.page,
      query.limit,
    );
  }

  @Get(':id')
  @Cache('permissions')
  @ApiOperation({ summary: 'Get a permission by ID' })
  @ApiEnvelopedResponse(PermissionResponseDto)
  @ApiResponse({
    status: 404,
    description: 'Permission not found',
    type: ErrorResponseDto,
  })
  async findOne(@Param() { id }: UuidParamDto): Promise<PermissionResponseDto> {
    return new PermissionResponseDto(
      await this.getPermissionUseCase.execute(id),
    );
  }

  @Patch(':id')
  @InvalidateCache('permissions', 'roles')
  @ApiOperation({ summary: 'Update a permission' })
  @ApiEnvelopedResponse(PermissionResponseDto)
  @ApiResponse({
    status: 404,
    description: 'Permission not found',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Permission already exists',
    type: ErrorResponseDto,
  })
  async update(
    @Param() { id }: UuidParamDto,
    @Body() updatePermissionDto: UpdatePermissionDto,
  ): Promise<PermissionResponseDto> {
    return new PermissionResponseDto(
      await this.updatePermissionUseCase.execute(id, updatePermissionDto),
    );
  }

  @Delete(':id')
  @InvalidateCache('permissions', 'roles')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a permission' })
  @ApiResponse({ status: 204, description: 'Permission deleted' })
  @ApiResponse({
    status: 404,
    description: 'Permission not found',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Permission is in use',
    type: ErrorResponseDto,
  })
  async remove(@Param() { id }: UuidParamDto): Promise<void> {
    await this.deletePermissionUseCase.execute(id);
  }
}
