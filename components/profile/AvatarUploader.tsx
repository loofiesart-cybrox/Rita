'use client';

import React, { useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { resizeAvatarToSquareBlob } from '@/lib/media/avatar-resize';
import { UserAvatar } from '@/components/shared/UserAvatar';

interface AvatarUploaderProps {
  name: string;
  avatarUrl?: string | null;
  color?: string;
  size?: 'lg' | 'xl';
  busy?: boolean;
  onSelectBlob: (blob: Blob, fileName: string) => Promise<void> | void;
  onRemove?: () => Promise<void> | void;
  onError?: (message: string) => void;
}

export function AvatarUploader({
  name,
  avatarUrl,
  color = '#1F8A5B',
  size = 'lg',
  busy = false,
  onSelectBlob,
  onRemove,
  onError,
}: AvatarUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);

  const isBusy = busy || processing;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessing(true);
    try {
      const { blob, fileName } = await resizeAvatarToSquareBlob(file);
      await onSelectBlob(blob, fileName);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process image';
      onError?.(msg);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={isBusy}
          onClick={() => inputRef.current?.click()}
          className="group relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 focus:ring-offset-bg-surface disabled:opacity-60"
          aria-label="Upload profile photo"
          title="Change profile photo"
        >
          <UserAvatar
            name={name}
            avatarUrl={avatarUrl}
            color={color}
            size={size}
            allowBlobPreview={true}
          />
          <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border border-border-hairline bg-bg-surface text-text-primary shadow-xs transition-colors group-hover:border-accent group-hover:text-accent">
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Camera className="h-3.5 w-3.5" />
            )}
          </span>
        </button>

        <div className="flex flex-col gap-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-left text-xs font-medium text-accent hover:underline disabled:opacity-50"
          >
            {isBusy
              ? 'Uploading photo…'
              : avatarUrl
              ? 'Change photo'
              : 'Upload photo'}
          </button>
          {avatarUrl && onRemove && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onRemove()}
              className="inline-flex min-h-[32px] items-center gap-1 text-left text-[11px] text-text-muted transition-colors hover:text-danger disabled:opacity-50"
            >
              <Trash2 className="h-3 w-3" />
              <span>Remove photo</span>
            </button>
          )}
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
      />
    </div>
  );
}
