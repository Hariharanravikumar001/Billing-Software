import type { DataRow, DataStoreAdapter, FindManyOptions, QueryFilter } from './types';
import { assertIdentifier, buildSelectQuery, zcqlValue } from '../lib/zcql';
import { AppError } from '../lib/errors';

interface CatalystAppLike {
  datastore(): {
    table(name: string): {
      insertRow(row: DataRow): Promise<DataRow & { ROWID: string | number }>;
      insertRows(rows: DataRow[]): Promise<Array<DataRow & { ROWID: string | number }>>;
      updateRow(row: DataRow & { ROWID: string }): Promise<DataRow & { ROWID: string | number }>;
    };
  };
  zcql(): {
    executeZCQLQuery(query: string): Promise<Array<Record<string, DataRow & { ROWID: string | number }>>>;
  };
}

function normalizeRow<T extends DataRow>(row: DataRow & { ROWID: string | number }): T & { ROWID: string } {
  return { ...row, ROWID: String(row.ROWID) } as T & { ROWID: string };
}

function stripNullish(data: DataRow): DataRow {
  const out: DataRow = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export class CatalystDataStoreAdapter implements DataStoreAdapter {
  public readonly mode = 'catalyst' as const;

  constructor(private readonly catalystApp: CatalystAppLike) {}

  async insertRow<T extends object = DataRow>(table: string, data: T): Promise<T & { ROWID: string }> {
    try {
      const inserted = await this.catalystApp.datastore().table(assertIdentifier(table)).insertRow(stripNullish(data as DataRow));
      return normalizeRow<DataRow>(inserted) as unknown as T & { ROWID: string };
    } catch (err) {
      throw this.mapError(err);
    }
  }

  async insertRows<T extends object = DataRow>(table: string, rows: T[]): Promise<Array<T & { ROWID: string }>> {
    if (rows.length === 0) return [];
    try {
      const inserted = await this.catalystApp
        .datastore()
        .table(assertIdentifier(table))
        .insertRows(rows.map((r) => stripNullish(r as DataRow)));
      return inserted.map((r) => normalizeRow<DataRow>(r) as unknown as T & { ROWID: string });
    } catch (err) {
      throw this.mapError(err);
    }
  }

  async findMany<T extends object = DataRow>(table: string, options: FindManyOptions = {}): Promise<Array<T & { ROWID: string }>> {
    const safeTable = assertIdentifier(table);
    const query = buildSelectQuery({
      table: safeTable,
      columns: options.columns,
      where: options.where,
      orderBy: options.orderBy,
      offset: options.offset,
      limit: options.limit,
    });
    const rows = await this.catalystApp.zcql().executeZCQLQuery(query);
    return rows.map((entry) => {
      const unwrapped = entry[safeTable] ?? Object.values(entry)[0];
      return normalizeRow<DataRow>(unwrapped) as unknown as T & { ROWID: string };
    });
  }

  async findOne<T extends object = DataRow>(table: string, where: QueryFilter[]): Promise<(T & { ROWID: string }) | null> {
    const rows = await this.findMany<T>(table, { where, limit: 1 });
    return rows[0] ?? null;
  }

  async count(table: string, where: QueryFilter[] = []): Promise<number> {
    const safeTable = assertIdentifier(table);
    let query = `SELECT COUNT(ROWID) FROM ${safeTable}`;
    if (where.length > 0) {
      const clauses = where.map((w) => `${assertIdentifier(w.column)} ${w.op ?? '='} ${zcqlValue(w.value)}`);
      query += ` WHERE ${clauses.join(' AND ')}`;
    }
    const rows = await this.catalystApp.zcql().executeZCQLQuery(query);
    if (!rows[0]) return 0;
    const unwrapped = rows[0][safeTable] ?? Object.values(rows[0])[0];
    const raw = Object.values(unwrapped)[0];
    return Number(raw ?? 0);
  }

  async updateByRowId<T extends object = DataRow>(table: string, rowId: string, patch: Partial<T>): Promise<T & { ROWID: string }> {
    try {
      const updated = await this.catalystApp
        .datastore()
        .table(assertIdentifier(table))
        .updateRow({ ...stripNullish(patch as DataRow), ROWID: rowId });
      return normalizeRow<DataRow>(updated) as unknown as T & { ROWID: string };
    } catch (err) {
      throw this.mapError(err);
    }
  }

  private mapError(err: unknown): Error {
    const message = err instanceof Error ? err.message : String(err);
    if (/DUPLICATE_VALUE|unique/i.test(message)) {
      return new AppError('CONFLICT', 'A record with the same unique identifier already exists.');
    }
    return err instanceof Error ? err : new Error(message);
  }
}
