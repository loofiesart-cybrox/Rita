import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  SafeDomainError,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import {
  getSupabaseAdmin,
  uploadToStorageWithAutoBucket,
} from '@/lib/database/supabase';
import {
  detectImageMagicBytes,
  extractImageDimensions,
} from '@/lib/media/image-validation';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { uuidSchema } from '@/lib/validation';

const CHAT_MEDIA_BUCKET = 'chat-media';
const MAX_CHAT_MEDIA_BYTES = 3 * 1024 * 1024; // 3 MB strict cap
const SIGNED_URL_TTL_SECONDS = 3600; // 1 hour

export async function POST(req: Request) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`chat_media_upload:${profile.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many image uploads. Please slow down.' },
        { status: 429 }
      );
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      throw new SafeDomainError('Expected multipart/form-data upload', 400);
    }

    const rawConversationId = String(formData.get('conversation_id') || '');
    const conversationId = uuidSchema.parse(rawConversationId);

    const rawFile = formData.get('file');
    if (!(rawFile instanceof Blob)) {
      throw new SafeDomainError('Missing file field in upload request', 400);
    }

    if (rawFile.size <= 0) {
      throw new SafeDomainError('Uploaded file is empty', 400);
    }
    if (rawFile.size > MAX_CHAT_MEDIA_BYTES) {
      throw new SafeDomainError('Chat images must be 3 MB or smaller', 400);
    }

    const supabase = getSupabaseAdmin();
    const { data: membership } = await supabase
      .from('conversation_members')
      .select('id')
      .eq('conversation_id', conversationId)
      .eq('user_id', profile.id)
      .maybeSingle();

    if (!membership) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const buffer = Buffer.from(await rawFile.arrayBuffer());
    if (buffer.length > MAX_CHAT_MEDIA_BYTES) {
      throw new SafeDomainError('Chat images must be 3 MB or smaller', 400);
    }

    const detected = detectImageMagicBytes(buffer, true);
    if (!detected) {
      throw new SafeDomainError(
        'Unsupported image format. Only JPEG, PNG, WebP, and GIF images are allowed.',
        400
      );
    }

    const dims = extractImageDimensions(buffer, detected.ext);
    const objectPath = `${conversationId}/${crypto.randomUUID()}.${detected.ext}`;

    const { error: uploadError } = await uploadToStorageWithAutoBucket(
      supabase,
      {
        bucket: CHAT_MEDIA_BUCKET,
        path: objectPath,
        data: buffer,
        contentType: detected.contentType,
        upsert: false,
        cacheControl: '3600',
        bucketConfig: {
          public: false,
          fileSizeLimit: MAX_CHAT_MEDIA_BYTES,
          allowedMimeTypes: [
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif',
          ],
        },
      }
    );

    if (uploadError) {
      console.error('Supabase chat-media upload failed:', uploadError.message);
      return NextResponse.json(
        { error: 'Failed to upload image' },
        { status: 500 }
      );
    }

    const { data: signedData, error: signError } = await supabase.storage
      .from(CHAT_MEDIA_BUCKET)
      .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

    if (signError || !signedData?.signedUrl) {
      console.error('Supabase chat-media signed URL failed:', signError?.message);
      return NextResponse.json(
        { error: 'Failed to generate signed image URL' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      path: objectPath,
      mime_type: detected.contentType,
      width: dims.width,
      height: dims.height,
      signed_url: signedData.signedUrl,
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to upload image');
  }
}
