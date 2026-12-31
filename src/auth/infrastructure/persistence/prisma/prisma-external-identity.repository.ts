import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/core/infrastructure/persistence/prisma/prisma.service';
import { rethrowConflict } from '@/core/infrastructure/persistence/prisma/rethrow-conflict';
import type { ExternalIdentityRepository } from '@/auth/domain/repositories';
import type { ExternalIdentityData } from '@/users/domain/entities/external-identity';

@Injectable()
export class PrismaExternalIdentityRepository implements ExternalIdentityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserId(provider: string, subject: string): Promise<string | null> {
    const identity = await this.prisma.externalIdentity.findFirst({
      where: { provider, subject, user: { deletedAt: null } },
      select: { userId: true },
    });
    return identity?.userId ?? null;
  }

  async findProviders(userId: string): Promise<string[]> {
    const identities = await this.prisma.externalIdentity.findMany({
      where: { userId },
      select: { provider: true },
    });
    return identities.map(({ provider }) => provider);
  }

  async link(userId: string, identity: ExternalIdentityData): Promise<void> {
    await this.prisma.externalIdentity
      .create({ data: { userId, ...identity } })
      .catch(rethrowConflict('External identity already linked'));
  }
}
