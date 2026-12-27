import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

export type AuthedRequest = Request & { user: { address: string } };

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private jwt: JwtService, private config: ConfigService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Bearer token required');
    try {
      const payload = await this.jwt.verifyAsync<{ address: string }>(header.slice(7), { secret: this.config.getOrThrow('JWT_SECRET') });
      request.user = { address: payload.address.toLowerCase() };
      return true;
    } catch { throw new UnauthorizedException('Invalid or expired token'); }
  }
}
