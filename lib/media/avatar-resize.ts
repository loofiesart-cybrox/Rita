'use client';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const TARGET_SIZE = 256;
const EXPORT_QUALITY = 0.85;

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
 * Center-crops and resizes an image file to a 256x256 WebP (or JPEG fallback)
 * at 0.85 quality before uploading.
 */
export async function resizeAvatarToSquareBlob(file: File): Promise<{
  blob: Blob;
  fileName: string;
}> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Please choose a JPEG, PNG, or WebP image.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_SIZE;
  canvas.height = TARGET_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image processing is not supported in this browser.');
  }

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    try {
      const side = Math.min(bitmap.width, bitmap.height);
      const sx = Math.floor((bitmap.width - side) / 2);
      const sy = Math.floor((bitmap.height - side) / 2);
      ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);
    } finally {
      bitmap.close();
    }
  } else {
    const img = await loadImageElement(file);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = Math.floor((img.naturalWidth - side) / 2);
    const sy = Math.floor((img.naturalHeight - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);
  }

  const webpBlob = await canvasToBlob(canvas, 'image/webp', EXPORT_QUALITY);
  if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
    return { blob: webpBlob, fileName: 'avatar.webp' };
  }

  const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', EXPORT_QUALITY);
  if (jpegBlob && jpegBlob.size > 0) {
    return { blob: jpegBlob, fileName: 'avatar.jpg' };
  }

  throw new Error('Failed to encode resized profile photo.');
}
