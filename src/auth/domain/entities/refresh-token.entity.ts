import { Entity } from '@/core/entities/entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';

export interface RefreshTokenProps {
  token: string;
  userId: string;
  sessionId?: string | null;
  jti: string;
  isRevoked: boolean;
  // Set only when the token was revoked by rotation (not by logout)
  rotatedAt?: Date | null;
  expiresAt: Date;
  createdAt?: Date;
}

export class RefreshToken extends Entity<RefreshTokenProps> {
  static create(props: RefreshTokenProps, id?: UniqueEntityId): RefreshToken {
    return new RefreshToken(
      {
        ...props,
        createdAt: props.createdAt ?? new Date(),
      },
      id,
    );
  }

  get token(): string {
    return this.props.token;
  }

  get userId(): string {
    return this.props.userId;
  }

  get sessionId(): string | null {
    return this.props.sessionId ?? null;
  }

  get jti(): string {
    return this.props.jti;
  }

  get isRevoked(): boolean {
    return this.props.isRevoked;
  }

  get rotatedAt(): Date | null {
    return this.props.rotatedAt ?? null;
  }

  get expiresAt(): Date {
    return this.props.expiresAt;
  }

  get createdAt(): Date {
    return this.props.createdAt!;
  }

  get isValid(): boolean {
    return !this.isRevoked && this.expiresAt > new Date();
  }

  revoke(): void {
    this.props.isRevoked = true;
  }
}
