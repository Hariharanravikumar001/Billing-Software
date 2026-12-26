import type { DataStoreAdapter } from '../../db/types';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';

export async function ensureDefaultWarehouse(
  store: DataStoreAdapter,
  tenantId: string,
  branchId: string,
): Promise<{ warehouse_id: string; branch_id: string; code: string }> {
  const existing = await store.findOne<{ warehouse_id: string; branch_id: string; code: string }>('warehouses', [
    { column: 'tenant_id', value: tenantId },
    { column: 'branch_id', value: branchId },
  ]);
  if (existing) return existing;

  const created = await store.insertRow('warehouses', {
    warehouse_id: makeId('wh'),
    tenant_id: tenantId,
    tenant_key: `${tenantId}::WH-${branchId.slice(-6).toUpperCase()}`,
    branch_id: branchId,
    name: 'Main Store Warehouse',
    code: `WH-${branchId.slice(-6).toUpperCase()}`,
    is_default: true,
    status: 'active',
    created_at: nowIso(),
  });
  return created as { warehouse_id: string; branch_id: string; code: string };
}

export interface StockMoveInput {
  tenantId: string;
  warehouseId: string;
  branchId: string;
  productId: string;
  batchId?: string;
  movementType: 'opening' | 'purchase_receipt' | 'sale' | 'sale_return' | 'adjustment' | 'transfer_in' | 'transfer_out' | 'wastage' | 'reservation';
  qtyDeltaBps: number;
  unitCostPaise: number;
  referenceType: string;
  referenceId: string;
  reason?: string;
  actorUserId: string;
  allowNegative?: boolean;
}

/**
 * Authoritative stock ledger + balance updater.
 * Always appends an immutable stock_ledger entry before returning.
 */
export async function applyStockMovement(store: DataStoreAdapter, input: StockMoveInput): Promise<{ balanceAfterBps: number; ledgerId: string }> {
  const tenantKey = `${input.tenantId}::${input.warehouseId}::${input.productId}`;
  const existing = await store.findOne<{
    ROWID: string;
    on_hand_bps: number;
    reserved_bps: number;
    avg_cost_paise: number;
    version: number;
  }>('stock_balances', [{ column: 'tenant_key', value: tenantKey }]);

  const currentOnHand = Number(existing?.on_hand_bps ?? 0);
  const currentReserved = Number(existing?.reserved_bps ?? 0);
  const nextOnHand = currentOnHand + input.qtyDeltaBps;

  if (!input.allowNegative && input.qtyDeltaBps < 0 && nextOnHand - currentReserved < 0) {
    throw new AppError(
      'CONFLICT',
      `Insufficient available stock for product ${input.productId}. Available: ${(currentOnHand - currentReserved) / 1000}`,
    );
  }

  let nextAvgCost = Number(existing?.avg_cost_paise ?? input.unitCostPaise);
  if (input.qtyDeltaBps > 0 && currentOnHand + input.qtyDeltaBps > 0 && input.unitCostPaise > 0) {
    const prevValue = BigInt(Math.max(0, currentOnHand)) * BigInt(Math.max(0, nextAvgCost));
    const addValue = BigInt(input.qtyDeltaBps) * BigInt(input.unitCostPaise);
    const totalQty = BigInt(Math.max(0, currentOnHand) + input.qtyDeltaBps);
    nextAvgCost = Number((prevValue + addValue) / totalQty);
  }

  const now = nowIso();
  if (existing) {
    await store.updateByRowId('stock_balances', existing.ROWID, {
      on_hand_bps: nextOnHand,
      avg_cost_paise: nextAvgCost,
      version: Number(existing.version ?? 1) + 1,
      updated_at: now,
    });
  } else {
    await store.insertRow('stock_balances', {
      balance_id: makeId('bal'),
      tenant_id: input.tenantId,
      tenant_key: tenantKey,
      warehouse_id: input.warehouseId,
      branch_id: input.branchId,
      product_id: input.productId,
      on_hand_bps: nextOnHand,
      reserved_bps: 0,
      damaged_bps: 0,
      avg_cost_paise: nextAvgCost,
      version: 1,
      updated_at: now,
    });
  }

  const ledgerId = makeId('stl');
  await store.insertRow('stock_ledger', {
    ledger_id: ledgerId,
    tenant_id: input.tenantId,
    warehouse_id: input.warehouseId,
    branch_id: input.branchId,
    product_id: input.productId,
    batch_id: input.batchId ?? '',
    movement_type: input.movementType,
    qty_delta_bps: input.qtyDeltaBps,
    balance_after_bps: nextOnHand,
    unit_cost_paise: input.unitCostPaise,
    reference_type: input.referenceType,
    reference_id: input.referenceId,
    reason: input.reason ?? '',
    actor_user_id: input.actorUserId,
    created_at: now,
  });

  return { balanceAfterBps: nextOnHand, ledgerId };
}

/**
 * FEFO (First Expiry, First Out) batch selector.
 */
export async function consumeFefoBatch(
  store: DataStoreAdapter,
  tenantId: string,
  warehouseId: string,
  productId: string,
  qtyBps: number,
): Promise<string> {
  const batches = await store.findMany<{
    ROWID: string;
    batch_id: string;
    expiry_date?: string;
    remaining_bps: number;
    status: string;
  }>('product_batches', {
    where: [
      { column: 'tenant_id', value: tenantId },
      { column: 'warehouse_id', value: warehouseId },
      { column: 'product_id', value: productId },
    ],
    limit: 100,
  });

  const active = batches
    .filter((b) => b.status === 'active' && Number(b.remaining_bps) > 0)
    .sort((a, b) => (a.expiry_date || '9999-12-31').localeCompare(b.expiry_date || '9999-12-31'));

  if (active.length === 0) return '';

  let remainingToDeduct = qtyBps;
  let primaryBatchId = '';
  for (const batch of active) {
    if (remainingToDeduct <= 0) break;
    const avail = Number(batch.remaining_bps);
    const take = Math.min(avail, remainingToDeduct);
    const left = avail - take;
    await store.updateByRowId('product_batches', batch.ROWID, {
      remaining_bps: left,
      status: left === 0 ? 'depleted' : 'active',
    });
    if (!primaryBatchId) primaryBatchId = batch.batch_id;
    remainingToDeduct -= take;
  }
  return primaryBatchId;
}
