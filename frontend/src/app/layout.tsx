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
      <head>
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
        />
      </head>
      <body className="min-h-screen bg-[#F7F4EB] text-[#202C36]">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
