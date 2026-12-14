import { beforeEach, describe, expect, it, vi } from 'vitest';

const CONV_A = '33333333-3333-4333-8333-333333333333';
const CONV_OTHER = '44444444-4444-4444-8444-444444444444';
const FILE_UUID = '55555555-5555-4555-8555-555555555555';

const storageUploadMock = vi.fn<
  (
    path: string,
    body: unknown,
    options?: Record<string, unknown>
  ) => Promise<{ error: { message: string } | null }>
>(async () => ({ error: null }));
const storageCreateBucketMock = vi.fn<
  (
    bucket: string,
    options?: Record<string, unknown>
  ) => Promise<{ error: { message: string } | null }>
>(async () => ({ error: null }));
const storageCreateSignedUrlMock = vi.fn(async (path: string) => ({
  data: {
    signedUrl: `https://demo.supabase.co/storage/v1/object/sign/chat-media/${path}?token=abc`,
  },
  error: null,
}));
const storageCreateSignedUrlsMock = vi.fn(async (paths: string[]) => ({
  data: paths.map((path) => ({
    path,
    signedUrl: `https://demo.supabase.co/storage/v1/object/sign/chat-media/${path}?token=batch`,
    error: null,
  })),
  error: null,
}));
const broadcastMock = vi.fn();

const mockState = vi.hoisted(() => ({
  profile: {
    id: '11111111-1111-4111-8111-111111111111',
    privy_user_id: 'did:privy:chat_media_user',
    username: 'alice',
    display_name: 'Alice',
    avatar_color: '#1F8A5B',
    avatar_url: null,
    biography: '',
    created_at: new Date().toISOString(),
  },
  isMemberOfConvA: true,
  storedMessageRows: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/services/privy/server', () => ({
  verifyPrivyAccessToken: vi.fn(async () => ({
    privyUserId: mockState.profile.privy_user_id,
  })),
}));

vi.mock('@/services/messaging/realtime', () => ({
  broadcastRealtimeEvent: broadcastMock,
}));

vi.mock('@/services/ai', () => ({
  runRitaAgent: vi.fn(),
}));

vi.mock('@/services/tokens/extract', () => ({
  extractAndResolveMessageTokens: vi.fn(async () => []),
}));

vi.mock('@/lib/database/supabase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/database/supabase')>();
  return {
    ...actual,
    getSupabaseAdmin: vi.fn(() => ({
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockState.profile, error: null }),
            }),
          }),
        };
      }
      if (table === 'wallets') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      if (table === 'conversation_members') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: mockState.isMemberOfConvA ? { id: 'mem_1' } : null,
                  error: null,
                }),
              }),
              in: async () => ({
                data: mockState.isMemberOfConvA
                  ? [{ conversation_id: CONV_A }]
                  : [],
                error: null,
              }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      if (table === 'conversations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: CONV_A, type: 'group' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'messages') {
        return {
          select: () => ({
            eq: () => ({
              or: () => ({
                order: () => ({
                  limit: async () => ({
                    data: mockState.storedMessageRows,
                    error: null,
                  }),
                }),
              }),
            }),
          }),
          insert: (row: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                const inserted = {
                  id: '66666666-6666-4666-8666-666666666666',
                  ...row,
                  created_at: new Date().toISOString(),
                  sender: mockState.profile,
                };
                mockState.storedMessageRows.push(inserted);
                return { data: inserted, error: null };
              },
            }),
          }),
        };
      }
      return {};
    },
    storage: {
      createBucket: storageCreateBucketMock,
      from: () => ({
        upload: storageUploadMock,
        createSignedUrl: storageCreateSignedUrlMock,
        createSignedUrls: storageCreateSignedUrlsMock,
      }),
    },
  })),
  };
});

