import { Inject, Injectable } from '@nestjs/common';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '@/users/domain/repositories/user.repository';
import { User, UserStatus } from '@/users/domain/entities/user.entity';
import type {
  ExternalUserInput,
  UserProvisioner,
} from '@/users/application/ports/user-provisioner.port';

@Injectable()
export class UserProvisionerService implements UserProvisioner {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
  ) {}

  createWithExternalIdentity({
    name,
    email,
    emailVerified,
    identity,
  }: ExternalUserInput): Promise<User> {
    return this.userRepository.createWithExternalIdentity(
      User.create({
        name,
        email,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: emailVerified ? new Date() : null,
      }),
      identity,
    );
  }
}
