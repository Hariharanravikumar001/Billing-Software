import { describe, expect, it } from 'vitest';
import { assertIdentifier, buildSelectQuery, clampPagination, zcqlValue } from '../lib/zcql';

describe('ZCQL query safety', () => {
  it('rejects unsafe identifiers', () => {
    expect(() => assertIdentifier('tenants; DROP TABLE tenants')).toThrow();
    expect(assertIdentifier('tenant_id')).toBe('tenant_id');
  });

  it('escapes single quotes and backslashes', () => {
    expect(zcqlValue("O'Reilly's Shop")).toBe("'O''Reilly''s Shop'");
    expect(zcqlValue('a\\b')).toBe("'a\\\\b'");
  });

  it('clamps pagination safely under ZCQL 300-row ceiling', () => {
    expect(clampPagination(1, 9999)).toEqual({ page: 1, limit: 100, offset: 0 });
    expect(clampPagination(3, 25)).toEqual({ page: 3, limit: 25, offset: 50 });
  });

  it('builds bounded SELECT queries with max 30 columns', () => {
    const q = buildSelectQuery({
      table: 'tenants',
      columns: ['tenant_id', 'shop_name'],
      where: [{ column: 'tenant_id', value: "ten_1' OR 1=1" }],
      offset: 0,
      limit: 500,
    });
    expect(q).toBe("SELECT tenant_id, shop_name FROM tenants WHERE tenant_id = 'ten_1'' OR 1=1' LIMIT 0, 300");
  });
});
