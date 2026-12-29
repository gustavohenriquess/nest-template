export interface IPrismaService {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  // Allow access to the PrismaClient dynamic model properties
  [key: string]: any;
}
