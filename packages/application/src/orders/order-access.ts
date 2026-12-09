import type { WorkspaceContext, WorkspaceRole } from '../tenancy/tenancy-types';
import { orderError } from './order-errors';

/** US07 role matrix (RFC 08 row 30, §2.6). Membership is checked upstream. */
export const ORDER_READ_ROLES: readonly WorkspaceRole[] = [
  'admin',
  'manager',
  'staff',
];
/** Label, pack, evidence, draft edits, refresh. */
export const ORDER_EXECUTE_ROLES: readonly WorkspaceRole[] = [
  'admin',
  'manager',
  'staff',
];
/** Dispatch, confirm draft, allocate, split, cancel, remap. */
export const ORDER_MANAGE_ROLES: readonly WorkspaceRole[] = [
  'admin',
  'manager',
];
/** Cutover and workspace negative-stock setting. */
export const ORDER_ADMIN_ROLES: readonly WorkspaceRole[] = ['admin'];

/** Throws 403 ROLE_FORBIDDEN when the role lacks the action. */
export function assertOrderRole(
  ctx: WorkspaceContext,
  allowed: readonly WorkspaceRole[]
): void {
  if (ctx.status !== 'active' || !allowed.includes(ctx.role)) {
    throw orderError('ROLE_FORBIDDEN', 'Peran Anda tidak diizinkan.');
  }
}

/** Admin or an unscoped member sees all; else only the assigned warehouse. */
export function inWarehouseScope(
  ctx: WorkspaceContext,
  warehouseId: string | null
): boolean {
  if (ctx.role === 'admin' || ctx.warehouseScope === null) return true;
  return warehouseId !== null && warehouseId === ctx.warehouseScope;
}

/** Warehouse id to filter by, or null for all warehouses. */
export function scopeFilter(ctx: WorkspaceContext): string | null {
  return ctx.role === 'admin' ? null : ctx.warehouseScope;
}
