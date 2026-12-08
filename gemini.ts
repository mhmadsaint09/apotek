import { GoogleGenAI, Type } from '@google/genai';

export interface AiCatalogInput {
  productName: string;
  categoryName: string;
  brand: string;
  officialInfo: string;
  imageBase64?: string;
  imageMimeType?: string;
}

export interface AiCatalogResult {
  catalogTitle: string;
  description: string;
  captions: string[];
  keywords: string[];
  hashtags: string[];
  photoSuggestions: string;
  colorPalette: Array<{ name: string; hex: string; usage: string }>;
}

export interface GeminiHealth {
  configured: boolean;
  statusLabel: 'Terkonfigurasi' | 'Belum dikonfigurasi';
  detailMessage: string;
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function checkGeminiHealth(): GeminiHealth {
  if (!isGeminiConfigured()) {
    return {
      configured: false,
      statusLabel: 'Belum dikonfigurasi',
      detailMessage:
        'GEMINI_API_KEY belum tersedia di environment variable server. Tambahkan secret GEMINI_API_KEY pada AI Studio Secrets atau Cloud Run.',
    };
  }

  return {
    configured: true,
    statusLabel: 'Terkonfigurasi',
    detailMessage: 'Gemini API siap dipanggil melalui backend server (API key tersimpan aman di server).',
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiConfigError(
      'GEMINI_API_KEY belum dikonfigurasi di server. Pastikan API key sudah diatur pada panel Settings > Secrets.'
    );
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: unknown): boolean {
  const anyErr = err as { status?: number; message?: string };
  const status = typeof anyErr?.status === 'number' ? anyErr.status : 0;
  const msg = String(anyErr?.message || '').toUpperCase();
  return (
    status === 503 ||
    status === 500 ||
    status === 502 ||
    status === 504 ||
    msg.includes('HIGH DEMAND') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('FETCH FAILED') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

function mapGeminiError(err: unknown): never {
  if (err instanceof GeminiConfigError || err instanceof GeminiEmptyError || err instanceof GeminiApiError) {
    throw err;
  }

  const anyErr = err as { status?: number; code?: string | number; message?: string };
  const status = typeof anyErr?.status === 'number' ? anyErr.status : undefined;
  const rawMessage = String(anyErr?.message || '');
  const upperMsg = rawMessage.toUpperCase();

  console.error('Gemini API upstream error:', {
    status,
    code: anyErr?.code,
    message: rawMessage.slice(0, 300),
  });

  if (status === 400 && (upperMsg.includes('API_KEY_INVALID') || upperMsg.includes('API KEY'))) {
    throw new GeminiConfigError(
      'API key Gemini tidak valid. Periksa kembali GEMINI_API_KEY di panel Settings > Secrets.',
      400
    );
  }
  if (status === 403 || upperMsg.includes('PERMISSION_DENIED')) {
    throw new GeminiConfigError(
      'Akses Gemini API ditolak. Periksa izin atau API key pada panel Settings > Secrets.',
      403
    );
  }
  if (status === 429 || upperMsg.includes('RESOURCE_EXHAUSTED') || upperMsg.includes('QUOTA')) {
    throw new GeminiApiError(
      'Kuota atau batas permintaan Gemini API sedang penuh. Tunggu beberapa saat lalu coba lagi.',
      429
    );
  }
  if (status === 404 || upperMsg.includes('NOT_FOUND')) {
    throw new GeminiApiError('Model Gemini AI tidak ditemukan atau belum tersedia.', 502);
  }
  if (status === 400) {
    throw new GeminiApiError(
      'Permintaan gambar/teks ke Gemini AI tidak dapat diproses. Coba gunakan foto yang lebih jelas dan format JPG/PNG/WEBP.',
      400
    );
  }
  if (status === 503 || upperMsg.includes('HIGH DEMAND') || upperMsg.includes('UNAVAILABLE')) {
    throw new GeminiApiError(
      'Server Gemini AI sedang mengalami lonjakan trafik tinggi (sibuk sementara). Silakan coba ulangi beberapa detik lagi.',
      503
    );
  }

  throw new GeminiApiError(
    'Layanan Gemini AI sedang mengalami gangguan koneksi sementara. Silakan coba lagi.',
    503
  );
}

async function generateWithRetryAndFallback(
  ai: GoogleGenAI,
  params: {
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    config: Parameters<GoogleGenAI['models']['generateContent']>[0]['config'];
  }
) {
  const attempts: Array<{ model: string; delayMs: number }> = [
    { model: 'gemini-3.1-flash-lite', delayMs: 0 },
    { model: 'gemini-4-hydrogen', delayMs: 500 },
    { model: 'gemini-3.1-flash-lite', delayMs: 1000 },
    { model: 'gemini-4-hydrogen', delayMs: 1500 },
  ];

  let lastErr: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      return await ai.models.generateContent({
        model: attempt.model,
        contents: params.contents,
        config: params.config,
      });
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err)) {
        throw err;
      }
      console.warn(`Gemini transient error on ${attempt.model}, retrying...`, {
        status: (err as { status?: number })?.status,
      });
    }
  }
  throw lastErr;
}

