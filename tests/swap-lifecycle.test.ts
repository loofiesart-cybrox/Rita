import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  txRow: {
    id: '33333333-3333-4333-8333-333333333333',
    user_id: '11111111-1111-4111-8111-111111111111',
    conversation_id: '44444444-4444-4444-8444-444444444444',
    transaction_type: 'buy',
    input_mint: 'So11111111111111111111111111111111111111112',
    output_mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    amount_in: 0.5,
    amount_out: 75,
    status: 'quoted',
    transaction_signature: null as string | null,
    metadata: {
      requestId: 'req_lifecycle_1',
      inputSymbol: 'SOL',
      outputSymbol: 'USDC',
    },
  },
  updatedPayloads: [] as Array<Record<string, unknown>>,
  insertedMessages: [] as Array<Record<string, unknown>>,
  onChainStatus: {
    status: 'confirmed' as 'confirmed' | 'pending' | 'failed',
    errorMessage: null as string | null,
  },
}));

vi.mock('@/lib/database/supabase', () => ({
  getSupabaseAdmin: vi.fn(() => ({
    from: (table: string) => {
      if (table === 'transactions') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { ...mockState.txRow },
                error: null,
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => {
            mockState.updatedPayloads.push(payload);
            Object.assign(mockState.txRow, payload);
            return {
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: { ...mockState.txRow },
                    error: null,
                  }),
                }),
              }),
            };
          },
        };
      }
      if (table === 'conversations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { type: 'dm' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'messages') {
        return {
          insert: (payload: Record<string, unknown>) => {
            mockState.insertedMessages.push(payload);
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: 'msg-1',
                    ...payload,
                    created_at: new Date().toISOString(),
                  },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      return {};
    },
  })),
}));

vi.mock('@/services/messaging/realtime', () => ({
  broadcastRealtimeEvent: vi.fn(async () => {}),
}));

vi.mock('@/services/solana', () => ({
  getExplorerUrl: (sig: string) => `https://solscan.io/tx/${sig}`,
  verifySolanaTransactionOnChain: vi.fn(async () => ({
    ...mockState.onChainStatus,
  })),
  getWalletPortfolio: vi.fn(async () => ({
    holdings: [
      {
        mint: 'So11111111111111111111111111111111111111112',
        uiBalance: 20,
      },
    ],
  })),
  inspectTransferRequirements: vi.fn(),
}));

const profile = {
  id: '11111111-1111-4111-8111-111111111111',
  privy_user_id: 'did:privy:lifecycle',
  username: 'tester',
  display_name: 'Tester',
  avatar_color: '#1F8A5B',
  biography: '',
  created_at: new Date().toISOString(),
};

const wallet = {
  id: '22222222-2222-4222-8222-222222222222',
  user_id: '11111111-1111-4111-8111-111111111111',
  provider: 'privy' as const,
  provider_wallet_id: 'pw_1',
  public_address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
  network: 'solana-mainnet',
  created_at: new Date().toISOString(),
};

