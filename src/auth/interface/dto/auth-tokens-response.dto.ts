import { ApiProperty } from '@nestjs/swagger';

export class AuthTokensResponseDto {
  @ApiProperty({ description: 'JWT access token (15 minutes)' })
  accessToken!: string;

  @ApiProperty({ description: 'Opaque refresh token (7 days, single use)' })
  refreshToken!: string;
}
