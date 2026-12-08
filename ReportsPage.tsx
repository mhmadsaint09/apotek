import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Search } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiRequest, ApiError, formatBytes, formatDateId, formatDateTimeId } from '../lib/api';
import { ProductThumb } from './StatusBadge';

type ReportTab = 'in' | 'out' | 'expired' | 'expiring' | 'activities' | 'ai';

const TAB_LIST: Array<{ id: ReportTab; label: string }> = [
  { id: 'in', label: 'Stok Masuk' },
  { id: 'out', label: 'Stok Keluar' },
  { id: 'expired', label: 'Produk Kedaluwarsa' },
  { id: 'expiring', label: 'Hampir Kedaluwarsa' },
  { id: 'activities', label: 'Aktivitas Pengguna' },
  { id: 'ai', label: 'Riwayat AI Assistant' },
];

export function ReportsPage() {
  const [tab, setTab] = useState<ReportTab>('in');
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ tab });
      if (search.trim()) qs.set('search', search.trim());
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      const res = await apiRequest<{ rows: Array<Record<string, unknown>> }>(`/api/reports?${qs.toString()}`);
      setRows(res.rows);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat laporan.');
    } finally {
      setLoading(false);
    }
  }, [tab, search, startDate, endDate]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const getExportTableData = (): { headers: string[]; body: string[][] } => {
    if (tab === 'in' || tab === 'out') {
      return {
        headers: ['Tanggal', 'Kode', 'Produk', 'Batch', 'Jumlah', 'Petugas', 'Catatan'],
        body: rows.map((r) => [
          formatDateTimeId(String(r.transaction_date)),
          String(r.product_code || ''),
          String(r.product_name || ''),
          String(r.batch_number || ''),
          `${r.quantity} ${r.product_unit || ''}`,
          String(r.username || ''),
          String(r.notes || '-'),
        ]),
      };
    }
    if (tab === 'expired' || tab === 'expiring') {
      return {
        headers: ['Kode', 'Produk', 'Batch', 'Kedaluwarsa', 'Sisa Hari', 'Stok', 'Supplier'],
        body: rows.map((r) => [
          String(r.product_code || ''),
          String(r.product_name || ''),
          String(r.batch_number || ''),
          formatDateId(String(r.expiry_date)),
          String(r.days_remaining ?? 0),
          `${r.quantity} ${r.product_unit || ''}`,
          String(r.supplier_company || '-'),
        ]),
      };
    }
    if (tab === 'activities') {
      return {
        headers: ['Waktu', 'Pengguna', 'Aksi', 'Entitas', 'Detail'],
        body: rows.map((r) => [
          formatDateTimeId(String(r.created_at)),
          String(r.username || ''),
          String(r.action || ''),
          String(r.entity_type || ''),
          String(r.details || ''),
        ]),
      };
    }
    return {
      headers: ['Tanggal', 'Judul Katalog', 'Kategori', 'Merek', 'Ukuran Sharp', 'Pengguna'],
      body: rows.map((r) => [
        formatDateTimeId(String(r.created_at)),
        String(r.catalog_title || r.product_name || ''),
        String(r.category_name || ''),
        String(r.brand || ''),
        r.original_size_bytes
          ? `${formatBytes(Number(r.original_size_bytes))} -> ${formatBytes(Number(r.optimized_size_bytes))}`
          : '-',
        String(r.username || ''),
      ]),
    };
  };

  const exportCsv = () => {
    const { headers, body } = getExportTableData();
    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const csv = [headers.map(escapeCsv).join(','), ...body.map((row) => row.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-apotekcloud-${tab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    const { headers, body } = getExportTableData();
    const doc = new jsPDF({ orientation: 'landscape' });
    const tabLabel = TAB_LIST.find((t) => t.id === tab)?.label || tab;
    doc.setFontSize(14);
    doc.text(`Smile Apotek — Laporan ${tabLabel}`, 14, 15);
    doc.setFontSize(9);
    doc.text(`Dicetak pada: ${new Date().toLocaleString('id-ID')}`, 14, 21);

    autoTable(doc, {
      startY: 26,
      head: [headers],
      body,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [15, 118, 110] },
    });

    doc.save(`laporan-apotekcloud-${tab}.pdf`);
  };

  const { headers, body } = getExportTableData();

  return (
    <div className="space-y-5">
      {/* Tabs & Export */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {TAB_LIST.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportCsv}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4 text-teal-700" />
              <span>Ekspor CSV</span>
            </button>
            <button
              type="button"
              onClick={exportPdf}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              <span>Ekspor PDF</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk, batch, atau aktivitas..."
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-teal-600"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500 whitespace-nowrap">Dari:</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-500 whitespace-nowrap">Sampai:</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {/* Report Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                {headers.map((h) => (
                  <th key={h} className="py-3 px-4 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={headers.length} className="p-4">
                      <div className="h-5 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : body.length === 0 ? (
                <tr>
                  <td colSpan={headers.length} className="py-12 text-center text-sm text-slate-500">
                    Tidak ada data laporan untuk filter yang dipilih.
                  </td>
                </tr>
              ) : (
                body.map((row, rIdx) => {
                  const rawRow = rows[rIdx];
                  const productColIdx =
                    tab === 'in' || tab === 'out'
                      ? 2
                      : tab === 'expired' || tab === 'expiring'
                        ? 1
                        : tab === 'ai'
                          ? 1
                          : -1;
                  const thumbUrl =
                    rawRow && (rawRow.product_image_url || rawRow.image_url)
                      ? String(rawRow.product_image_url || rawRow.image_url)
                      : null;

                  return (
                    <tr key={rIdx} className="hover:bg-slate-50/70">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="py-3 px-4 text-xs text-slate-700">
                          {cIdx === productColIdx ? (
                            <div className="flex items-center gap-2.5">
                              <ProductThumb imageUrl={thumbUrl} name={cell} />
                              <span>{cell}</span>
                            </div>
                          ) : (
                            cell
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
