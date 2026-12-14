import fs from 'node:fs';
import path from 'node:path';
import {
  Keypair,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NATIVE_SOL_MINT, USDC_MINT } from '@/lib/constants/tokens';
import { decodeAndVerifySignedSolTransfer } from '@/services/solana';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

let senderKeypair: Keypair;
let recipientKeypair: Keypair;
let attackerKeypair: Keypair;

const senderProfile = {
  id: '11111111-1111-4111-8111-111111111111',
  privy_user_id: 'did:privy:sender1',
  username: 'alice',
  display_name: 'Alice',
  avatar_color: '#1F8A5B',
  biography: '',
  created_at: new Date().toISOString(),
};

let senderWallet: {
  id: string;
  user_id: string;
  provider: 'privy';
  provider_wallet_id: string;
  public_address: string;
  network: 'solana-mainnet';
  created_at: string;
};

const recipientProfile = {
  id: '33333333-3333-4333-8333-333333333333',
  username: 'bob',
};

let recipientWallet: {
  id: string;
  user_id: string;
  public_address: string;
  network: string;
};

async function buildSignedSolTxBase64(params: {
  signer: Keypair;
  to: Keypair;
  lamports: bigint;
}): Promise<string> {
  const ix = SystemProgram.transfer({
    fromPubkey: params.signer.publicKey,
    toPubkey: params.to.publicKey,
    lamports: params.lamports,
  });
  const msg = new TransactionMessage({
    payerKey: params.signer.publicKey,
    recentBlockhash: '11111111111111111111111111111111' as never,
    instructions: [ix],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  await tx.sign([params.signer]);
  return Buffer.from(tx.serialize()).toString('base64');
}

describe('SOL-only P2P transfers, recipient binding, duplicate protection & username immutability', () => {
  beforeAll(async () => {
    senderKeypair = await Keypair.generate();
    recipientKeypair = await Keypair.generate();
    attackerKeypair = await Keypair.generate();

    senderWallet = {
      id: '22222222-2222-4222-8222-222222222222',
      user_id: senderProfile.id,
      provider: 'privy',
      provider_wallet_id: 'pw_sender',
      public_address: senderKeypair.publicKey.toBase58(),
      network: 'solana-mainnet',
      created_at: new Date().toISOString(),
    };

    recipientWallet = {
      id: '44444444-4444-4444-8444-444444444444',
      user_id: recipientProfile.id,
      public_address: recipientKeypair.publicKey.toBase58(),
      network: 'solana-mainnet',
    };
  });
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('1. prepares, builds, signs, and verifies a native SOL P2P transfer by @username', async () => {
    const txId = '55555555-5555-4555-8555-555555555555';
    const storedTx: Record<string, unknown> = {
      id: txId,
      user_id: senderProfile.id,
      conversation_id: null,
      transaction_type: 'p2p_transfer',
      input_mint: NATIVE_SOL_MINT,
      output_mint: NATIVE_SOL_MINT,
      amount_in: 0.1,
      amount_out: 0.1,
      recipient_user_id: recipientProfile.id,
      destination_address: recipientWallet.public_address,
      transaction_signature: null,
      status: 'quoted',
      metadata: {
        symbol: 'SOL',
        decimals: 9,
        amountRaw: '100000000',
        estimatedFeeSol: 0.000005,
        recipientUsername: 'bob',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };

    const sendRawTransaction = vi.fn().mockResolvedValue('mock-sig');

    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn().mockResolvedValue({
        privyUserId: senderProfile.privy_user_id,
      }),
      fetchPrivySolanaEmbeddedWallet: vi.fn(),
    }));

    vi.doMock('@/services/solana', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/services/solana')>();
      return {
        ...actual,
        getWalletPortfolio: vi.fn().mockResolvedValue({
          publicAddress: senderWallet.public_address,
          network: 'solana-mainnet',
          totalUsdValue: 200,
          hasUnpricedTokens: false,
          solBalance: 1.0,
          holdings: [
            {
              mint: NATIVE_SOL_MINT,
              symbol: 'SOL',
              name: 'Solana',
              logoUrl: null,
              decimals: 9,
              rawBalance: '1000000000',
              uiBalance: 1.0,
              priceUsd: 200,
              valueUsd: 200,
              change24h: 0,
              isNativeSol: true,
            },
          ],
          lastUpdated: new Date().toISOString(),
        }),
        inspectTransferRequirements: vi.fn().mockResolvedValue({
          decimals: 9,
          requiresAtaCreation: false,
          ataRentSol: 0,
          estimatedFeeSol: 0.000005,
          tokenProgramId: {},
        }),
        buildUnsignedTransferTransaction: vi.fn().mockResolvedValue({
          serializedTransactionBase64: 'unsigned-base64',
          requiresAtaCreation: false,
          ataRentSol: 0,
          estimatedFeeSol: 0.000005,
          decimals: 9,
        }),
        getSolanaConnection: () => ({ sendRawTransaction }),
        verifySolanaTransactionOnChain: vi.fn().mockResolvedValue({
          status: 'confirmed',
          confirmationStatus: 'confirmed',
          errorMessage: null,
        }),
      };
    });

    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: (_col: string, val: string) => ({
                  maybeSingle: async () => ({
                    data: val === senderProfile.privy_user_id ? senderProfile : null,
                    error: null,
                  }),
                  then: (resolve: (v: unknown) => void) =>
                    resolve({
                      data: val === 'bob' ? [recipientProfile] : [],
                      error: null,
                    }),
                }),
              }),
            };
          }
          if (table === 'wallets') {
            return {
              select: () => ({
                eq: (_col: string, val: string) => ({
                  maybeSingle: async () => ({
                    data: val === senderProfile.id ? senderWallet : null,
                    error: null,
                  }),
                  then: (resolve: (v: unknown) => void) =>
                    resolve({
                      data: val === recipientProfile.id ? [recipientWallet] : [],
                      error: null,
                    }),
                }),
              }),
            };
          }
          if (table === 'transactions') {
            return {
              insert: () => ({
                select: () => ({
                  single: async () => ({ data: { id: txId }, error: null }),
                }),
              }),
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { ...storedTx }, error: null }),
                }),
              }),
              update: (patch: Record<string, unknown>) => ({
                eq: () => ({
                  eq: (_c: string, expectedStatus: string) => ({
                    select: () => ({
                      maybeSingle: async () => {
                        if (storedTx.status !== expectedStatus) {
                          return { data: null, error: null };
                        }
                        Object.assign(storedTx, patch);
                        return { data: { id: txId }, error: null };
                      },
                    }),
                  }),
                  in: () => ({
                    is: () => ({
                      select: () => ({
                        maybeSingle: async () => {
                          if (storedTx.transaction_signature !== null) {
                            return { data: null, error: null };
                          }
                          Object.assign(storedTx, patch);
                          return { data: { id: txId }, error: null };
                        },
                      }),
                    }),
                  }),
                  select: () => ({
                    single: async () => {
                      Object.assign(storedTx, patch);
                      return { data: { ...storedTx }, error: null };
                    },
                  }),
                }),
              }),
            };
          }
          return {};
        },
      }),
    }));

    const { POST: preparePost } = await import('@/app/api/transactions/prepare/route');
    const prepRes = await preparePost(
      new Request('http://localhost/api/transactions/prepare', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'p2p_transfer',
          mintAddress: NATIVE_SOL_MINT,
          amount: 0.1,
          recipientUsername: '@Bob',
        }),
      })
    );
    expect(prepRes.status).toBe(200);
    const prepJson = await prepRes.json();
    expect(prepJson.preview.recipientUsername).toBe('bob');
    expect(prepJson.preview.destinationAddress).toBe(recipientWallet.public_address);
    expect(prepJson.preview.mint).toBe(NATIVE_SOL_MINT);
    expect(prepJson.preview.totalDebitSol).toBeCloseTo(0.100005, 6);

    const { POST: buildPost } = await import('@/app/api/transactions/build/route');
    const buildRes = await buildPost(
      new Request('http://localhost/api/transactions/build', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: txId }),
      })
    );
    expect(buildRes.status).toBe(200);
    expect(storedTx.status).toBe('pending');

    const signedBase64 = await buildSignedSolTxBase64({
      signer: senderKeypair,
      to: recipientKeypair,
      lamports: BigInt(100_000_000),
    });

    const { POST: verifyPost } = await import('@/app/api/transactions/verify/route');
    const verifyRes = await verifyPost(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: txId,
          signedTransactionBase64: signedBase64,
        }),
      })
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = await verifyRes.json();
    expect(verifyJson.status).toBe('confirmed');
    expect(sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  it('2. rejects transfer to an unknown username', async () => {
    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn().mockResolvedValue({
        privyUserId: senderProfile.privy_user_id,
      }),
    }));
    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: (table: string) => ({
          select: () => ({
            eq: (_col: string, val: string) => ({
              maybeSingle: async () => ({
                data:
                  table === 'profiles' && val === senderProfile.privy_user_id
                    ? senderProfile
                    : table === 'wallets'
                    ? senderWallet
                    : null,
                error: null,
              }),
              then: (resolve: (v: unknown) => void) =>
                resolve({ data: [], error: null }),
            }),
          }),
        }),
      }),
    }));

    const { POST } = await import('@/app/api/transactions/prepare/route');
    const res = await POST(
      new Request('http://localhost/api/transactions/prepare', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'p2p_transfer',
          mintAddress: NATIVE_SOL_MINT,
          amount: 0.1,
          recipientUsername: 'nonexistent_user',
        }),
      })
    );
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/not found/i);
  });

  it('3 & 4. rejects USDC and any other SPL token on P2P transfer API', async () => {
    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn().mockResolvedValue({
        privyUserId: senderProfile.privy_user_id,
      }),
    }));
    vi.doMock('@/lib/database/supabase', () => ({
      isMissingColumnError: vi.fn(() => false),
      summarizeDbError: vi.fn(() => null),
      getSupabaseAdmin: () => ({
        from: (table: string) => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: table === 'profiles' ? senderProfile : senderWallet,
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    const { POST } = await import('@/app/api/transactions/prepare/route');

    const usdcRes = await POST(
      new Request('http://localhost/api/transactions/prepare', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'p2p_transfer',
          mintAddress: USDC_MINT,
          amount: 5,
          recipientUsername: 'bob',
        }),
      })
    );
    expect(usdcRes.status).toBe(400);
    expect((await usdcRes.json()).error).toMatch(/native SOL/i);

    const bonkRes = await POST(
      new Request('http://localhost/api/transactions/prepare', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'p2p_transfer',
          mintAddress: BONK_MINT,
          amount: 1000,
          recipientUsername: 'bob',
        }),
      })
    );
    expect(bonkRes.status).toBe(400);
    expect((await bonkRes.json()).error).toMatch(/native SOL/i);
  });

  it('5. frontend profile page and QuickSendModal do not allow username edits or USDC P2P sends', () => {
    const profilePage = fs.readFileSync(
      path.join(process.cwd(), 'app/(main)/profile/page.tsx'),
      'utf8'
    );
    expect(profilePage).not.toMatch(/setUsernameDraft/);
    expect(profilePage).toMatch(/Permanent/);

    const chatModals = fs.readFileSync(
      path.join(process.cwd(), 'components/messaging/ChatModals.tsx'),
      'utf8'
    );
    expect(chatModals).not.toMatch(/USDC_MINT/);
    expect(chatModals).toMatch(/SOL \(Native Solana\)/);
  });

  it('6. rejects username updates via direct API requests (PATCH and POST /api/auth/sync)', async () => {
    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn().mockResolvedValue({
        privyUserId: senderProfile.privy_user_id,
      }),
    }));
    vi.doMock('@/lib/database/supabase', () => ({
      isMissingColumnError: vi.fn(() => false),
      summarizeDbError: vi.fn(() => null),
      getSupabaseAdmin: () => ({
        from: (table: string) => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: table === 'profiles' ? senderProfile : senderWallet,
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    const { PATCH, POST } = await import('@/app/api/auth/sync/route');

    const patchRes = await PATCH(
      new Request('http://localhost/api/auth/sync', {
        method: 'PATCH',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'attacker', displayName: 'Alice' }),
      })
    );
    expect(patchRes.status).toBe(403);
    expect((await patchRes.json()).error).toMatch(/permanent|cannot be changed/i);

    const postRes = await POST(
      new Request('http://localhost/api/auth/sync', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'attacker' }),
      })
    );
    expect(postRes.status).toBe(409);
    expect((await postRes.json()).error).toMatch(/permanent|cannot be changed/i);
  });

  it('7. enforces username immutability and blocks direct Supabase client updates at DB migration level', () => {
    const mig001 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/001_initial_schema.sql'),
      'utf8'
    );
    const mig002 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/002_security_hardening.sql'),
      'utf8'
    );
    const mig006 = fs.readFileSync(
      path.join(
        process.cwd(),
        'supabase/migrations/006_p2p_sol_and_username_immutability.sql'
      ),
      'utf8'
    );

    expect(mig001).toMatch(/username TEXT UNIQUE NOT NULL CHECK/);
    expect(mig001).toMatch(/idx_profiles_lower_username/);
    expect(mig002).toMatch(/REVOKE ALL ON TABLE public\.profiles FROM PUBLIC, anon, authenticated/i);
    expect(mig006).toMatch(/prevent_profile_username_update/);
    expect(mig006).toMatch(/trg_profiles_immutable_username/);
    expect(mig006).toMatch(/BEFORE UPDATE ON public\.profiles/);
    expect(mig006).not.toMatch(/idx_profiles_unique_lower_username/);
  });

  it('8. rejects recipient impersonation / extra destinationAddress or recipientUserId parameters', async () => {
    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn().mockResolvedValue({
        privyUserId: senderProfile.privy_user_id,
      }),
    }));
    vi.doMock('@/lib/database/supabase', () => ({
      isMissingColumnError: vi.fn(() => false),
      summarizeDbError: vi.fn(() => null),
      getSupabaseAdmin: () => ({
        from: (table: string) => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: table === 'profiles' ? senderProfile : senderWallet,
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    const { POST } = await import('@/app/api/transactions/prepare/route');

    const res1 = await POST(
      new Request('http://localhost/api/transactions/prepare', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'p2p_transfer',
          mintAddress: NATIVE_SOL_MINT,
          amount: 0.1,
          recipientUsername: 'bob',
          destinationAddress: attackerKeypair.publicKey.toBase58(),
        }),
      })
    );
    expect(res1.status).toBe(400);

    const res2 = await POST(
      new Request('http://localhost/api/transactions/prepare', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'p2p_transfer',
          mintAddress: NATIVE_SOL_MINT,
          amount: 0.1,
          recipientUsername: 'bob',
          recipientUserId: recipientProfile.id,
        }),
      })
    );
    expect(res2.status).toBe(400);
  });

  it('9. rejects substituted recipient wallet address in signed transaction before broadcast', async () => {
    const txId = '66666666-6666-4666-8666-666666666666';
    const sendRawTransaction = vi.fn();

    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn().mockResolvedValue({
        privyUserId: senderProfile.privy_user_id,
      }),
    }));
    vi.doMock('@/services/solana', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/services/solana')>();
      return {
        ...actual,
        getSolanaConnection: () => ({ sendRawTransaction }),
      };
    });
    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: senderProfile, error: null }),
                }),
              }),
            };
          }
          if (table === 'wallets') {
            return {
              select: () => ({
                eq: (_c: string, val: string) => ({
                  maybeSingle: async () => ({
                    data: val === senderProfile.id ? senderWallet : null,
                    error: null,
                  }),
                  then: (resolve: (v: unknown) => void) =>
                    resolve({
                      data: val === recipientProfile.id ? [recipientWallet] : [],
                      error: null,
                    }),
                }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: txId,
                    user_id: senderProfile.id,
                    transaction_type: 'p2p_transfer',
                    input_mint: NATIVE_SOL_MINT,
                    output_mint: NATIVE_SOL_MINT,
                    amount_in: 0.1,
                    amount_out: 0.1,
                    recipient_user_id: recipientProfile.id,
                    destination_address: recipientWallet.public_address,
                    transaction_signature: null,
                    status: 'pending',
                    metadata: {
                      amountRaw: '100000000',
                      expiresAt: new Date(Date.now() + 60_000).toISOString(),
                    },
                  },
                  error: null,
                }),
              }),
            }),
            update: () => ({
              eq: () => Promise.resolve({ error: null }),
            }),
          };
        },
      }),
    }));

    const evilSignedTx = await buildSignedSolTxBase64({
      signer: senderKeypair,
      to: attackerKeypair,
      lamports: BigInt(100_000_000),
    });

    const { POST } = await import('@/app/api/transactions/verify/route');
    const res = await POST(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: txId,
          signedTransactionBase64: evilSignedTx,
        }),
      })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/does not match/i);
    expect(sendRawTransaction).not.toHaveBeenCalled();
  });

  it('10. rejects self-transfers', async () => {
    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn().mockResolvedValue({
        privyUserId: senderProfile.privy_user_id,
      }),
    }));
    vi.doMock('@/lib/database/supabase', () => ({
      isMissingColumnError: vi.fn(() => false),
      summarizeDbError: vi.fn(() => null),
      getSupabaseAdmin: () => ({
        from: (table: string) => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: table === 'profiles' ? senderProfile : senderWallet,
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    const { POST } = await import('@/app/api/transactions/prepare/route');
    const res = await POST(
      new Request('http://localhost/api/transactions/prepare', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'p2p_transfer',
          mintAddress: NATIVE_SOL_MINT,
          amount: 0.1,
          recipientUsername: '@Alice',
        }),
      })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/yourself/i);
  });

  it('11. rejects duplicate transaction execution', async () => {
    const txId = '77777777-7777-4777-8777-777777777777';
    const sendRawTransaction = vi.fn().mockResolvedValue('sig-1');
    const storedTx: Record<string, unknown> = {
      id: txId,
      user_id: senderProfile.id,
      transaction_type: 'p2p_transfer',
      input_mint: NATIVE_SOL_MINT,
      output_mint: NATIVE_SOL_MINT,
      amount_in: 0.1,
      amount_out: 0.1,
      recipient_user_id: recipientProfile.id,
      destination_address: recipientWallet.public_address,
      transaction_signature: null,
      status: 'pending',
      metadata: {
        symbol: 'SOL',
        amountRaw: '100000000',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };

    vi.doMock('@/services/privy/server', () => ({
      verifyPrivyAccessToken: vi.fn().mockResolvedValue({
        privyUserId: senderProfile.privy_user_id,
      }),
    }));
    vi.doMock('@/services/solana', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/services/solana')>();
      return {
        ...actual,
        getSolanaConnection: () => ({ sendRawTransaction }),
        verifySolanaTransactionOnChain: vi.fn().mockResolvedValue({
          status: 'pending',
          errorMessage: null,
        }),
      };
    });
    vi.doMock('@/lib/database/supabase', () => ({
      getSupabaseAdmin: () => ({
        from: (table: string) => {
          if (table === 'profiles') {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: senderProfile, error: null }),
                }),
              }),
            };
          }
          if (table === 'wallets') {
            return {
              select: () => ({
                eq: (_c: string, val: string) => ({
                  maybeSingle: async () => ({
                    data: val === senderProfile.id ? senderWallet : null,
                    error: null,
                  }),
                  then: (resolve: (v: unknown) => void) =>
                    resolve({
                      data: val === recipientProfile.id ? [recipientWallet] : [],
                      error: null,
                    }),
                }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { ...storedTx }, error: null }),
              }),
            }),
            update: (patch: Record<string, unknown>) => ({
              eq: () => ({
                in: () => ({
                  is: () => ({
                    select: () => ({
                      maybeSingle: async () => {
                        if (storedTx.transaction_signature !== null) {
                          return { data: null, error: null };
                        }
                        Object.assign(storedTx, patch);
                        return { data: { id: txId }, error: null };
                      },
                    }),
                  }),
                }),
                select: () => ({
                  single: async () => {
                    Object.assign(storedTx, patch);
                    return { data: { ...storedTx }, error: null };
                  },
                }),
              }),
            }),
          };
        },
      }),
    }));

    const signedBase64 = await buildSignedSolTxBase64({
      signer: senderKeypair,
      to: recipientKeypair,
      lamports: BigInt(100_000_000),
    });

    const { POST } = await import('@/app/api/transactions/verify/route');

    const first = await POST(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: txId,
          signedTransactionBase64: signedBase64,
        }),
      })
    );
    expect(first.status).toBe(200);
    expect(sendRawTransaction).toHaveBeenCalledTimes(1);

    const second = await POST(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: txId,
          signedTransactionBase64: signedBase64,
        }),
      })
    );
    expect(second.status).toBe(409);
    expect((await second.json()).error).toMatch(/Duplicate/i);
    expect(sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  it('12. verifies signed & on-chain destination and amount match the preview', async () => {
    const validSigned = await buildSignedSolTxBase64({
      signer: senderKeypair,
      to: recipientKeypair,
      lamports: BigInt(50_000_000),
    });

    const ok = decodeAndVerifySignedSolTransfer(validSigned, {
      kind: 'native_sol',
      senderAddress: senderKeypair.publicKey.toBase58(),
      recipientAddress: recipientKeypair.publicKey.toBase58(),
      lamports: BigInt(50_000_000),
    });
    expect(ok.signature).toBeTruthy();

    expect(() =>
      decodeAndVerifySignedSolTransfer(validSigned, {
        kind: 'native_sol',
        senderAddress: senderKeypair.publicKey.toBase58(),
        recipientAddress: recipientKeypair.publicKey.toBase58(),
        lamports: BigInt(99_000_000),
      })
    ).toThrow(/does not match/i);

    expect(() =>
      decodeAndVerifySignedSolTransfer(validSigned, {
        kind: 'native_sol',
        senderAddress: senderKeypair.publicKey.toBase58(),
        recipientAddress: attackerKeypair.publicKey.toBase58(),
        lamports: BigInt(50_000_000),
      })
    ).toThrow(/does not match/i);
  });
});
