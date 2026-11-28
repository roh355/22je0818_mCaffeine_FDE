import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, Req } from '@nestjs/common';
import { updateUserInputSchema, usersListQuerySchema } from '@po/contracts';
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
  @Patch(':id')
  update(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.users.update(request.user!.id, id, parseInput(updateUserInputSchema, body));
  }
}
