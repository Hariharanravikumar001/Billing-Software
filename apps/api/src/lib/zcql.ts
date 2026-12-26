import { SECURITY_LIMITS } from '@retail/shared';

const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function assertIdentifier(name: string): string {
  if (!IDENTIFIER_RE.test(name)) {
    throw new Error(`Unsafe ZCQL identifier rejected: "${name}"`);
  }
  return name;
}

export function zcqlValue(val: string | number | boolean): string {
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) throw new Error('Non-finite number in ZCQL value');
    return String(val);
  }
  // Escape backslashes and single quotes; strip NUL bytes
  const sanitized = val.replace(/\0/g, '').replace(/\\/g, '\\\\').replace(/'/g, "''");
  return `'${sanitized}'`;
}

export function clampPagination(pageRaw?: unknown, limitRaw?: unknown): { page: number; limit: number; offset: number } {
  const pageParsed = Number(pageRaw ?? 1);
  const limitParsed = Number(limitRaw ?? SECURITY_LIMITS.DEFAULT_PAGE_SIZE);
  const page = Number.isInteger(pageParsed) && pageParsed >= 1 ? pageParsed : 1;
  const limit = Number.isInteger(limitParsed) && limitParsed >= 1
    ? Math.min(limitParsed, SECURITY_LIMITS.MAX_PAGE_SIZE)
    : SECURITY_LIMITS.DEFAULT_PAGE_SIZE;
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

export interface ZcqlWhereClause {
  column: string;
  op?: '=' | '!=' | '>' | '>=' | '<' | '<=';
  value: string | number | boolean;
}

export function buildSelectQuery(params: {
  table: string;
  columns?: string[];
  where?: ZcqlWhereClause[];
  orderBy?: { column: string; direction?: 'ASC' | 'DESC' };
  offset?: number;
  limit?: number;
}): string {
  const table = assertIdentifier(params.table);
  const cols = params.columns && params.columns.length > 0
    ? params.columns.slice(0, 30).map(assertIdentifier).join(', ')
    : '*';

  let sql = `SELECT ${cols} FROM ${table}`;
  if (params.where && params.where.length > 0) {
    const clauses = params.where.map((w) => {
      const col = assertIdentifier(w.column);
      const op = w.op ?? '=';
      return `${col} ${op} ${zcqlValue(w.value)}`;
    });
    sql += ` WHERE ${clauses.join(' AND ')}`;
  }
  if (params.orderBy) {
    const col = assertIdentifier(params.orderBy.column);
    const dir = params.orderBy.direction === 'ASC' ? 'ASC' : 'DESC';
    sql += ` ORDER BY ${col} ${dir}`;
  }
  const safeLimit = Math.min(Math.max(1, params.limit ?? SECURITY_LIMITS.MAX_PAGE_SIZE), SECURITY_LIMITS.ZCQL_MAX_ROWS);
  const safeOffset = Math.max(0, params.offset ?? 0);
  sql += ` LIMIT ${safeOffset}, ${safeLimit}`;
  return sql;
}
