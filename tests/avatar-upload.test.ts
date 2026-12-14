import { beforeEach, describe, expect, it, vi } from 'vitest';
import { detectImageMagicBytes } from '@/app/api/profile/avatar/route';

const storageUploadMock = vi.fn(async () => ({ error: null }));
const storageListMock = vi.fn(async () => ({
  data: [{ name: 'avatar.png' }, { name: 'avatar.webp' }],
  error: null,
}));
const storageRemoveMock = vi.fn(async () => ({ error: null }));
const storageGetPublicUrlMock = vi.fn((path: string) => ({
  data: {
    publicUrl: `https://demo.supabase.co/storage/v1/object/public/avatars/${path}`,
  },
}));
const profileUpdateMock = vi.fn(() => ({
  eq: async () => ({ error: null }),
}));

const mockProfile = {
  id: '11111111-1111-4111-8111-111111111111',
  privy_user_id: 'did:privy:avatar_user',
  username: 'avatar_tester',
  display_name: 'Avatar Tester',
  avatar_color: '#1F8A5B',
  avatar_url: null,
  biography: '',
  created_at: new Date().toISOString(),
};

vi.mock('@/services/privy/server', () => ({
  verifyPrivyAccessToken: vi.fn(async () => ({
    privyUserId: mockProfile.privy_user_id,
  })),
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
              maybeSingle: async () => ({ data: mockProfile, error: null }),
            }),
          }),
          update: profileUpdateMock,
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
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      };
    },
    storage: {
      from: () => ({
        upload: storageUploadMock,
        list: storageListMock,
        remove: storageRemoveMock,
        getPublicUrl: storageGetPublicUrlMock,
      }),
    },
  })),
  };
});

describe('Profile avatar upload & magic-byte validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates JPEG, PNG, and WebP magic bytes and rejects SVG/spoofed files', () => {
    expect(detectImageMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toEqual({
      ext: 'jpg',
      contentType: 'image/jpeg',
    });
    expect(
      detectImageMagicBytes(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      )
    ).toEqual({
      ext: 'png',
      contentType: 'image/png',
    });
    expect(
      detectImageMagicBytes(
        Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 ', 'latin1')
      )
    ).toEqual({
      ext: 'webp',
      contentType: 'image/webp',
    });

    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(detectImageMagicBytes(svgBytes)).toBeNull();
  });

  it('rejects spoofed MIME SVG uploads and >2MB files with 400', async () => {
    const { POST } = await import('@/app/api/profile/avatar/route');

    const spoofForm = new FormData();
    spoofForm.append(
      'file',
      new File(['<svg><script>alert(1)</script></svg>'], 'evil.jpg', {
        type: 'image/jpeg',
      })
    );
    const spoofRes = await POST(
      new Request('http://localhost/api/profile/avatar', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-token' },
        body: spoofForm,
      })
    );
    expect(spoofRes.status).toBe(400);
    expect(storageUploadMock).not.toHaveBeenCalled();

    const hugeBytes = new Uint8Array(2 * 1024 * 1024 + 10);
    hugeBytes[0] = 0xff;
    hugeBytes[1] = 0xd8;
    hugeBytes[2] = 0xff;
    const hugeForm = new FormData();
    hugeForm.append('file', new File([hugeBytes], 'big.jpg', { type: 'image/jpeg' }));
    const hugeRes = await POST(
      new Request('http://localhost/api/profile/avatar', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-token' },
        body: hugeForm,
      })
    );
    expect(hugeRes.status).toBe(400);
  });

  it('uploads valid WebP, deletes stale extensions, saves cache-busted URL, and supports DELETE', async () => {
    const { POST, DELETE } = await import('@/app/api/profile/avatar/route');

    const webpBytes = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
    const form = new FormData();
    form.append('file', new File([webpBytes], 'photo.webp', { type: 'image/webp' }));

    const postRes = await POST(
      new Request('http://localhost/api/profile/avatar', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-token' },
        body: form,
      })
    );
    expect(postRes.status).toBe(200);
    const postJson = (await postRes.json()) as { avatar_url: string };
    expect(postJson.avatar_url).toMatch(
      new RegExp(`/${mockProfile.id}/avatar\\.webp\\?v=\\d+$`)
    );
    expect(storageRemoveMock).toHaveBeenCalledWith([`${mockProfile.id}/avatar.png`]);
    expect(profileUpdateMock).toHaveBeenCalledWith({
      avatar_url: postJson.avatar_url,
    });

    const delRes = await DELETE(
      new Request('http://localhost/api/profile/avatar', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer valid-token' },
      })
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ avatar_url: null });
    expect(profileUpdateMock).toHaveBeenLastCalledWith({ avatar_url: null });
  });
});
