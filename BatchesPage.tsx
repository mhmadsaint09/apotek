import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest, ApiError, formatDateId } from '../lib/api';
import { ExpiryStatusBadge, ProductThumb } from './StatusBadge';
import type { Product, ProductBatch, Supplier, UserRole } from '../shared/types';

export function BatchesPage({ userRole }: { userRole: UserRole }) {
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'aman' | 'mendekati' | 'kedaluwarsa'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductBatch | null>(null);
  const [form, setForm] = useState({
    product_id: 0,
    supplier_id: 0,
    batch_number: '',
    received_date: new Date().toISOString().slice(0, 10),
    expiry_date: '',
    quantity: '0',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductBatch | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);

      const [batchRes, prodRes, supRes] = await Promise.all([
        apiRequest<{ batches: ProductBatch[] }>(`/api/batches?${qs.toString()}`),
        apiRequest<{ products: Product[] }>('/api/products'),
        apiRequest<{ suppliers: Supplier[] }>('/api/suppliers'),
      ]);
      setBatches(batchRes.batches);
      setProducts(prodRes.products);
      setSuppliers(supRes.suppliers);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat data batch.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      product_id: products[0]?.id ?? 0,
      supplier_id: suppliers[0]?.id ?? 0,
      batch_number: '',
      received_date: new Date().toISOString().slice(0, 10),
      expiry_date: '',
      quantity: '20',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (b: ProductBatch) => {
    setEditing(b);
    setForm({
      product_id: b.product_id,
      supplier_id: b.supplier_id ?? 0,
      batch_number: b.batch_number,
      received_date: String(b.received_date).slice(0, 10),
      expiry_date: String(b.expiry_date).slice(0, 10),
      quantity: String(b.quantity),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.product_id || !form.batch_number.trim() || !form.received_date || !form.expiry_date) {
      setFormError('Produk, nomor batch, tanggal masuk, dan tanggal kedaluwarsa wajib diisi.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        product_id: Number(form.product_id),
        supplier_id: form.supplier_id > 0 ? Number(form.supplier_id) : null,
        batch_number: form.batch_number.trim().toUpperCase(),
        received_date: form.received_date,
        expiry_date: form.expiry_date,
        quantity: Number(form.quantity || 0),
      };

      if (editing) {
        await apiRequest(`/api/batches/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/batches', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan batch.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/batches/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus batch.');
      setDeleteTarget(null);
    }
  };

  const counts = {
    aman: batches.filter((b) => b.expiry_status === 'aman').length,
    mendekati: batches.filter((b) => b.expiry_status === 'mendekati').length,
    kedaluwarsa: batches.filter((b) => b.expiry_status === 'kedaluwarsa').length,
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama produk, kode SKU, atau nomor batch..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-10 pr-4 text-sm outline-none focus:border-teal-600"
            />
          </div>

          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Batch Baru</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: 'Semua Status' },
                { id: 'aman', label: 'Aman (>30 Hari)' },
                { id: 'mendekati', label: 'Mendekati (1–30 Hari)' },
                { id: 'kedaluwarsa', label: 'Kedaluwarsa' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {statusFilter === 'all' && (
            <div className="flex items-center gap-3 text-xs text-slate-600 font-mono-tabular">
              <span className="text-emerald-700">Aman: {counts.aman}</span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700">Mendekati: {counts.mendekati}</span>
              <span aria-hidden="true">·</span>
              <span className="text-red-700">Kedaluwarsa: {counts.kedaluwarsa}</span>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {/* Batch Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="py-3 pl-5 pr-3">Produk</th>
                <th className="py-3 px-3">Nomor Batch</th>
                <th className="py-3 px-3">Supplier</th>
                <th className="py-3 px-3">Tgl Masuk</th>
                <th className="py-3 px-3">Tgl Kedaluwarsa</th>
                <th className="py-3 px-3 text-right">Stok</th>
                <th className="py-3 px-3">Status Otomatis</th>
                <th className="py-3 pl-3 pr-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={8} className="p-4">
                      <div className="h-5 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : batches.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-sm text-slate-500">
                    Tidak ada batch ditemukan pada filter ini.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-3">
                        <ProductThumb imageUrl={b.product_image_url} name={b.product_name || ''} />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">{b.product_name}</p>
                          <p className="font-mono-tabular text-xs text-slate-500">{b.product_code}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono-tabular font-semibold text-slate-800 whitespace-nowrap">
                      {b.batch_number}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">{b.supplier_company || '-'}</td>
                    <td className="py-3 px-3 font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
                      {formatDateId(b.received_date)}
                    </td>
                    <td className="py-3 px-3 font-mono-tabular text-xs font-medium text-slate-800 whitespace-nowrap">
                      {formatDateId(b.expiry_date)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                      {b.quantity} {b.product_unit}
                    </td>
                    <td className="py-3 px-3">
                      <ExpiryStatusBadge status={b.expiry_status} daysRemaining={b.days_remaining} />
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEdit(b)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                        title="Edit Batch"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      {userRole === 'admin' && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(b)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                          title="Hapus Batch"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editing ? 'Edit Data Batch' : 'Tambah Batch Produk'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            {formError && (
              <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{formError}</div>
            )}
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Produk *</label>
                <select
                  disabled={Boolean(editing)}
                  value={form.product_id}
                  onChange={(e) => setForm({ ...form, product_id: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600 disabled:bg-slate-100"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Nomor Batch *</label>
                  <input
                    type="text"
                    value={form.batch_number}
                    onChange={(e) => setForm({ ...form, batch_number: e.target.value })}
                    placeholder="PCM-2026-C1"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Supplier</label>
                  <select
                    value={form.supplier_id}
                    onChange={(e) => setForm({ ...form, supplier_id: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  >
                    <option value={0}>-- Pilih Supplier --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.company_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Tanggal Masuk *</label>
                  <input
                    type="date"
                    value={form.received_date}
                    onChange={(e) => setForm({ ...form, received_date: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Tanggal Kedaluwarsa *</label>
                  <input
                    type="date"
                    value={form.expiry_date}
                    onChange={(e) => setForm({ ...form, expiry_date: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                  />
                </div>
              </div>
              {!editing && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Jumlah Stok Awal *</label>
                  <input
                    type="number"
                    min={0}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                  />
                </div>
              )}
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">
                  Batal
                </button>
                <button type="submit" disabled={saving} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60">
                  {saving ? 'Menyimpan...' : 'Simpan Batch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-slate-900">Hapus Batch</h3>
            <p className="mt-2 text-sm text-slate-600">
              Yakin ingin menghapus batch <span className="font-mono-tabular font-semibold">{deleteTarget.batch_number}</span> ({deleteTarget.product_name})?
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">
                Batal
              </button>
              <button type="button" onClick={confirmDelete} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
