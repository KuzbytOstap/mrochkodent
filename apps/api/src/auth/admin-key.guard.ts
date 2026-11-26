import { createHash, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

const MIN_KEY_LENGTH = 32;

/**
 * Тимчасовий захист адміністративних endpoint до появи авторизації персоналу:
 * спільний ключ із ADMIN_API_KEY у заголовку `Authorization: Bearer <ключ>`.
 * Якщо ключ не заданий або закороткий, доступ закритий для всіх.
 */
@Injectable()
export class AdminKeyGuard implements CanActivate {
  private readonly logger = new Logger(AdminKeyGuard.name);
  private readonly expected: Buffer | null;

  constructor(config: ConfigService) {
    const key = config.get<string>('ADMIN_API_KEY') ?? '';
    if (key.length < MIN_KEY_LENGTH) {
      this.logger.warn(
        `ADMIN_API_KEY is missing or shorter than ${MIN_KEY_LENGTH} characters: admin endpoints reject every request`,
      );
      this.expected = null;
    } else {
      this.expected = digest(key);
    }
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const header = request.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    // Порівнюємо хеші однакової довжини, щоб час відповіді не видавав ключ.
    if (
      this.expected === null ||
      token === '' ||
      !timingSafeEqual(digest(token), this.expected)
    ) {
      throw new UnauthorizedException();
    }
    return true;
  }
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
