export const RoleEnum = {
  PLATFORM_SUPER_ADMIN: 'PLATFORM_SUPER_ADMIN',
  ERP_ADMIN: 'ERP_ADMIN',
  PROCUREMENT_OFFICER: 'PROCUREMENT_OFFICER',
  WAREHOUSE_OPERATOR: 'WAREHOUSE_OPERATOR',
  SALES_USER: 'SALES_USER',
  FINANCE_OFFICER: 'FINANCE_OFFICER',
  DEPARTMENT_MANAGER: 'DEPARTMENT_MANAGER',
} as const;

export type UserRole = (typeof RoleEnum)[keyof typeof RoleEnum];

export const ORG_ASSIGNABLE_ROLES = [
  'ERP_ADMIN',
  'PROCUREMENT_OFFICER',
  'WAREHOUSE_OPERATOR',
  'SALES_USER',
  'FINANCE_OFFICER',
  'DEPARTMENT_MANAGER',
] as const;

export const ROLE_DISPLAY_NAMES: Record<UserRole, string> = {
  PLATFORM_SUPER_ADMIN: 'Platform Super Administrator',
  ERP_ADMIN: 'ERP Administrator',
  PROCUREMENT_OFFICER: 'Procurement Officer',
  WAREHOUSE_OPERATOR: 'Warehouse Operator',
  SALES_USER: 'Sales User',
  FINANCE_OFFICER: 'Finance Officer',
  DEPARTMENT_MANAGER: 'Department Manager',
};

export const AccountStatusEnum = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type AccountStatus = (typeof AccountStatusEnum)[keyof typeof AccountStatusEnum];

export const InvitationStatusEnum = {
  NOT_SENT: 'NOT_SENT',
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  EXPIRED: 'EXPIRED',
  REVOKED: 'REVOKED',
  FAILED: 'FAILED',
} as const;
export type InvitationStatus = (typeof InvitationStatusEnum)[keyof typeof InvitationStatusEnum];

export const PermissionModuleEnum = {
  ORGANIZATION: 'Organization',
  STAFF: 'Staff',
  VENDORS: 'Vendors',
  CUSTOMERS: 'Customers',
  PRODUCTS: 'Products',
  PROCUREMENT: 'Procurement',
  INVENTORY: 'Inventory',
  SALES: 'Sales',
  FINANCE: 'Finance',
  APPROVALS: 'Approvals',
  REPORTS: 'Reports',
  INTEGRATIONS: 'Integrations',
  AUDIT: 'Audit',
  AI: 'AI',
} as const;
export type PermissionModule = (typeof PermissionModuleEnum)[keyof typeof PermissionModuleEnum];

export const PermissionOperationEnum = {
  VIEW: 'View',
  CREATE: 'Create',
  UPDATE: 'Update',
  ARCHIVE: 'Archive',
  SUBMIT: 'Submit',
  APPROVE: 'Approve',
  REJECT: 'Reject',
  POST: 'Post',
  REVERSE: 'Reverse',
  EXPORT: 'Export',
} as const;
export type PermissionOperation = (typeof PermissionOperationEnum)[keyof typeof PermissionOperationEnum];
