'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BarChart3,
  Boxes,
  Building2,
  Bot,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  FileText,
  Landmark,
  LogOut,
  LayoutDashboard,
  Menu,
  Package,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Truck,
  UserCircle,
  Users,
  Warehouse,
  X,
  type LucideIcon,
} from 'lucide-react';
import { ROLE_DISPLAY_NAMES, SIDEBAR_NAVIGATION, UserRole } from '@enterprisex/shared';
import { apiFetch, QUERY_KEYS } from '@/lib/api';
import { EnterpriseLogo } from './EnterpriseLogo';
import { toast } from 'sonner';

function getNavigationIcon(label: string): LucideIcon {
  const normalized = label.toLowerCase();
  if (normalized.includes('dashboard') || normalized.includes('overview')) return LayoutDashboard;
  if (normalized.includes('vendor') || normalized.includes('supplier') || normalized.includes('purchase')) return Truck;
  if (normalized.includes('customer') || normalized.includes('staff') || normalized.includes('user')) return Users;
  if (normalized.includes('product') || normalized.includes('stock') || normalized.includes('inventory')) return Package;
  if (normalized.includes('warehouse')) return Warehouse;
  if (normalized.includes('approval') || normalized.includes('permission') || normalized.includes('security')) return ShieldCheck;
  if (normalized.includes('journal') || normalized.includes('account') || normalized.includes('ledger')) return Landmark;
  if (normalized.includes('payment') || normalized.includes('invoice') || normalized.includes('credit')) return CircleDollarSign;
  if (normalized.includes('report') || normalized.includes('analytics')) return BarChart3;
  if (normalized.includes('branch') || normalized.includes('department') || normalized.includes('company')) return Building2;
  if (normalized.includes('order') || normalized.includes('quotation') || normalized.includes('return')) return ShoppingCart;
  if (normalized.includes('receipt') || normalized.includes('period') || normalized.includes('document')) return Receipt;
  if (normalized.includes('profile')) return UserCircle;
  if (normalized.includes('setting') || normalized.includes('configuration')) return Settings;
  if (normalized.includes('assistant') || normalized.includes('ai')) return Bot;
  if (normalized.includes('request') || normalized.includes('import') || normalized.includes('export')) return ClipboardList;
  if (normalized.includes('integration') || normalized.includes('system') || normalized.includes('audit')) return Boxes;
  return FileText;
}

export interface CurrentUser {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  organizationId: string | null;
  organization: { id: string; name: string; code: string; baseCurrency: string } | null;
  primaryBranch: { id: string; name: string; code: string } | null;
  primaryDepartment: { id: string; name: string; code: string } | null;
  approvalLimitPaise: number | null;
  branchIds: string[];
  departmentIds: string[];
  warehouseIds: string[];
}

