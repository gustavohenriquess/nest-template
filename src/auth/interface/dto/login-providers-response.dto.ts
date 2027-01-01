import { ApiProperty } from '@nestjs/swagger';
import { LOGIN_METHODS, type LoginMethod } from '@/auth/domain/oidc';

export class LoginProvidersResponseDto {
  @ApiProperty({
    description:
      'Enabled login methods (feature flags AUTH_PASSWORD_LOGIN_ENABLED and OIDC_<PROVIDER>_ENABLED)',
    enum: LOGIN_METHODS,
    isArray: true,
    example: ['password', 'google'],
  })
  providers!: LoginMethod[];
}
