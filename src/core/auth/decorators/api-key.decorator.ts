import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiSecurity } from '@nestjs/swagger';
import { Public } from './public.decorator';

export const API_KEY_ENV_KEY = 'apiKeyEnvKey';
export const API_KEY_SECURITY_NAME = 'api-key';

// Metadata only: the global ApiKeyGuard, registered by AuthModule, enforces it
export const ApiKey = (envVarName: string) =>
  applyDecorators(
    Public(),
    SetMetadata(API_KEY_ENV_KEY, envVarName),
    ApiSecurity(API_KEY_SECURITY_NAME),
  );
