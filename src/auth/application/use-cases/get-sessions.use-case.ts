import { Inject, Injectable } from '@nestjs/common';
import {
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';

export interface ActiveSessionOutput {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  lastUsedAt: Date;
  createdAt: Date;
  expiresAt: Date;
  isCurrent: boolean;
}

@Injectable()
export class GetSessionsUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepository,
  ) {}

  async execute(
    userId: string,
    currentSessionId?: string,
  ): Promise<ActiveSessionOutput[]> {
    const sessions = await this.sessionRepository.findActiveByUserId(userId);

    return sessions.map((session) => ({
      id: session.id.toString(),
      deviceName: session.deviceName,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      lastUsedAt: session.lastUsedAt,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      isCurrent: Boolean(
        currentSessionId && session.id.toString() === currentSessionId,
      ),
    }));
  }
}
