import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiSecurity } from '@nestjs/swagger';
import { Public } from './public.decorator';
import { ApiKeyGuard } from '../guards/api-key.guard';

export const API_KEY_ENV_KEY = 'apiKeyEnvKey';
export const API_KEY_SECURITY_NAME = 'api-key';

export const ApiKey = (envVarName: string) =>
  applyDecorators(
    Public(),
    SetMetadata(API_KEY_ENV_KEY, envVarName),
    UseGuards(ApiKeyGuard),
    ApiSecurity(API_KEY_SECURITY_NAME),
  );
