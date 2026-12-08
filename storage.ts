import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { Storage } from '@google-cloud/storage';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

const LOCAL_UPLOADS_DIR = path.resolve(process.cwd(), '.data', 'uploads');

export interface ProcessedImageResult {
  imageUrl: string;
  filename: string;
  originalSizeBytes: number;
  optimizedSizeBytes: number;
  width: number;
  height: number;
  format: 'webp';
  storageProvider: 'gcs' | 'local';
  webpBuffer: Buffer;
}

export interface StorageHealth {
  configured: boolean;
  connected: boolean;
  statusLabel: 'Terhubung' | 'Gagal terhubung' | 'Belum dikonfigurasi';
  detailMessage: string;
}

export function isGcsConfigured(): boolean {
  return Boolean(process.env.GCS_BUCKET_NAME?.trim());
}

let gcsClient: Storage | null = null;
function getGcsClient(): Storage {
  if (!gcsClient) {
    const projectId = process.env.GCS_PROJECT_ID?.trim() || undefined;
    gcsClient = new Storage(projectId ? { projectId } : {});
  }
  return gcsClient;
}

export async function processAndStoreImage(
  buffer: Buffer,
  mimeType: string,
  maxDimension = 800
): Promise<ProcessedImageResult> {
  if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
    throw new ImageValidationError('Format gambar tidak didukung. Gunakan file JPG, PNG, atau WEBP.');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new ImageValidationError('Ukuran gambar melebihi batas maksimal 5 MB.');
  }

  let metadata: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    metadata = await sharp(buffer).metadata();
  } catch {
    throw new ImageValidationError('File gambar tidak valid atau rusak. Pastikan file berformat JPG, PNG, atau WEBP.');
  }

  if (!metadata.format || !['jpeg', 'png', 'webp'].includes(metadata.format)) {
    throw new ImageValidationError('Format file aktual bukan gambar JPG, PNG, atau WEBP yang valid.');
  }

  const originalSizeBytes = buffer.length;

  const optimized = await sharp(buffer)
    .rotate()
    .resize({
      width: maxDimension,
      height: maxDimension,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 80, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const filename = `${crypto.randomUUID()}.webp`;

  if (isGcsConfigured()) {
    const bucketName = process.env.GCS_BUCKET_NAME!.trim();
    const bucket = getGcsClient().bucket(bucketName);
    const file = bucket.file(`products/${filename}`);
    await file.save(optimized.data, {
      contentType: 'image/webp',
      resumable: false,
      metadata: {
        cacheControl: 'public, max-age=31536000',
      },
    });

    return {
      imageUrl: `/api/media/gcs/${filename}`,
      filename,
      originalSizeBytes,
      optimizedSizeBytes: optimized.data.length,
      width: optimized.info.width,
      height: optimized.info.height,
      format: 'webp',
      storageProvider: 'gcs',
      webpBuffer: optimized.data,
    };
  }

  fs.mkdirSync(LOCAL_UPLOADS_DIR, { recursive: true });
  const targetPath = path.resolve(LOCAL_UPLOADS_DIR, filename);
  if (!targetPath.startsWith(LOCAL_UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  fs.writeFileSync(targetPath, optimized.data);

  return {
    imageUrl: `/api/media/local/${filename}`,
    filename,
    originalSizeBytes,
    optimizedSizeBytes: optimized.data.length,
    width: optimized.info.width,
    height: optimized.info.height,
    format: 'webp',
    storageProvider: 'local',
    webpBuffer: optimized.data,
  };
}

export function resolveLocalMediaPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9_-]+\.webp$/.test(filename)) {
    return null;
  }
  const resolved = path.resolve(LOCAL_UPLOADS_DIR, filename);
  if (!resolved.startsWith(LOCAL_UPLOADS_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}

export async function streamGcsMedia(filename: string): Promise<Buffer | null> {
  if (!isGcsConfigured() || !/^[a-zA-Z0-9_-]+\.webp$/.test(filename)) {
    return null;
  }
  const bucketName = process.env.GCS_BUCKET_NAME!.trim();
  const file = getGcsClient().bucket(bucketName).file(`products/${filename}`);
  const [exists] = await file.exists();
  if (!exists) return null;
  const [data] = await file.download();
  return data;
}

export async function checkStorageHealth(): Promise<StorageHealth> {
  if (!isGcsConfigured()) {
    return {
      configured: false,
      connected: false,
      statusLabel: 'Belum dikonfigurasi',
      detailMessage:
        'Variabel lingkungan GCS_BUCKET_NAME belum dikonfigurasi. Gambar yang diunggah pada preview disimpan sementara ke disk lokal server (.data/uploads).',
    };
  }

  try {
    const bucketName = process.env.GCS_BUCKET_NAME!.trim();
    const [exists] = await getGcsClient().bucket(bucketName).exists();
    if (!exists) {
      return {
        configured: true,
        connected: false,
        statusLabel: 'Gagal terhubung',
        detailMessage: `Bucket Cloud Storage "${bucketName}" tidak ditemukan atau tidak dapat diakses.`,
      };
    }
    return {
      configured: true,
      connected: true,
      statusLabel: 'Terhubung',
      detailMessage: `Terhubung ke Google Cloud Storage bucket "${bucketName}".`,
    };
  } catch (err) {
    console.error('GCS health check failed:', err);
    return {
      configured: true,
      connected: false,
      statusLabel: 'Gagal terhubung',
      detailMessage: 'Gagal terhubung ke Google Cloud Storage. Periksa kredensial ADC / service account dan izin IAM.',
    };
  }
}

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageValidationError';
  }
}
