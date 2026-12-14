import {
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NATIVE_SOL_MINT } from '@/lib/constants/tokens';
import {
  COMPUTE_BUDGET_PROGRAM_ID,
  decodeAndVerifySignedSolTransfer,
} from '@/services/solana';

let senderKeypair: Keypair;
let recipientKeypair: Keypair;
let attackerKeypair: Keypair;

const senderProfile = {
  id: '11111111-1111-4111-8111-111111111111',
  privy_user_id: 'did:privy:hardening_sender',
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

function makeCuLimitIx(units = 200_000): TransactionInstruction {
  const data = Buffer.alloc(5);
  data.writeUInt8(2, 0);
  data.writeUInt32LE(units, 1);
  return new TransactionInstruction({
    programId: COMPUTE_BUDGET_PROGRAM_ID,
    keys: [],
    data,
  });
}

function makeCuPriceIx(microLamports = BigInt(1000)): TransactionInstruction {
  const data = Buffer.alloc(9);
  data.writeUInt8(3, 0);
  data.writeBigUInt64LE(microLamports, 1);
  return new TransactionInstruction({
    programId: COMPUTE_BUDGET_PROGRAM_ID,
    keys: [],
    data,
  });
}

async function buildSignedTx(params: {
  signer: Keypair;
  instructions: TransactionInstruction[];
}): Promise<{ base64: string; message: VersionedTransaction['message'] }> {
  const msg = new TransactionMessage({
    payerKey: params.signer.publicKey,
    recentBlockhash: '11111111111111111111111111111111' as never,
    instructions: params.instructions,
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  await tx.sign([params.signer]);
  return {
    base64: Buffer.from(tx.serialize()).toString('base64'),
    message: tx.message,
  };
}

function createAuthMock() {
  vi.doMock('@/services/privy/server', () => ({
    verifyPrivyAccessToken: vi.fn().mockResolvedValue({
      privyUserId: senderProfile.privy_user_id,
    }),
  }));
}

describe('P2P payment final hardening edge cases', () => {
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
    vi.doUnmock('@/services/solana');
    vi.doUnmock('@/lib/database/supabase');
    vi.doUnmock('@/services/privy/server');
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('1 & 2. keeps uncertain RPC timeout pending with signature preserved, then reconciles to confirmed', async () => {
    const txId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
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
      status: 'pending',
      metadata: {
        symbol: 'SOL',
        amountRaw: '100000000',
        lastValidBlockHeight: 500,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };

    const signed = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    });

    let rpcConfirmed = false;
    const sendRawTransaction = vi
      .fn()
      .mockRejectedValue(new Error('ETIMEDOUT: Solana RPC request timed out'));
    const getSignatureStatuses = vi.fn().mockImplementation(async () => ({
      value: [
        rpcConfirmed ? { err: null, confirmationStatus: 'confirmed' } : null,
      ],
    }));
    const getTransaction = vi.fn().mockImplementation(async () =>
      rpcConfirmed
        ? {
            meta: { err: null },
            transaction: { message: signed.message },
          }
        : null
    );
    const getBlockHeight = vi.fn().mockResolvedValue(450);

    createAuthMock();
    vi.doMock('@/services/solana', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/services/solana')>();
      return {
        ...actual,
        getSolanaConnection: () => ({
          sendRawTransaction,
          getSignatureStatuses,
          getTransaction,
          getBlockHeight,
        }),
        verifySolanaTransactionOnChain: async (
          sig: string,
          expectedSigner?: string,
          opts?: { maxAttempts?: number; pollIntervalMs?: number; expectedTransfer?: unknown }
        ) => {
          // Use real verification logic against our mocked connection
          const statusRes = await getSignatureStatuses([sig]);
          const info = statusRes.value[0];
          if (!info) return { status: 'pending' as const, errorMessage: null };
          const parsedTx = await getTransaction(sig);
          if (!parsedTx && opts?.expectedTransfer) {
            return { status: 'pending' as const, errorMessage: null };
          }
          return {
            status: 'confirmed' as const,
            confirmationStatus: 'confirmed' as const,
            errorMessage: null,
          };
        },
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

    const { POST } = await import('@/app/api/transactions/verify/route');

    // Step 1: Uncertain timeout during sendRawTransaction
    const res1 = await POST(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: txId,
          signedTransactionBase64: signed.base64,
        }),
      })
    );
    expect(res1.status).toBe(200);
    const json1 = await res1.json();
    expect(json1.status).toBe('pending');
    expect(json1.timedOut).toBe(true);
    expect(json1.signature).toBeTruthy();
    expect(storedTx.status).toBe('pending');
    expect(storedTx.transaction_signature).toBe(json1.signature);

    // Step 2: Reconcile by signature once RPC confirms
    rpcConfirmed = true;
    const res2 = await POST(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: txId,
          signature: json1.signature,
        }),
      })
    );
    expect(res2.status).toBe(200);
    const json2 = await res2.json();
    expect(json2.status).toBe('confirmed');
    expect(sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  it('3, 4 & 5. verifySolanaTransactionOnChain returns pending when getTransaction is null and failed on wrong destination/amount', async () => {
    const validSigned = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    });
    const wrongDestSigned = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: attackerKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    });
    const wrongAmountSigned = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(250_000_000),
        }),
      ],
    });

    process.env.SOLANA_RPC_URL = 'https://rpc.example.com';
    const { verifySolanaTransactionOnChain } = await import('@/services/solana');
    const { Connection } = await import('@solana/web3.js');

    const statusSpy = vi
      .spyOn(Connection.prototype, 'getSignatureStatuses')
      .mockResolvedValue({
        context: { slot: 1 },
        value: [{ slot: 1, confirmations: 1, err: null, confirmationStatus: 'confirmed' }],
      } as never);

    const expected = {
      kind: 'native_sol' as const,
      senderAddress: senderKeypair.publicKey.toBase58(),
      recipientAddress: recipientKeypair.publicKey.toBase58(),
      lamports: BigInt(100_000_000),
    };

    // 3. Missing getTransaction -> must stay pending, NOT confirmed
    const txSpy = vi
      .spyOn(Connection.prototype, 'getTransaction')
      .mockResolvedValue(null as never);
    const missingRes = await verifySolanaTransactionOnChain(
      '5'.repeat(88),
      senderKeypair.publicKey.toBase58(),
      { maxAttempts: 1, expectedTransfer: expected }
    );
    expect(missingRes.status).toBe('pending');

    // 4. Wrong on-chain destination -> failed
    txSpy.mockResolvedValue({
      meta: { err: null },
      transaction: { message: wrongDestSigned.message },
    } as never);
    const wrongDestRes = await verifySolanaTransactionOnChain(
      '5'.repeat(88),
      senderKeypair.publicKey.toBase58(),
      { maxAttempts: 1, expectedTransfer: expected }
    );
    expect(wrongDestRes.status).toBe('failed');
    expect(wrongDestRes.errorMessage).toMatch(/destination or amount/i);

    // 5. Wrong on-chain amount -> failed
    txSpy.mockResolvedValue({
      meta: { err: null },
      transaction: { message: wrongAmountSigned.message },
    } as never);
    const wrongAmtRes = await verifySolanaTransactionOnChain(
      '5'.repeat(88),
      senderKeypair.publicKey.toBase58(),
      { maxAttempts: 1, expectedTransfer: expected }
    );
    expect(wrongAmtRes.status).toBe('failed');

    // Valid on-chain match -> confirmed
    txSpy.mockResolvedValue({
      meta: { err: null },
      transaction: { message: validSigned.message },
    } as never);
    const validRes = await verifySolanaTransactionOnChain(
      '5'.repeat(88),
      senderKeypair.publicKey.toBase58(),
      { maxAttempts: 1, expectedTransfer: expected }
    );
    expect(validRes.status).toBe('confirmed');

    statusSpy.mockRestore();
    txSpy.mockRestore();
  });

  it('6. rejects expired p2p_transfer on /api/transactions/build even with refresh: true', async () => {
    const txId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    createAuthMock();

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
                eq: () => ({
                  maybeSingle: async () => ({ data: senderWallet, error: null }),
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
                    recipient_user_id: recipientProfile.id,
                    destination_address: recipientWallet.public_address,
                    status: 'quoted',
                    metadata: {
                      amountRaw: '100000000',
                      expiresAt: new Date(Date.now() - 10_000).toISOString(),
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

    const { POST } = await import('@/app/api/transactions/build/route');
    const res = await POST(
      new Request('http://localhost/api/transactions/build', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: txId, refresh: true }),
      })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/expired/i);
  });

  it('7. transitions pending transaction to expired after blockhash expiry while preserving signature', async () => {
    const txId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const existingSig = '4'.repeat(88);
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
      transaction_signature: existingSig,
      status: 'pending',
      metadata: {
        symbol: 'SOL',
        amountRaw: '100000000',
        lastValidBlockHeight: 500,
      },
    };

    createAuthMock();
    vi.doMock('@/services/solana', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/services/solana')>();
      return {
        ...actual,
        getSolanaConnection: () => ({
          getBlockHeight: vi.fn().mockResolvedValue(505),
        }),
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
                eq: () => ({
                  maybeSingle: async () => ({ data: senderWallet, error: null }),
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

    const { POST } = await import('@/app/api/transactions/verify/route');
    const res = await POST(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: txId, signature: existingSig }),
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('expired');
    expect(json.expired).toBe(true);
    expect(storedTx.transaction_signature).toBe(existingSig);
  });

  it('8. rejects late rejection after signature submission with 409', async () => {
    const txId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    createAuthMock();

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
                eq: () => ({
                  maybeSingle: async () => ({ data: senderWallet, error: null }),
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
                    status: 'pending',
                    transaction_signature: '5'.repeat(88),
                    metadata: { symbol: 'SOL' },
                  },
                  error: null,
                }),
              }),
            }),
          };
        },
      }),
    }));

    const { POST } = await import('@/app/api/transactions/verify/route');
    const res = await POST(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId: txId, rejected: true }),
      })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already been submitted/i);
  });

  it('9. ensures concurrent execution requests only broadcast once', async () => {
    const txId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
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
      status: 'pending',
      metadata: {
        symbol: 'SOL',
        amountRaw: '100000000',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };

    const signed = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    });

    const sendRawTransaction = vi.fn().mockResolvedValue('sig-ok');
    createAuthMock();
    vi.doMock('@/services/solana', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/services/solana')>();
      return {
        ...actual,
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

    const { POST } = await import('@/app/api/transactions/verify/route');
    const [r1, r2] = await Promise.all([
      POST(
        new Request('http://localhost/api/transactions/verify', {
          method: 'POST',
          headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transactionId: txId,
            signedTransactionBase64: signed.base64,
          }),
        })
      ),
      POST(
        new Request('http://localhost/api/transactions/verify', {
          method: 'POST',
          headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transactionId: txId,
            signedTransactionBase64: signed.base64,
          }),
        })
      ),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect(sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  it('10. handles PostgreSQL 23505 duplicate signature across different transaction IDs', async () => {
    const txId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    const signed = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    });

    const sendRawTransaction = vi.fn();
    createAuthMock();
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
                    recipient_user_id: recipientProfile.id,
                    destination_address: recipientWallet.public_address,
                    transaction_signature: null,
                    status: 'pending',
                    metadata: {
                      symbol: 'SOL',
                      amountRaw: '100000000',
                      expiresAt: new Date(Date.now() + 60_000).toISOString(),
                    },
                  },
                  error: null,
                }),
              }),
            }),
            update: () => ({
              eq: () => ({
                in: () => ({
                  is: () => ({
                    select: () => ({
                      maybeSingle: async () => ({
                        data: null,
                        error: { code: '23505', message: 'duplicate key value' },
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        },
      }),
    }));

    const { POST } = await import('@/app/api/transactions/verify/route');
    const res = await POST(
      new Request('http://localhost/api/transactions/verify', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: txId,
          signedTransactionBase64: signed.base64,
        }),
      })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Duplicate transaction signature/i);
    expect(sendRawTransaction).not.toHaveBeenCalled();
  });

  it('11 & 12. allows valid Compute Budget instructions and rejects unexpected instructions & lookup tables', async () => {
    const expected = {
      kind: 'native_sol' as const,
      senderAddress: senderKeypair.publicKey.toBase58(),
      recipientAddress: recipientKeypair.publicKey.toBase58(),
      lamports: BigInt(100_000_000),
    };

    // 11. Valid SetComputeUnitLimit + SetComputeUnitPrice + SystemProgram.transfer
    const withComputeBudget = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        makeCuLimitIx(200_000),
        makeCuPriceIx(BigInt(5000)),
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    });
    expect(decodeAndVerifySignedSolTransfer(withComputeBudget.base64, expected).signature).toBeTruthy();

    // 12a. Reject unsupported Compute Budget opcode (e.g., RequestHeapFrame opcode 1)
    const badCuData = Buffer.alloc(5);
    badCuData.writeUInt8(1, 0);
    badCuData.writeUInt32LE(32768, 1);
    const withBadCu = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        new TransactionInstruction({
          programId: COMPUTE_BUDGET_PROGRAM_ID,
          keys: [],
          data: badCuData,
        }),
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    });
    expect(() =>
      decodeAndVerifySignedSolTransfer(withBadCu.base64, expected)
    ).toThrow(/does not match/i);

    // 12b. Reject extra transfer instruction
    const withExtraTransfer = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: attackerKeypair.publicKey,
          lamports: BigInt(1000),
        }),
      ],
    });
    expect(() =>
      decodeAndVerifySignedSolTransfer(withExtraTransfer.base64, expected)
    ).toThrow(/does not match/i);

    // 12c. Reject unknown program (e.g., Memo program)
    const withMemo = await buildSignedTx({
      signer: senderKeypair,
      instructions: [
        new TransactionInstruction({
          programId: new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'),
          keys: [],
          data: Buffer.from('hi'),
        }),
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    });
    expect(() =>
      decodeAndVerifySignedSolTransfer(withMemo.base64, expected)
    ).toThrow(/does not match/i);

    // 12d. Reject v0 Address Lookup Tables
    const msgWithAlt = new TransactionMessage({
      payerKey: senderKeypair.publicKey,
      recentBlockhash: '11111111111111111111111111111111' as never,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: senderKeypair.publicKey,
          toPubkey: recipientKeypair.publicKey,
          lamports: BigInt(100_000_000),
        }),
      ],
    }).compileToV0Message([
      {
        key: attackerKeypair.publicKey,
        state: {
          deactivationSlot: BigInt('18446744073709551615'),
          lastExtendedSlot: 1,
          lastExtendedSlotStartIndex: 0,
          authority: attackerKeypair.publicKey,
          addresses: [recipientKeypair.publicKey],
        },
        isActive: () => true,
      } as never,
    ]);
    const txWithAlt = new VersionedTransaction(msgWithAlt);
    await txWithAlt.sign([senderKeypair]);
    const altBase64 = Buffer.from(txWithAlt.serialize()).toString('base64');
    expect(() =>
      decodeAndVerifySignedSolTransfer(altBase64, expected)
    ).toThrow(/does not match/i);
  });
});
