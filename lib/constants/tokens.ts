export interface CanonicalTokenInfo {
  mint: string;
  symbol: string;
  name: string;
  coingeckoId: string;
  decimals: number;
  logoUrl: string;
  isNativeSol?: boolean;
}

export const NATIVE_SOL_MINT = 'So11111111111111111111111111111111111111112';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export const CANONICAL_SOLANA_TOKENS: Record<string, CanonicalTokenInfo> = {
  [NATIVE_SOL_MINT]: {
    mint: NATIVE_SOL_MINT,
    symbol: 'SOL',
    name: 'Solana',
    coingeckoId: 'solana',
    decimals: 9,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/4128/large/solana.png',
    isNativeSol: true,
  },
  [USDC_MINT]: {
    mint: USDC_MINT,
    symbol: 'USDC',
    name: 'USD Coin',
    coingeckoId: 'usd-coin',
    decimals: 6,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/6319/large/usdc.png',
  },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: {
    mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    symbol: 'USDT',
    name: 'Tether',
    coingeckoId: 'tether',
    decimals: 6,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/325/large/Tether.png',
  },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: {
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    symbol: 'BONK',
    name: 'Bonk',
    coingeckoId: 'bonk',
    decimals: 5,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/28600/large/bonk.jpg',
  },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    symbol: 'JUP',
    name: 'Jupiter',
    coingeckoId: 'jupiter-exchange-solana',
    decimals: 6,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/34188/large/jup.png',
  },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: {
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    symbol: 'WIF',
    name: 'dogwifhat',
    coingeckoId: 'dogwifcoin',
    decimals: 6,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/33566/large/dogwifhat.jpg',
  },
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': {
    mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    symbol: 'RAY',
    name: 'Raydium',
    coingeckoId: 'raydium',
    decimals: 6,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/13928/large/PSigc4ie_400x400.jpg',
  },
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: {
    mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
    symbol: 'JTO',
    name: 'Jito',
    coingeckoId: 'jito-governance-token',
    decimals: 9,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/33228/large/jto.png',
  },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: {
    mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
    symbol: 'PYTH',
    name: 'Pyth Network',
    coingeckoId: 'pyth-network',
    decimals: 6,
    logoUrl: 'https://coin-images.coingecko.com/coins/images/31924/large/pyth.png',
  },
};

export const CANONICAL_BY_SYMBOL: Record<string, CanonicalTokenInfo> = Object.values(
  CANONICAL_SOLANA_TOKENS
).reduce(
  (acc, item) => {
    acc[item.symbol.toUpperCase()] = item;
    return acc;
  },
  {} as Record<string, CanonicalTokenInfo>
);
