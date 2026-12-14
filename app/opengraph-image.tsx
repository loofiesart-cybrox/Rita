import { ImageResponse } from 'next/og';

export const alt = 'Rita — Social Crypto Chat on Solana';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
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
              border: '1px solid #E5E5E0',
              backgroundColor: '#FFFFFF',
              borderRadius: '999px',
              padding: '10px 22px',
              fontSize: '18px',
              fontWeight: 600,
              color: '#1F8A5B',
            }}
          >
            Solana Mainnet
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            maxWidth: '940px',
          }}
        >
          <div
            style={{
              fontSize: '62px',
              fontWeight: 700,
              lineHeight: 1.1,
              letterSpacing: '-0.03em',
              color: '#141715',
            }}
          >
            Talk about tokens. Act without leaving the chat.
          </div>
          <div
            style={{
              fontSize: '26px',
              lineHeight: 1.4,
              color: '#5C645E',
            }}
          >
            Live CoinGecko market intelligence, @Rita insights, Jupiter swaps,
            and @username transfers with your self-custody Solana wallet.
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          {[
            'Live $TICKER Pills',
            '@Rita Insights',
            'Jupiter Swaps',
            '@username Sends',
          ].map((label) => (
            <div
              key={label}
              style={{
                border: '1px solid #E5E5E0',
                backgroundColor: '#FFFFFF',
                borderRadius: '14px',
                padding: '12px 20px',
                fontSize: '18px',
                fontWeight: 600,
                color: '#141715',
              }}
            >
              {label}
            </div>
          ))}
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
