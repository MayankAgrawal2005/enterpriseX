import Link from 'next/link';
import { AppShell } from '@/components/AppShell';

const REPORT_CATEGORIES = [
  { title: 'Procurement Reports', href: '/reports/procurement', desc: 'Purchase orders, vendor spending, and pending deliveries.' },
  { title: 'Inventory Reports', href: '/reports/inventory', desc: 'Stock valuation, low stock alerts, and movement ledger.' },
  { title: 'Sales Reports', href: '/reports/sales', desc: 'Sales summary, order status, and customer receivables.' },
  { title: 'Financial Reports', href: '/reports/finance', desc: 'Trial Balance, Profit & Loss, Balance Sheet, and CSV/PDF exports.' },
  { title: 'Executive Reports', href: '/reports/executive', desc: 'Consolidated enterprise KPIs and budget utilization.' },
];

export default function ReportsHubPage() {
  return (
    <AppShell title="Reports Hub">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {REPORT_CATEGORIES.map((r) => (
          <Link key={r.href} href={r.href} className="ex-card p-5 hover:shadow-md transition-shadow block">
            <h3 className="font-semibold text-[#24465F]">{r.title}</h3>
            <p className="text-xs text-[#64748B] mt-1">{r.desc}</p>
          </Link>
        ))}
      </div>
    </AppShell>
  );
}
