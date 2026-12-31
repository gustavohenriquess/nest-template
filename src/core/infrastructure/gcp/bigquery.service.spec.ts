import type { Mock } from 'vitest';
import { type PinoLogger } from 'nestjs-pino';
import { BigQueryService } from './bigquery.service';

vi.mock('@google-cloud/bigquery', () => {
  return {
    BigQuery: vi.fn(function () {
      return {
        createDataset: vi.fn(),
        dataset: vi.fn().mockReturnValue({
          table: vi.fn().mockReturnValue({
            insert: vi.fn(),
          }),
        }),
        query: vi.fn(),
      };
    }),
  };
});

const mockLogger = {
  setContext: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
} as unknown as PinoLogger;

describe('BigQueryService', () => {
  let service: BigQueryService;
  let bigqueryMock: {
    createDataset: Mock;
    dataset: Mock;
    query: Mock;
  };
  const projectId = 'test-project';

  beforeEach(() => {
    service = new BigQueryService(projectId, mockLogger);
    bigqueryMock = (service as unknown as { bigquery: typeof bigqueryMock })
      .bigquery;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createDataset', () => {
    it('should create a dataset', async () => {
      const datasetId = 'test-dataset';
      const datasetMock = { id: datasetId };
      bigqueryMock.createDataset.mockResolvedValue([datasetMock]);

      const result = await service.createDataset(datasetId);

      expect(result).toBe(datasetMock);
      expect(bigqueryMock.createDataset).toHaveBeenCalledWith(datasetId);
    });

    it('should throw error if creation fails', async () => {
      const datasetId = 'test-dataset';
      const error = new Error('Creation failed');
      bigqueryMock.createDataset.mockRejectedValue(error);

      await expect(service.createDataset(datasetId)).rejects.toThrow(error);
    });

    it('should throw handled string error if creation fails', async () => {
      const datasetId = 'test-dataset';
      bigqueryMock.createDataset.mockRejectedValue('String error');

      await expect(service.createDataset(datasetId)).rejects.toBe(
        'String error',
      );
    });
  });

  describe('getDataset', () => {
    it('should return a dataset instance', async () => {
      const datasetId = 'test-dataset';
      const datasetMock = { id: datasetId };
      bigqueryMock.dataset.mockReturnValue(datasetMock);

      const result = await service.getDataset(datasetId);

      expect(result).toBe(datasetMock);
      expect(bigqueryMock.dataset).toHaveBeenCalledWith(datasetId);
    });
  });

  describe('query', () => {
    it('should execute a query and return rows', async () => {
      const sql = 'SELECT * FROM table';
      const rows = [{ id: 1 }];
      bigqueryMock.query.mockResolvedValue([rows]);

      const result = await service.query(sql);

      expect(result).toBe(rows);
      expect(bigqueryMock.query).toHaveBeenCalledWith(sql);
    });

    it('should throw error if query fails', async () => {
      const sql = 'SELECT * FROM table';
      const error = new Error('Query failed');
      bigqueryMock.query.mockRejectedValue(error);

      await expect(service.query(sql)).rejects.toThrow(error);
    });

    it('should throw handled string error if query fails', async () => {
      const sql = 'SELECT * FROM table';
      bigqueryMock.query.mockRejectedValue('String error');

      await expect(service.query(sql)).rejects.toBe('String error');
    });
  });

  describe('insertRows', () => {
    it('should insert rows into a table', async () => {
      const datasetId = 'test-dataset';
      const tableId = 'test-table';
      const rows = [{ id: 1 }];
      const tableMock = { insert: vi.fn().mockResolvedValue([{}]) };
      const datasetMock = { table: vi.fn().mockReturnValue(tableMock) };
      bigqueryMock.dataset.mockReturnValue(datasetMock);

      await service.insertRows(datasetId, tableId, rows);

      expect(bigqueryMock.dataset).toHaveBeenCalledWith(datasetId);
      expect(datasetMock.table).toHaveBeenCalledWith(tableId);
      expect(tableMock.insert).toHaveBeenCalledWith(rows);
    });

    it('should throw error if insertion fails', async () => {
      const datasetId = 'test-dataset';
      const tableId = 'test-table';
      const rows = [{ id: 1 }];
      const error = new Error('Insertion failed');
      const tableMock = { insert: vi.fn().mockRejectedValue(error) };
      const datasetMock = { table: vi.fn().mockReturnValue(tableMock) };
      bigqueryMock.dataset.mockReturnValue(datasetMock);

      await expect(
        service.insertRows(datasetId, tableId, rows),
      ).rejects.toThrow(error);
    });

    it('should throw handled string error if insertion fails', async () => {
      const datasetId = 'test-dataset';
      const tableId = 'test-table';
      const rows = [{ id: 1 }];
      const tableMock = { insert: vi.fn().mockRejectedValue('String error') };
      const datasetMock = { table: vi.fn().mockReturnValue(tableMock) };
      bigqueryMock.dataset.mockReturnValue(datasetMock);

      await expect(service.insertRows(datasetId, tableId, rows)).rejects.toBe(
        'String error',
      );
    });
  });
});
