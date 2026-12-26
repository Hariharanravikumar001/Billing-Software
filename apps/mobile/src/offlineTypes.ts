export interface MobileOfflineQueueItem {
  operationId: string;
  deviceId: string;
  entityType: 'sale' | 'cash_movement' | 'stock_count';
  localTimestamp: string;
  payloadJson: string;
  syncStatus: 'pending' | 'synced' | 'conflict';
}
