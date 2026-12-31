import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import {
  CleanableRepository,
  LoginAuditData,
  LoginAuditRepository,
} from '@/auth/domain/repositories';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class PrismaLoginAuditRepository
  implements LoginAuditRepository, CleanableRepository
{
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  async logAttempt(data: LoginAuditData): Promise<void> {
    await this.prisma.loginAudit.create({
      data: {
        userId: data.userId ?? null,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
        status: data.status,
        jti: data.jti ?? null,
        ...(data.createdAt ? { createdAt: data.createdAt } : {}),
      },
    });
  }

  // Attempts older than LOGIN_AUDIT_RETENTION_DAYS (IP and User-Agent are
  // personal data, not kept forever). Uses login_audits_createdAt_idx
  async cleanupExpired(): Promise<number> {
    const retentionDays = this.configService.getOrThrow<number>(
      'LOGIN_AUDIT_RETENTION_DAYS',
    );
    const result = await this.prisma.loginAudit.deleteMany({
      where: {
        createdAt: { lt: new Date(Date.now() - retentionDays * DAY_MS) },
      },
    });
    return result.count;
  }
}