export async function generateCatalogContent(input: AiCatalogInput): Promise<AiCatalogResult> {
  const ai = getGeminiClient();

  const systemInstruction = `Anda adalah asisten penulisan katalog produk apotek berbahasa Indonesia untuk sistem Smile Apotek.
ATURAN KESELAMATAN MEDIS (WAJIB DIPATUHI):
1. DILARANG KERAS mengarang indikasi medis, manfaat pengobatan, dosis, cara pakai, atau klaim kesehatan apa pun yang TIDAK tercantum secara eksplisit pada informasi resmi yang diberikan pengguna.
2. DILARANG memberikan diagnosis, saran terapi, atau rekomendasi pengobatan medis.
3. Bila informasi tertentu (misalnya komposisi rinci, aturan pakai, nomor izin edar, atau kontraindikasi) tidak tersedia pada input pengguna, NYATAKAN secara eksplisit bahwa informasi tersebut perlu diverifikasi langsung dari kemasan produk atau sumber resmi produsen/BPOM.
4. Gunakan gaya bahasa profesional, informatif, faktual, dan netral khusus untuk kebutuhan katalog inventaris apotek.`;

  const promptText = `Buat konten katalog terstruktur untuk produk apotek berikut:
- Nama Produk: ${input.productName}
- Kategori: ${input.categoryName}
- Merek / Produsen: ${input.brand}
- Informasi Resmi Tersedia:
${input.officialInfo}

${input.imageBase64 ? 'Sertakan pula pengamatan visual kemasan yang terlihat pada foto produk (warna, bentuk kemasan, keterbacaan label) dalam saran penyajian foto dan rekomendasi palet warna HEX.' : ''}

Hasil harus mengikuti skema JSON dengan tepat dan seluruhnya dalam Bahasa Indonesia yang rapi.`;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (input.imageBase64 && input.imageMimeType) {
    parts.push({
      inlineData: {
        mimeType: input.imageMimeType,
        data: input.imageBase64,
      },
    });
  }
  parts.push({ text: promptText });

  let response;
  try {
    response = await generateWithRetryAndFallback(ai, {
      contents: { parts },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            catalogTitle: {
              type: Type.STRING,
              description: 'Judul katalog produk yang rapi dan profesional.',
            },
            description: {
              type: Type.STRING,
              description:
                'Deskripsi katalog produk yang informatif dan faktual berdasarkan informasi resmi saja, dengan catatan verifikasi kemasan bila ada data yang belum tersedia.',
            },
            captions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Tepat 3 alternatif caption katalog singkat yang faktual tanpa klaim medis berlebihan.',
            },
            keywords: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Daftar 6 sampai 10 kata kunci pencarian katalog produk.',
            },
            hashtags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Daftar 5 sampai 8 hashtag relevan diawali tanda #.',
            },
            photoSuggestions: {
              type: Type.STRING,
              description: 'Saran komposisi foto, pencahayaan, dan penyajian visual katalog produk apotek.',
            },
            colorPalette: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  hex: { type: Type.STRING, description: 'Kode warna HEX valid, misal #0F766E' },
                  usage: { type: Type.STRING },
                },
              },
              description: 'Rekomendasi 4 warna palet katalog dengan kode HEX.',
            },
          },
        },
      },
    });
  } catch (err) {
    mapGeminiError(err);
  }

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new GeminiEmptyError('Hasil dari Gemini AI kosong. Silakan coba generate ulang.');
  }

  let parsed: AiCatalogResult;
  try {
    parsed = JSON.parse(rawText) as AiCatalogResult;
  } catch {
    throw new GeminiEmptyError('Format respons Gemini AI tidak valid. Silakan coba generate ulang.');
  }

  if (!parsed.catalogTitle || !parsed.description) {
    throw new GeminiEmptyError('Hasil AI tidak lengkap. Silakan coba generate ulang.');
  }

  return {
    catalogTitle: parsed.catalogTitle,
    description: parsed.description,
    captions: Array.isArray(parsed.captions) ? parsed.captions.slice(0, 3) : [],
    keywords: Array.isArray(parsed.keywords) ? parsed.keywords : [],
    hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags : [],
    photoSuggestions: parsed.photoSuggestions || '',
    colorPalette: Array.isArray(parsed.colorPalette) ? parsed.colorPalette : [],
  };
}

export interface AiPackagingScanResult {
  name: string;
  brand: string;
  suggestedCategory: string;
  dosageForm: string;
  unit: string;
  description: string;
  confidence: 'tinggi' | 'sedang' | 'rendah';
  notes: string;
}

