import { type INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_KEY_SECURITY_NAME } from '@/core/auth/decorators/api-key.decorator';

/**
 * Serves the OpenAPI docs at /docs. Swagger exposes every route and contract,
 * so it stays off in production.
 */
export function setupSwagger(
  app: INestApplication,
  nodeEnv: string | undefined,
): void {
  if (nodeEnv === 'production') return;

  const config = new DocumentBuilder()
    .setTitle('NestJS Enterprise Template')
    .setDescription(
      'API documentation for the enterprise-ready NestJS template.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addCookieAuth('accessToken')
    .addApiKey(
      { type: 'apiKey', name: 'x-api-key', in: 'header' },
      API_KEY_SECURITY_NAME,
    )
    .addTag('Health', 'System health and integration monitoring')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });
}
