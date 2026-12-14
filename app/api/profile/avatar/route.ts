import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  SafeDomainError,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import {
  getSupabaseAdmin,
  isMissingColumnError,
  uploadToStorageWithAutoBucket,
} from '@/lib/database/supabase';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { detectImageMagicBytes } from '@/lib/media/image-validation';

export { detectImageMagicBytes };

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB strict cap
const AVATARS_BUCKET = 'avatars';

export async function POST(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`avatar_upload:${profile.id}`, 15, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many avatar upload attempts. Please wait a moment.' },
        { status: 429 }
      );
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      throw new SafeDomainError('Expected multipart/form-data request body', 400);
    }

    const rawFile = formData.get('file');
    if (!(rawFile instanceof Blob)) {
      throw new SafeDomainError('Missing file field in upload request', 400);
    }

    if (rawFile.size <= 0) {
      throw new SafeDomainError('Uploaded file is empty', 400);
    }
    if (rawFile.size > MAX_AVATAR_BYTES) {
      throw new SafeDomainError('Profile photo must be 2 MB or smaller', 400);
    }

    const buffer = Buffer.from(await rawFile.arrayBuffer());
    if (buffer.length > MAX_AVATAR_BYTES) {
      throw new SafeDomainError('Profile photo must be 2 MB or smaller', 400);
    }

    const detected = detectImageMagicBytes(buffer);
    if (!detected) {
      throw new SafeDomainError(
        'Invalid image file. Only JPEG, PNG, and WebP images are allowed.',
        400
      );
    }

    const supabase = getSupabaseAdmin();
    const targetFileName = `avatar.${detected.ext}`;
    const targetPath = `${profile.id}/${targetFileName}`;

    const { error: uploadError } = await uploadToStorageWithAutoBucket(
      supabase,
      {
        bucket: AVATARS_BUCKET,
        path: targetPath,
        data: buffer,
        contentType: detected.contentType,
        upsert: true,
        cacheControl: '3600',
        bucketConfig: {
          public: true,
          fileSizeLimit: MAX_AVATAR_BYTES,
          allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
        },
      }
    );

    if (uploadError) {
      console.error('Supabase storage avatar upload failed:', uploadError.message);
      return NextResponse.json(
        { error: 'Failed to upload profile picture' },
        { status: 500 }
      );
    }

    // Remove older avatar files under `${userId}/` with a different extension
    const { data: existingFiles } = await supabase.storage
      .from(AVATARS_BUCKET)
      .list(profile.id, { limit: 20 });

    const stalePaths = (existingFiles || [])
      .filter((item) => item.name && item.name !== targetFileName)
      .map((item) => `${profile.id}/${item.name}`);

    if (stalePaths.length > 0) {
      await supabase.storage
        .from(AVATARS_BUCKET)
        .remove(stalePaths)
        .catch(() => {});
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(targetPath);

    const cacheBustedUrl = `${publicUrl}?v=${Date.now()}`;

    const { error: dbError } = await supabase
      .from('profiles')
      .update({ avatar_url: cacheBustedUrl })
      .eq('id', profile.id);

    if (dbError) {
      if (isMissingColumnError(dbError, 'avatar_url')) {
        await supabase.storage
          .from(AVATARS_BUCKET)
          .remove([targetPath])
          .catch(() => {});
        return NextResponse.json(
          {
            error:
              'Profile photos require database migration 003_profile_avatars.sql in Supabase SQL Editor.',
          },
          { status: 503 }
        );
      }
      console.error('Profile avatar_url update failed:', dbError.code);
      return NextResponse.json(
        { error: 'Failed to save profile picture' },
        { status: 500 }
      );
    }

    return NextResponse.json({ avatar_url: cacheBustedUrl });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to upload profile picture');
  }
}

export async function DELETE(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`avatar_delete:${profile.id}`, 15, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a moment.' },
        { status: 429 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: existingFiles } = await supabase.storage
      .from(AVATARS_BUCKET)
      .list(profile.id, { limit: 20 });

    const allPaths = (existingFiles || [])
      .filter((item) => Boolean(item.name))
      .map((item) => `${profile.id}/${item.name}`);

    if (allPaths.length > 0) {
      const { error: removeError } = await supabase.storage
        .from(AVATARS_BUCKET)
        .remove(allPaths);
      if (removeError) {
        console.error('Supabase storage avatar delete failed:', removeError.message);
        return NextResponse.json(
          { error: 'Failed to remove profile picture' },
          { status: 500 }
        );
      }
    }

    const { error: dbError } = await supabase
      .from('profiles')
      .update({ avatar_url: null })
      .eq('id', profile.id);

    if (dbError && !isMissingColumnError(dbError, 'avatar_url')) {
      console.error('Profile avatar_url clear failed:', dbError.code);
      return NextResponse.json(
        { error: 'Failed to clear profile picture' },
        { status: 500 }
      );
    }

    return NextResponse.json({ avatar_url: null });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to remove profile picture');
  }
}