export function AppShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const { data: user, isLoading, isError } = useQuery({
    queryKey: QUERY_KEYS.me,
    queryFn: () => apiFetch<CurrentUser>('/auth/me'),
    retry: false,
  });

  const isPlatformAdmin = user?.role === 'PLATFORM_SUPER_ADMIN';

  const { data: notifData } = useQuery({
    queryKey: [isPlatformAdmin ? 'platform-notifications' : QUERY_KEYS.notifications],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string }>; unreadCount: number }>(
        isPlatformAdmin ? '/platform/notifications' : '/notifications'
      ),
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });

  React.useEffect(() => {
    if (!isLoading && (isError || !user)) {
      router.replace('/login');
      return;
    }
    if (user) {
      if (user.role === 'PLATFORM_SUPER_ADMIN' && !pathname.startsWith('/platform')) {
        router.replace('/platform/dashboard');
      } else if (user.role !== 'PLATFORM_SUPER_ADMIN' && pathname.startsWith('/platform')) {
        router.replace('/dashboard');
      }
    }
  }, [isLoading, isError, user, pathname, router]);

  async function handleLogout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    queryClient.clear();
    toast.success('Signed out successfully.');
    router.push('/login');
  }

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F4EB]">
        <div className="ex-card p-8 text-center space-y-3">
          <EnterpriseLogo className="h-10 w-10 mx-auto" />
          <p className="text-sm text-[#64748B]">Loading EnterpriseX workspace...</p>
        </div>
      </div>
    );
  }

  const navItems = SIDEBAR_NAVIGATION[user.role] || [];
  const filteredNav = searchQuery.trim()
    ? navItems.filter((n) => n.label.toLowerCase().includes(searchQuery.toLowerCase()))
    : navItems;

  const sections = Array.from(new Set(filteredNav.map((n) => n.section || 'Navigation')));
  const mobileSections = Array.from(new Set(filteredNav.map((n) => n.section || 'Navigation')));

  return (
    <div className="min-h-screen flex bg-[#F7F4EB] text-[#202C36]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex h-screen sticky top-0 flex-col border-r border-[#E4E0D6] bg-[#EFEADF]/80 backdrop-blur-sm transition-all duration-200 shrink-0 ${
          collapsed ? 'w-[74px]' : 'w-[250px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#E4E0D6]">
          <Link
            href={isPlatformAdmin ? '/platform/dashboard' : '/dashboard'}
            className="flex items-center gap-2.5 overflow-hidden"
          >
            <EnterpriseLogo className="h-8 w-8 shrink-0" />
            {!collapsed && (
              <div className="leading-tight">
                <span className="font-bold text-base text-[#24465F] block">EnterpriseX</span>
                <span className="text-[10px] text-[#64748B] uppercase tracking-wider">
                  {isPlatformAdmin ? 'PLATFORM' : user.organization?.code || 'ORG'}
                </span>
              </div>
            )}
          </Link>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="p-1.5 rounded-md hover:bg-[#E4E0D6]/60 text-[#64748B]"
            aria-label="Toggle sidebar"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-4">
          {sections.map((section) => (
            <div key={section}>
              {!collapsed && section !== 'Navigation' && (
                <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  {section}
                </div>
              )}
              <div className="space-y-0.5">
                {filteredNav
                  .filter((item) => (item.section || 'Navigation') === section)
                  .map((item) => {
                    const active = pathname === item.href || pathname.startsWith(item.href + '/');
                    const Icon = getNavigationIcon(item.label);
                    return (
                      <Link
                        key={item.href + item.label}
                        href={item.href}
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                          active
                            ? 'bg-[#24465F] text-white shadow-sm'
                            : 'text-[#202C36] hover:bg-[#E4E0D6]/60'
                        }`}
                        title={item.label}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </Link>
                    );
                  })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[#E4E0D6] space-y-2 text-xs text-[#64748B]">
          {!collapsed && (
            <div>
              <div className="font-medium text-[#202C36] truncate">{user.fullName}</div>
              <div>{ROLE_DISPLAY_NAMES[user.role]}</div>
            </div>
          )}
          <button
            onClick={handleLogout}
            className={`w-full flex items-center ${collapsed ? 'justify-center' : 'gap-2'} px-2.5 py-1.5 rounded-lg text-[#991B1B] hover:bg-[#FEE2E2]/70 font-medium transition-colors`}
            title="Logout"
          >
            <LogOut className="h-3.5 w-3.5" /> {!collapsed && 'Logout'}
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-full bg-[#EFEADF] h-full flex flex-col z-10 border-r border-[#E4E0D6]">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[#E4E0D6]">
              <div className="flex items-center gap-2">
                <EnterpriseLogo className="h-7 w-7" />
                <span className="font-bold text-[#24465F]">EnterpriseX</span>
              </div>
              <button onClick={() => setMobileOpen(false)} aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-3 border-b border-[#E4E0D6]">
              <div className="flex items-center bg-white border border-[#E4E0D6] rounded-lg px-2.5 py-2">
                <Search className="h-4 w-4 text-[#64748B] mr-2 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter navigation..."
                  className="bg-transparent text-xs w-full focus:outline-none"
                />
              </div>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-4">
              {mobileSections.map((section) => (
                <div key={section}>
                  {section !== 'Navigation' && <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">{section}</div>}
                  <div className="space-y-0.5">
                    {filteredNav.filter((item) => (item.section || 'Navigation') === section).map((item) => {
                      const Icon = getNavigationIcon(item.label);
                      const active = pathname === item.href || pathname.startsWith(item.href + '/');
                      return (
                        <Link
                          key={item.href + item.label}
                          href={item.href}
                          onClick={() => setMobileOpen(false)}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium ${
                            active ? 'bg-[#24465F] text-white' : 'text-[#202C36] hover:bg-[#E4E0D6]'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
            <div className="p-3 border-t border-[#E4E0D6] space-y-2">
              <div className="text-xs text-[#64748B]">
                <div className="font-medium text-[#202C36]">{user.fullName}</div>
                <div>{ROLE_DISPLAY_NAMES[user.role]}</div>
              </div>
              <button onClick={handleLogout} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-[#991B1B] hover:bg-[#FEE2E2]/70">
                <LogOut className="h-4 w-4" /> Logout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top Navbar */}
        <header className="sticky top-0 z-30 h-16 bg-[#FFFFFF]/90 backdrop-blur-md border-b border-[#E4E0D6] px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg hover:bg-[#EFEADF]"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="text-xs text-[#64748B] truncate">
                {isPlatformAdmin
                  ? 'EnterpriseX SaaS Platform'
                  : `${user.organization?.name || 'Organization'}${user.primaryBranch ? ` / ${user.primaryBranch.name}` : ''}`}
              </div>
              <h1 className="text-base lg:text-lg font-semibold text-[#202C36] truncate">{title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden md:flex items-center bg-[#F7F4EB] border border-[#E4E0D6] rounded-lg px-2.5 py-1.5 w-56">
              <Search className="h-4 w-4 text-[#64748B] mr-2 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter navigation..."
                className="bg-transparent text-xs w-full focus:outline-none"
              />
            </div>

            {!isPlatformAdmin && (
              <Link
                href="/assistant"
                className="p-2 rounded-lg bg-[#E4F1E9] text-[#287D64] hover:bg-[#d2e9db] transition-colors"
                title="AI Assistant"
              >
                <Bot className="h-4 w-4" />
              </Link>
            )}

            <Link
              href={isPlatformAdmin ? '/platform/registrations' : '/notifications'}
              className="relative p-2 rounded-lg hover:bg-[#EFEADF] transition-colors"
              title="Notifications"
            >
              <Bell className="h-4 w-4 text-[#202C36]" />
              {(notifData?.unreadCount ?? 0) > 0 && (
                <span className="absolute -top-0.5 -right-0.5 h-4 min-w-[16px] px-1 rounded-full bg-[#287D64] text-white text-[10px] flex items-center justify-center font-semibold">
                  {notifData?.unreadCount}
                </span>
              )}
            </Link>

            <Link
              href={isPlatformAdmin ? '/platform/profile' : '/profile'}
              className="hidden sm:flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#EFEADF] transition-colors"
            >
              <div className="h-7 w-7 rounded-full bg-[#24465F] text-white text-xs font-semibold flex items-center justify-center">
                {user.fullName.slice(0, 2).toUpperCase()}
              </div>
              <span className="text-xs font-medium">{user.fullName}</span>
            </Link>

            <button
              onClick={handleLogout}
              className="p-2 rounded-lg hover:bg-[#FEE2E2] text-[#64748B] hover:text-[#991B1B] transition-colors"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
