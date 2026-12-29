import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Entity } from './auth.constants';

export const CurrentEntity = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Entity => {
    const request = ctx.switchToHttp().getRequest();
    return request.entity as Entity;
  },
);
