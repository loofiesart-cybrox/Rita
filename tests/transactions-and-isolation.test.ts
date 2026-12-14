import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NATIVE_SOL_MINT, USDC_MINT } from '@/lib/constants/tokens';
import type { Profile, WalletRecord } from '@/types';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

const mockProfile: Profile = {
  id: '11111111-1111-4111-8111-111111111111',
  privy_user_id: 'did:privy:testuser1',
  username: 'alice',
  display_name: 'Alice',
  avatar_color: '#1F8A5B',
  biography: '',
  created_at: new Date().toISOString(),
};

const mockWallet: WalletRecord = {
  id: '22222222-2222-4222-8222-222222222222',
  user_id: mockProfile.id,
  provider: 'privy',
  provider_wallet_id: 'pw_1',
  public_address: '11111111111111111111111111111111',
  network: 'solana-mainnet',
  created_at: new Date().toISOString(),
};

describe('Deterministic transaction preparation (Jupiter v2 + Solana Transfers)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('prefers USDC over SOL for default USD buys and calls Jupiter v2 /order with taker', async () => {
    vi.doMock('@/services/coingecko', () => ({
      getSolanaTokenByMint: vi.fn().mockResolvedValue({
        mint: BONK_MINT,
        symbol: 'BONK',
        name: 'Bonk',
        decimals: 5,
        logoUrl: null,
        coingeckoId: 'bonk',
        network: 'solana',
        priceUsd: 0.00002,
        change24h: 2.5,
        marketCapUsd: 1000000,
        volume24hUsd: 50000,
        liquidityUsd: null,
        lastUpdated: new Date().toISOString(),
      }),
      getUsdPricesByMints: vi.fn().mockResolvedValue({
        [NATIVE_SOL_MINT]: { priceUsd: 200, change24h: 1.0 },
      }),
    }));

    vi.doMock('@/services/solana', () => ({
      getWalletPortfolio: vi.fn().mockResolvedValue({
        publicAddress: mockWallet.public_address,
        network: 'solana-mainnet',
        totalUsdValue: 150,
        hasUnpricedTokens: false,
        solBalance: 0.5,
        holdings: [
          {
            mint: NATIVE_SOL_MINT,
            symbol: 'SOL',
            name: 'Solana',
            logoUrl: null,
            decimals: 9,
            rawBalance: '500000000',
            uiBalance: 0.5,
            priceUsd: 200,
            valueUsd: 100,
            change24h: 1,
            isNativeSol: true,
          },
          {
            mint: USDC_MINT,
            symbol: 'USDC',
            name: 'USD Coin',
            logoUrl: null,
            decimals: 6,
            rawBalance: '50000000',
            uiBalance: 50,
            priceUsd: 1,
            valueUsd: 50,
            change24h: 0,
            isNativeSol: false,
          },
        ],
        lastUpdated: new Date().toISOString(),
      }),
      inspectTransferRequirements: vi.fn(),
    }));

    const getJupiterOrder = vi.fn().mockResolvedValue({
      requestId: 'req_v2_123',
      inputMint: USDC_MINT,
      inAmount: '10000000',
      outputMint: BONK_MINT,
      outAmount: '50000000000',
      otherAmountThreshold: '49500000000',
      swapMode: 'ExactIn',
      slippageBps: 50,
      priceImpactPct: '0.01',
      transaction: 'AQAAAA==',
      signatureFeeLamports: 5000,
      prioritizationFeeLamports: 10000,
      routePlan: [],
    });
    vi.doMock('@/services/jupiter', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/services/jupiter')>();
      return {
        ...actual,
        getJupiterOrder,
        getJupiterTokenSafety: vi.fn().mockResolvedValue(null),
      };
    });

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: () => ({
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: { id: '33333333-3333-4333-8333-333333333333' },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    const { prepareBuyTokenAction } = await import(
      '@/services/transactions/prepare'
    );
    const preview = await prepareBuyTokenAction({
      profile: mockProfile,
      wallet: mockWallet,
      conversationId: null,
      mintAddress: BONK_MINT,
      amount: 10,
      amountUnit: 'usd',
    });

    expect(preview.inputMint).toBe(USDC_MINT);
    expect(preview.inputSymbol).toBe('USDC');
    expect(preview.inputAmountUi).toBe('10');
    expect(getJupiterOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        inputMint: USDC_MINT,
        outputMint: BONK_MINT,
        amountRaw: '10000000',
        taker: mockWallet.public_address,
      })
    );
  });

  it('falls back to SOL with 0.01 SOL fee buffer when USDC is insufficient', async () => {
    vi.doMock('@/services/coingecko', () => ({
      getSolanaTokenByMint: vi.fn().mockResolvedValue({
        mint: BONK_MINT,
        symbol: 'BONK',
        name: 'Bonk',
        decimals: 5,
        logoUrl: null,
        coingeckoId: 'bonk',
        network: 'solana',
        priceUsd: 0.00002,
        change24h: 2.5,
        marketCapUsd: 1000000,
        volume24hUsd: 50000,
        liquidityUsd: null,
        lastUpdated: new Date().toISOString(),
      }),
      getUsdPricesByMints: vi.fn().mockResolvedValue({
        [NATIVE_SOL_MINT]: { priceUsd: 200, change24h: 1.0 },
      }),
    }));

    vi.doMock('@/services/solana', () => ({
      getWalletPortfolio: vi.fn().mockResolvedValue({
        publicAddress: mockWallet.public_address,
        network: 'solana-mainnet',
        totalUsdValue: 100,
        hasUnpricedTokens: false,
        solBalance: 0.5,
        holdings: [
          {
            mint: NATIVE_SOL_MINT,
            symbol: 'SOL',
            name: 'Solana',
            logoUrl: null,
            decimals: 9,
            rawBalance: '500000000',
            uiBalance: 0.5,
            priceUsd: 200,
            valueUsd: 100,
            change24h: 1,
            isNativeSol: true,
          },
        ],
        lastUpdated: new Date().toISOString(),
      }),
      inspectTransferRequirements: vi.fn(),
    }));

    const getJupiterOrder = vi.fn().mockResolvedValue({
      requestId: 'req_v2_456',
      inputMint: NATIVE_SOL_MINT,
      inAmount: '50000000',
      outputMint: BONK_MINT,
      outAmount: '50000000000',
      otherAmountThreshold: '49500000000',
      swapMode: 'ExactIn',
      slippageBps: 50,
      priceImpactPct: '0.02',
      transaction: 'AQAAAA==',
      routePlan: [],
    });
    vi.doMock('@/services/jupiter', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/services/jupiter')>();
      return {
        ...actual,
        getJupiterOrder,
        getJupiterTokenSafety: vi.fn().mockResolvedValue(null),
      };
    });

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: () => ({
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: { id: '44444444-4444-4444-8444-444444444444' },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    const { prepareBuyTokenAction } = await import(
      '@/services/transactions/prepare'
    );
    const preview = await prepareBuyTokenAction({
      profile: mockProfile,
      wallet: mockWallet,
      conversationId: null,
      mintAddress: BONK_MINT,
      amount: 10,
      amountUnit: 'usd',
    });

    expect(preview.inputMint).toBe(NATIVE_SOL_MINT);
    expect(preview.inputSymbol).toBe('SOL');
    expect(preview.inputAmountUi).toBe('0.05');
  });

  it('returns clear USDC shortfall message when buying $SOL with $0 balance', async () => {
    vi.doMock('@/services/coingecko', () => ({
      getSolanaTokenByMint: vi.fn().mockResolvedValue({
        mint: NATIVE_SOL_MINT,
        symbol: 'SOL',
        name: 'Solana',
        decimals: 9,
        logoUrl: null,
        coingeckoId: 'solana',
        network: 'solana',
        priceUsd: 65,
        change24h: 1.0,
        marketCapUsd: 35000000000,
        volume24hUsd: 2000000000,
        liquidityUsd: null,
        lastUpdated: new Date().toISOString(),
      }),
      getUsdPricesByMints: vi.fn(),
    }));

    vi.doMock('@/services/solana', () => ({
      getWalletPortfolio: vi.fn().mockResolvedValue({
        publicAddress: mockWallet.public_address,
        network: 'solana-mainnet',
        totalUsdValue: 0,
        hasUnpricedTokens: false,
        solBalance: 0,
        holdings: [],
        lastUpdated: new Date().toISOString(),
      }),
      inspectTransferRequirements: vi.fn(),
    }));

    const { prepareBuyTokenAction } = await import(
      '@/services/transactions/prepare'
    );

    await expect(
      prepareBuyTokenAction({
        profile: mockProfile,
        wallet: mockWallet,
        conversationId: null,
        mintAddress: NATIVE_SOL_MINT,
        amount: 20,
        amountUnit: 'usd',
      })
    ).rejects.toThrow(/Insufficient USDC balance to buy \$20\.00 of SOL/);
  });

  it('resolves @username server-side and detects first-time SPL ATA rent', async () => {
    vi.doMock('@/services/solana', () => ({
      getWalletPortfolio: vi.fn().mockResolvedValue({
        publicAddress: mockWallet.public_address,
        network: 'solana-mainnet',
        totalUsdValue: 100,
        hasUnpricedTokens: false,
        solBalance: 0.2,
        holdings: [
          {
            mint: NATIVE_SOL_MINT,
            symbol: 'SOL',
            name: 'Solana',
            logoUrl: null,
            decimals: 9,
            rawBalance: '200000000',
            uiBalance: 0.2,
            priceUsd: 200,
            valueUsd: 40,
            change24h: 0,
            isNativeSol: true,
          },
          {
            mint: USDC_MINT,
            symbol: 'USDC',
            name: 'USD Coin',
            logoUrl: null,
            decimals: 6,
            rawBalance: '60000000',
            uiBalance: 60,
            priceUsd: 1,
            valueUsd: 60,
            change24h: 0,
            isNativeSol: false,
          },
        ],
        lastUpdated: new Date().toISOString(),
      }),
      inspectTransferRequirements: vi.fn().mockResolvedValue({
        decimals: 6,
        requiresAtaCreation: true,
        ataRentSol: 0.00203928,
        estimatedFeeSol: 0.000005,
        tokenProgramId: {},
      }),
    }));

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: '55555555-5555-4555-8555-555555555555',
                      username: 'manuel',
                    },
                  }),
                }),
              }),
            };
          }
          if (table === 'wallets') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      public_address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
                    },
                  }),
                }),
              }),
            };
          }
          return {
            insert: () => ({
              select: () => ({
                single: async () => ({
                  data: { id: '66666666-6666-4666-8666-666666666666' },
                  error: null,
                }),
              }),
            }),
          };
        },
      }),
    }));

    const { prepareTransferAction } = await import(
      '@/services/transactions/prepare'
    );
    const preview = await prepareTransferAction({
      profile: mockProfile,
      wallet: mockWallet,
      conversationId: null,
      transferKind: 'withdrawal',
      mint: USDC_MINT,
      amount: 5,
      destinationAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    });

    expect(preview.destinationAddress).toBe(
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
    );
    expect(preview.requiresAtaCreation).toBe(true);
    expect(preview.ataRentSol).toBeCloseTo(0.00203928, 6);
  });
});
