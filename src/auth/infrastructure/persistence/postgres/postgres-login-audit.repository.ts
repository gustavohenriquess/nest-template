import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import {
  LoginAuditData,
  LoginAuditRepository,
} from '@/auth/domain/repositories';

@Injectable()
export class PostgresLoginAuditRepository implements LoginAuditRepository {
  constructor(private readonly prisma: PrismaService) {}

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
}
