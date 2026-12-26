import type { DataRow, DataStoreAdapter, FindManyOptions, QueryFilter } from './types';
import { ALL_TABLES } from './schema';
import type { TableSpec } from './schema/phase1';
import { AppError } from '../lib/errors';
import { SECURITY_LIMITS } from '@retail/shared';

type StoredRow = DataRow & { ROWID: string; CREATEDTIME: string; MODIFIEDTIME: string };

/**
 * Schema-validating in-memory DataStore adapter for automated unit/integration tests ONLY.
 * Strictly forbidden when NODE_ENV === 'production'.
 */
export class MemoryDataStoreAdapter implements DataStoreAdapter {
  public readonly mode = 'memory' as const;
  private readonly tables = new Map<string, StoredRow[]>();
  private readonly specs = new Map<string, TableSpec>();
  private nextRowId = 1000001;

  constructor(extraSpecs: TableSpec[] = []) {
    for (const spec of [...ALL_TABLES, ...extraSpecs]) {
      this.specs.set(spec.table_name, spec);
      this.tables.set(spec.table_name, []);
    }
  }

  private getTable(table: string): StoredRow[] {
    let rows = this.tables.get(table);
    if (!rows) {
      throw new Error(`Unknown Data Store table in memory adapter: "${table}"`);
    }
    return rows;
  }

  private validateAndCheckUnique(table: string, row: DataRow, ignoreRowId?: string): void {
    const spec = this.specs.get(table);
    if (!spec) return;
    const existing = this.getTable(table);

    for (const col of spec.columns) {
      const val = row[col.column_name];
      if (col.is_mandatory && (val === undefined || val === null || val === '')) {
        throw new AppError('VALIDATION_ERROR', `Missing mandatory column ${table}.${col.column_name}`);
      }
      if (col.data_type === 'varchar' && typeof val === 'string' && col.max_length && val.length > col.max_length) {
        throw new AppError('VALIDATION_ERROR', `Column ${table}.${col.column_name} exceeds max_length ${col.max_length}`);
      }
      if (col.is_unique && val !== undefined && val !== null && val !== '') {
        const collision = existing.find((r) => r.ROWID !== ignoreRowId && r[col.column_name] === val);
        if (collision) {
          throw new AppError('CONFLICT', `Duplicate value for unique column ${table}.${col.column_name}`);
        }
      }
    }
  }

  async insertRow<T extends object = DataRow>(table: string, data: T): Promise<T & { ROWID: string }> {
    const rows = this.getTable(table);
    this.validateAndCheckUnique(table, data as DataRow);
    const now = new Date().toISOString();
    const stored: StoredRow = {
      ...(data as DataRow),
      ROWID: String(this.nextRowId++),
      CREATEDTIME: now,
      MODIFIEDTIME: now,
    };
    rows.push(stored);
    return { ...stored } as unknown as T & { ROWID: string };
  }

  async insertRows<T extends object = DataRow>(table: string, rows: T[]): Promise<Array<T & { ROWID: string }>> {
    const results: Array<T & { ROWID: string }> = [];
    for (const row of rows) {
      results.push(await this.insertRow(table, row));
    }
    return results;
  }

  private matches(row: StoredRow, where: QueryFilter[]): boolean {
    return where.every((w) => {
      const actual = row[w.column];
      const op = w.op ?? '=';
      switch (op) {
        case '=': return actual === w.value;
        case '!=': return actual !== w.value;
        case '>': return actual !== null && actual !== undefined && actual > w.value;
        case '>=': return actual !== null && actual !== undefined && actual >= w.value;
        case '<': return actual !== null && actual !== undefined && actual < w.value;
        case '<=': return actual !== null && actual !== undefined && actual <= w.value;
        default: return false;
      }
    });
  }

  async findMany<T extends object = DataRow>(table: string, options: FindManyOptions = {}): Promise<Array<T & { ROWID: string }>> {
    let rows = this.getTable(table).filter((r) => !options.where || this.matches(r, options.where));
    if (options.orderBy) {
      const { column, direction = 'DESC' } = options.orderBy;
      rows = [...rows].sort((a, b) => {
        const av = a[column] ?? '';
        const bv = b[column] ?? '';
        if (av === bv) return 0;
        const cmp = av < bv ? -1 : 1;
        return direction === 'ASC' ? cmp : -cmp;
      });
    }
    const offset = Math.max(0, options.offset ?? 0);
    const limit = Math.min(Math.max(1, options.limit ?? SECURITY_LIMITS.ZCQL_MAX_ROWS), SECURITY_LIMITS.ZCQL_MAX_ROWS);
    return rows.slice(offset, offset + limit).map((r) => ({ ...r }) as unknown as T & { ROWID: string });
  }

  async findOne<T extends object = DataRow>(table: string, where: QueryFilter[]): Promise<(T & { ROWID: string }) | null> {
    const found = await this.findMany<T>(table, { where, limit: 1 });
    return found[0] ?? null;
  }

  async count(table: string, where: QueryFilter[] = []): Promise<number> {
    return this.getTable(table).filter((r) => where.length === 0 || this.matches(r, where)).length;
  }

  async updateByRowId<T extends object = DataRow>(table: string, rowId: string, patch: Partial<T>): Promise<T & { ROWID: string }> {
    const rows = this.getTable(table);
    const idx = rows.findIndex((r) => r.ROWID === rowId);
    if (idx === -1) {
      throw new AppError('NOT_FOUND', `Record ${rowId} not found in ${table}`);
    }
    const merged: StoredRow = {
      ...rows[idx],
      ...(patch as DataRow),
      ROWID: rowId,
      MODIFIEDTIME: new Date().toISOString(),
    };
    this.validateAndCheckUnique(table, merged, rowId);
    rows[idx] = merged;
    return { ...merged } as unknown as T & { ROWID: string };
  }
}
