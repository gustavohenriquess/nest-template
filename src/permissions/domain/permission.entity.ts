export class Permission {
  id!: string;
  name!: string;
  description?: string | null;
  createdAt?: Date;
  updatedAt?: Date;

  // Copies only the known fields, so extra input (e.g. permissionIds or a
  // raw Prisma row) never lands on the entity
  constructor({
    id,
    name,
    description,
    createdAt,
    updatedAt,
  }: Partial<Permission>) {
    Object.assign(this, { id, name, description, createdAt, updatedAt });
  }
}
