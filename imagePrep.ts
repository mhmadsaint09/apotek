export interface PreparedImage {
  file: File;
  clientCompressed: boolean;
  originalBytes: number;
}

const SUPPORTED_OUTPUT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Resize & compress large camera photos in the browser before uploading
 * so smartphone photos (>5 MB) won't fail upload limits.
 */
export async function prepareImageForUpload(rawFile: File, maxDimension = 1400): Promise<PreparedImage> {
  const originalBytes = rawFile.size;
  const isAlreadySupported = SUPPORTED_OUTPUT_TYPES.has(rawFile.type);

  // Small, already-supported images can be sent directly to Sharp on the backend
  if (isAlreadySupported && rawFile.size <= 1.5 * 1024 * 1024) {
    return { file: rawFile, clientCompressed: false, originalBytes };
  }

  try {
    const objectUrl = URL.createObjectURL(rawFile);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
        el.src = objectUrl;
      });

      const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const targetWidth = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('CANVAS_UNAVAILABLE');
      }
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.86)
      );
      if (!blob) {
        throw new Error('CANVAS_BLOB_FAILED');
      }

      const baseName = rawFile.name.replace(/\.[^.]+$/, '') || 'kemasan';
      const compressedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });

      return {
        file: compressedFile,
        clientCompressed: true,
        originalBytes,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    if (!isAlreadySupported) {
      throw new Error('Format gambar tidak didukung browser. Gunakan file JPG, PNG, atau WEBP.');
    }
    if (rawFile.size > 5 * 1024 * 1024) {
      throw new Error('Ukuran gambar melebihi batas maksimal 5 MB dan gagal dikompres otomatis.');
    }
    return { file: rawFile, clientCompressed: false, originalBytes };
  }
}
