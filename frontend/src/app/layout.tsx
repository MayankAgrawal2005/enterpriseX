import type { Metadata } from 'next';
import './globals.css';
import { QueryProvider } from '@/providers/QueryProvider';

export const metadata: Metadata = {
  title: 'EnterpriseX — Integrated Finance, Procurement, Inventory & Sales ERP',
  description: 'Manage Every Operation. Connect Every Decision.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F7F4EB] text-[#202C36]">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
