import type { Mock } from 'vitest';
import { type PinoLogger } from 'nestjs-pino';
import { StorageService } from './storage.service';

vi.mock('@google-cloud/storage', () => {
  return {
    Storage: vi.fn(function () {
      return {
        bucket: vi.fn().mockReturnValue({
          file: vi.fn().mockReturnValue({
            save: vi.fn(),
            download: vi.fn(),
            delete: vi.fn(),
          }),
        }),
        getBuckets: vi.fn(),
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

describe('StorageService', () => {
  let service: StorageService;
  let storageMock: { bucket: Mock; getBuckets: Mock };
  const projectId = 'test-project';

  beforeEach(() => {
    service = new StorageService(projectId, mockLogger);
    storageMock = (service as unknown as { storage: typeof storageMock })
      .storage;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getBucket', () => {
    it('should return a bucket instance', async () => {
      const bucketName = 'test-bucket';
      const bucketMock = { name: bucketName };
      storageMock.bucket.mockReturnValue(bucketMock);

      const result = await service.getBucket(bucketName);

      expect(result).toBe(bucketMock);
      expect(storageMock.bucket).toHaveBeenCalledWith(bucketName);
    });
  });

  describe('listBuckets', () => {
    it('should list all buckets', async () => {
      const bucketMocks = [{ name: 'b1' }, { name: 'b2' }];
      storageMock.getBuckets.mockResolvedValue([bucketMocks]);

      const result = await service.listBuckets();

      expect(result).toBe(bucketMocks);
      expect(storageMock.getBuckets).toHaveBeenCalled();
    });

    it('should throw error if listing fails', async () => {
      const error = new Error('Listing failed');
      storageMock.getBuckets.mockRejectedValue(error);

      await expect(service.listBuckets()).rejects.toThrow(error);
    });

    it('should throw handled string error if listing fails', async () => {
      storageMock.getBuckets.mockRejectedValue('String error');

      await expect(service.listBuckets()).rejects.toBe('String error');
    });
  });

  describe('uploadFile', () => {
    it('should upload a file to a bucket', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const buffer = Buffer.from('hello');
      const fileMock = { save: vi.fn().mockResolvedValue({}) };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      await service.uploadFile(bucketName, fileName, buffer);

      expect(storageMock.bucket).toHaveBeenCalledWith(bucketName);
      expect(bucketMock.file).toHaveBeenCalledWith(fileName);
      expect(fileMock.save).toHaveBeenCalledWith(buffer);
    });

    it('should throw error if upload fails', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const buffer = Buffer.from('hello');
      const error = new Error('Upload failed');
      const fileMock = { save: vi.fn().mockRejectedValue(error) };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      await expect(
        service.uploadFile(bucketName, fileName, buffer),
      ).rejects.toThrow(error);
    });

    it('should throw handled string error if upload fails', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const buffer = Buffer.from('hello');
      const fileMock = { save: vi.fn().mockRejectedValue('String error') };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      await expect(
        service.uploadFile(bucketName, fileName, buffer),
      ).rejects.toBe('String error');
    });
  });

  describe('downloadFile', () => {
    it('should download a file as a Buffer', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const buffer = Buffer.from('hello');
      const fileMock = { download: vi.fn().mockResolvedValue([buffer]) };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      const result = await service.downloadFile(bucketName, fileName);

      expect(result).toBe(buffer);
      expect(storageMock.bucket).toHaveBeenCalledWith(bucketName);
      expect(bucketMock.file).toHaveBeenCalledWith(fileName);
    });

    it('should throw error if download fails', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const error = new Error('Download failed');
      const fileMock = { download: vi.fn().mockRejectedValue(error) };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      await expect(service.downloadFile(bucketName, fileName)).rejects.toThrow(
        error,
      );
    });

    it('should throw handled string error if download fails', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const fileMock = {
        download: vi.fn().mockRejectedValue('String error'),
      };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      await expect(service.downloadFile(bucketName, fileName)).rejects.toBe(
        'String error',
      );
    });
  });

  describe('deleteFile', () => {
    it('should delete a file from a bucket', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const fileMock = { delete: vi.fn().mockResolvedValue({}) };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      await service.deleteFile(bucketName, fileName);

      expect(storageMock.bucket).toHaveBeenCalledWith(bucketName);
      expect(bucketMock.file).toHaveBeenCalledWith(fileName);
      expect(fileMock.delete).toHaveBeenCalled();
    });

    it('should throw error if deletion fails', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const error = new Error('Deletion failed');
      const fileMock = { delete: vi.fn().mockRejectedValue(error) };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      await expect(service.deleteFile(bucketName, fileName)).rejects.toThrow(
        error,
      );
    });

    it('should throw handled string error if deletion fails', async () => {
      const bucketName = 'test-bucket';
      const fileName = 'test.txt';
      const fileMock = { delete: vi.fn().mockRejectedValue('String error') };
      const bucketMock = { file: vi.fn().mockReturnValue(fileMock) };
      storageMock.bucket.mockReturnValue(bucketMock);

      await expect(service.deleteFile(bucketName, fileName)).rejects.toBe(
        'String error',
      );
    });
  });
});
