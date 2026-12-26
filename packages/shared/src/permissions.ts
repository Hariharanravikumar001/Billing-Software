import { DataScope } from './constants';

export interface PermissionDefinition {
  key: string;
  module: string;
  action: string;
  description: string;
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  // Tenant & settings
  { key: 'tenant.view', module: 'tenant', action: 'view', description: 'View shop profile and status' },
  { key: 'settings.view', module: 'settings', action: 'view', description: 'View shop settings and devices' },
  { key: 'settings.manage', module: 'settings', action: 'manage', description: 'Update shop settings and devices' },

  // Branches & registers
  { key: 'branches.view', module: 'branches', action: 'view', description: 'View branches and POS registers' },
  { key: 'branches.manage', module: 'branches', action: 'manage', description: 'Create and update branches and registers' },

  // Employees & roles
  { key: 'employees.view', module: 'employees', action: 'view', description: 'View employees directory' },
  { key: 'employees.manage', module: 'employees', action: 'manage', description: 'Onboard, edit, deactivate employees and issue PINs' },
  { key: 'roles.view', module: 'roles', action: 'view', description: 'View roles and permissions' },
  { key: 'roles.manage', module: 'roles', action: 'manage', description: 'Create custom roles and update permissions' },

  // Audit
  { key: 'audit.view', module: 'audit', action: 'view', description: 'View immutable audit logs' },

  // Products & catalog (Phase 2+)
  { key: 'products.view', module: 'products', action: 'view', description: 'View products and translations' },
  { key: 'products.create', module: 'products', action: 'create', description: 'Create products' },
  { key: 'products.edit', module: 'products', action: 'edit', description: 'Edit products and prices' },
  { key: 'products.archive', module: 'products', action: 'delete', description: 'Archive products' },

  // POS & Sales (Phase 2+)
  { key: 'pos.access', module: 'pos', action: 'view', description: 'Access POS billing counter' },
  { key: 'pos.sell', module: 'pos', action: 'create', description: 'Complete counter sales' },
  { key: 'pos.discount', module: 'pos', action: 'discount', description: 'Apply line or bill discounts' },
  { key: 'pos.override_price', module: 'pos', action: 'override_price', description: 'Override product selling price' },
  { key: 'pos.refund', module: 'pos', action: 'refund', description: 'Issue sales returns and refunds' },
  { key: 'sales.view', module: 'sales', action: 'view', description: 'View sales invoices and returns' },

  // Inventory (Phase 3+)
  { key: 'inventory.view', module: 'inventory', action: 'view', description: 'View stock balances and ledger' },
  { key: 'inventory.adjust', module: 'inventory', action: 'edit', description: 'Adjust, count, and transfer stock' },
  { key: 'inventory.approve', module: 'inventory', action: 'approve', description: 'Approve stock adjustments and transfers' },

  // Purchases (Phase 3+)
  { key: 'purchases.view', module: 'purchases', action: 'view', description: 'View suppliers and purchase orders' },
  { key: 'purchases.manage', module: 'purchases', action: 'create', description: 'Create POs, GRNs, and vendor bills' },
  { key: 'purchases.approve', module: 'purchases', action: 'approve', description: 'Approve purchase orders and bills' },

  // Customers (Phase 4+)
  { key: 'customers.view', module: 'customers', action: 'view', description: 'View customers and credit balances' },
  { key: 'customers.manage', module: 'customers', action: 'edit', description: 'Create/edit customers and record payments' },

  // Finance & GST (Phase 4+)
  { key: 'finance.view', module: 'finance', action: 'view', description: 'View financial reports, cash book, and GST' },
  { key: 'finance.manage', module: 'finance', action: 'edit', description: 'Post expenses, journals, and reconciliations' },

  // Reports & export
  { key: 'reports.view', module: 'reports', action: 'view', description: 'View operational and analytics reports' },
  { key: 'reports.export', module: 'reports', action: 'export', description: 'Export reports to CSV/XLSX/PDF' },

  // AI & Voice (Phase 7+)
  { key: 'ai.use', module: 'ai', action: 'view', description: 'Use ShopGPT voice assistant and recommendations' },
];

