import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Eye,
  ImagePlus,
  Pencil,
  Plus,
  ScanLine,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  apiRequest,
  ApiError,
  formatBytes,
  formatDateId,
  formatRupiah,
} from '../lib/api';
import { prepareImageForUpload } from '../lib/imagePrep';
import { ExpiryStatusBadge, ProductThumb } from './StatusBadge';
import type { Category, Product, ProductBatch, UserRole } from '../shared/types';

interface ProductsPageProps {
  userRole: UserRole;
}

const EMPTY_FORM = {
  code: '',
  name: '',
  category_id: 0,
  brand: '',
  dosage_form: '',
  unit: 'Strip',
  purchase_price: '',
  selling_price: '',
  min_stock: '10',
  description: '',
  image_url: '',
};

export function ProductsPage({ userRole }: ProductsPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [uploadStats, setUploadStats] = useState<{
    originalSizeBytes: number;
    optimizedSizeBytes: number;
    storageProvider: string;
  } | null>(null);

  // Detail Modal
  const [detailData, setDetailData] = useState<{ product: Product; batches: ProductBatch[] } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Scan Kemasan AI Modal
  const [scanOpen, setScanOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanReview, setScanReview] = useState<{
    confidence: 'tinggi' | 'sedang' | 'rendah';
    notes: string;
  } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (categoryFilter > 0) qs.set('categoryId', String(categoryFilter));

      const [prodRes, catRes] = await Promise.all([
        apiRequest<{ products: Product[] }>(`/api/products?${qs.toString()}`),
        apiRequest<{ categories: Category[] }>('/api/categories'),
      ]);
      setProducts(prodRes.products);
      setCategories(catRes.categories);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat daftar produk.');
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const suggestNextCode = useCallback(() => {
    let maxNum = products.length;
    for (const p of products) {
      const m = p.code.match(/(\d+)$/);
      if (m) {
        const n = Number(m[1]);
        if (n > maxNum) maxNum = n;
      }
    }
    return `OBT-${String(maxNum + 1).padStart(3, '0')}`;
  }, [products]);

  const openAdd = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      category_id: categories[0]?.id ?? 0,
    });
    setFormError(null);
    setUploadStats(null);
    setScanReview(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditingId(p.id);
    setForm({
      code: p.code,
      name: p.name,
      category_id: p.category_id,
      brand: p.brand,
      dosage_form: p.dosage_form,
      unit: p.unit,
      purchase_price: String(p.purchase_price),
      selling_price: String(p.selling_price),
      min_stock: String(p.min_stock),
      description: p.description || '',
      image_url: p.image_url || '',
    });
    setFormError(null);
    setUploadStats(null);
    setScanReview(null);
    setModalOpen(true);
  };

  const openScanModal = () => {
    setScanError(null);
    setCameraError(null);
    setScanOpen(true);
  };

  const closeScanModal = () => {
    stopCamera();
    setScanOpen(false);
  };

  const startCamera = async () => {
    setCameraError(null);
    setScanError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser tidak mendukung kamera langsung. Silakan gunakan tombol pilih/ambil foto.');
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError(
        'Izin kamera ditolak atau kamera tidak tersedia. Gunakan tombol "Ambil / Pilih Foto Kemasan" di bawah.'
      );
      stopCamera();
    }
  };

  const handleScanFile = async (rawFile: File) => {
    setScanning(true);
    setScanError(null);
    setFormError(null);

    try {
      const prepared = await prepareImageForUpload(rawFile, 1400);
      const fd = new FormData();
      fd.append('image', prepared.file);

      const res = await apiRequest<{
        imageUrl: string;
        originalSizeBytes: number;
        optimizedSizeBytes: number;
        storageProvider: string;
        extracted: {
          name: string;
          brand: string;
          suggestedCategory: string;
          dosageForm: string;
          unit: string;
          description: string;
          confidence: 'tinggi' | 'sedang' | 'rendah';
          notes: string;
        };
      }>('/api/products/scan-packaging', {
        method: 'POST',
        body: fd,
      });

      const matchedCategory =
        categories.find((c) => c.name.toLowerCase() === res.extracted.suggestedCategory.toLowerCase()) ||
        categories.find((c) => c.name.toLowerCase().includes(res.extracted.suggestedCategory.toLowerCase())) ||
        categories[0];

      stopCamera();
      setScanOpen(false);
      setEditingId(null);
      setForm((prev) => ({
        ...EMPTY_FORM,
        code: modalOpen && prev.code.trim() ? prev.code : suggestNextCode(),
        name: res.extracted.name || '',
        brand: res.extracted.brand || '',
        category_id: matchedCategory?.id ?? 0,
        dosage_form: res.extracted.dosageForm || '',
        unit: res.extracted.unit || 'Strip',
        min_stock: '10',
        description: res.extracted.description || '',
        image_url: res.imageUrl,
      }));
      setUploadStats({
        originalSizeBytes: res.originalSizeBytes,
        optimizedSizeBytes: res.optimizedSizeBytes,
        storageProvider: res.storageProvider,
      });
      setScanReview({
        confidence: res.extracted.confidence,
        notes: res.extracted.notes,
      });
      setModalOpen(true);
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object' && 'imageUrl' in err.data) {
        const d = err.data as {
          imageUrl: string;
          originalSizeBytes?: number;
          optimizedSizeBytes?: number;
          storageProvider?: string;
        };
        stopCamera();
        setScanOpen(false);
        setEditingId(null);
        setForm({
          ...EMPTY_FORM,
          code: suggestNextCode(),
          category_id: categories[0]?.id ?? 0,
          image_url: d.imageUrl,
        });
        if (d.originalSizeBytes && d.optimizedSizeBytes && d.storageProvider) {
          setUploadStats({
            originalSizeBytes: d.originalSizeBytes,
            optimizedSizeBytes: d.optimizedSizeBytes,
            storageProvider: d.storageProvider,
          });
        }
        setScanReview(null);
        setFormError(`${err.message} Foto kemasan tetap terpasang agar Anda dapat melengkapi data secara manual.`);
        setModalOpen(true);
      } else {
        setScanError(err instanceof Error ? err.message : 'Gagal memindai foto kemasan produk.');
      }
    } finally {
      setScanning(false);
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Kamera belum siap. Tunggu sebentar atau pilih foto dari perangkat.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError('Gagal mengambil gambar dari kamera.');
          return;
        }
        const captured = new File([blob], `scan-kemasan-${Date.now()}.jpg`, { type: 'image/jpeg' });
        handleScanFile(captured);
      },
      'image/jpeg',
      0.9
    );
  };

  const handleImageUpload = async (rawFile: File) => {
    setUploadingImg(true);
    setFormError(null);
    try {
      const prepared = await prepareImageForUpload(rawFile, 1200);
      if (prepared.file.size > 5 * 1024 * 1024) {
        setFormError('Ukuran gambar melebihi batas maksimal 5 MB.');
        return;
      }

      const fd = new FormData();
      fd.append('image', prepared.file);
      const res = await apiRequest<{
        imageUrl: string;
        originalSizeBytes: number;
        optimizedSizeBytes: number;
        storageProvider: string;
      }>('/api/upload/image', {
        method: 'POST',
        body: fd,
      });
      setForm((prev) => ({ ...prev, image_url: res.imageUrl }));
      setUploadStats({
        originalSizeBytes: res.originalSizeBytes,
        optimizedSizeBytes: res.optimizedSizeBytes,
        storageProvider: res.storageProvider,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengunggah gambar produk.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!form.code.trim() || !form.name.trim() || !form.category_id || !form.brand.trim() || !form.dosage_form.trim() || !form.unit.trim()) {
      setFormError('Harap lengkapi kode, nama, kategori, merek/produsen, bentuk sediaan, dan satuan.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        category_id: Number(form.category_id),
        purchase_price: Number(form.purchase_price || 0),
        selling_price: Number(form.selling_price || 0),
        min_stock: Number(form.min_stock || 10),
      };

      if (editingId) {
        await apiRequest(`/api/products/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await fetchAll();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan produk.');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: number) => {
    setDetailLoading(true);
    setDetailData(null);
    try {
      const res = await apiRequest<{ product: Product; batches: ProductBatch[] }>(`/api/products/${id}`);
      setDetailData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat detail produk.');
    } finally {
      setDetailLoading(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/products/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await fetchAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghapus produk.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama obat, kode SKU, atau merek..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-10 pr-4 text-sm text-slate-900 outline-none focus:border-teal-600"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(Number(e.target.value))}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-teal-600"
          >
            <option value={0}>Semua Kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openScanModal}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-sm font-medium text-teal-800 transition hover:bg-teal-100 whitespace-nowrap shrink-0"
          >
            <ScanLine className="h-4 w-4" />
            <span>Scan Kemasan AI</span>
          </button>

          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Produk</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="py-3 pl-4 pr-2">Produk / Obat</th>
                <th className="py-3 px-2.5">Kategori</th>
                <th className="py-3 px-2.5">Sediaan / Satuan</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Harga Beli</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Harga Jual</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Total Stok</th>
                <th className="py-3 pl-2 pr-4 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="p-4">
                      <div className="h-6 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-slate-500">
                    Tidak ada produk yang cocok dengan kriteria pencarian.
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const isLow = Number(p.total_stock) <= Number(p.min_stock);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pl-4 pr-2 min-w-[200px] max-w-[260px]">
                        <div className="flex items-center gap-3">
                          <ProductThumb imageUrl={p.image_url} name={p.name} categoryName={p.category_name} />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 leading-snug">{p.name}</p>
                            <p className="text-xs text-slate-500 truncate">
                              <span className="font-mono-tabular font-medium text-slate-700">{p.code}</span> · {p.brand}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-2.5 text-slate-600 whitespace-nowrap">{p.category_name}</td>
                      <td className="py-3 px-2.5 text-slate-600 whitespace-nowrap">
                        {p.dosage_form} · {p.unit}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono-tabular text-slate-600 whitespace-nowrap">
                        {formatRupiah(p.purchase_price)}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                        {formatRupiah(p.selling_price)}
                      </td>
                      <td className="py-3 px-2.5 text-right whitespace-nowrap">
                        <span
                          className={`font-mono-tabular font-semibold ${
                            isLow ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {p.total_stock} {p.unit}
                        </span>
                        <p className="font-mono-tabular text-[11px] text-slate-500">
                          {p.batch_count || 0} batch · Min {p.min_stock}
                        </p>
                      </td>
                      <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => openDetail(p.id)}
                            title="Detail Produk"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            title="Edit Produk"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          {userRole === 'admin' && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              title="Hapus Produk"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editingId ? 'Edit Data Produk' : 'Tambah Produk Baru'}
              </h3>
              <div className="flex items-center gap-2">
                {!editingId && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalOpen(false);
                      openScanModal();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100"
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    <span>Isi via Scan Foto</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {scanReview && (
              <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs text-teal-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-teal-900">
                    <CheckCircle2 className="h-4 w-4 text-teal-700" />
                    Draf Terisi dari Scan Kemasan AI — Mohon Periksa Ulang
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 font-medium ${
                      scanReview.confidence === 'tinggi'
                        ? 'bg-emerald-100 text-emerald-800'
                        : scanReview.confidence === 'sedang'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-red-100 text-red-800'
                    }`}
                  >
                    Keterbacaan: {scanReview.confidence}
                  </span>
                </div>
                <p className="mt-1 leading-relaxed text-teal-900">{scanReview.notes}</p>
                <p className="mt-1 font-medium text-teal-800">
                  Data belum tersimpan sebelum Anda melengkapi Harga Beli/Jual dan menekan &quot;Simpan Produk&quot;.
                </p>
              </div>
            )}

            {formError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {formError}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Kode Produk *</label>
                  <input
                    type="text"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder="OBT-021"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Kategori *</label>
                  <select
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Nama Produk / Obat *</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Paracetamol 500 mg"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Merek / Produsen *</label>
                  <input
                    type="text"
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    placeholder="Kimia Farma"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Bentuk Sediaan *</label>
                  <input
                    type="text"
                    value={form.dosage_form}
                    onChange={(e) => setForm({ ...form, dosage_form: e.target.value })}
                    placeholder="Tablet / Sirup / Krim"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Satuan *</label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    placeholder="Strip / Botol / Tube"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Batas Stok Minimum *</label>
                  <input
                    type="number"
                    min={0}
                    value={form.min_stock}
                    onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Harga Beli (IDR)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.purchase_price}
                    onChange={(e) => setForm({ ...form, purchase_price: e.target.value })}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Harga Jual (IDR)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.selling_price}
                    onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono-tabular outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Deskripsi Produk</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Informasi kemasan, penyimpanan, atau catatan produk..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Gambar Produk (Otomatis dikompres ke WebP oleh Sharp · Maks 5 MB)
                </label>
                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                  <ProductThumb imageUrl={form.image_url} name={form.name || 'Produk'} size="lg" />
                  <div className="flex-1 space-y-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                      <ImagePlus className="h-4 w-4 text-teal-700" />
                      <span>{uploadingImg ? 'Mengompres & mengunggah...' : 'Pilih Gambar (JPG/PNG/WEBP)'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={uploadingImg}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleImageUpload(f);
                        }}
                      />
                    </label>
                    {uploadStats && (
                      <p className="font-mono-tabular text-xs text-teal-800">
                        Ukuran awal: {formatBytes(uploadStats.originalSizeBytes)} → WebP: {formatBytes(uploadStats.optimizedSizeBytes)} (
                        {uploadStats.storageProvider === 'gcs' ? 'Google Cloud Storage' : 'Penyimpanan Lokal Preview'})
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Produk'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {(detailLoading || detailData) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-semibold text-slate-900">Detail Produk & Batch</h3>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {detailLoading || !detailData ? (
              <div className="py-12 text-center text-sm text-slate-500">Memuat detail produk...</div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <ProductThumb
                    imageUrl={detailData.product.image_url}
                    name={detailData.product.name}
                    categoryName={detailData.product.category_name}
                    size="lg"
                  />
                  <div className="flex-1 space-y-1">
                    <p className="font-mono-tabular text-xs font-semibold text-teal-700">{detailData.product.code}</p>
                    <h4 className="font-display text-xl font-bold text-slate-900">{detailData.product.name}</h4>
                    <p className="text-sm text-slate-600">
                      {detailData.product.category_name} · {detailData.product.brand} · {detailData.product.dosage_form}
                    </p>
                    <div className="pt-2 flex flex-wrap gap-6 text-sm">
                      <div>
                        <span className="text-xs text-slate-500 block">Harga Beli</span>
                        <span className="font-mono-tabular font-semibold">{formatRupiah(detailData.product.purchase_price)}</span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Harga Jual</span>
                        <span className="font-mono-tabular font-semibold">{formatRupiah(detailData.product.selling_price)}</span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Total Stok</span>
                        <span className="font-mono-tabular font-semibold text-teal-700">
                          {detailData.product.total_stock} {detailData.product.unit}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Stok Minimum</span>
                        <span className="font-mono-tabular font-semibold">{detailData.product.min_stock}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {detailData.product.description && (
                  <p className="rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700">
                    {detailData.product.description}
                  </p>
                )}

                <div>
                  <h5 className="mb-2 font-display text-sm font-semibold text-slate-900">
                    Daftar Batch Terkait ({detailData.batches.length})
                  </h5>
                  {detailData.batches.length === 0 ? (
                    <p className="text-sm text-slate-500">Belum ada batch untuk produk ini.</p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-3">No. Batch</th>
                            <th className="py-2.5 px-3">Supplier</th>
                            <th className="py-2.5 px-3">Kedaluwarsa</th>
                            <th className="py-2.5 px-3 text-right">Stok</th>
                            <th className="py-2.5 px-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailData.batches.map((b) => (
                            <tr key={b.id}>
                              <td className="py-2.5 px-3 font-mono-tabular font-medium text-slate-900">{b.batch_number}</td>
                              <td className="py-2.5 px-3 text-slate-600">{b.supplier_company || '-'}</td>
                              <td className="py-2.5 px-3 font-mono-tabular text-slate-600">{formatDateId(b.expiry_date)}</td>
                              <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold">{b.quantity}</td>
                              <td className="py-2.5 px-3">
                                <ExpiryStatusBadge status={b.expiry_status} daysRemaining={b.days_remaining} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="font-display text-lg font-semibold text-slate-900">Konfirmasi Hapus Produk</h3>
            <p className="mt-2 text-sm text-slate-600">
              Apakah Anda yakin ingin menghapus produk <span className="font-semibold text-slate-900">{deleteTarget.name}</span> ({deleteTarget.code})? Seluruh batch dan riwayat transaksi terkait produk ini juga akan terhapus.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus Produk'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Scan Kemasan AI Modal */}
      {scanOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Scan Kemasan Produk (AI)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Foto kemasan untuk mengisi draf form produk secara otomatis
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeScanModal}
                disabled={scanning}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {scanError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                {scanError}
              </div>
            )}

            {cameraError && (
              <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                {cameraError}
              </div>
            )}

            <div className="space-y-4">
              {cameraActive ? (
                <div className="space-y-3">
                  <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950 aspect-video">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="h-full w-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-4 rounded-lg border-2 border-dashed border-white/60" />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={stopCamera}
                      disabled={scanning}
                      className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Tutup Kamera
                    </button>
                    <button
                      type="button"
                      onClick={captureFromCamera}
                      disabled={scanning}
                      className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                    >
                      <Camera className="h-4 w-4" />
                      <span>{scanning ? 'Membaca Kemasan...' : 'Ambil Foto & Scan AI'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-5 text-center">
                  <ScanLine className="mx-auto mb-2.5 h-8 w-8 text-teal-700" />
                  <p className="text-sm font-medium text-slate-800">
                    Arahkan kamera ke sisi depan kemasan obat / produk
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Foto otomatis dikompres sebelum dikirim. Hasil scan akan dibuka sebagai draf untuk Anda cek terlebih dahulu.
                  </p>

                  <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
                    <button
                      type="button"
                      onClick={startCamera}
                      disabled={scanning}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                    >
                      <Camera className="h-4 w-4" />
                      <span>Buka Kamera Langsung</span>
                    </button>

                    <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                      <Upload className="h-4 w-4 text-teal-700" />
                      <span>{scanning ? 'Memproses Foto...' : 'Pilih / Ambil Foto'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={scanning}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) handleScanFile(f);
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}

              {scanning && (
                <div className="flex items-center justify-center gap-2.5 rounded-xl border border-teal-100 bg-teal-50/70 px-4 py-3 text-xs font-medium text-teal-900">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-teal-700 border-t-transparent" />
                  <span>Mengoptimalkan foto dan membaca label kemasan dengan AI...</span>
                </div>
              )}

              <div className="rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-700">Tips agar hasil baca akurat:</p>
                <p>• Pastikan nama obat, dosis (mg/ml), dan merek terlihat jelas dan tidak silau lampu.</p>
                <p>• Harga beli dan harga jual tetap diisi manual pada form draf sebelum disimpan.</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
