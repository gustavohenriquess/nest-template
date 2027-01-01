import { Module } from '@nestjs/common';
import { USER_REPOSITORY } from './domain/repositories/user.repository';
import { PrismaUserRepository } from './infrastructure/persistence/prisma/prisma-user.repository';
import { PASSWORD_HASHER } from './domain/password-hasher';
import { Argon2PasswordHasher } from './infrastructure/crypto/argon2-password-hasher';
import { UsersController } from './interface/controllers/users.controller';
import { CreateUserUseCase } from './application/use-cases/create-user.use-case';
import { GetUsersUseCase } from './application/use-cases/get-users.use-case';
import { GetUserUseCase } from './application/use-cases/get-user.use-case';
import { UpdateUserUseCase } from './application/use-cases/update-user.use-case';
import { DeleteUserUseCase } from './application/use-cases/delete-user.use-case';
import { USER_AUTH_READER } from './application/ports/user-auth-reader.port';
import { UserAuthReaderService } from './application/ports/user-auth-reader.service';
import { USER_PROVISIONER } from './application/ports/user-provisioner.port';
import { UserProvisionerService } from './application/ports/user-provisioner.service';
import { USER_ACCOUNT_WRITER } from './application/ports/user-account-writer.port';
import { UserAccountWriterService } from './application/ports/user-account-writer.service';
import { USER_PASSWORD_REHASHER } from './application/ports/user-password-rehasher.port';
import { UserPasswordRehasherService } from './application/ports/user-password-rehasher.service';
import { DefaultAdminPasswordCheck } from './application/services/default-admin-password.check';
import { PasswordPolicy } from './application/services/password-policy';
import { BREACHED_PASSWORD_CHECKER } from './domain/breached-password-checker';
import { HibpBreachedPasswordChecker } from './infrastructure/hibp/hibp-breached-password-checker';

@Module({
  controllers: [UsersController],
  providers: [
    {
      provide: USER_REPOSITORY,
      useClass: PrismaUserRepository,
    },
    {
      provide: PASSWORD_HASHER,
      useClass: Argon2PasswordHasher,
    },
    CreateUserUseCase,
    GetUsersUseCase,
    GetUserUseCase,
    UpdateUserUseCase,
    DeleteUserUseCase,
    { provide: USER_AUTH_READER, useClass: UserAuthReaderService },
    { provide: USER_PROVISIONER, useClass: UserProvisionerService },
    { provide: USER_ACCOUNT_WRITER, useClass: UserAccountWriterService },
    { provide: USER_PASSWORD_REHASHER, useClass: UserPasswordRehasherService },
    DefaultAdminPasswordCheck,
    {
      provide: BREACHED_PASSWORD_CHECKER,
      useClass: HibpBreachedPasswordChecker,
    },
    PasswordPolicy,
  ],
  // Auth reads users only through USER_AUTH_READER, changes them only through
  // USER_ACCOUNT_WRITER (recovery, verification) and USER_PASSWORD_REHASHER.
  // PasswordPolicy is the check for any other place that sets a password.
  // USER_PROVISIONER creates the user of a first social login
  exports: [
    USER_AUTH_READER,
    USER_ACCOUNT_WRITER,
    USER_PASSWORD_REHASHER,
    USER_PROVISIONER,
    PASSWORD_HASHER,
    PasswordPolicy,
  ],
})
export class UsersModule {}