export const ALL_PERMISSION_KEYS = PERMISSION_CATALOG.map((p) => p.key);

export interface DefaultRoleTemplate {
  roleCode: string;
  roleName: string;
  description: string;
  dataScope: DataScope;
  permissions: string[];
}

export const DEFAULT_ROLE_TEMPLATES: DefaultRoleTemplate[] = [
  {
    roleCode: 'owner',
    roleName: 'Owner',
    description: 'Full access to all shop modules and settings (excluding SaaS super-admin)',
    dataScope: 'tenant',
    permissions: ALL_PERMISSION_KEYS,
  },
  {
    roleCode: 'general_manager',
    roleName: 'General Manager',
    description: 'Manages daily retail operations across branches',
    dataScope: 'tenant',
    permissions: ALL_PERMISSION_KEYS.filter((k) => k !== 'roles.manage'),
  },
  {
    roleCode: 'store_manager',
    roleName: 'Store Manager',
    description: 'Branch-level POS, inventory, staff, and reporting',
    dataScope: 'branch',
    permissions: [
      'tenant.view', 'branches.view', 'employees.view', 'roles.view',
      'products.view', 'products.create', 'products.edit',
      'pos.access', 'pos.sell', 'pos.discount', 'pos.override_price', 'pos.refund', 'sales.view',
      'inventory.view', 'inventory.adjust', 'inventory.approve',
      'purchases.view', 'purchases.manage',
      'customers.view', 'customers.manage',
      'reports.view', 'ai.use',
    ],
  },
  {
    roleCode: 'cashier',
    roleName: 'Cashier',
    description: 'Counter billing, barcode scanning, and own shift sessions',
    dataScope: 'own',
    permissions: [
      'tenant.view', 'branches.view', 'products.view',
      'pos.access', 'pos.sell', 'pos.discount', 'sales.view',
      'customers.view', 'ai.use',
    ],
  },
  {
    roleCode: 'inventory_manager',
    roleName: 'Inventory Manager',
    description: 'Products, stock ledger, counts, batches, expiry, and transfers',
    dataScope: 'branch',
    permissions: [
      'tenant.view', 'branches.view',
      'products.view', 'products.create', 'products.edit',
      'inventory.view', 'inventory.adjust',
      'purchases.view', 'reports.view',
    ],
  },
  {
    roleCode: 'purchase_manager',
    roleName: 'Purchase Manager',
    description: 'Suppliers, purchase orders, GRNs, and vendor bills',
    dataScope: 'tenant',
    permissions: [
      'tenant.view', 'branches.view', 'products.view',
      'inventory.view', 'purchases.view', 'purchases.manage', 'purchases.approve',
      'reports.view',
    ],
  },
  {
    roleCode: 'accountant',
    roleName: 'Accountant',
    description: 'Finance, cash/bank books, GST, journals, and financial exports',
    dataScope: 'tenant',
    permissions: [
      'tenant.view', 'branches.view', 'sales.view', 'purchases.view', 'customers.view',
      'finance.view', 'finance.manage', 'reports.view', 'reports.export', 'audit.view',
    ],
  },
  {
    roleCode: 'sales_executive',
    roleName: 'Sales Executive',
    description: 'Assisted sales, customers, and orders',
    dataScope: 'branch',
    permissions: ['tenant.view', 'branches.view', 'products.view', 'pos.access', 'pos.sell', 'sales.view', 'customers.view', 'customers.manage'],
  },
  {
    roleCode: 'delivery_staff',
    roleName: 'Delivery Staff',
    description: 'Assigned deliveries and customer order fulfilment',
    dataScope: 'own',
    permissions: ['tenant.view', 'sales.view', 'customers.view'],
  },
  {
    roleCode: 'auditor',
    roleName: 'Auditor',
    description: 'Read-only access to business records and audit trail',
    dataScope: 'tenant',
    permissions: [
      'tenant.view', 'settings.view', 'branches.view', 'employees.view', 'roles.view',
      'products.view', 'sales.view', 'inventory.view', 'purchases.view',
      'customers.view', 'finance.view', 'reports.view', 'audit.view',
    ],
  },
];
