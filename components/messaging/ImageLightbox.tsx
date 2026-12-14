'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { sanitizeImageUrl } from '@/lib/security/sanitize';

interface ImageLightboxProps {
  src: string | null;
  alt?: string;
  onClose: () => void;
}

export function ImageLightbox({
  src,
  alt = 'Chat photo',
  onClose,
}: ImageLightboxProps) {
  const safeSrc = sanitizeImageUrl(src);

  useEffect(() => {
    if (!safeSrc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [safeSrc, onClose]);

  if (!safeSrc) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close image preview"
        className="absolute right-4 top-4 z-10 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80"
      >
        <X className="h-5 w-5" />
      </button>

      <img
        src={safeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85dvh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
      />
    </div>
  );
}
