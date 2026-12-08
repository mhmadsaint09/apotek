import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest, ApiError, formatDateId } from '../lib/api';
import { ProductThumb } from './StatusBadge';
import type { Supplier, UserRole } from '../shared/types';

export function SuppliersPage({ userRole }: { userRole: UserRole }) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState({ name: '', company_name: '', phone: '', address: '', email: '' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [detailData, setDetailData] = useState<{
    supplier: Supplier;
    batches: Array<{ id: number; batch_number: string; product_code: string; product_name: string; product_image_url?: string | null; received_date: string; expiry_date: string; quantity: number }>;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiRequest<{ suppliers: Supplier[] }>(`/api/suppliers${qs}`);
      setSuppliers(res.suppliers);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat data supplier.');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const openAdd = () => {
    setEditing(null);
    setForm({ name: '', company_name: '', phone: '', address: '', email: '' });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setForm({
      name: s.name,
      company_name: s.company_name,
      phone: s.phone,
      address: s.address,
      email: s.email || '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.company_name.trim() || !form.phone.trim() || !form.address.trim()) {
      setFormError('Nama kontak, nama perusahaan, nomor telepon, dan alamat wajib diisi.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await apiRequest(`/api/suppliers/${editing.id}`, { method: 'PUT', body: JSON.stringify(form) });
      } else {
        await apiRequest('/api/suppliers', { method: 'POST', body: JSON.stringify(form) });
      }
      setModalOpen(false);
      await loadSuppliers();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan supplier.');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await apiRequest<{
        supplier: Supplier;
        batches: Array<{ id: number; batch_number: string; product_code: string; product_name: string; product_image_url?: string | null; received_date: string; expiry_date: string; quantity: number }>;
      }>(`/api/suppliers/${id}`);
      setDetailData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat detail supplier.');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/suppliers/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadSuppliers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus supplier.');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama supplier, perusahaan PBF, atau email..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-10 pr-4 text-sm outline-none focus:border-teal-600"
          />
        </div>
        {userRole === 'admin' && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Supplier</span>
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="py-3 pl-5 pr-3">Perusahaan / Distributor</th>
                <th className="py-3 px-3">Narahubung</th>
                <th className="py-3 px-3">Telepon & Email</th>
                <th className="py-3 px-3 text-right">Batch Dipasok</th>
                <th className="py-3 pl-3 pr-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={5} className="p-4">
                      <div className="h-5 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : suppliers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-slate-500">
                    Data supplier tidak ditemukan.
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pl-5 pr-3">
                      <p className="font-medium text-slate-900">{s.company_name}</p>
                      <p className="text-xs text-slate-500 truncate max-w-xs">{s.address}</p>
                    </td>
                    <td className="py-3 px-3 text-slate-700">{s.name}</td>
                    <td className="py-3 px-3">
                      <p className="font-mono-tabular text-xs text-slate-800">{s.phone}</p>
                      <p className="text-xs text-slate-500">{s.email || '-'}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-teal-700">
                      {s.batch_count ?? 0}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDetail(s.id)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                        title="Detail Supplier"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      {userRole === 'admin' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                            title="Edit Supplier"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(s)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                            title="Hapus Supplier"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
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
                {editing ? 'Edit Supplier' : 'Tambah Supplier'}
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
                <label className="mb-1 block text-xs font-medium text-slate-700">Nama Perusahaan *</label>
                <input
                  type="text"
                  value={form.company_name}
                  onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Nama Supplier / Kontak *</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Nomor Telepon *</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Alamat Lengkap *</label>
                <textarea
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">
                  Batal
                </button>
                <button type="submit" disabled={saving} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60">
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-semibold text-slate-900">Detail Supplier</h3>
              <button type="button" onClick={() => setDetailData(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2 text-sm">
              <p className="text-lg font-bold text-slate-900">{detailData.supplier.company_name}</p>
              <p className="text-slate-600">Kontak: {detailData.supplier.name} · Telp: {detailData.supplier.phone}</p>
              <p className="text-slate-600">Email: {detailData.supplier.email || '-'}</p>
              <p className="text-slate-600">Alamat: {detailData.supplier.address}</p>
            </div>
            <div className="mt-5">
              <h4 className="mb-2 font-display text-sm font-semibold text-slate-900">
                Riwayat Pasokan Batch ({detailData.batches.length})
              </h4>
              {detailData.batches.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada pasokan batch tercatat.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Produk</th>
                        <th className="py-2 px-3">Batch</th>
                        <th className="py-2 px-3">Tgl Masuk</th>
                        <th className="py-2 px-3 text-right">Stok</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailData.batches.map((b) => (
                        <tr key={b.id}>
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-2.5">
                              <ProductThumb imageUrl={b.product_image_url} name={b.product_name} />
                              <span className="font-medium text-slate-800">{b.product_name}</span>
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono-tabular text-slate-600">{b.batch_number}</td>
                          <td className="py-2 px-3 font-mono-tabular text-slate-600">{formatDateId(b.received_date)}</td>
                          <td className="py-2 px-3 text-right font-mono-tabular font-semibold">{b.quantity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-slate-900">Hapus Supplier</h3>
            <p className="mt-2 text-sm text-slate-600">
              Yakin ingin menghapus <span className="font-semibold text-slate-900">{deleteTarget.company_name}</span>?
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
