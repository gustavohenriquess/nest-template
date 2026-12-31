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
  CreateRoleDto,
  RoleResponseDto,
  RolesQueryDto,
  UpdateRoleDto,
} from '@/roles/interface/dto/role.dto';
import { CreateRoleUseCase } from '@/roles/application/use-cases/create-role.use-case';
import { GetRolesUseCase } from '@/roles/application/use-cases/get-roles.use-case';
import { GetRoleUseCase } from '@/roles/application/use-cases/get-role.use-case';
import { UpdateRoleUseCase } from '@/roles/application/use-cases/update-role.use-case';
import { DeleteRoleUseCase } from '@/roles/application/use-cases/delete-role.use-case';

@ApiTags('Roles')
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
  path: 'roles',
  version: '1',
})
export class RolesController {
  constructor(
    private readonly createRoleUseCase: CreateRoleUseCase,
    private readonly getRolesUseCase: GetRolesUseCase,
    private readonly getRoleUseCase: GetRoleUseCase,
    private readonly updateRoleUseCase: UpdateRoleUseCase,
    private readonly deleteRoleUseCase: DeleteRoleUseCase,
  ) {}

  @Post()
  @InvalidateCache('roles')
  @ApiOperation({ summary: 'Create a role' })
  @ApiEnvelopedResponse(RoleResponseDto, HttpStatus.CREATED)
  @ApiResponse({
    status: 404,
    description: 'Permission not found',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Role already exists',
    type: ErrorResponseDto,
  })
  async create(@Body() createRoleDto: CreateRoleDto): Promise<RoleResponseDto> {
    return new RoleResponseDto(
      await this.createRoleUseCase.execute(createRoleDto),
    );
  }

  @Get()
  @Cache('roles')
  @ApiOperation({ summary: 'Get paginated list of roles' })
  @ApiPaginatedResponse(RoleResponseDto)
  async findAll(
    @Query() query: RolesQueryDto,
  ): Promise<PaginatedResponseDto<RoleResponseDto>> {
    const { items, total } = await this.getRolesUseCase.execute(
      query.page,
      query.limit,
      { sortBy: query.sortBy, sortOrder: query.sortOrder },
    );
    return PaginatedResponseDto.create(
      items.map((item) => new RoleResponseDto(item)),
      total,
      query.page,
      query.limit,
    );
  }

  @Get(':id')
  @Cache('roles')
  @ApiOperation({ summary: 'Get a role by ID' })
  @ApiEnvelopedResponse(RoleResponseDto)
  @ApiResponse({
    status: 404,
    description: 'Role not found',
    type: ErrorResponseDto,
  })
  async findOne(@Param() { id }: UuidParamDto): Promise<RoleResponseDto> {
    return new RoleResponseDto(await this.getRoleUseCase.execute(id));
  }

  @Patch(':id')
  @InvalidateCache('roles')
  @ApiOperation({ summary: 'Update a role' })
  @ApiEnvelopedResponse(RoleResponseDto)
  @ApiResponse({
    status: 404,
    description: 'Role or permission not found',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Role already exists',
    type: ErrorResponseDto,
  })
  async update(
    @Param() { id }: UuidParamDto,
    @Body() updateRoleDto: UpdateRoleDto,
  ): Promise<RoleResponseDto> {
    return new RoleResponseDto(
      await this.updateRoleUseCase.execute(id, updateRoleDto),
    );
  }

  @Delete(':id')
  @InvalidateCache('roles')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a role' })
  @ApiResponse({ status: 204, description: 'Role deleted' })
  @ApiResponse({
    status: 400,
    description: 'ADMIN role cannot be deleted',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Role not found',
    type: ErrorResponseDto,
  })
  @ApiResponse({
    status: 409,
    description: 'Role is in use',
    type: ErrorResponseDto,
  })
  async remove(@Param() { id }: UuidParamDto): Promise<void> {
    await this.deleteRoleUseCase.execute(id);
  }
}
