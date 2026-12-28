import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import { PaginationQueryDto } from '@/core/dto/pagination-query.dto';
import { UuidParamDto } from '@/core/dto/uuid-param.dto';
import { Roles } from '@/core/auth/decorators/roles.decorator';
import {
  CreatePermissionDto,
  UpdatePermissionDto,
} from '../dto/permission.dto';
import { CreatePermissionUseCase } from '../../application/use-cases/create-permission.use-case';
import { GetPermissionsUseCase } from '../../application/use-cases/get-permissions.use-case';
import { GetPermissionUseCase } from '../../application/use-cases/get-permission.use-case';
import { UpdatePermissionUseCase } from '../../application/use-cases/update-permission.use-case';
import { DeletePermissionUseCase } from '../../application/use-cases/delete-permission.use-case';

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
  create(@Body() createPermissionDto: CreatePermissionDto) {
    return this.createPermissionUseCase.execute(createPermissionDto);
  }

  @Get()
  findAll(@Query() query: PaginationQueryDto) {
    return this.getPermissionsUseCase.execute(query.page, query.limit);
  }

  @Get(':id')
  findOne(@Param() { id }: UuidParamDto) {
    return this.getPermissionUseCase.execute(id);
  }

  @Patch(':id')
  update(
    @Param() { id }: UuidParamDto,
    @Body() updatePermissionDto: UpdatePermissionDto,
  ) {
    return this.updatePermissionUseCase.execute(id, updatePermissionDto);
  }

  @Delete(':id')
  remove(@Param() { id }: UuidParamDto) {
    return this.deletePermissionUseCase.execute(id);
  }
}
