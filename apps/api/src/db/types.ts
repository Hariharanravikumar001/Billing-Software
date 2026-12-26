export type DataRow = Record<string, string | number | boolean | null | undefined>;

export interface QueryFilter {
  column: string;
  op?: '=' | '!=' | '>' | '>=' | '<' | '<=';
  value: string | number | boolean;
}

export interface FindManyOptions {
  where?: QueryFilter[];
  orderBy?: { column: string; direction?: 'ASC' | 'DESC' };
  offset?: number;
  limit?: number;
  columns?: string[];
}

export interface DataStoreAdapter {
  readonly mode: 'catalyst' | 'memory';
  insertRow<T extends object = DataRow>(table: string, data: T): Promise<T & { ROWID: string }>;
  insertRows<T extends object = DataRow>(table: string, rows: T[]): Promise<Array<T & { ROWID: string }>>;
  findMany<T extends object = DataRow>(table: string, options?: FindManyOptions): Promise<Array<T & { ROWID: string }>>;
  findOne<T extends object = DataRow>(table: string, where: QueryFilter[]): Promise<(T & { ROWID: string }) | null>;
  count(table: string, where?: QueryFilter[]): Promise<number>;
  updateByRowId<T extends object = DataRow>(table: string, rowId: string, patch: Partial<T>): Promise<T & { ROWID: string }>;
}
