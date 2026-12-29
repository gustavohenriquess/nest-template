import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AuthTokensResponseDto {
  @ApiProperty({
    description:
      'JWT access token (AUTH_ACCESS_TOKEN_TTL, 15 minutes by default)',
  })
  accessToken!: string;

  @ApiPropertyOptional({
    description:
      'Opaque single-use refresh token (AUTH_REFRESH_TOKEN_TTL, 7 days by default). Returned only when AUTH_REFRESH_TOKEN_IN_BODY=true; otherwise it is only in the HttpOnly refreshToken cookie',
  })
  refreshToken?: string;
}
