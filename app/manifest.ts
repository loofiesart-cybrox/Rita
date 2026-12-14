import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Rita — Social Crypto Chat on Solana',
    short_name: 'Rita',
    description:
      'Talk about tokens, explore live CoinGecko charts, ask @Rita, swap via Jupiter, and send crypto to @usernames without leaving the chat.',
    start_url: '/',
    display: 'standalone',
    background_color: '#FAFAF8',
    theme_color: '#1F8A5B',
    icons: [
      {
        src: '/favicon.ico',
        sizes: 'any',
        type: 'image/x-icon',
      },
    ],
  };
}
