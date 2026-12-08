import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { apiRequest, ApiError, formatDateId, formatDateTimeId } from '../lib/api';
import { ExpiryStatusBadge, ProductThumb, TxTypeBadge } from './StatusBadge';
import type { Product, ProductBatch, StockTransaction, Supplier } from '../shared/types';

interface TransactionsPageProps {
  mode: 'IN' | 'OUT';
  onModeChange: (mode: 'IN' | 'OUT') => void;
}

export function TransactionsPage({ mode, onModeChange }: TransactionsPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [productId, setProductId] = useState<number>(0);
  const [batchId, setBatchId] = useState<number>(0);
  const [supplierId, setSupplierId] = useState<number>(0);
  const [quantity, setQuantity] = useState<string>('1');
  const [txDate, setTxDate] = useState<string>(new Date().toISOString().slice(0, 16));
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prodRes, batchRes, supRes, txRes] = await Promise.all([
        apiRequest<{ products: Product[] }>('/api/products'),
        apiRequest<{ batches: ProductBatch[] }>('/api/batches'),
        apiRequest<{ suppliers: Supplier[] }>('/api/suppliers'),
        apiRequest<{ transactions: StockTransaction[] }>(`/api/transactions?type=${mode}&limit=50`),
      ]);
      setProducts(prodRes.products);
      setBatches(batchRes.batches);
      setSuppliers(supRes.suppliers);
      setTransactions(txRes.transactions);

      if (prodRes.products.length > 0 && productId === 0) {
        setProductId(prodRes.products[0].id);
      }
      if (supRes.suppliers.length > 0 && supplierId === 0) {
        setSupplierId(supRes.suppliers[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat data transaksi stok.');
    } finally {
      setLoading(false);
    }
  }, [mode, productId, supplierId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const productBatches = useMemo(() => {
    return batches.filter((b) => b.product_id === productId);
  }, [batches, productId]);

  useEffect(() => {
    if (productBatches.length > 0) {
      if (!productBatches.some((b) => b.id === batchId)) {
        setBatchId(productBatches[0].id);
      }
    } else {
      setBatchId(0);
    }
  }, [productBatches, batchId]);

  const selectedProduct = useMemo(() => products.find((p) => p.id === productId) || null, [products, productId]);
  const selectedBatch = useMemo(() => productBatches.find((b) => b.id === batchId) || null, [productBatches, batchId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const qty = Number(quantity);
    if (!productId || !batchId) {
      setError('Pilih produk dan nomor batch terlebih dahulu.');
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      setError('Jumlah stok harus bilangan bulat lebih dari 0.');
      return;
    }
    if (mode === 'OUT' && selectedBatch && qty > selectedBatch.quantity) {
      setError(`Stok keluar (${qty}) melebihi stok batch tersedia (${selectedBatch.quantity}).`);
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'IN' ? '/api/transactions/in' : '/api/transactions/out';
      const formattedDate = txDate.replace('T', ' ') + (txDate.length === 16 ? ':00' : '');
      const res = await apiRequest<{ batchNumber: string; newQty: number }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          product_id: productId,
          batch_id: batchId,
          supplier_id: mode === 'IN' && supplierId > 0 ? supplierId : null,
          quantity: qty,
          transaction_date: formattedDate,
          notes: notes.trim(),
        }),
      });
      setSuccessMsg(
        `Transaksi ${mode === 'IN' ? 'stok masuk' : 'stok keluar'} berhasil disimpan untuk batch ${res.batchNumber}. Sisa stok batch kini ${res.newQty}.`
      );
      setQuantity('1');
      setNotes('');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan transaksi stok.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setSuccessMsg(null);
              setError(null);
              onModeChange('IN');
            }}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition ${
              mode === 'IN' ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowDownLeft className="h-4 w-4" />
            <span>Stok Masuk</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSuccessMsg(null);
              setError(null);
              onModeChange('OUT');
            }}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition ${
              mode === 'OUT' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowUpRight className="h-4 w-4" />
            <span>Stok Keluar</span>
          </button>
        </div>
        <p className="text-xs text-slate-500">
          Menggunakan database transaction atomik agar stok batch dan riwayat selalu sinkron
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form Card */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="font-display text-base font-semibold text-slate-900">
            {mode === 'IN' ? 'Catat Transaksi Stok Masuk' : 'Catat Transaksi Stok Keluar'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {mode === 'IN'
              ? 'Penambahan stok otomatis pada batch terpilih dari supplier.'
              : 'Pengurangan stok otomatis dengan validasi ketersediaan batch.'}
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
          )}
          {successMsg && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Pilih Produk *</label>
              <select
                value={productId}
                onChange={(e) => setProductId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name} (Total: {p.total_stock} {p.unit})
                  </option>
                ))}
              </select>
              {selectedProduct && (
                <div className="mt-2 flex items-center gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <ProductThumb
                    imageUrl={selectedProduct.image_url}
                    name={selectedProduct.name}
                    categoryName={selectedProduct.category_name}
                  />
                  <div className="min-w-0 text-xs">
                    <p className="truncate font-medium text-slate-800">{selectedProduct.name}</p>
                    <p className="text-slate-500">
                      {selectedProduct.category_name} · {selectedProduct.brand}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Pilih Batch *</label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
              >
                {productBatches.length === 0 ? (
                  <option value={0}>Produk ini belum memiliki batch</option>
                ) : (
                  productBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batch_number} · Exp {formatDateId(b.expiry_date)} · Stok: {b.quantity}
                    </option>
                  ))
                )}
              </select>
              {selectedBatch && (
                <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-mono-tabular text-slate-700">
                    Stok Batch Tersedia: <strong>{selectedBatch.quantity}</strong> {selectedBatch.product_unit}
                  </span>
                  <ExpiryStatusBadge status={selectedBatch.expiry_status} daysRemaining={selectedBatch.days_remaining} />
                </div>
              )}
            </div>

            {mode === 'IN' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Supplier</label>
                <select
                  value={supplierId}
                  onChange={(e) => setSupplierId(Number(e.target.value))}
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
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Jumlah Barang *</label>
                <input
                  type="number"
                  min={1}
                  max={mode === 'OUT' && selectedBatch ? selectedBatch.quantity : undefined}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Tanggal Transaksi *</label>
                <input
                  type="datetime-local"
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                {mode === 'OUT' ? 'Keterangan Stok Keluar *' : 'Catatan Penerimaan'}
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={mode === 'IN' ? 'No. faktur atau keterangan penerimaan...' : 'Penjualan resep, distribusi unit, atau keterangan...'}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !batchId}
              className="w-full rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? 'Memproses Transaksi...' : mode === 'IN' ? 'Simpan Stok Masuk' : 'Simpan Stok Keluar'}
            </button>
          </form>
        </section>

        {/* History Table */}
        <section className="lg:col-span-7 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Riwayat {mode === 'IN' ? 'Stok Masuk' : 'Stok Keluar'} Terbaru
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                  <th className="py-3 pl-5 pr-3">Produk & Batch</th>
                  <th className="py-3 px-3">Jenis</th>
                  <th className="py-3 px-3 text-right">Jumlah</th>
                  <th className="py-3 px-3">Keterangan</th>
                  <th className="py-3 pl-3 pr-5">Tanggal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={5} className="p-4">
                        <div className="h-5 animate-pulse rounded bg-slate-100" />
                      </td>
                    </tr>
                  ))
                ) : transactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                      Belum ada catatan transaksi.
                    </td>
                  </tr>
                ) : (
                  transactions.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pl-5 pr-3">
                        <div className="flex items-center gap-3">
                          <ProductThumb imageUrl={t.product_image_url} name={t.product_name || ''} />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900">{t.product_name}</p>
                            <p className="font-mono-tabular text-xs text-slate-500">
                              {t.batch_number} · {t.user_full_name}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <TxTypeBadge type={t.type} />
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap">
                        {t.type === 'IN' ? '+' : '-'}
                        {t.quantity} {t.product_unit}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 max-w-xs truncate">{t.notes || '-'}</td>
                      <td className="py-3 pl-3 pr-5 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                        {formatDateTimeId(t.transaction_date)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
