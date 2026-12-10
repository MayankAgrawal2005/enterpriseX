'use client';

import React from 'react';
import { PermissionModuleEnum, PermissionOperationEnum, ROLE_DISPLAY_NAMES, RoleEnum } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';

export default function PermissionsPage() {
  const modules = Object.values(PermissionModuleEnum);
  const ops = Object.values(PermissionOperationEnum);
  const roles = Object.values(RoleEnum);

  return (
    <AppShell title="Roles & Permissions">
      <div className="ex-card p-6 space-y-4 overflow-x-auto">
        <p className="text-sm text-[#64748B]">
          Role-based and resource-level authorization matrix enforced by backend middleware.
        </p>
        <table className="w-full text-xs border-collapse">
          <thead className="bg-[#EFEADF] text-left">
            <tr>
              <th className="p-2.5 border border-[#E4E0D6]">Module</th>
              <th className="p-2.5 border border-[#E4E0D6]">Operations</th>
              {roles.map((r) => (
                <th key={r} className="p-2.5 border border-[#E4E0D6]">{ROLE_DISPLAY_NAMES[r]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => (
              <tr key={m} className="hover:bg-[#F7F4EB]">
                <td className="p-2.5 border border-[#E4E0D6] font-semibold">{m}</td>
                <td className="p-2.5 border border-[#E4E0D6] text-[#64748B]">{ops.slice(0, 5).join(', ')}</td>
                {roles.map((r) => (
                  <td key={r} className="p-2.5 border border-[#E4E0D6] text-center">
                    {r === 'ERP_ADMIN' ? 'Full' : r === 'DEPARTMENT_MANAGER' && m === 'Approvals' ? 'Approve/View' : 'Scoped'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
