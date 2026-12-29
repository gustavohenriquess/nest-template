import { type PinoLogger } from 'nestjs-pino';
import { Storage, type Bucket } from '@google-cloud/storage';

export class StorageService {
  private storage: Storage;

  // Built by a factory provider, so the logger comes from the factory
  constructor(
    projectId: string,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(StorageService.name);
    this.storage = new Storage({ projectId });
    this.logger.info(`StorageService initialized for project: ${projectId}`);
  }

  async getBucket(bucketName: string): Promise<Bucket> {
    return await Promise.resolve(this.storage.bucket(bucketName));
  }

  async listBuckets() {
    try {
      const [buckets] = await this.storage.getBuckets();
      return buckets;
    } catch (error) {
      this.logger.error({ err: error }, `Error listing buckets`);
      throw error;
    }
  }

  async uploadFile(
    bucketName: string,
    destFileName: string,
    fileBuffer: Buffer,
  ) {
    try {
      const bucket = this.storage.bucket(bucketName);
      const file = bucket.file(destFileName);
      await file.save(fileBuffer);
      this.logger.info(`File ${destFileName} uploaded to ${bucketName}.`);
    } catch (error) {
      this.logger.error(
        { err: error },
        `Error uploading file to ${bucketName}`,
      );
      throw error;
    }
  }

  async downloadFile(bucketName: string, fileName: string): Promise<Buffer> {
    try {
      const [content] = await this.storage
        .bucket(bucketName)
        .file(fileName)
        .download();
      this.logger.info(`File ${fileName} downloaded from ${bucketName}.`);
      return content;
    } catch (error) {
      this.logger.error(
        { err: error },
        `Error downloading file ${fileName} from ${bucketName}`,
      );
      throw error;
    }
  }

  async deleteFile(bucketName: string, fileName: string) {
    try {
      await this.storage.bucket(bucketName).file(fileName).delete();
      this.logger.info(`File ${fileName} deleted from ${bucketName}.`);
    } catch (error) {
      this.logger.error(
        { err: error },
        `Error deleting file from ${bucketName}`,
      );
      throw error;
    }
  }
}
