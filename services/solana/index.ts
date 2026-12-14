import bs58 from 'bs58';
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  getMint,
} from '@solana/spl-token';
import {
  CANONICAL_SOLANA_TOKENS,
  NATIVE_SOL_MINT,
} from '@/lib/constants/tokens';
import { sanitizeImageUrl, sanitizeTokenLabel } from '@/lib/security/sanitize';
import { getSolanaTokenByMint, getUsdPricesByMints } from '@/services/coingecko';
import type { WalletHolding, WalletPortfolio } from '@/types';

const ATA_RENT_LAMPORTS = 2_039_280; // ~0.00203928 SOL standard SPL token account rent
const BASE_TX_FEE_SOL = 0.000005;
export const COMPUTE_BUDGET_PROGRAM_ID = new PublicKey(
  'ComputeBudget111111111111111111111111111111'
);

export function getSolanaConnection(): Connection {
  const rpcUrl = process.env.SOLANA_RPC_URL?.trim();
  if (!rpcUrl) {
    throw new Error(
      'Missing SOLANA_RPC_URL. Configure a Helius or QuickNode Solana Mainnet RPC URL.'
    );
  }
  return new Connection(rpcUrl, 'confirmed');
}

export function getExplorerUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}`;
}

/**
 * Verifies on-chain that a Base58 address is a real SPL or Token-2022 mint
 * account (not a user wallet / SystemProgram account).
 */
export async function isVerifiedSplMint(address: string): Promise<{
  isMint: boolean;
  decimals: number | null;
}> {
  try {
    if (address === NATIVE_SOL_MINT) {
      return { isMint: true, decimals: 9 };
    }
    const connection = getSolanaConnection();
    const pubkey = new PublicKey(address);
    const info = await connection.getAccountInfo(pubkey, 'confirmed');
    if (!info) return { isMint: false, decimals: null };

    const isTokenProgram =
      info.owner.equals(TOKEN_PROGRAM_ID) ||
      info.owner.equals(TOKEN_2022_PROGRAM_ID);
    if (!isTokenProgram) return { isMint: false, decimals: null };

    const programId = info.owner.equals(TOKEN_2022_PROGRAM_ID)
      ? TOKEN_2022_PROGRAM_ID
      : TOKEN_PROGRAM_ID;
    const mintInfo = await getMint(connection, pubkey, 'confirmed', programId);
    return { isMint: true, decimals: mintInfo.decimals };
  } catch {
    return { isMint: false, decimals: null };
  }
}

export async function getMintSecurityAuthorities(address: string): Promise<{
  isMint: boolean;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: string | null;
  decimals: number | null;
}> {
  try {
    if (address === NATIVE_SOL_MINT) {
      return {
        isMint: true,
        mintAuthority: null,
        freezeAuthority: null,
        supply: null,
        decimals: 9,
      };
    }
    const connection = getSolanaConnection();
    const pubkey = new PublicKey(address);
    const info = await connection.getAccountInfo(pubkey, 'confirmed');
    if (!info) {
      return {
        isMint: false,
        mintAuthority: null,
        freezeAuthority: null,
        supply: null,
        decimals: null,
      };
    }

    const isTokenProgram =
      info.owner.equals(TOKEN_PROGRAM_ID) ||
      info.owner.equals(TOKEN_2022_PROGRAM_ID);
    if (!isTokenProgram) {
      return {
        isMint: false,
        mintAuthority: null,
        freezeAuthority: null,
        supply: null,
        decimals: null,
      };
    }

    const programId = info.owner.equals(TOKEN_2022_PROGRAM_ID)
      ? TOKEN_2022_PROGRAM_ID
      : TOKEN_PROGRAM_ID;
    const mintInfo = await getMint(connection, pubkey, 'confirmed', programId);
    return {
      isMint: true,
      mintAuthority: mintInfo.mintAuthority ? mintInfo.mintAuthority.toBase58() : null,
      freezeAuthority: mintInfo.freezeAuthority ? mintInfo.freezeAuthority.toBase58() : null,
      supply: mintInfo.supply.toString(),
      decimals: mintInfo.decimals,
    };
  } catch {
    return {
      isMint: false,
      mintAuthority: null,
      freezeAuthority: null,
      supply: null,
      decimals: null,
    };
  }
}

async function fetchHeliusFungibleMetadata(
  ownerAddress: string
): Promise<Map<string, { symbol: string; name: string; logoUrl: string | null }>> {
  const map = new Map<
    string,
    { symbol: string; name: string; logoUrl: string | null }
  >();
  const rpcUrl = process.env.SOLANA_RPC_URL?.trim();
  if (!rpcUrl || !/helius/i.test(rpcUrl)) return map;

  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'rita-das',
        method: 'getAssetsByOwner',
        params: {
          ownerAddress,
          page: 1,
          limit: 100,
          displayOptions: { showFungible: true },
        },
      }),
    });
    if (!res.ok) return map;
    const json = (await res.json()) as {
      result?: {
        items?: Array<{
          id?: string;
          interface?: string;
          content?: {
            metadata?: { name?: string; symbol?: string };
            links?: { image?: string };
          };
          token_info?: { symbol?: string };
        }>;
      };
    };

    for (const item of json.result?.items || []) {
      if (!item.id) continue;
      if (
        item.interface &&
        item.interface !== 'FungibleToken' &&
        item.interface !== 'FungibleAsset'
      ) {
        continue;
      }
      const sym = sanitizeTokenLabel(
        item.token_info?.symbol || item.content?.metadata?.symbol,
        16
      );
      const name = sanitizeTokenLabel(item.content?.metadata?.name, 48);
      const logoUrl = sanitizeImageUrl(item.content?.links?.image);
      if (sym || name) {
        map.set(item.id, {
          symbol: (sym || name.slice(0, 4)).toUpperCase(),
          name: name || sym || 'Solana Token',
          logoUrl,
        });
      }
    }
  } catch {
    // Non-fatal DAS fallback
  }
  return map;
}

export async function getWalletPortfolio(
  publicAddress: string
): Promise<WalletPortfolio> {
  const connection = getSolanaConnection();
  const owner = new PublicKey(publicAddress);

  const fetchPortfolioRpc = () =>
    Promise.all([
      connection.getBalance(owner, 'confirmed'),
      connection.getParsedTokenAccountsByOwner(owner, {
        programId: TOKEN_PROGRAM_ID,
      }),
      connection
        .getParsedTokenAccountsByOwner(owner, {
          programId: TOKEN_2022_PROGRAM_ID,
        })
        .catch(() => ({ value: [] })),
    ]);

  let rpcData: Awaited<ReturnType<typeof fetchPortfolioRpc>> | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      rpcData = await fetchPortfolioRpc();
      break;
    } catch (err) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      throw new Error(
        `Solana RPC balance lookup failed: ${
          err instanceof Error ? err.message : 'network error'
        }`
      );
    }
  }

  const [lamports, splAccounts, spl2022Accounts] = rpcData!;

  const solBalance = Number(lamports) / LAMPORTS_PER_SOL;

  interface ParsedTokenEntry {
    mint: string;
    rawBalance: bigint;
    decimals: number;
    uiBalance: number;
  }

  const tokenMap = new Map<string, ParsedTokenEntry>();

  for (const acc of [...splAccounts.value, ...spl2022Accounts.value]) {
    const info = acc.account.data.parsed?.info;
    if (!info?.mint || !info?.tokenAmount) continue;
    const mint = String(info.mint);
    const raw = BigInt(info.tokenAmount.amount || '0');
    const decimals = Number(info.tokenAmount.decimals ?? 0);
    if (raw === BigInt(0)) continue;

    const existing = tokenMap.get(mint);
    if (existing) {
      existing.rawBalance += raw;
      existing.uiBalance = Number(existing.rawBalance) / Math.pow(10, decimals);
    } else {
      tokenMap.set(mint, {
        mint,
        rawBalance: raw,
        decimals,
        uiBalance: Number(raw) / Math.pow(10, decimals),
      });
    }
  }

  const allMints = [NATIVE_SOL_MINT, ...Array.from(tokenMap.keys())];
  const [prices, heliusMetaMap] = await Promise.all([
    getUsdPricesByMints(allMints),
    tokenMap.size > 0
      ? fetchHeliusFungibleMetadata(publicAddress)
      : Promise.resolve(
          new Map<
            string,
            { symbol: string; name: string; logoUrl: string | null }
          >()
        ),
  ]);

  // Resolve metadata for unknown SPL / Token-2022 tokens gracefully
  const unknownMints = Array.from(tokenMap.keys()).filter(
    (m) => !CANONICAL_SOLANA_TOKENS[m] && !heliusMetaMap.has(m)
  );
  const metadataMap = new Map(heliusMetaMap);

  if (unknownMints.length > 0) {
    const resolved = await Promise.allSettled(
      unknownMints.slice(0, 12).map((m) => getSolanaTokenByMint(m))
    );
    resolved.forEach((res, i) => {
      const m = unknownMints[i];
      if (res.status === 'fulfilled' && res.value) {
        metadataMap.set(m, {
          symbol: sanitizeTokenLabel(res.value.symbol, 16),
          name: sanitizeTokenLabel(res.value.name, 48),
          logoUrl: sanitizeImageUrl(res.value.logoUrl),
        });
      }
    });
  }

  const solPrice = prices[NATIVE_SOL_MINT]?.priceUsd ?? null;
  const solChange = prices[NATIVE_SOL_MINT]?.change24h ?? null;
  const solMeta = CANONICAL_SOLANA_TOKENS[NATIVE_SOL_MINT];

  const holdings: WalletHolding[] = [
    {
      mint: NATIVE_SOL_MINT,
      symbol: solMeta.symbol,
      name: solMeta.name,
      logoUrl: solMeta.logoUrl,
      decimals: 9,
      rawBalance: String(lamports),
      uiBalance: solBalance,
      priceUsd: solPrice,
      valueUsd: solPrice !== null ? solBalance * solPrice : null,
      change24h: solChange,
      isNativeSol: true,
    },
  ];

  let totalUsdValue = solPrice !== null ? solBalance * solPrice : 0;
  let hasUnpricedTokens = solPrice === null;

  for (const entry of tokenMap.values()) {
    const canon = CANONICAL_SOLANA_TOKENS[entry.mint];
    const resolved = metadataMap.get(entry.mint);
    const priceInfo = prices[entry.mint];
    const priceUsd = priceInfo?.priceUsd ?? null;
    const valueUsd = priceUsd !== null ? entry.uiBalance * priceUsd : null;

    if (valueUsd !== null) {
      totalUsdValue += valueUsd;
    } else {
      hasUnpricedTokens = true;
    }

    holdings.push({
      mint: entry.mint,
      symbol: canon?.symbol || resolved?.symbol || entry.mint.slice(0, 4).toUpperCase(),
      name: canon?.name || resolved?.name || 'SPL Token',
      logoUrl: canon?.logoUrl || resolved?.logoUrl || null,
      decimals: entry.decimals,
      rawBalance: entry.rawBalance.toString(),
      uiBalance: entry.uiBalance,
      priceUsd,
      valueUsd,
      change24h: priceInfo?.change24h ?? null,
      isNativeSol: false,
    });
  }

  holdings.sort((a, b) => {
    if (a.isNativeSol) return -1;
    if (b.isNativeSol) return 1;
    return (b.valueUsd ?? -1) - (a.valueUsd ?? -1);
  });

  return {
    publicAddress,
    network: 'solana-mainnet',
    totalUsdValue,
    hasUnpricedTokens,
    solBalance,
    holdings,
    lastUpdated: new Date().toISOString(),
  };
}

export async function inspectTransferRequirements(params: {
  senderAddress: string;
  recipientAddress: string;
  mint: string;
}): Promise<{
  decimals: number;
  requiresAtaCreation: boolean;
  ataRentSol: number;
  estimatedFeeSol: number;
  tokenProgramId: PublicKey;
}> {
  if (params.mint === NATIVE_SOL_MINT) {
    return {
      decimals: 9,
      requiresAtaCreation: false,
      ataRentSol: 0,
      estimatedFeeSol: BASE_TX_FEE_SOL,
      tokenProgramId: TOKEN_PROGRAM_ID,
    };
  }

  const connection = getSolanaConnection();
  const mintPubkey = new PublicKey(params.mint);
  const recipientPubkey = new PublicKey(params.recipientAddress);

  const mintAccountInfo = await connection.getAccountInfo(mintPubkey, 'confirmed');
  if (!mintAccountInfo) {
    throw new Error('Token mint not found on Solana Mainnet');
  }

  const tokenProgramId = mintAccountInfo.owner.equals(TOKEN_2022_PROGRAM_ID)
    ? TOKEN_2022_PROGRAM_ID
    : TOKEN_PROGRAM_ID;

  const mintInfo = await getMint(connection, mintPubkey, 'confirmed', tokenProgramId);
  const recipientAta = getAssociatedTokenAddressSync(
    mintPubkey,
    recipientPubkey,
    false,
    tokenProgramId
  );

  const ataAccountInfo = await connection.getAccountInfo(recipientAta, 'confirmed');
  const requiresAtaCreation = ataAccountInfo === null;

  return {
    decimals: mintInfo.decimals,
    requiresAtaCreation,
    ataRentSol: requiresAtaCreation ? ATA_RENT_LAMPORTS / LAMPORTS_PER_SOL : 0,
    estimatedFeeSol: BASE_TX_FEE_SOL,
    tokenProgramId,
  };
}

/**
 * Builds a serialized unsigned VersionedTransaction (base64) for SOL or SPL transfer.
 * For SPL tokens, always prepends createAssociatedTokenAccountIdempotentInstruction
 * with sender as payer so transfers to first-time recipients never fail.
 */
export async function buildUnsignedTransferTransaction(params: {
  senderAddress: string;
  recipientAddress: string;
  mint: string;
  amountRaw: bigint;
}): Promise<{
  serializedTransactionBase64: string;
  blockhash: string;
  lastValidBlockHeight: number;
  requiresAtaCreation: boolean;
  ataRentSol: number;
  estimatedFeeSol: number;
  decimals: number;
}> {
  const connection = getSolanaConnection();
  const senderPubkey = new PublicKey(params.senderAddress);
  const recipientPubkey = new PublicKey(params.recipientAddress);
  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash('confirmed');

  if (params.mint === NATIVE_SOL_MINT) {
    const ix = SystemProgram.transfer({
      fromPubkey: senderPubkey,
      toPubkey: recipientPubkey,
      lamports: params.amountRaw,
    });

    const msg = new TransactionMessage({
      payerKey: senderPubkey,
      recentBlockhash: blockhash,
      instructions: [ix],
    }).compileToV0Message();

    const tx = new VersionedTransaction(msg);
    return {
      serializedTransactionBase64: Buffer.from(tx.serialize()).toString('base64'),
      blockhash,
      lastValidBlockHeight: Number(lastValidBlockHeight),
      requiresAtaCreation: false,
      ataRentSol: 0,
      estimatedFeeSol: BASE_TX_FEE_SOL,
      decimals: 9,
    };
  }

  const req = await inspectTransferRequirements({
    senderAddress: params.senderAddress,
    recipientAddress: params.recipientAddress,
    mint: params.mint,
  });

  const mintPubkey = new PublicKey(params.mint);
  const senderAta = getAssociatedTokenAddressSync(
    mintPubkey,
    senderPubkey,
    false,
    req.tokenProgramId
  );
  const recipientAta = getAssociatedTokenAddressSync(
    mintPubkey,
    recipientPubkey,
    false,
    req.tokenProgramId
  );

  const instructions = [
    createAssociatedTokenAccountIdempotentInstruction(
      senderPubkey,
      recipientAta,
      recipientPubkey,
      mintPubkey,
      req.tokenProgramId
    ),
    createTransferCheckedInstruction(
      senderAta,
      mintPubkey,
      recipientAta,
      senderPubkey,
      params.amountRaw,
      req.decimals,
      [],
      req.tokenProgramId
    ),
  ];

  const msg = new TransactionMessage({
    payerKey: senderPubkey,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();

  const tx = new VersionedTransaction(msg);
  return {
    serializedTransactionBase64: Buffer.from(tx.serialize()).toString('base64'),
    blockhash,
    lastValidBlockHeight: Number(lastValidBlockHeight),
    requiresAtaCreation: req.requiresAtaCreation,
    ataRentSol: req.ataRentSol,
    estimatedFeeSol: req.estimatedFeeSol,
    decimals: req.decimals,
  };
}

function formatOnChainError(err: unknown): string {
  if (!err) return 'Unknown on-chain error';
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err, (_key, value) =>
      typeof value === 'bigint' ? value.toString() : value
    );
  } catch {
    return 'On-chain instruction error';
  }
}

export interface ExpectedNativeSolTransfer {
  kind: 'native_sol';
  senderAddress: string;
  recipientAddress: string;
  lamports: bigint;
}

function messageContainsExactSolTransfer(
  msg: VersionedTransaction['message'],
  expected: ExpectedNativeSolTransfer
): boolean {
  if (
    'addressTableLookups' in msg &&
    Array.isArray(msg.addressTableLookups) &&
    msg.addressTableLookups.length > 0
  ) {
    return false;
  }

  if (
    msg.header.numRequiredSignatures !== 1 ||
    msg.header.numReadonlySignedAccounts !== 0
  ) {
    return false;
  }

  const instructions = msg.compiledInstructions;
  if (instructions.length === 0 || instructions.length > 3) {
    return false;
  }

  const accountKeys = msg.getAccountKeys();
  const payer = accountKeys.get(0)?.toBase58();
  if (payer !== expected.senderAddress) {
    return false;
  }

  const allowedKeys = new Set<string>([
    expected.senderAddress,
    expected.recipientAddress,
    SystemProgram.programId.toBase58(),
    COMPUTE_BUDGET_PROGRAM_ID.toBase58(),
  ]);
  for (let i = 0; i < accountKeys.length; i++) {
    const key = accountKeys.get(i)?.toBase58();
    if (!key || !allowedKeys.has(key)) {
      return false;
    }
  }

  let transferCount = 0;
  let computeUnitLimitCount = 0;
  let computeUnitPriceCount = 0;

  for (const ix of instructions) {
    const programId = accountKeys.get(ix.programIdIndex);
    if (!programId) {
      return false;
    }

    if (programId.equals(SystemProgram.programId)) {
      if (ix.accountKeyIndexes.length !== 2) {
        return false;
      }
      const fromKey = accountKeys.get(ix.accountKeyIndexes[0])?.toBase58();
      const toKey = accountKeys.get(ix.accountKeyIndexes[1])?.toBase58();
      const data = Buffer.from(ix.data);
      // SystemProgram.Transfer layout: u32 LE instruction index (2) + u64 LE lamports (12 bytes total)
      if (data.length !== 12 || data.readUInt32LE(0) !== 2) {
        return false;
      }
      const lamports = data.readBigUInt64LE(4);
      if (
        fromKey !== expected.senderAddress ||
        toKey !== expected.recipientAddress ||
        lamports !== expected.lamports
      ) {
        return false;
      }
      transferCount += 1;
      if (transferCount > 1) {
        return false;
      }
      continue;
    }

    if (programId.equals(COMPUTE_BUDGET_PROGRAM_ID)) {
      if (ix.accountKeyIndexes.length !== 0) {
        return false;
      }
      const data = Buffer.from(ix.data);
      if (data.length === 5 && data[0] === 2) {
        // SetComputeUnitLimit: opcode 2 + u32 LE
        computeUnitLimitCount += 1;
        if (computeUnitLimitCount > 1) return false;
        continue;
      }
      if (data.length === 9 && data[0] === 3) {
        // SetComputeUnitPrice: opcode 3 + u64 LE
        computeUnitPriceCount += 1;
        if (computeUnitPriceCount > 1) return false;
        continue;
      }
      return false;
    }

    return false;
  }

  return transferCount === 1;
}

/**
 * Decodes a signed VersionedTransaction (base64) and verifies it contains
 * strictly the intended SystemProgram.transfer (plus optional validated
 * SetComputeUnitLimit / SetComputeUnitPrice Compute Budget instructions),
 * exactly one expected signer, and no unexpected accounts or lookup tables.
 */
export function decodeAndVerifySignedSolTransfer(
  signedTransactionBase64: string,
  expected: ExpectedNativeSolTransfer
): { signature: string; rawBytes: Buffer } {
  let rawBytes: Buffer;
  let decoded: VersionedTransaction;
  try {
    rawBytes = Buffer.from(signedTransactionBase64, 'base64');
    decoded = VersionedTransaction.deserialize(rawBytes);
  } catch {
    throw new Error('Malformed signed Solana transaction');
  }

  if (decoded.signatures.length !== 1) {
    throw new Error('Signed transaction must have exactly one signer');
  }

  const sig0 = decoded.signatures[0];
  if (!sig0 || sig0.length !== 64 || sig0.every((b) => b === 0)) {
    throw new Error('Signed transaction is missing a valid signature');
  }

  if (!messageContainsExactSolTransfer(decoded.message, expected)) {
    throw new Error(
      'Signed transaction does not match the prepared recipient or SOL amount'
    );
  }

  return { signature: bs58.encode(sig0), rawBytes };
}

export async function verifySolanaTransactionOnChain(
  signature: string,
  expectedSigner?: string,
  options?: {
    maxAttempts?: number;
    pollIntervalMs?: number;
    expectedTransfer?: ExpectedNativeSolTransfer;
  }
): Promise<{
  status: 'confirmed' | 'pending' | 'failed';
  confirmationStatus?: 'processed' | 'confirmed' | 'finalized';
  errorMessage: string | null;
}> {
  const connection = getSolanaConnection();
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 3);
  const pollIntervalMs = Math.max(250, options?.pollIntervalMs ?? 1500);

  // Poll briefly so fast RPC confirmation settles cleanly; RPC errors return pending, never failed/expired
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let statusRes;
    try {
      statusRes = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
    } catch {
      return { status: 'pending', errorMessage: null };
    }
    const info = statusRes.value[0];
    if (info) {
      if (info.err) {
        return {
          status: 'failed',
          errorMessage: `Transaction failed on-chain: ${formatOnChainError(info.err)}`,
        };
      }
      if (
        info.confirmationStatus === 'confirmed' ||
        info.confirmationStatus === 'finalized'
      ) {
        const chainLevel = info.confirmationStatus;
        if (expectedSigner || options?.expectedTransfer) {
          const parsedTx = await connection
            .getTransaction(signature, {
              commitment: 'confirmed',
              maxSupportedTransactionVersion: 0,
            })
            .catch(() => null);

          if (!parsedTx) {
            if (options?.expectedTransfer) {
              return {
                status: 'pending',
                errorMessage: null,
              };
            }
          } else {
            if (parsedTx.meta?.err) {
              return {
                status: 'failed',
                errorMessage: `Transaction failed on-chain: ${formatOnChainError(parsedTx.meta.err)}`,
              };
            }
            const msg = parsedTx.transaction.message;
            if (expectedSigner) {
              const accountKeys = msg.getAccountKeys();
              const numSigners = msg.header.numRequiredSignatures;
              let signerMatched = false;
              for (let i = 0; i < numSigners; i++) {
                const key = accountKeys.get(i);
                if (key?.toBase58() === expectedSigner) {
                  signerMatched = true;
                  break;
                }
              }
              if (!signerMatched) {
                return {
                  status: 'failed',
                  errorMessage: 'On-chain signer does not match your wallet',
                };
              }
            }
            if (
              options?.expectedTransfer &&
              !messageContainsExactSolTransfer(
                msg as VersionedTransaction['message'],
                options.expectedTransfer
              )
            ) {
              return {
                status: 'failed',
                errorMessage:
                  'On-chain destination or amount does not match prepared transfer',
              };
            }
          }
        }
        return {
          status: 'confirmed',
          confirmationStatus: chainLevel,
          errorMessage: null,
        };
      }
      if (info.confirmationStatus === 'processed') {
        if (attempt === maxAttempts - 1) {
          return {
            status: 'pending',
            confirmationStatus: 'processed',
            errorMessage: null,
          };
        }
      }
    }
    if (attempt < maxAttempts - 1) {
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }
  }

  return { status: 'pending', errorMessage: null };
}
