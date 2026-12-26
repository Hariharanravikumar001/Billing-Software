/**
 * Offline sync worker contract for Windows Desktop POS.
 * Pushes queued operations in order with idempotency keys & exponential backoff.
 */
export interface QueuedOperation {
  operationId: string;
  entityType: 'sale' | 'cash_movement' | 'stock_count';
  localTimestamp: string;
  payload: Record<string, unknown>;
}

export async function pushSyncBatch(params: {
  apiBaseUrl: string;
  bearerToken: string;
  deviceId: string;
  operations: QueuedOperation[];
}): Promise<{ processed: number; results: Array<{ operationId: string; status: string }> }> {
  const res = await fetch(`${params.apiBaseUrl}/api/v1/sync/push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.bearerToken}`,
    },
    body: JSON.stringify({
      deviceId: params.deviceId,
      operations: params.operations,
    }),
  });
  if (!res.ok) {
    throw new Error(`Sync push failed with HTTP ${res.status}`);
  }
  const json = (await res.json()) as { data: { processed: number; results: Array<{ operationId: string; status: string }> } };
  return json.data;
}

export function nextBackoffMs(retryCount: number): number {
  const steps = [5_000, 30_000, 120_000, 600_000];
  return steps[Math.min(retryCount, steps.length - 1)];
}
