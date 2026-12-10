import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Boxes,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Landmark,
  Layers,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { EnterpriseLogo } from '@/components/EnterpriseLogo';
import { PricingSection } from '@/components/PricingSection';

const FEATURES = [
  {
    title: 'Procurement Management',
    desc: 'Requisitions, multi-level approvals, purchase orders, and vendor management with automated PDFs.',
    icon: Truck,
  },
  {
    title: 'Inventory Management',
    desc: 'Multi-warehouse stock balances, product variants, weighted average valuation, transfers, and immutable stock ledger.',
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

const INDUSTRIES = [
  'Clothing and Apparel',
  'Furniture',
  'Electronics',
  'Stationery',
  'Wholesale and Distribution',
  'Retail Businesses',
  'Other Businesses',
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F7F4EB] text-[#202C36] flex flex-col">
      {/* Navbar */}
      <header className="sticky top-0 z-40 bg-[#F7F4EB]/90 backdrop-blur-md border-b border-[#E4E0D6]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <EnterpriseLogo className="h-9 w-9" />
            <span className="font-bold text-lg text-[#24465F] tracking-tight">EnterpriseX</span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#202C36]">
            <a href="#home" className="hover:text-[#24465F]">Home</a>
            <a href="#features" className="hover:text-[#24465F]">Features</a>
            <a href="#modules" className="hover:text-[#24465F]">Modules</a>
            <a href="#pricing" className="hover:text-[#24465F]">Pricing</a>
            <a href="#about" className="hover:text-[#24465F]">About</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="px-3.5 py-2 text-sm font-medium text-[#24465F] border border-[#E4E0D6] rounded-lg bg-white hover:bg-[#EFEADF]"
            >
              Sign In
            </Link>
            <Link
              href="/register-company"
              className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5"
            >
              Register Company <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="home" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-24 grid lg:grid-cols-2 gap-12 items-center">
        <div className="space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E4F1E9] text-[#287D64] text-xs font-semibold border border-[#b7dcc8]">
            Manage Every Operation. Connect Every Decision.
          </div>
          <h1 className="font-display text-4xl lg:text-6xl font-bold text-[#202C36] leading-[1.08]">
            Manage Your Entire Business in One Place
          </h1>
          <p className="text-base lg:text-lg text-[#64748B] leading-relaxed">
            Connect procurement, inventory, sales, finance and business approvals through one intelligent ERP platform.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/register-company"
              className="ex-btn-primary px-6 py-3 text-sm font-semibold inline-flex items-center gap-2"
            >
              Register Company <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="px-6 py-3 text-sm font-semibold rounded-lg border border-[#E4E0D6] bg-white text-[#24465F] hover:bg-[#EFEADF] transition-colors"
            >
              Sign In
            </Link>
          </div>
        </div>

        <div className="ex-card p-6 bg-white/85 backdrop-blur-sm space-y-4">
          <div className="flex items-center justify-between border-b border-[#E4E0D6] pb-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#C5A46D]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#287D64]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#24465F]" />
            </div>
            <span className="text-xs font-medium text-[#64748B]">EnterpriseX Multi-Tenant Platform</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-4 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
              <p className="text-xs text-[#64748B]">Tenant Isolation</p>
              <p className="text-sm font-bold text-[#24465F] mt-1">Independent Workspaces</p>
            </div>
            <div className="p-4 rounded-lg bg-[#E4F1E9] border border-[#b7dcc8]">
              <p className="text-xs text-[#287D64]">General Ledger</p>
              <p className="text-sm font-bold text-[#202C36] mt-1">Double-Entry Balanced</p>
            </div>
            <div className="p-4 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
              <p className="text-xs text-[#64748B]">Catalog & SKUs</p>
              <p className="text-sm font-bold text-[#202C36] mt-1">Simple & Variable Products</p>
            </div>
            <div className="p-4 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
              <p className="text-xs text-[#64748B]">AI Replenishment</p>
              <p className="text-sm font-bold text-[#24465F] mt-1">Human-Approved Drafts</p>
            </div>
          </div>
          <div className="space-y-2 pt-1 text-xs text-[#64748B]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#287D64]" /> Automated 26-Account Chart of Accounts Provisioning
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#287D64]" /> Maker-Checker Approvals & Atomic Stock Reservations
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#287D64]" /> Immutable Audit Trail Across Every Organization
            </div>
          </div>
        </div>
      </section>

      {/* Features / Modules */}
      <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div id="modules" className="text-center max-w-2xl mx-auto mb-12 space-y-2">
          <h2 className="font-display text-3xl lg:text-4xl font-bold text-[#202C36]">
            Core Enterprise Modules
          </h2>
          <p className="text-sm text-[#64748B]">
            Every operational workflow connected with real-time database persistence and accounting integrity.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="ex-card p-6 space-y-3 hover:shadow-md transition-shadow">
                <div className="h-10 w-10 rounded-lg bg-[#EFEADF] flex items-center justify-center text-[#24465F]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="font-semibold text-base text-[#202C36]">{f.title}</h3>
                <p className="text-sm text-[#64748B] leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Business Industries */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="ex-card p-8 bg-[#EFEADF]/60 space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#287D64]">
              <Layers className="h-4 w-4" /> Built for Diverse Industries
            </div>
            <h2 className="font-display text-3xl font-bold text-[#202C36]">
              Adaptable to Your Industry
            </h2>
            <p className="text-sm text-[#64748B]">
              Each registered company operates in its own isolated workspace with configurable simple or variant-based product catalogs.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {INDUSTRIES.map((ind) => (
              <div key={ind} className="p-3.5 rounded-lg bg-white border border-[#E4E0D6] flex items-center gap-2.5 text-sm font-medium text-[#202C36]">
                <Building2 className="h-4 w-4 text-[#24465F] shrink-0" />
                <span>{ind}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Dynamic Database-Driven Pricing */}
      <PricingSection />

      {/* About */}
      <section id="about" className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="ex-card p-8 bg-[#EFEADF]/60 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h3 className="font-display text-2xl font-bold text-[#202C36]">Built for Auditable Operations</h3>
            <p className="text-sm text-[#64748B]">
              Register your company to request a dedicated EnterpriseX workspace, or sign in with your authorized organization credentials.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/register-company" className="ex-btn-emerald px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2">
              Register Company <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/login" className="ex-btn-primary px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2">
              Sign In
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-[#E4E0D6] bg-[#EFEADF]/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#64748B]">
          <div className="flex items-center gap-2">
            <EnterpriseLogo className="h-6 w-6" />
            <span className="font-semibold text-[#24465F]">EnterpriseX</span>
            <span>— Manage Every Operation. Connect Every Decision.</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#features" className="hover:text-[#202C36]">Product</a>
            <a href="#pricing" className="hover:text-[#202C36]">Pricing</a>
            <a href="#about" className="hover:text-[#202C36]">Privacy</a>
            <a href="#about" className="hover:text-[#202C36]">Terms</a>
            <span>© {new Date().getFullYear()} EnterpriseX</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