export async function scanProductPackaging(input: {
  imageBase64: string;
  imageMimeType: string;
  availableCategories: string[];
}): Promise<AiPackagingScanResult> {
  const ai = getGeminiClient();

  const categoryListText =
    input.availableCategories.length > 0
      ? input.availableCategories.join(', ')
      : 'Obat Tablet, Obat Sirup, Obat Luar & Salep, Vitamin & Suplemen, Antiseptik & P3K, Alat Kesehatan';

  const systemInstruction = `Anda adalah asisten pembacaan kemasan produk apotek untuk sistem Smile Apotek.
ATURAN KETAT:
1. Baca HANYA informasi yang benar-benar terlihat dan tercetak pada foto kemasan produk (dus, botol, strip, tube, atau alat kesehatan).
2. DILARANG mengarang nama obat, kekuatan dosis, merek, atau klaim medis/indikasi terapi yang tidak tampak pada gambar.
3. Jika tulisan di gambar buram, terpotong, atau tidak terbaca pasti, JANGAN menebak angka/dosis secara sembarangan — isi bagian yang pasti terlihat dan catat pada kolom "notes" bagian mana yang perlu diperiksa ulang petugas.
4. Untuk "suggestedCategory", pilih salah satu kategori yang paling tepat dari daftar berikut: ${categoryListText}.`;

  const promptText = `Analisis foto kemasan produk apotek ini dan ekstrak datanya ke dalam format JSON berbahasa Indonesia:
- name: Nama produk lengkap sesuai yang tercetak di kemasan (termasuk kekuatan/volume bila terlihat jelas, misal "Paracetamol 500 mg" atau "Ambroxol Sirup 60 ml").
- brand: Nama merek atau produsen/farmasi yang tercetak (misal "Kimia Farma", "Sanbe Farma"). Jika tidak terlihat, tulis string kosong "".
- suggestedCategory: Pilih 1 nama kategori paling cocok dari daftar: ${categoryListText}.
- dosageForm: Bentuk sediaan produk (contoh: "Tablet", "Kapsul", "Kaplet", "Sirup", "Salep", "Krim", "Tetes", "Cairan Antiseptik", "Alat Kesehatan").
- unit: Satuan stok apotek yang paling sesuai (contoh: "Strip", "Botol", "Tube", "Box", "Pcs", "Sachet").
- description: Deskripsi singkat faktual dari teks kemasan yang terlihat (isi kemasan, bentuk sediaan, zat aktif/komposisi yang terbaca, atau keterangan kemasan; tanpa mengarang klaim pengobatan).
- confidence: Nilai keterbacaan gambar ("tinggi", "sedang", atau "rendah").
- notes: Catatan singkat untuk petugas apotek mengenai kejelasan teks kemasan atau kolom yang perlu dicek manual.`;

  let response;
  try {
    response = await generateWithRetryAndFallback(ai, {
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: input.imageMimeType,
              data: input.imageBase64,
            },
          },
          { text: promptText },
        ],
      },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            brand: { type: Type.STRING },
            suggestedCategory: { type: Type.STRING },
            dosageForm: { type: Type.STRING },
            unit: { type: Type.STRING },
            description: { type: Type.STRING },
            confidence: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
        },
      },
    });
  } catch (err) {
    mapGeminiError(err);
  }

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new GeminiEmptyError('Hasil pembacaan kemasan dari AI kosong. Silakan ulangi dengan foto yang lebih jelas.');
  }

  let parsed: Partial<AiPackagingScanResult>;
  try {
    parsed = JSON.parse(rawText) as Partial<AiPackagingScanResult>;
  } catch {
    throw new GeminiEmptyError('Format hasil pembacaan AI tidak valid. Silakan coba foto ulang kemasan.');
  }

  const normalizedConf =
    parsed.confidence === 'tinggi' || parsed.confidence === 'sedang' || parsed.confidence === 'rendah'
      ? parsed.confidence
      : 'sedang';

  return {
    name: String(parsed.name || '').trim(),
    brand: String(parsed.brand || '').trim(),
    suggestedCategory: String(parsed.suggestedCategory || '').trim(),
    dosageForm: String(parsed.dosageForm || '').trim(),
    unit: String(parsed.unit || '').trim() || 'Strip',
    description: String(parsed.description || '').trim(),
    confidence: normalizedConf,
    notes:
      String(parsed.notes || '').trim() ||
      'Periksa kembali nama produk, satuan, dan lengkapi harga beli serta harga jual sebelum menyimpan.',
  };
}

export class GeminiConfigError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.name = 'GeminiConfigError';
    this.status = status;
  }
}

export class GeminiEmptyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeminiEmptyError';
  }
}

export class GeminiApiError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
  }
}

