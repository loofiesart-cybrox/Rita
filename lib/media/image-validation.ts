export type AllowedImageExt = 'jpg' | 'png' | 'webp' | 'gif';
export type AllowedImageMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif';

export interface DetectedImageType {
  ext: AllowedImageExt;
  contentType: AllowedImageMime;
}

/**
 * Validates actual file magic bytes rather than trusting client-supplied MIME headers.
 * Rejects SVG, XML, HTML, and unsupported formats.
 */
export function detectImageMagicBytes(
  buf: Uint8Array,
  allowGif = false
): DetectedImageType | null {
  // JPEG: FF D8 FF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }

  // GIF87a / GIF89a
  if (
    allowGif &&
    buf.length >= 6 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: 'gif', contentType: 'image/gif' };
  }

  return null;
}

/**
 * Extracts image pixel dimensions cleanly from binary headers without native deps.
 */
export function extractImageDimensions(
  buf: Uint8Array,
  ext: AllowedImageExt
): { width: number | null; height: number | null } {
  const b = Buffer.from(buf);

  if (ext === 'png' && b.length >= 24) {
    const width = b.readUInt32BE(16);
    const height = b.readUInt32BE(20);
    return { width, height };
  }

  if (ext === 'gif' && b.length >= 10) {
    const width = b.readUInt16LE(6);
    const height = b.readUInt16LE(8);
    return { width, height };
  }

  if (ext === 'webp' && b.length >= 30) {
    const chunk = b.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') {
      const width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
      const height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
      return { width, height };
    }
    if (chunk === 'VP8 ' && b.length >= 30) {
      const width = b.readUInt16LE(26) & 0x3fff;
      const height = b.readUInt16LE(28) & 0x3fff;
      return { width, height };
    }
    if (chunk === 'VP8L' && b.length >= 25) {
      const bits = b.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height };
    }
  }

  if (ext === 'jpg' && b.length >= 4) {
    let offset = 2;
    while (offset + 8 < b.length) {
      if (b[offset] !== 0xff) break;
      const marker = b[offset + 1];
      offset += 2;
      // Standalone markers
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue;
      if (offset + 2 > b.length) break;
      const segLen = b.readUInt16BE(offset);
      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      const isSof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc;
      if (isSof && offset + 7 <= b.length) {
        const height = b.readUInt16BE(offset + 3);
        const width = b.readUInt16BE(offset + 5);
        return { width, height };
      }
      if (segLen < 2) break;
      offset += segLen;
    }
  }

  return { width: null, height: null };
}
