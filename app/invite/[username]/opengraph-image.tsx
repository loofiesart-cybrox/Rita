import { ImageResponse } from 'next/og';
import { lookupPublicInviter } from '@/lib/invite/lookup';

export const alt = "You're invited to join Rita";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default async function InviteOpenGraphImage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const inviter = await lookupPublicInviter(username);
  const inviterLabel = inviter ? `@${inviter.username}` : 'A friend';
  const avatarInitial = (
    inviter?.displayName?.[0] ||
    inviter?.username?.[0] ||
    'R'
  ).toUpperCase();
  const avatarBg = inviter?.avatarColor || '#1F8A5B';

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#FAFAF8',
          color: '#141715',
          padding: '64px 72px',
          fontFamily: 'sans-serif',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '16px',
                backgroundColor: '#1F8A5B',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '30px',
                fontWeight: 700,
              }}
            >
              R
            </div>
            <span
              style={{
                fontSize: '32px',
                fontWeight: 700,
                letterSpacing: '-0.02em',
              }}
            >
              Rita
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '10px 22px',
              borderRadius: '999px',
              backgroundColor: '#E9F5EE',
              color: '#1F8A5B',
              fontSize: '22px',
              fontWeight: 700,
            }}
          >
            Personal Invite
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div
            style={{
              fontSize: '60px',
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
            }}
          >
            You&apos;re invited to Rita
          </div>
          <div
            style={{
              fontSize: '28px',
              color: '#525A55',
              lineHeight: 1.35,
            }}
          >
            {inviterLabel} invited you to chat about tokens, swap on Solana, and
            send SOL by @username.
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              padding: '14px 24px',
              borderRadius: '20px',
              backgroundColor: '#FFFFFF',
              border: '1px solid #E4E7E4',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '999px',
                backgroundColor: avatarBg,
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                fontWeight: 700,
              }}
            >
              {avatarInitial}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '22px', fontWeight: 700 }}>
                {inviter ? inviter.displayName : 'Join Rita'}
              </span>
              <span style={{ fontSize: '18px', color: '#1F8A5B' }}>
                {inviter ? `@${inviter.username}` : 'Social Crypto Chat'}
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '16px 28px',
              borderRadius: '18px',
              backgroundColor: '#1F8A5B',
              color: '#FFFFFF',
              fontSize: '22px',
              fontWeight: 700,
            }}
          >
            Accept Invite
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
