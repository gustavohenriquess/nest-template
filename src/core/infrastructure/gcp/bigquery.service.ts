import { type PinoLogger } from 'nestjs-pino';
import { BigQuery, type Dataset } from '@google-cloud/bigquery';

export class BigQueryService {
  private bigquery: BigQuery;

  // Built by a factory provider, so the logger comes from the factory
  constructor(
    projectId: string,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BigQueryService.name);
    this.bigquery = new BigQuery({ projectId });
    this.logger.info(`BigQueryService initialized for project: ${projectId}`);
  }

  async createDataset(datasetId: string) {
    try {
      const [dataset] = await this.bigquery.createDataset(datasetId);
      this.logger.info(`Dataset ${dataset.id} created.`);
      return dataset;
    } catch (error) {
      this.logger.error({ err: error }, `Error creating dataset ${datasetId}`);
      throw error;
    }
  }

  async getDataset(datasetId: string): Promise<Dataset> {
    return await Promise.resolve(this.bigquery.dataset(datasetId));
  }

  async query<T = unknown>(query: string): Promise<T[]> {
    try {
      const [rows] = await this.bigquery.query(query);
      return rows as T[];
    } catch (error) {
      this.logger.error({ err: error }, `Error executing query`);
      throw error;
    }
  }

  async insertRows(
    datasetId: string,
    tableId: string,
    rows: Record<string, unknown>[],
  ) {
    try {
      await this.bigquery.dataset(datasetId).table(tableId).insert(rows);
      this.logger.info(`Inserted ${rows.length} rows into ${tableId}`);
    } catch (error) {
      this.logger.error({ err: error }, `Error inserting rows into ${tableId}`);
      throw error;
    }
  }
}
