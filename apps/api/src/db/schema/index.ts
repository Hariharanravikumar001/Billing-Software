import { PHASE1_TABLES, type TableSpec } from './phase1';
import { PHASE2_TABLES } from './phase2';
import { PHASE3_TABLES } from './phase3';
import { PHASE4_TO_9_TABLES } from './phase4to9';

export const ALL_TABLES: TableSpec[] = [
  ...PHASE1_TABLES,
  ...PHASE2_TABLES,
  ...PHASE3_TABLES,
  ...PHASE4_TO_9_TABLES,
];

export { PHASE1_TABLES, PHASE2_TABLES, PHASE3_TABLES, PHASE4_TO_9_TABLES };