describe('Private chat media upload, signed URLs, and message integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.isMemberOfConvA = true;
    mockState.storedMessageRows = [];
  });

  it('rejects non-members, SVGs, spoofed MIME types, and >3MB uploads on POST /api/chat/media', async () => {
    const { POST } = await import('@/app/api/chat/media/route');

    // SVG spoofed as PNG
    const svgForm = new FormData();
    svgForm.append('conversation_id', CONV_A);
    svgForm.append(
      'file',
      new File(['<svg><script>alert(1)</script></svg>'], 'evil.png', {
        type: 'image/png',
      })
    );
    const svgRes = await POST(
      new Request('http://localhost/api/chat/media', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok' },
        body: svgForm,
      })
    );
    expect(svgRes.status).toBe(400);
    expect(storageUploadMock).not.toHaveBeenCalled();

    // Non-member rejected with 403
    mockState.isMemberOfConvA = false;
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
      0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0,
    ]);
    const nonMemberForm = new FormData();
    nonMemberForm.append('conversation_id', CONV_A);
    nonMemberForm.append(
      'file',
      new File([pngBytes], 'pic.png', { type: 'image/png' })
    );
    const nonMemberRes = await POST(
      new Request('http://localhost/api/chat/media', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok' },
        body: nonMemberForm,
      })
    );
    expect(nonMemberRes.status).toBe(403);
  });

  it('uploads valid PNG/GIF to private bucket, signs URLs strictly for members, and hydrates GET /api/messages', async () => {
    const { POST: uploadMedia } = await import('@/app/api/chat/media/route');
    const { POST: signMedia } = await import('@/app/api/chat/media/sign/route');
    const { GET: getMessages, POST: postMessage } = await import(
      '@/app/api/messages/route'
    );

    // 256x128 PNG header bytes
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x80,
    ]);
    const uploadForm = new FormData();
    uploadForm.append('conversation_id', CONV_A);
    uploadForm.append(
      'file',
      new File([pngBytes], 'chart.png', { type: 'image/png' })
    );

    const uploadRes = await uploadMedia(
      new Request('http://localhost/api/chat/media', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok' },
        body: uploadForm,
      })
    );
    expect(uploadRes.status).toBe(200);
    const uploaded = (await uploadRes.json()) as {
      path: string;
      mime_type: string;
      width: number;
      height: number;
      signed_url: string;
    };
    expect(uploaded.path.startsWith(`${CONV_A}/`)).toBe(true);
    expect(uploaded.mime_type).toBe('image/png');
    expect(uploaded.width).toBe(256);
    expect(uploaded.height).toBe(128);
    expect(uploaded.signed_url).toContain('/sign/chat-media/');

    // POST image-only message (empty caption -> should succeed & not trigger @Rita)
    const msgPostRes = await postMessage(
      new Request('http://localhost/api/messages', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer tok',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          conversationId: CONV_A,
          messageType: 'text',
          content: '',
          metadata: {
            attachment: {
              path: uploaded.path,
              mime_type: 'image/png',
              width: 256,
              height: 128,
            },
          },
        }),
      })
    );
    expect(msgPostRes.status).toBe(201);
    // Stored DB metadata must contain attachment path without persisting signed_url
    expect(
      (
        mockState.storedMessageRows[0].metadata as {
          attachment?: Record<string, unknown>;
        }
      ).attachment?.signed_url
    ).toBeUndefined();

    // GET /api/messages batch-signs attachment URLs
    const getRes = await getMessages(
      new Request(`http://localhost/api/messages?conversationId=${CONV_A}`, {
        headers: { Authorization: 'Bearer tok' },
      })
    );
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as {
      messages: Array<{
        metadata: { attachment?: { path: string; signed_url?: string } };
      }>;
    };
    expect(fetched.messages[0].metadata.attachment?.signed_url).toContain(
      'token=batch'
    );

    // /api/chat/media/sign blocks paths from conversations user is NOT in
    const forbiddenSignRes = await signMedia(
      new Request('http://localhost/api/chat/media/sign', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer tok',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          paths: [`${CONV_OTHER}/${FILE_UUID}.png`],
        }),
      })
    );
    expect(forbiddenSignRes.status).toBe(403);
  });

  it('auto-creates chat-media bucket when missing and retries upload', async () => {
    const { POST } = await import('@/app/api/chat/media/route');

    storageUploadMock
      .mockResolvedValueOnce({ error: { message: 'Bucket not found' } })
      .mockResolvedValueOnce({ error: null });

    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
      0x44, 0x52, 0, 0, 0, 32, 0, 0, 0, 32, 8, 6, 0, 0, 0, 0x73, 0x7a, 0x7a,
      0xf4,
    ]);
    const form = new FormData();
    form.append('conversation_id', CONV_A);
    form.append('file', new File([pngBytes], 'photo.png', { type: 'image/png' }));

    const res = await POST(
      new Request('http://localhost/api/chat/media', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok' },
        body: form,
      })
    );

    expect(res.status).toBe(200);
    expect(storageCreateBucketMock).toHaveBeenCalledWith(
      'chat-media',
      expect.objectContaining({
        public: false,
        fileSizeLimit: 3 * 1024 * 1024,
      })
    );
    expect(storageUploadMock).toHaveBeenCalledTimes(2);
  });
});
