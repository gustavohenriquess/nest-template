import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import { Public } from './public.decorator';
import { ApiKeyGuard } from '../guards/api-key.guard';

export const API_KEY_ENV_KEY = 'apiKeyEnvKey';

export const ApiKey = (envVarName: string) =>
  applyDecorators(
    Public(),
    SetMetadata(API_KEY_ENV_KEY, envVarName),
    UseGuards(ApiKeyGuard),
    ApiHeader({
      name: 'x-api-key',
      description: `Static infrastructure API key configured via ${envVarName}`,
      required: true,
    }),
  );
