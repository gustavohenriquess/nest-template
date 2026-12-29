import { Entity } from '@/core/entities/entity';
import { type UniqueEntityId } from '@/core/entities/unique-entity-id';

export interface SessionProps {
  userId: string;
  currentJti: string;
  deviceName?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  lastUsedAt?: Date;
  expiresAt: Date;
  revokedAt?: Date | null;
  createdAt?: Date;
}

export class Session extends Entity<SessionProps> {
  static create(props: SessionProps, id?: UniqueEntityId): Session {
    const now = new Date();
    return new Session(
      {
        ...props,
        deviceName: props.deviceName ?? null,
        ipAddress: props.ipAddress ?? null,
        userAgent: props.userAgent ?? null,
        lastUsedAt: props.lastUsedAt ?? now,
        revokedAt: props.revokedAt ?? null,
        createdAt: props.createdAt ?? now,
      },
      id,
    );
  }

  get userId(): string {
    return this.props.userId;
  }

  get currentJti(): string {
    return this.props.currentJti;
  }

  get deviceName(): string | null {
    return this.props.deviceName ?? null;
  }

  get ipAddress(): string | null {
    return this.props.ipAddress ?? null;
  }

  get userAgent(): string | null {
    return this.props.userAgent ?? null;
  }

  get lastUsedAt(): Date {
    return this.props.lastUsedAt!;
  }

  get expiresAt(): Date {
    return this.props.expiresAt;
  }

  get revokedAt(): Date | null {
    return this.props.revokedAt ?? null;
  }

  get createdAt(): Date {
    return this.props.createdAt!;
  }

  get isActive(): boolean {
    return !this.revokedAt && this.expiresAt > new Date();
  }

  revoke(at: Date = new Date()): void {
    this.props.revokedAt = at;
  }
}
