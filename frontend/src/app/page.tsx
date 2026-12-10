import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Landmark,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { EnterpriseLogo } from '@/components/EnterpriseLogo';

const FEATURES = [
  {
    title: 'Procurement Management',
    desc: 'Requisitions, multi-level approvals, purchase orders, and vendor management with automated PDFs.',
    icon: Truck,
  },
  {
    title: 'Inventory Management',
    desc: 'Multi-warehouse stock balances, weighted average valuation, transfers, adjustments, and immutable stock ledger.',
    icon: Boxes,
  },
  {
    title: 'Sales Management',
    desc: 'Quotations, sales orders with atomic stock reservation, picking, packing, and shipment tracking.',
    icon: ShoppingBag,
  },
  {
    title: 'Finance & Accounting',
    desc: 'Double-entry general ledger, 3-way invoice matching, vendor & customer payments, and financial statements.',
    icon: Landmark,
  },
  {
    title: 'Approval Workflows',
    desc: 'Configurable amount-based rules, maker-checker enforcement, and department budget commitments.',
    icon: ClipboardCheck,
  },
  {
    title: 'Business Intelligence',
    desc: 'Role-specific dashboards, trial balance, P&L, balance sheet, and deterministic Python analytics.',
    icon: BarChart3,
  },
  {
    title: 'AI-Powered Insights',
    desc: 'Permission-aware ERP assistant and human-approved procurement replenishment agent.',
    icon: Bot,
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F7F4EB] text-[#202C36] flex flex-col">
      {/* Navbar */}
      <header className="sticky top-0 z-40 bg-[#F7F4EB]/90 backdrop-blur-md border-b border-[#E4E0D6]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <EnterpriseLogo className="h-9 w-9" />
            <div>
              <span className="font-bold text-lg text-[#24465F] tracking-tight">EnterpriseX</span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#202C36]">
            <a href="#home" className="hover:text-[#24465F]">Home</a>
            <a href="#features" className="hover:text-[#24465F]">Features</a>
            <a href="#modules" className="hover:text-[#24465F]">Modules</a>
            <a href="#about" className="hover:text-[#24465F]">About</a>
          </nav>

          <Link
            href="/login"
            className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-2"
          >
            Sign In <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <section id="home" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-24 grid lg:grid-cols-2 gap-12 items-center">
        <div className="space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E4F1E9] text-[#287D64] text-xs font-semibold border border-[#b7dcc8]">
            Manage Every Operation. Connect Every Decision.
          </div>
          <h1 className="text-4xl lg:text-5xl font-bold text-[#202C36] leading-tight tracking-tight">
            Connect Your Business. Simplify Every Operation.
          </h1>
          <p className="text-base lg:text-lg text-[#64748B] leading-relaxed">
            EnterpriseX unifies procurement, multi-warehouse inventory, order-to-cash sales, and
            double-entry financial accounting into one auditable, role-secured enterprise platform.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/login"
              className="ex-btn-primary px-6 py-3 text-sm font-semibold inline-flex items-center gap-2"
            >
              Sign In to Workspace <ArrowRight className="h-4 w-4" />
            </Link>
            <a
              href="#modules"
              className="px-6 py-3 text-sm font-semibold rounded-lg border border-[#E4E0D6] bg-white hover:bg-[#EFEADF] transition-colors"
            >
              Explore Modules
            </a>
          </div>
        </div>

        {/* CSS-based Enterprise Dashboard Preview */}
        <div className="ex-card p-6 bg-white/95 space-y-4">
          <div className="flex items-center justify-between border-b border-[#E4E0D6] pb-3">
            <div className="flex items-center gap-2">
              <div className="h-3 w-3 rounded-full bg-[#C5A46D]" />
              <div className="h-3 w-3 rounded-full bg-[#287D64]" />
              <div className="h-3 w-3 rounded-full bg-[#24465F]" />
            </div>
            <span className="text-xs font-medium text-[#64748B]">EnterpriseX Control Center</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
              <div className="text-xs text-[#64748B]">Purchase-to-Pay</div>
              <div className="text-sm font-semibold text-[#24465F] mt-1">3-Way Matched</div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#E4F1E9] border border-[#b7dcc8]">
              <div className="text-xs text-[#287D64]">General Ledger</div>
              <div className="text-sm font-semibold text-[#287D64] mt-1">Double-Entry Balanced</div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
              <div className="text-xs text-[#64748B]">Inventory Valuation</div>
              <div className="text-sm font-semibold text-[#202C36] mt-1">Weighted Average</div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
              <div className="text-xs text-[#64748B]">AI Replenishment</div>
              <div className="text-sm font-semibold text-[#24465F] mt-1">Human-Approved Drafts</div>
            </div>
          </div>
          <div className="space-y-2 pt-1">
            {['Atomic Stock Reservations', 'Maker-Checker Approvals', 'Immutable Audit Trail'].map((item) => (
              <div key={item} className="flex items-center gap-2 text-xs text-[#202C36]">
                <CheckCircle2 className="h-4 w-4 text-[#287D64]" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Feature Cards */}
      <section id="features" className="bg-[#EFEADF]/60 border-y border-[#E4E0D6] py-16">
        <div id="modules" className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="max-w-2xl">
            <h2 className="text-2xl lg:text-3xl font-bold text-[#202C36]">Core Enterprise Modules</h2>
            <p className="text-sm text-[#64748B] mt-2">
              Every module shares a single source of truth with strict role-based authorization and real-time ledger consistency.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="ex-card p-6 space-y-3 hover:shadow-md transition-shadow">
                  <div className="h-10 w-10 rounded-lg bg-[#E4F1E9] text-[#287D64] flex items-center justify-center">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-semibold text-base text-[#202C36]">{f.title}</h3>
                  <p className="text-sm text-[#64748B] leading-relaxed">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* About */}
      <section id="about" className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="ex-card p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-xl font-bold text-[#202C36]">Internal Enterprise Access</h2>
            <p className="text-sm text-[#64748B]">
              EnterpriseX is an internal enterprise resource planning system. Staff accounts are provisioned and authorized by your organization&apos;s ERP Administrator.
            </p>
          </div>
          <Link href="/login" className="ex-btn-emerald px-5 py-2.5 text-sm font-semibold shrink-0">
            Staff Sign In
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-[#E4E0D6] bg-[#EFEADF]/80 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#64748B]">
          <div className="flex items-center gap-2">
            <EnterpriseLogo className="h-6 w-6" />
            <span className="font-semibold text-[#202C36]">EnterpriseX</span>
            <span>— Manage Every Operation. Connect Every Decision.</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#features" className="hover:text-[#202C36]">Features</a>
            <a href="#modules" className="hover:text-[#202C36]">Modules</a>
            <span>Privacy</span>
            <span>Terms</span>
            <span>© {new Date().getFullYear()} EnterpriseX</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
