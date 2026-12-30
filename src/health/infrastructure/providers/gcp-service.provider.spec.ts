import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { BigQueryService } from '@/core/infrastructure/gcp/bigquery.service';
import { gcpServiceProvider } from './gcp-service.provider';

describe('gcpServiceProvider', () => {
  // A test deletes variables CI may set; restore them for the other tests
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  const info = jest.fn();
  const logger = { setContext: jest.fn(), info } as unknown as PinoLogger;

  const resolve = async (env: Record<string, unknown>) => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        { provide: ConfigService, useValue: new ConfigService(env) },
        { provide: PinoLogger, useValue: logger },
        gcpServiceProvider(BigQueryService, 'BIGQUERY_ENABLED'),
      ],
    }).compile();
    return moduleRef.get<BigQueryService | null>(BigQueryService);
  };

  it('builds the client for the primary project when the flag is on', async () => {
    const service = await resolve({
      BIGQUERY_ENABLED: true,
      GCP_PRIMARY_PROJECT_ID: 'my-project',
    });

    expect(service).toBeInstanceOf(BigQueryService);
    expect(info).toHaveBeenCalledWith(
      'BigQueryService initialized for project: my-project',
    );
  });

  it('resolves to null when the flag is off, so the health check skips it', async () => {
    await expect(resolve({ BIGQUERY_ENABLED: false })).resolves.toBeNull();
  });

  it('fails at boot when the flag is on without a project id', async () => {
    // ConfigService falls back to process.env, which CI may populate
    delete process.env.GCP_PRIMARY_PROJECT_ID;
    await expect(resolve({ BIGQUERY_ENABLED: true })).rejects.toThrow(
      'GCP_PRIMARY_PROJECT_ID',
    );
  });
});
