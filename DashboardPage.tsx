import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Clock,
  Package,
  TrendingDown,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiError, formatDateId, formatDateTimeId } from '../lib/api';
import { ExpiryStatusBadge, ProductThumb, TxTypeBadge } from './StatusBadge';
import type { ProductBatch } from '../shared/types';

interface DashboardData {
  stats: {
    totalProducts: number;
    totalStock: number;
    expiringSoonCount: number;
    expiredCount: number;
    lowStockCount: number;
    totalTransactionsIn: number;
    totalTransactionsOut: number;
  };
  chart: Array<{ date: string; label: string; masuk: number; keluar: number }>;
  expiringSoonList: ProductBatch[];
  expiredList: ProductBatch[];
  lowStockList: Array<{
    id: number;
    code: string;
    name: string;
    unit: string;
    min_stock: number;
    image_url?: string | null;
    category_name: string;
    total_stock: number;
  }>;
  recentTransactions: Array<{
    id: number;
    type: 'IN' | 'OUT';
    quantity: number;
    transaction_date: string;
    notes: string | null;
    product_code: string;
    product_name: string;
    product_unit: string;
    product_image_url?: string | null;
    batch_number: string;
    user_full_name: string;
  }>;
}

export function DashboardPage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DashboardData>('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat data dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        <p className="font-semibold">Gagal memuat ringkasan dashboard</p>
        <p className="mt-1">{error}</p>
        <button
          onClick={loadDashboard}
          className="mt-4 rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  const { stats, chart, expiringSoonList, lowStockList, recentTransactions } = data;
  const maxChartVal = Math.max(10, ...chart.flatMap((c) => [c.masuk, c.keluar]));

  const statCards = [
    {
      label: 'Total Jenis Produk',
      value: stats.totalProducts,
      unit: 'item',
      icon: Package,
      accent: 'text-teal-700 bg-teal-50',
      target: 'products',
    },
    {
      label: 'Total Stok Keseluruhan',
      value: stats.totalStock,
      unit: 'unit',
      icon: Boxes,
      accent: 'text-emerald-700 bg-emerald-50',
      target: 'batches',
    },
    {
      label: 'Hampir Kedaluwarsa',
      value: stats.expiringSoonCount,
      unit: 'batch',
      icon: Clock,
      accent: 'text-amber-700 bg-amber-50',
      target: 'batches',
    },
    {
      label: 'Produk Kedaluwarsa',
      value: stats.expiredCount,
      unit: 'batch',
      icon: XCircle,
      accent: 'text-red-700 bg-red-50',
      target: 'batches',
    },
    {
      label: 'Stok Minimum',
      value: stats.lowStockCount,
      unit: 'produk',
      icon: TrendingDown,
      accent: 'text-amber-700 bg-amber-50',
      target: 'products',
    },
    {
      label: 'Total Transaksi Masuk',
      value: stats.totalTransactionsIn,
      unit: 'transaksi',
      icon: ArrowDownLeft,
      accent: 'text-teal-700 bg-teal-50',
      target: 'stock-in',
    },
    {
      label: 'Total Transaksi Keluar',
      value: stats.totalTransactionsOut,
      unit: 'transaksi',
      icon: ArrowUpRight,
      accent: 'text-slate-700 bg-slate-100',
      target: 'stock-out',
    },
  ];

  return (
    <div className="space-y-6">
      {/* 7 Real-Data KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigate(card.target)}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition hover:border-teal-300"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="font-mono-tabular text-2xl font-bold text-slate-900">
                  {card.value.toLocaleString('id-ID')}
                </span>
                <span className="text-xs text-slate-500">{card.unit}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Chart + Low Stock */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Bar Chart Transaksi Stok Masuk & Keluar */}
        <section className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Grafik Transaksi Stok Masuk & Keluar
              </h2>
              <p className="text-xs text-slate-500">
                Pergerakan stok aktual 14 hari terakhir dari database
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-teal-600" />
                Stok Masuk
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-300" />
                Stok Keluar
              </span>
            </div>
          </div>

          <div className="relative">
            <div className="grid grid-cols-14 gap-1.5 sm:gap-2 items-end h-52 pt-6 pb-2 border-b border-slate-200">
              {chart.map((d, idx) => {
                const inPct = Math.round((d.masuk / maxChartVal) * 100);
                const outPct = Math.round((d.keluar / maxChartVal) * 100);
                return (
                  <div
                    key={d.date}
                    onMouseEnter={() => setHoveredDay(idx)}
                    onMouseLeave={() => setHoveredDay(null)}
                    className="relative flex h-full flex-col items-center justify-end gap-1"
                  >
                    {hoveredDay === idx && (
                      <div className="pointer-events-none absolute -top-11 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-900 px-2.5 py-1 text-[11px] text-white shadow-sm">
                        {d.label}: +{d.masuk} / -{d.keluar}
                      </div>
                    )}
                    <div className="flex w-full max-w-[26px] items-end justify-center gap-0.5 h-full">
                      <div
                        style={{ height: `${Math.max(d.masuk > 0 ? 6 : 2, inPct)}%` }}
                        className="w-1/2 rounded-t bg-teal-600 transition-all"
                        title={`Masuk: ${d.masuk}`}
                      />
                      <div
                        style={{ height: `${Math.max(d.keluar > 0 ? 6 : 2, outPct)}%` }}
                        className="w-1/2 rounded-t bg-emerald-300 transition-all"
                        title={`Keluar: ${d.keluar}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 grid grid-cols-14 gap-1 text-center text-[10px] text-slate-500">
              {chart.map((d, idx) => (
                <span key={d.date} className={idx % 2 === 0 ? 'truncate' : 'hidden sm:block truncate'}>
                  {d.label}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Produk Stok Minimum */}
        <section className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5 flex flex-col">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Produk Stok Rendah</h2>
              <p className="text-xs text-slate-500">Total stok di bawah atau sama dengan batas minimum</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stock-in')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
            >
              <span>Restok</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {lowStockList.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-8 text-center text-sm text-slate-500">
              Seluruh produk memiliki stok di atas batas minimum.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {lowStockList.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ProductThumb imageUrl={item.image_url} name={item.name} categoryName={item.category_name} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{item.name}</p>
                      <p className="text-xs text-slate-500 truncate">
                        <span className="font-mono-tabular">{item.code}</span> · {item.category_name}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono-tabular text-sm font-semibold text-amber-700">
                      {item.total_stock} {item.unit}
                    </p>
                    <p className="font-mono-tabular text-[11px] text-slate-500">Min: {item.min_stock}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Expiring Soon + Recent Transactions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Produk Hampir Kedaluwarsa */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Daftar Produk Hampir Kedaluwarsa
                </h2>
                <p className="text-xs text-slate-500">Batch dengan sisa masa simpan 1–30 hari</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('batches')}
              className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
            >
              Lihat Semua
            </button>
          </div>

          {expiringSoonList.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Tidak ada batch yang mendekati kedaluwarsa dalam 30 hari ke depan.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2 pr-3">Produk & Batch</th>
                    <th className="py-2 px-3">Kedaluwarsa</th>
                    <th className="py-2 px-3 text-right">Stok</th>
                    <th className="py-2 pl-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expiringSoonList.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2.5">
                          <ProductThumb imageUrl={b.product_image_url} name={b.product_name || ''} />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800">{b.product_name}</p>
                            <p className="font-mono-tabular text-xs text-slate-500">{b.batch_number}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                        {formatDateId(b.expiry_date)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-tabular font-medium text-slate-800 whitespace-nowrap">
                        {b.quantity} {b.product_unit}
                      </td>
                      <td className="py-2.5 pl-3">
                        <ExpiryStatusBadge status={b.expiry_status} daysRemaining={b.days_remaining} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Aktivitas Transaksi Terbaru */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Aktivitas Transaksi Terbaru
              </h2>
              <p className="text-xs text-slate-500">Catatan mutasi stok masuk & keluar terakhir</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
            >
              Buka Laporan
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2 pr-3">Produk / Batch</th>
                  <th className="py-2 px-3">Jenis</th>
                  <th className="py-2 px-3 text-right">Jumlah</th>
                  <th className="py-2 pl-3">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2.5">
                        <ProductThumb imageUrl={tx.product_image_url} name={tx.product_name} />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800">{tx.product_name}</p>
                          <p className="font-mono-tabular text-xs text-slate-500">
                            {tx.batch_number} · {tx.user_full_name}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <TxTypeBadge type={tx.type} />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                      {tx.type === 'IN' ? '+' : '-'}
                      {tx.quantity}
                    </td>
                    <td className="py-2.5 pl-3 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTimeId(tx.transaction_date)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