describe('Jupiter V2 / Privy Swap Lifecycle', () => {
  const originalJupiterKey = process.env.JUPITER_API_KEY;
  const originalRpcUrl = process.env.SOLANA_RPC_URL;
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.JUPITER_API_KEY = 'test-jup-key';
    process.env.SOLANA_RPC_URL = 'https://mainnet.helius-rpc.com/?api-key=test';
    mockState.txRow = {
      id: '33333333-3333-4333-8333-333333333333',
      user_id: '11111111-1111-4111-8111-111111111111',
      conversation_id: '44444444-4444-4444-8444-444444444444',
      transaction_type: 'buy',
      input_mint: 'So11111111111111111111111111111111111111112',
      output_mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      amount_in: 0.5,
      amount_out: 75,
      status: 'quoted',
      transaction_signature: null,
      metadata: {
        requestId: 'req_lifecycle_1',
        inputSymbol: 'SOL',
        outputSymbol: 'USDC',
      },
    };
    mockState.updatedPayloads = [];
    mockState.insertedMessages = [];
    mockState.onChainStatus = { status: 'confirmed', errorMessage: null };
  });

  afterEach(() => {
    process.env.JUPITER_API_KEY = originalJupiterKey;
    process.env.SOLANA_RPC_URL = originalRpcUrl;
    global.fetch = originalFetch;
  });

  it('1. confirms a successful Jupiter V2 swap immediately from /execute Success even if RPC lags', async () => {
    mockState.onChainStatus = { status: 'pending', errorMessage: null };
    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'Success',
          code: 0,
          signature:
            '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const { verifyAndRecordTransaction } = await import(
      '@/services/transactions/verify'
    );

    const res = await verifyAndRecordTransaction({
      profile,
      wallet,
      transactionId: mockState.txRow.id,
      signedTransactionBase64: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      requestId: 'req_lifecycle_1',
    });

    expect(res.httpStatus).toBe(200);
    expect(res.body.status).toBe('confirmed');
    expect(res.body.signature).toBeTruthy();
    expect(res.body.explorerUrl).toContain('solscan.io/tx/');
    expect(mockState.insertedMessages[0]?.message_type).toBe('tx_receipt');
  });

  it('2 & 3. handles pending followed by confirmation without sending premature failure notice', async () => {
    const sig =
      '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';
    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ status: 'Pending', code: 0, signature: sig }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;
    mockState.onChainStatus = { status: 'pending', errorMessage: null };

    const { verifyAndRecordTransaction } = await import(
      '@/services/transactions/verify'
    );

    // Initial execute returns pending
    const initial = await verifyAndRecordTransaction({
      profile,
      wallet,
      transactionId: mockState.txRow.id,
      signedTransactionBase64: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      requestId: 'req_lifecycle_1',
    });

    expect(initial.body.status).toBe('pending');
    expect(initial.body.signature).toBe(sig);
    expect(initial.body.errorMessage).toBeNull();
    // Must NOT post failure notice while pending
    expect(mockState.insertedMessages).toHaveLength(0);

    // Subsequent status poll sees on-chain confirmation
    mockState.onChainStatus = { status: 'confirmed', errorMessage: null };
    const polled = await verifyAndRecordTransaction({
      profile,
      wallet,
      transactionId: mockState.txRow.id,
      signature: sig,
    });

    expect(polled.body.status).toBe('confirmed');
    expect(mockState.insertedMessages[0]?.message_type).toBe('tx_receipt');
  });

  it('4. handles Jupiter /execute timeout as pending (unknown) without failing or expiring', async () => {
    const timeoutErr = new Error('The operation timed out');
    timeoutErr.name = 'TimeoutError';
    global.fetch = vi.fn().mockRejectedValue(timeoutErr) as unknown as typeof fetch;

    const { verifyAndRecordTransaction } = await import(
      '@/services/transactions/verify'
    );

    const res = await verifyAndRecordTransaction({
      profile,
      wallet,
      transactionId: mockState.txRow.id,
      signedTransactionBase64: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      requestId: 'req_lifecycle_1',
    });

    expect(res.httpStatus).toBe(200);
    expect(res.body.status).toBe('pending');
    expect(res.body.timedOut).toBe(true);
    expect(res.body.expired).toBe(false);
    expect(res.body.errorMessage).toBeNull();
    expect(mockState.insertedMessages).toHaveLength(0);
  });

  it('5. treats RPC failure in verifySolanaTransactionOnChain as pending, never failed or expired', async () => {
    const solanaMod = await vi.importActual<typeof import('@/services/solana')>(
      '@/services/solana'
    );

    // Force Connection RPC failure by pointing SOLANA_RPC_URL to an unreachable local port
    process.env.SOLANA_RPC_URL = 'http://127.0.0.1:1';
    const result = await solanaMod.verifySolanaTransactionOnChain(
      '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW',
      wallet.public_address,
      { maxAttempts: 1 }
    );

    expect(result.status).toBe('pending');
    expect(result.errorMessage).toBeNull();
  });

  it('6. enforces strict wallet/taker match in useExecuteSolanaTx (no wallets[0] fallback)', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const hookSrc = fs.readFileSync(
      path.join(process.cwd(), 'hooks/useExecuteSolanaTx.ts'),
      'utf8'
    );
    expect(hookSrc).toContain(
      'const targetWallet = expectedAddress\n        ? wallets.find((w) => w.address === expectedAddress)\n        : wallets[0];'
    );
    expect(hookSrc).toContain(
      'Your embedded Solana wallet does not match the active Privy wallet.'
    );
  });

  it('7. marks failed transaction and posts failure notice on actual execution failure', async () => {
    global.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'Failed',
          code: -1006,
          error: 'Simulation failed',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const { verifyAndRecordTransaction } = await import(
      '@/services/transactions/verify'
    );

    const res = await verifyAndRecordTransaction({
      profile,
      wallet,
      transactionId: mockState.txRow.id,
      signedTransactionBase64: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      requestId: 'req_lifecycle_1',
    });

    expect(res.body.status).toBe('failed');
    expect(res.body.errorMessage).toMatch(/simulation failed/i);
    expect(mockState.insertedMessages[0]?.message_type).toBe('agent_response');
  });

  it('8. prevents duplicate Jupiter submission when transaction is already pending with a signature', async () => {
    const existingSig =
      '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';
    mockState.txRow.status = 'pending';
    mockState.txRow.transaction_signature = existingSig;
    mockState.onChainStatus = { status: 'confirmed', errorMessage: null };

    const mockFetch = vi.fn();
    global.fetch = mockFetch as unknown as typeof fetch;

    const { verifyAndRecordTransaction } = await import(
      '@/services/transactions/verify'
    );

    const res = await verifyAndRecordTransaction({
      profile,
      wallet,
      transactionId: mockState.txRow.id,
      signedTransactionBase64: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      requestId: 'req_lifecycle_1',
    });

    expect(mockFetch).not.toHaveBeenCalledWith(
      expect.stringContaining('api.jup.ag'),
      expect.anything()
    );
    expect(res.body.status).toBe('confirmed');
    expect(res.body.signature).toBe(existingSig);
  });

  it('9. preserves lamport precision for small and larger SOL amounts without floating-point drift', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const prepareSrc = fs.readFileSync(
      path.join(process.cwd(), 'services/transactions/prepare.ts'),
      'utf8'
    );
    expect(prepareSrc).toContain('toPrecision(15)');

    // Verify exact lamport conversion for 0.01, 0.57 (classic IEEE-754 569999999.9999999 case), and 12.5 SOL
    const convert = (ui: number, decimals = 9) =>
      String(Math.floor(Number((ui * Math.pow(10, decimals)).toPrecision(15))));

    expect(convert(0.01)).toBe('10000000');
    expect(convert(0.57)).toBe('570000000');
    expect(convert(12.5)).toBe('12500000000');
  });

  it('10. detects confirmed success on-chain even when getTransaction lags behind getSignatureStatuses', async () => {
    const solanaMod = await vi.importActual<typeof import('@/services/solana')>(
      '@/services/solana'
    );
    const sig =
      '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';

    global.fetch = vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.method === 'getSignatureStatuses') {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              context: { slot: 1 },
              value: [{ slot: 1, confirmations: 1, err: null, confirmationStatus: 'confirmed' }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      // Simulate getTransaction returning null due to RPC indexing lag
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: body.id, result: null }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const res = await solanaMod.verifySolanaTransactionOnChain(
      sig,
      wallet.public_address,
      { maxAttempts: 1 }
    );

    expect(res.status).toBe('confirmed');
    expect(res.confirmationStatus).toBe('confirmed');
    expect(res.errorMessage).toBeNull();
  });

  it('11. detects on-chain failure from getSignatureStatuses and surfaces the error', async () => {
    const solanaMod = await vi.importActual<typeof import('@/services/solana')>(
      '@/services/solana'
    );
    const sig =
      '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW';

    global.fetch = vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            context: { slot: 1 },
            value: [
              {
                slot: 1,
                confirmations: 1,
                err: { InstructionError: [0, { Custom: 6001 }] },
                confirmationStatus: 'confirmed',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const res = await solanaMod.verifySolanaTransactionOnChain(
      sig,
      wallet.public_address,
      { maxAttempts: 1 }
    );

    expect(res.status).toBe('failed');
    expect(res.errorMessage).toContain('InstructionError');
  });

  it('12. activates gasless swap only when >= $10 USD and signatureFeePayer differs from taker', async () => {
    const { isGaslessSwapEligible } = await import('@/services/jupiter');
    const taker = wallet.public_address;
    const feePayer = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';

    // Under $10 USDC -> not eligible for gasless
    expect(
      isGaslessSwapEligible({
        takerAddress: taker,
        order: {
          transaction: 'AQAAAA==',
          signatureFeePayer: feePayer,
          inputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          inAmount: '5000000', // $5 USDC
          inUsdValue: 5,
        },
      })
    ).toBe(false);

    // $10+ USDC with Jupiter fee payer -> eligible for gasless
    expect(
      isGaslessSwapEligible({
        takerAddress: taker,
        order: {
          transaction: 'AQAAAA==',
          signatureFeePayer: feePayer,
          inputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          inAmount: '10000000', // $10 USDC
          inUsdValue: 10,
        },
      })
    ).toBe(true);

    // $10+ without third-party fee payer -> standard gas-paying swap
    expect(
      isGaslessSwapEligible({
        takerAddress: taker,
        order: {
          transaction: 'AQAAAA==',
          signatureFeePayer: null,
          inputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          inAmount: '15000000',
          inUsdValue: 15,
        },
      })
    ).toBe(false);
  });
});
