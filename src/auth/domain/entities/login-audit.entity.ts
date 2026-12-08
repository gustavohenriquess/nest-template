import { Entity } from '@/core/entities/entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';

export interface LoginAuditProps {
  userId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  status: string;
  jti?: string | null;
  createdAt?: Date;
}

export class LoginAudit extends Entity<LoginAuditProps> {
  static create(props: LoginAuditProps, id?: UniqueEntityId): LoginAudit {
    return new LoginAudit(
      {
        ...props,
        createdAt: props.createdAt ?? new Date(),
      },
      id,
    );
  }

  get userId(): string | null | undefined {
    return this.props.userId;
  }

  get ipAddress(): string | null | undefined {
    return this.props.ipAddress;
  }

  get userAgent(): string | null | undefined {
    return this.props.userAgent;
  }

  get status(): string {
    return this.props.status;
  }

  get jti(): string | null | undefined {
    return this.props.jti;
  }

  get createdAt(): Date {
    return this.props.createdAt!;
  }
}
