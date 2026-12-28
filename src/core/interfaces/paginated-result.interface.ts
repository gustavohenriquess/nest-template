export interface PaginatedResult<T> {
  items: T[];
  total: number;
}

/** Sort of a paginated list. `sortBy` comes from the resource whitelist. */
export interface ListSort<F extends string = string> {
  sortBy: F;
  sortOrder: 'asc' | 'desc';
}
