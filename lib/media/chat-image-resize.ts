'use client';

const ALLOWED_CHAT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_DIMENSION = 1280;
const EXPORT_QUALITY = 0.8;
const MAX_FILE_BYTES = 3 * 1024 * 1024;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode selected image'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

/**
 * Resizes non-GIF chat images on an offscreen canvas to max 1280px width/height
 * (WebP or JPEG fallback at 0.8 quality). Preserves animated GIFs within 3 MB.
 */
export async function prepareChatImageUpload(file: File): Promise<{
  blob: Blob;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
}> {
  if (!ALLOWED_CHAT_MIME_TYPES.has(file.type)) {
    throw new Error('Only JPEG, PNG, WebP, and GIF images are supported.');
  }

  if (file.type === 'image/gif') {
    if (file.size > MAX_FILE_BYTES) {
      throw new Error('GIF must be 3 MB or smaller.');
    }
    const img = await loadImageElement(file);
    return {
      blob: file,
      fileName: file.name || 'image.gif',
      mimeType: 'image/gif',
      width: img.naturalWidth || 480,
      height: img.naturalHeight || 480,
    };
  }

  let srcWidth = 0;
  let srcHeight = 0;
  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;

  if (typeof createImageBitmap === 'function') {
    bitmap = await createImageBitmap(file);
    srcWidth = bitmap.width;
    srcHeight = bitmap.height;
  } else {
    imgEl = await loadImageElement(file);
    srcWidth = imgEl.naturalWidth;
    srcHeight = imgEl.naturalHeight;
  }

  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(srcWidth, srcHeight, 1));
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is not supported in this browser.');
    }

    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    } else if (imgEl) {
      ctx.drawImage(imgEl, 0, 0, targetWidth, targetHeight);
    }

    const webpBlob = await canvasToBlob(canvas, 'image/webp', EXPORT_QUALITY);
    if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
      if (webpBlob.size > MAX_FILE_BYTES) {
        throw new Error('Resized image exceeds 3 MB limit.');
      }
      return {
        blob: webpBlob,
        fileName: 'image.webp',
        mimeType: 'image/webp',
        width: targetWidth,
        height: targetHeight,
      };
    }

    const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', EXPORT_QUALITY);
    if (jpegBlob && jpegBlob.size > 0) {
      if (jpegBlob.size > MAX_FILE_BYTES) {
        throw new Error('Resized image exceeds 3 MB limit.');
      }
      return {
        blob: jpegBlob,
        fileName: 'image.jpg',
        mimeType: 'image/jpeg',
        width: targetWidth,
        height: targetHeight,
      };
    }

    throw new Error('Failed to encode chat image.');
  } finally {
    bitmap?.close();
  }
}
