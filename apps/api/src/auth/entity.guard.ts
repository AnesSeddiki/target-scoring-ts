import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ENTITY_BY_TOKEN, Entity } from './auth.constants';

/**
 * Resolves the caller's entity from a fixed demo token.
 * The entity is then used server-side to scope every query — never trusted
 * from the client payload.
 */
@Injectable()
export class EntityGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const header: string | undefined = request.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
    const entity: Entity | undefined = token ? ENTITY_BY_TOKEN[token] : undefined;
    if (!entity) {
      throw new UnauthorizedException('Missing or invalid token');
    }
    request.entity = entity;
    return true;
  }
}
