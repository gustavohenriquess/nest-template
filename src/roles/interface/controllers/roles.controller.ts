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
import { CreateRoleDto, UpdateRoleDto } from '../dto/role.dto';
import { CreateRoleUseCase } from '../../application/use-cases/create-role.use-case';
import { GetRolesUseCase } from '../../application/use-cases/get-roles.use-case';
import { GetRoleUseCase } from '../../application/use-cases/get-role.use-case';
import { UpdateRoleUseCase } from '../../application/use-cases/update-role.use-case';
import { DeleteRoleUseCase } from '../../application/use-cases/delete-role.use-case';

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
  create(@Body() createRoleDto: CreateRoleDto) {
    return this.createRoleUseCase.execute(createRoleDto);
  }

  @Get()
  findAll(@Query() query: PaginationQueryDto) {
    return this.getRolesUseCase.execute(query.page, query.limit);
  }

  @Get(':id')
  findOne(@Param() { id }: UuidParamDto) {
    return this.getRoleUseCase.execute(id);
  }

  @Patch(':id')
  update(@Param() { id }: UuidParamDto, @Body() updateRoleDto: UpdateRoleDto) {
    return this.updateRoleUseCase.execute(id, updateRoleDto);
  }

  @Delete(':id')
  remove(@Param() { id }: UuidParamDto) {
    return this.deleteRoleUseCase.execute(id);
  }
}
