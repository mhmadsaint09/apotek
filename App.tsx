/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Cross,
  FileBarChart2,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Sparkles,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiRequest } from './lib/api';
import { LoginPage } from './components/LoginPage';
import { DashboardPage } from './components/DashboardPage';
import { ProductsPage } from './components/ProductsPage';
import { CategoriesPage } from './components/CategoriesPage';
import { SuppliersPage } from './components/SuppliersPage';
import { BatchesPage } from './components/BatchesPage';
import { TransactionsPage } from './components/TransactionsPage';
import { AiAssistantPage } from './components/AiAssistantPage';
import { ReportsPage } from './components/ReportsPage';
import { UsersPage } from './components/UsersPage';
import type { UserProfile } from './shared/types';

type PageId =
  | 'dashboard'
  | 'products'
  | 'categories'
  | 'suppliers'
  | 'batches'
  | 'stock-in'
  | 'stock-out'
  | 'ai-assistant'
  | 'reports'
  | 'users';

interface NotificationAlert {
  id: string;
  level: 'danger' | 'warning';
  title: string;
  subtitle: string;
  targetPage: string;
}

const PAGE_TITLES: Record<PageId, string> = {
  dashboard: 'Dashboard Inventaris',
  products: 'Manajemen Produk & Obat',
  categories: 'Kategori Produk',
  suppliers: 'Manajemen Supplier',
  batches: 'Batch & Monitoring Kedaluwarsa',
  'stock-in': 'Transaksi Stok Masuk',
  'stock-out': 'Transaksi Stok Keluar',
  'ai-assistant': 'AI Assistant Katalog (Gemini)',
  reports: 'Laporan & Riwayat',
  users: 'Manajemen Pengguna',
};

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const [alerts, setAlerts] = useState<NotificationAlert[]>([]);
  const [alertCount, setAlertCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    apiRequest<{ user: UserProfile }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    apiRequest<{ alerts: NotificationAlert[]; totalCount: number }>('/api/notifications')
      .then((res) => {
        setAlerts(res.alerts);
        setAlertCount(res.totalCount);
      })
      .catch(() => {
        setAlerts([]);
        setAlertCount(0);
      });
  }, [user, activePage]);

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setLogoutConfirmOpen(false);
    setUser(null);
    setActivePage('dashboard');
    setNotifOpen(false);
  };

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Memuat sesi Smile Apotek...
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLoginSuccess={(u) => setUser(u)} />;
  }

  const navGroups: Array<{
    title: string;
    items: Array<{ id: PageId; label: string; icon: React.ComponentType<{ className?: string }>; adminOnly?: boolean }>;
  }> = [
    {
      title: 'Ringkasan',
      items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
    },
    {
      title: 'Inventaris & Batch',
      items: [
        { id: 'products', label: 'Produk / Obat', icon: Package },
        { id: 'batches', label: 'Batch & Kedaluwarsa', icon: CalendarClock },
        { id: 'categories', label: 'Kategori', icon: FolderTree },
        { id: 'suppliers', label: 'Supplier', icon: Truck },
      ],
    },
    {
      title: 'Transaksi Stok',
      items: [
        { id: 'stock-in', label: 'Stok Masuk', icon: ArrowDownLeft },
        { id: 'stock-out', label: 'Stok Keluar', icon: ArrowUpRight },
      ],
    },
    {
      title: 'Layanan & Sistem',
      items: [
        { id: 'ai-assistant', label: 'AI Assistant', icon: Sparkles },
        { id: 'reports', label: 'Laporan & Riwayat', icon: FileBarChart2 },
        { id: 'users', label: 'Pengguna', icon: Users, adminOnly: true },
      ],
    },
  ];

  const navigateTo = (page: string) => {
    setActivePage(page as PageId);
    setMobileMenuOpen(false);
    setNotifOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-1 min-h-0 h-full w-full flex-col bg-white border-r border-slate-200">
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 px-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white">
          <Cross className="h-5 w-5" />
        </div>
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          Smile Apotek
        </span>
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto space-y-5 p-4">
        {navGroups.map((group) => {
          const visibleItems = group.items.filter((i) => !i.adminOnly || user.role === 'admin');
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.title}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold text-slate-400">{group.title}</p>
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition whitespace-nowrap ${
                        active
                          ? 'bg-teal-50 text-teal-800'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="shrink-0 border-t border-slate-200 p-4">
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setLogoutConfirmOpen(true);
          }}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-red-50 hover:text-red-700"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          <span>Keluar Sistem</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:block lg:shrink-0 lg:sticky lg:top-0 lg:h-screen overflow-hidden transition-all duration-300 ease-in-out ${
          desktopSidebarOpen ? 'lg:w-64 lg:opacity-100' : 'lg:w-0 lg:opacity-0'
        }`}
      >
        <div className="h-full w-64">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-slate-900/50"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.25, ease: 'easeInOut' }}
              className="relative z-10 flex h-full max-h-dvh w-64 max-w-[75vw] flex-col overflow-hidden bg-white shadow-xl"
            >
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
                className="absolute right-3 top-4 z-20 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
              {renderSidebarContent()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth >= 1024) {
                  setDesktopSidebarOpen((v) => !v);
                } else {
                  setMobileMenuOpen((v) => !v);
                }
              }}
              aria-label="Tampilkan atau sembunyikan menu sidebar"
              title={desktopSidebarOpen ? 'Sembunyikan Sidebar' : 'Tampilkan Sidebar'}
              className="rounded-lg p-2 text-slate-600 transition-transform duration-200 hover:bg-slate-100 active:scale-90"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-semibold text-slate-900 sm:text-lg">
                {PAGE_TITLES[activePage]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Functional Notifications Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifikasi kedaluwarsa dan stok"
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <Bell className="h-4 w-4" />
                {alertCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 font-mono-tabular text-[10px] font-semibold text-white">
                    {alertCount > 9 ? '9+' : alertCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white p-3 shadow-lg z-40">
                  <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-display text-xs font-semibold text-slate-900">
                      Peringatan Stok & Kedaluwarsa ({alertCount})
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-400 hover:text-slate-600"
                    >
                      Tutup
                    </button>
                  </div>
                  {alerts.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">
                      Semua stok dan masa simpan dalam kondisi aman.
                    </p>
                  ) : (
                    <div className="max-h-72 space-y-1.5 overflow-y-auto">
                      {alerts.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => navigateTo(a.targetPage)}
                          className={`w-full rounded-lg border p-2.5 text-left transition hover:bg-slate-50 ${
                            a.level === 'danger' ? 'border-red-200 bg-red-50/40' : 'border-amber-200 bg-amber-50/40'
                          }`}
                        >
                          <p className="text-xs font-semibold text-slate-900">{a.title}</p>
                          <p className="mt-0.5 text-[11px] text-slate-600">{a.subtitle}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* User Profile */}
            <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3">
              <div className="hidden text-right sm:block">
                <p className="text-xs font-semibold text-slate-900 leading-tight">{user.full_name}</p>
                <p className="text-[11px] text-slate-500 capitalize">
                  {user.role === 'admin' ? 'Administrator' : 'Petugas Apotek'}
                </p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 font-display text-xs font-bold text-white">
                {user.full_name
                  .split(' ')
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join('')
                  .toUpperCase()}
              </div>
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl">
            {activePage === 'dashboard' && <DashboardPage onNavigate={navigateTo} />}
            {activePage === 'products' && <ProductsPage userRole={user.role} />}
            {activePage === 'categories' && <CategoriesPage userRole={user.role} />}
            {activePage === 'suppliers' && <SuppliersPage userRole={user.role} />}
            {activePage === 'batches' && <BatchesPage userRole={user.role} />}
            {activePage === 'stock-in' && (
              <TransactionsPage mode="IN" onModeChange={(m) => setActivePage(m === 'IN' ? 'stock-in' : 'stock-out')} />
            )}
            {activePage === 'stock-out' && (
              <TransactionsPage mode="OUT" onModeChange={(m) => setActivePage(m === 'IN' ? 'stock-in' : 'stock-out')} />
            )}
            {activePage === 'ai-assistant' && <AiAssistantPage />}
            {activePage === 'reports' && <ReportsPage />}
            {activePage === 'users' && user.role === 'admin' && <UsersPage />}
          </div>
        </main>
      </div>

      {/* Logout Confirmation Modal */}
      {logoutConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                <LogOut className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">Konfirmasi Keluar</h3>
                <p className="mt-1 text-sm text-slate-600">
                  Apakah Anda yakin ingin keluar dari sistem <span className="font-medium text-slate-800">Smile Apotek</span>?
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700"
              >
                Ya, Keluar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
