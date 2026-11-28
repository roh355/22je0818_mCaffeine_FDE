import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { createUserInputSchema, updateUserInputSchema, usersListQuerySchema } from '@po/contracts';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthenticatedRequest } from '../auth/principal.js';
import { parseInput } from '../common/parse-input.js';
import { UsersService } from './users.service.js';

@Controller('api/users')
@Roles('ADMIN')
export class UsersController {
  constructor(private readonly users: UsersService) {}
  @Get()
  list(@Query() query: unknown) {
    return this.users.list(parseInput(usersListQuerySchema, query));
  }
  @Post()
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.users.create(request.user!.id, parseInput(createUserInputSchema, body));
  }
  @Patch(':id')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.users.update(request.user!.id, id, parseInput(updateUserInputSchema, body));
  }
}
