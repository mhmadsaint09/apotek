import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  ImagePlus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { apiRequest, ApiError, formatBytes, formatDateTimeId } from '../lib/api';
import { prepareImageForUpload } from '../lib/imagePrep';
import { ProductThumb } from './StatusBadge';
import type { AiCatalogOutput, AiGenerationRecord, Category } from '../shared/types';

export function AiAssistantPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [history, setHistory] = useState<AiGenerationRecord[]>([]);
  const [productName, setProductName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [brand, setBrand] = useState('');
  const [officialInfo, setOfficialInfo] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [currentResult, setCurrentResult] = useState<{
    result: AiCatalogOutput;
    imageUrl: string | null;
    originalSizeBytes: number | null;
    optimizedSizeBytes: number | null;
  } | null>(null);

  const loadInitial = async () => {
    try {
      const [catRes, histRes] = await Promise.all([
        apiRequest<{ categories: Category[] }>('/api/categories'),
        apiRequest<{ history: AiGenerationRecord[] }>('/api/ai/history'),
      ]);
      setCategories(catRes.categories);
      if (catRes.categories.length > 0 && !categoryName) {
        setCategoryName(catRes.categories[0].name);
      }
      setHistory(histRes.history);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memuat riwayat AI Assistant.');
    }
  };

  useEffect(() => {
    loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFileSelect = async (file: File | null) => {
    setError(null);
    if (!file) {
      setImageFile(null);
      setImagePreview(null);
      return;
    }
    try {
      const prepared = await prepareImageForUpload(file, 1400);
      if (prepared.file.size > 5 * 1024 * 1024) {
        setError('Ukuran gambar melebihi batas maksimal 5 MB.');
        return;
      }
      setImageFile(prepared.file);
      const reader = new FileReader();
      reader.onload = () => setImagePreview(typeof reader.result === 'string' ? reader.result : null);
      reader.readAsDataURL(prepared.file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Format gambar tidak didukung. Gunakan JPG, PNG, atau WEBP.');
    }
  };

  const runGenerate = async () => {
    setError(null);
    if (!productName.trim() || !categoryName.trim() || !brand.trim() || !officialInfo.trim()) {
      setError('Nama produk, kategori, merek/produsen, dan informasi resmi produk wajib diisi.');
      return;
    }

    setGenerating(true);
    try {
      const fd = new FormData();
      fd.append('productName', productName.trim());
      fd.append('categoryName', categoryName.trim());
      fd.append('brand', brand.trim());
      fd.append('officialInfo', officialInfo.trim());
      if (imageFile) {
        fd.append('image', imageFile);
      }

      const res = await apiRequest<{
        id: number;
        imageUrl: string | null;
        originalSizeBytes: number | null;
        optimizedSizeBytes: number | null;
        result: AiCatalogOutput;
      }>('/api/ai/generate', {
        method: 'POST',
        body: fd,
      });

      setCurrentResult({
        result: res.result,
        imageUrl: res.imageUrl,
        originalSizeBytes: res.originalSizeBytes,
        optimizedSizeBytes: res.optimizedSizeBytes,
      });
      await loadInitial();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menghasilkan konten katalog AI.');
    } finally {
      setGenerating(false);
    }
  };

  const buildPlainText = (res: AiCatalogOutput) => {
    return [
      `JUDUL KATALOG:\n${res.catalogTitle}`,
      `\nDESKRIPSI PRODUK:\n${res.description}`,
      `\nALTERNATIF CAPTION:\n${res.captions.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
      `\nKATA KUNCI:\n${res.keywords.join(', ')}`,
      `\nHASHTAG:\n${res.hashtags.join(' ')}`,
      `\nSARAN FOTO & PENYAJIAN KATALOG:\n${res.photoSuggestions}`,
      `\nREKOMENDASI PALET WARNA:\n${res.colorPalette.map((c) => `- ${c.name} (${c.hex}): ${c.usage}`).join('\n')}`,
    ].join('\n');
  };

  const buildMarkdown = (res: AiCatalogOutput) => {
    return [
      `# ${res.catalogTitle}`,
      `\n## Deskripsi Katalog\n${res.description}`,
      `\n## 3 Alternatif Caption Katalog\n${res.captions.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
      `\n## Kata Kunci\n${res.keywords.map((k) => `- ${k}`).join('\n')}`,
      `\n## Hashtag\n${res.hashtags.join(' ')}`,
      `\n## Saran Foto & Penyajian\n${res.photoSuggestions}`,
      `\n## Rekomendasi Palet Warna\n${res.colorPalette.map((c) => `- **${c.name}** (\`${c.hex}\`) — ${c.usage}`).join('\n')}`,
    ].join('\n');
  };

  const handleCopy = async () => {
    if (!currentResult) return;
    await navigator.clipboard.writeText(buildPlainText(currentResult.result));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadFile = (content: string, ext: 'txt' | 'md') => {
    if (!currentResult) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `katalog-${(productName || 'produk').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Safety Banner */}
      <div className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs leading-relaxed text-teal-900">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
        <div>
          <p className="font-semibold">Kebijakan AI Katalog Smile Apotek (Non-Medis)</p>
          <p className="mt-0.5 text-teal-800">
            AI Assistant hanya menyusun materi katalog faktual berdasarkan informasi resmi yang Anda masukkan. Sistem dilarang mengarang indikasi medis, dosis, atau diagnosis, dan selalu memanggil Gemini API melalui backend server.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Input Form */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Generator Katalog Produk AI</h2>
            <p className="text-xs text-slate-500">
              Optimasi gambar otomatis via Sharp (WebP) + penyusunan deskripsi melalui Gemini API
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Nama Produk *</label>
            <input
              type="text"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="Contoh: Vitamin C 500 mg + Zinc Botol 60"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Kategori Produk *</label>
              <select
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Merek / Produsen *</label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Contoh: Kimia Farma"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Informasi Resmi Produk Tersedia *
            </label>
            <textarea
              rows={4}
              value={officialInfo}
              onChange={(e) => setOfficialInfo(e.target.value)}
              placeholder="Tuliskan isi kemasan, bentuk sediaan, volume/berat, komposisi resmi pada label, dan nomor izin edar bila tersedia..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Upload Gambar Produk (JPG, PNG, WEBP · Maks 5 MB)
            </label>
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
              {imagePreview && (
                <img
                  src={imagePreview}
                  alt="Preview upload"
                  className="mb-3 h-36 w-full rounded-lg border border-slate-200 bg-white object-contain"
                />
              )}
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <ImagePlus className="h-4 w-4 text-teal-700" />
                  <span>{imageFile ? 'Ganti Gambar' : 'Pilih Gambar'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
                  />
                </label>
                {imageFile && (
                  <span className="font-mono-tabular text-xs text-slate-600">
                    {imageFile.name} ({formatBytes(imageFile.size)})
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              disabled={generating}
              onClick={runGenerate}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              <span>{generating ? 'Memproses AI...' : 'Generate Katalog'}</span>
            </button>
            {currentResult && (
              <button
                type="button"
                disabled={generating}
                onClick={runGenerate}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Generate Ulang</span>
              </button>
            )}
          </div>
        </section>

        {/* Output Panel */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6">
          {!currentResult ? (
            <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center text-slate-500">
              <FileText className="mb-3 h-10 w-10 text-slate-300" />
              <p className="font-display text-base font-semibold text-slate-700">Hasil Katalog AI Belum Dibuat</p>
              <p className="mt-1 max-w-md text-xs">
                Isi data produk di sebelah kiri (atau pilih salah satu riwayat di bawah) untuk melihat judul katalog, deskripsi faktual, caption, kata kunci, hashtag, saran foto, dan palet warna HEX.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    {currentResult.result.catalogTitle}
                  </h3>
                  {currentResult.originalSizeBytes && currentResult.optimizedSizeBytes && (
                    <p className="mt-1 font-mono-tabular text-xs text-teal-800">
                      Optimasi Sharp: {formatBytes(currentResult.originalSizeBytes)} →{' '}
                      {formatBytes(currentResult.optimizedSizeBytes)} (WebP, hemat{' '}
                      {Math.max(
                        0,
                        Math.round(
                          ((currentResult.originalSizeBytes - currentResult.optimizedSizeBytes) /
                            currentResult.originalSizeBytes) *
                            100
                        )
                      )}
                      %)
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Tersalin' : 'Salin Teks'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadFile(buildPlainText(currentResult.result), 'txt')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Unduh TXT</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadFile(buildMarkdown(currentResult.result), 'md')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Unduh Markdown</span>
                  </button>
                </div>
              </div>

              {currentResult.imageUrl && (
                <img
                  src={currentResult.imageUrl}
                  alt={currentResult.result.catalogTitle}
                  referrerPolicy="no-referrer"
                  className="h-44 w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
                />
              )}

              <div>
                <h4 className="text-xs font-semibold text-slate-500">Deskripsi Produk Faktual</h4>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-800 whitespace-pre-line">
                  {currentResult.result.description}
                </p>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-500">3 Alternatif Caption Katalog</h4>
                <ol className="mt-2 space-y-2 text-sm text-slate-700 list-decimal pl-5">
                  {currentResult.result.captions.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ol>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-500">Kata Kunci</h4>
                  <p className="mt-1.5 text-sm text-slate-700">
                    {currentResult.result.keywords.join(' · ')}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-slate-500">Hashtag Relevan</h4>
                  <p className="mt-1.5 font-mono-tabular text-xs text-teal-800">
                    {currentResult.result.hashtags.join(' ')}
                  </p>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-500">Saran Foto & Penyajian Katalog</h4>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                  {currentResult.result.photoSuggestions}
                </p>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold text-slate-500">Rekomendasi Palet Warna (HEX)</h4>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {currentResult.result.colorPalette.map((pal, i) => (
                    <div key={i} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2.5">
                      <span
                        className="h-8 w-8 shrink-0 rounded-md border border-slate-200"
                        style={{ backgroundColor: pal.hex }}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900">
                          {pal.name} · <span className="font-mono-tabular">{pal.hex}</span>
                        </p>
                        <p className="truncate text-[11px] text-slate-500">{pal.usage}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Saved AI History from Database */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 font-display text-base font-semibold text-slate-900">
          Riwayat Hasil AI Assistant ({history.length})
        </h3>
        {history.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Belum ada riwayat generasi katalog AI tersimpan di database.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2 pr-3">Produk</th>
                  <th className="py-2 px-3">Kategori / Merek</th>
                  <th className="py-2 px-3">Ukuran Gambar (Sharp)</th>
                  <th className="py-2 px-3">Dibuat Oleh</th>
                  <th className="py-2 pl-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-3">
                        <ProductThumb imageUrl={h.image_url} name={h.product_name} categoryName={h.category_name} />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">{h.result?.catalogTitle || h.product_name}</p>
                          <p className="text-xs text-slate-500">{formatDateTimeId(h.created_at)}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">
                      {h.category_name} · {h.brand}
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular text-xs text-slate-600">
                      {h.original_size_bytes && h.optimized_size_bytes
                        ? `${formatBytes(h.original_size_bytes)} → ${formatBytes(h.optimized_size_bytes)}`
                        : 'Tanpa gambar'}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{h.username}</td>
                    <td className="py-2.5 pl-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          if (h.result) {
                            setProductName(h.product_name);
                            setCategoryName(h.category_name);
                            setBrand(h.brand);
                            setOfficialInfo(h.official_info);
                            setCurrentResult({
                              result: h.result,
                              imageUrl: h.image_url,
                              originalSizeBytes: h.original_size_bytes,
                              optimizedSizeBytes: h.optimized_size_bytes,
                            });
                          }
                        }}
                        className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50"
                      >
                        Buka Hasil
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
