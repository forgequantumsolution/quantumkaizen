import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { ListQuery } from './permission.schema';
import { moduleSnapshot, permissionAvailability } from '../../lib/modules/state';

export interface PermissionGroup {
  module: string;
  permissions: {
    id: string;
    key: string;
    action: string;
    description: string;
    /**
     * Why a grant of this permission has no effect right now, or null when it
     * works: its module is not licensed, switched off, or read-only (and this
     * is not a read permission). Grants can still be set up in advance.
     */
    unavailable: 'not_licensed' | 'disabled' | 'read_only' | null;
  }[];
}

export const list = async ({ page, pageSize, search, module: moduleFilter }: ListQuery) => {
  const where: Prisma.PermissionWhereInput = {};
  if (moduleFilter) where.module = moduleFilter;
  if (search) {
    where.OR = [
      { key: { contains: search, mode: 'insensitive' } },
      { module: { contains: search, mode: 'insensitive' } },
      { action: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
    ];
  }
  const [items, total] = await Promise.all([
    prisma.permission.findMany({
      where,
      orderBy: [{ module: 'asc' }, { action: 'asc' }, { key: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.permission.count({ where }),
  ]);
  return { items, total, page, pageSize };
};

export const grouped = async (): Promise<PermissionGroup[]> => {
  const all = await prisma.permission.findMany({
    orderBy: [{ module: 'asc' }, { action: 'asc' }, { key: 'asc' }],
  });
  const snap = await moduleSnapshot();
  const unavailable = (key: string) => permissionAvailability(key, snap);
  const map = new Map<string, PermissionGroup>();
  for (const p of all) {
    if (!map.has(p.module)) map.set(p.module, { module: p.module, permissions: [] });
    map.get(p.module)!.permissions.push({
      id: p.id,
      key: p.key,
      action: p.action,
      description: p.description,
      unavailable: unavailable(p.key),
    });
  }
  return [...map.values()];
};
