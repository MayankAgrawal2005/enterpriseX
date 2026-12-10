import { AppShell } from '@/components/AppShell';
import Link from 'next/link';

export default function WarehouseReturnsPage() {
  return (
    <AppShell title="Returns">
      <div className="grid sm:grid-cols-2 gap-4 max-w-3xl">
        <Link href="/procurement/purchase-returns" className="ex-card p-5 hover:shadow-md transition-shadow">
          <h3 className="font-semibold text-[#24465F]">Purchase Returns</h3>
          <p className="text-xs text-[#64748B] mt-1">View purchase returns awaiting dispatch to vendors.</p>
        </Link>
        <Link href="/sales/returns" className="ex-card p-5 hover:shadow-md transition-shadow">
          <h3 className="font-semibold text-[#24465F]">Sales Returns</h3>
          <p className="text-xs text-[#64748B] mt-1">View customer returns awaiting warehouse inspection.</p>
        </Link>
      </div>
    </AppShell>
  );
}
