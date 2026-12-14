import { PublicKey } from '@solana/web3.js';
import {
  CANONICAL_SOLANA_TOKENS,
  NATIVE_SOL_MINT,
  USDC_MINT,
} from '@/lib/constants/tokens';
import { SafeDomainError } from '@/lib/auth/session';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import { isValidSolanaAddress, normalizeUsername } from '@/lib/validation';
import { getSolanaTokenByMint, getUsdPricesByMints } from '@/services/coingecko';
import * as jupiterService from '@/services/jupiter';
import {
  getWalletPortfolio,
  inspectTransferRequirements,
} from '@/services/solana';
import type {
  Profile,
  SwapPreviewMetadata,
  TransferPreviewMetadata,
  WalletRecord,
} from '@/types';

const SOL_FEE_BUFFER = 0.01;
const SOL_TRANSFER_RENT_RESERVE = 0.001;
const QUOTE_TTL_MS = 20_000;

function toRawAmount(uiAmount: number, decimals: number): string {
  const factor = Math.pow(10, decimals);
  const scaled = Number((uiAmount * factor).toPrecision(15));
  const raw = Math.floor(scaled);
  if (!Number.isFinite(raw) || raw <= 0) {
    throw new SafeDomainError('Amount is too small for token precision');
  }
  return String(raw);
}

function fromRawAmount(rawAmount: string, decimals: number): string {
  const num = Number(rawAmount) / Math.pow(10, decimals);
  if (Number.isNaN(num)) return '0';
  return num.toFixed(Math.min(decimals, 6)).replace(/\.?0+$/, '') || '0';
}

export async function prepareBuyTokenAction(params: {
  profile: Profile;
  wallet: WalletRecord;
  conversationId: string | null;
  mintAddress: string;
  amount: number;
  amountUnit: 'usd' | 'sol' | 'usdc';
  inputMint?: string;
}): Promise<SwapPreviewMetadata> {
  if (!isValidSolanaAddress(params.mintAddress)) {
    throw new SafeDomainError('Invalid Solana token mint address');
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new SafeDomainError('Amount must be greater than zero');
  }

  const [resolvedToken, portfolio] = await Promise.all([
    getSolanaTokenByMint(params.mintAddress),
    getWalletPortfolio(params.wallet.public_address),
  ]);

  const targetToken =
    resolvedToken ||
    (CANONICAL_SOLANA_TOKENS[params.mintAddress]
      ? {
          mint: params.mintAddress,
          symbol: CANONICAL_SOLANA_TOKENS[params.mintAddress].symbol,
          name: CANONICAL_SOLANA_TOKENS[params.mintAddress].name,
          logoUrl: CANONICAL_SOLANA_TOKENS[params.mintAddress].logoUrl,
          coingeckoId: CANONICAL_SOLANA_TOKENS[params.mintAddress].coingeckoId,
          network: 'solana' as const,
          decimals: CANONICAL_SOLANA_TOKENS[params.mintAddress].decimals,
          priceUsd: null,
          change24h: null,
          marketCapUsd: null,
          volume24hUsd: null,
          liquidityUsd: null,
          lastUpdated: new Date().toISOString(),
        }
      : null);
  if (!targetToken) {
    throw new SafeDomainError('Could not resolve that Solana token on CoinGecko');
  }
  const solHolding = portfolio.holdings.find((h) => h.mint === NATIVE_SOL_MINT);
  const usdcHolding = portfolio.holdings.find((h) => h.mint === USDC_MINT);
  const solBalance = solHolding?.uiBalance ?? 0;
  const usdcBalance = usdcHolding?.uiBalance ?? 0;

  let chosenInputMint: string;
  let inputSymbol: string;
  let inputDecimals: number;
  let inputAmountUi: number;

  if (params.inputMint && isValidSolanaAddress(params.inputMint)) {
    chosenInputMint = params.inputMint;
    if (chosenInputMint === USDC_MINT) {
      inputSymbol = 'USDC';
      inputDecimals = 6;
      inputAmountUi = params.amount;
      if (params.amountUnit === 'sol') {
        const prices = await getUsdPricesByMints([NATIVE_SOL_MINT]);
        const solUsd = prices[NATIVE_SOL_MINT]?.priceUsd;
        if (!solUsd) throw new SafeDomainError('SOL price unavailable to convert amount');
        inputAmountUi = params.amount * solUsd;
      }
      if (usdcBalance < inputAmountUi) {
        throw new SafeDomainError(
          `Insufficient USDC balance. Need ${inputAmountUi.toFixed(
            2
          )} USDC, have ${usdcBalance.toFixed(2)} USDC.`
        );
      }
    } else {
      inputSymbol = 'SOL';
      inputDecimals = 9;
      if (params.amountUnit === 'sol') {
        inputAmountUi = params.amount;
      } else {
        const prices = await getUsdPricesByMints([NATIVE_SOL_MINT]);
        const solUsd = prices[NATIVE_SOL_MINT]?.priceUsd;
        if (!solUsd) throw new SafeDomainError('SOL price unavailable to convert USD amount');
        inputAmountUi = params.amount / solUsd;
      }
      if (solBalance < inputAmountUi + SOL_FEE_BUFFER) {
        throw new SafeDomainError(
          `Insufficient SOL balance (including ${SOL_FEE_BUFFER} SOL fee buffer). Need ${(
            inputAmountUi + SOL_FEE_BUFFER
          ).toFixed(4)} SOL, have ${solBalance.toFixed(4)} SOL.`
        );
      }
    }
  } else if (params.amountUnit === 'usdc') {
    chosenInputMint = USDC_MINT;
    inputSymbol = 'USDC';
    inputDecimals = 6;
    inputAmountUi = params.amount;
    if (usdcBalance < inputAmountUi) {
      throw new SafeDomainError(
        `Insufficient USDC balance. Need ${inputAmountUi.toFixed(
          2
        )} USDC, have ${usdcBalance.toFixed(2)} USDC.`
      );
    }
  } else if (params.amountUnit === 'sol') {
    chosenInputMint = NATIVE_SOL_MINT;
    inputSymbol = 'SOL';
    inputDecimals = 9;
    inputAmountUi = params.amount;
    if (solBalance < inputAmountUi + SOL_FEE_BUFFER) {
      throw new SafeDomainError(
        `Insufficient SOL balance (including ${SOL_FEE_BUFFER} SOL fee buffer). Need ${(
          inputAmountUi + SOL_FEE_BUFFER
        ).toFixed(4)} SOL, have ${solBalance.toFixed(4)} SOL.`
      );
    }
  } else {
    // Default USD spend rule: prefer USDC if sufficient, else SOL (keeping 0.01 SOL fee buffer)
    if (params.mintAddress === NATIVE_SOL_MINT) {
      if (usdcBalance < params.amount) {
        throw new SafeDomainError(
          `Insufficient USDC balance to buy $${params.amount.toFixed(
            2
          )} of SOL. You have ${usdcBalance.toFixed(
            2
          )} USDC — deposit USDC to swap into SOL.`
        );
      }
      chosenInputMint = USDC_MINT;
      inputSymbol = 'USDC';
      inputDecimals = 6;
      inputAmountUi = params.amount;
    } else if (params.mintAddress !== USDC_MINT && usdcBalance >= params.amount) {
      chosenInputMint = USDC_MINT;
      inputSymbol = 'USDC';
      inputDecimals = 6;
      inputAmountUi = params.amount;
    } else {
      const prices = await getUsdPricesByMints([NATIVE_SOL_MINT]);
      const solUsd = prices[NATIVE_SOL_MINT]?.priceUsd;
      if (!solUsd || solUsd <= 0) {
        throw new SafeDomainError('Unable to fetch live SOL/USD price for conversion');
      }
      const requiredSol = params.amount / solUsd;
      if (solBalance < requiredSol + SOL_FEE_BUFFER) {
        throw new SafeDomainError(
          `Insufficient funds for $${params.amount.toFixed(
            2
          )}. You have ${usdcBalance.toFixed(2)} USDC and ${solBalance.toFixed(
            4
          )} SOL (need ${requiredSol.toFixed(4)} SOL + ${SOL_FEE_BUFFER} SOL fee buffer).`
        );
      }
      chosenInputMint = NATIVE_SOL_MINT;
      inputSymbol = 'SOL';
      inputDecimals = 9;
      inputAmountUi = requiredSol;
    }
  }

  if (chosenInputMint === params.mintAddress) {
    throw new SafeDomainError(`Cannot swap ${inputSymbol} for itself`);
  }

  let inputAmountRaw = toRawAmount(inputAmountUi, inputDecimals);
  const [initialOrder, rawSafety] = await Promise.all([
    jupiterService.getJupiterOrder({
      inputMint: chosenInputMint,
      outputMint: params.mintAddress,
      amountRaw: inputAmountRaw,
      taker: params.wallet.public_address,
    }),
    typeof jupiterService.getJupiterTokenSafety === 'function'
      ? jupiterService.getJupiterTokenSafety(params.mintAddress).catch(() => null)
      : Promise.resolve(null),
  ]);

  let order = initialOrder;
  // If a <$10 USDC swap failed Jupiter's gasless threshold (errorCode 3) and the user
  // has enough SOL for a standard gas-paying swap, automatically fall back to SOL input.
  if (
    !order.transaction &&
    order.errorCode === 3 &&
    !params.inputMint &&
    chosenInputMint === USDC_MINT &&
    params.mintAddress !== NATIVE_SOL_MINT
  ) {
    const prices = await getUsdPricesByMints([NATIVE_SOL_MINT]).catch(() => ({}));
    const solUsd = (prices as Record<string, { priceUsd?: number }>)[NATIVE_SOL_MINT]
      ?.priceUsd;
    if (solUsd && solUsd > 0) {
      const requiredSol = params.amount / solUsd;
      if (solBalance >= requiredSol + SOL_FEE_BUFFER) {
        chosenInputMint = NATIVE_SOL_MINT;
        inputSymbol = 'SOL';
        inputDecimals = 9;
        inputAmountUi = requiredSol;
        inputAmountRaw = toRawAmount(inputAmountUi, inputDecimals);
        order = await jupiterService.getJupiterOrder({
          inputMint: chosenInputMint,
          outputMint: params.mintAddress,
          amountRaw: inputAmountRaw,
          taker: params.wallet.public_address,
        });
      }
    }
  }

  const priceImpactPct =
    typeof jupiterService.extractOrderPriceImpactPct === 'function'
      ? jupiterService.extractOrderPriceImpactPct(order)
      : order.priceImpactPct
      ? Number(order.priceImpactPct)
      : null;

  const tokenSafety =
    typeof jupiterService.evaluateTokenSafety === 'function'
      ? jupiterService.evaluateTokenSafety(
          rawSafety
            ? {
                mint: rawSafety.mint,
                isVerified: rawSafety.isVerified,
                organicScore: rawSafety.organicScore,
                audit: rawSafety.audit,
              }
            : null,
          priceImpactPct,
          params.mintAddress
        )
      : null;

  const hasTransaction = Boolean(order.transaction);
  const estimatedUsd =
    params.amountUnit === 'usd'
      ? params.amount
      : chosenInputMint === USDC_MINT
      ? inputAmountUi
      : null;
  const isGasless =
    typeof jupiterService.isGaslessSwapEligible === 'function'
      ? jupiterService.isGaslessSwapEligible({
          order,
          takerAddress: params.wallet.public_address,
          estimatedUsdValue: estimatedUsd,
        })
      : Boolean(
          hasTransaction &&
            order.signatureFeePayer &&
            order.signatureFeePayer !== params.wallet.public_address
        );
  const mappedOrderError = !hasTransaction
    ? typeof jupiterService.mapJupiterOrderErrorCode === 'function'
      ? jupiterService.mapJupiterOrderErrorCode(
          order.errorCode,
          order.errorMessage || order.error
        )
      : {
          message:
            order.errorMessage ||
            order.error ||
            'Jupiter could not construct an executable swap transaction for this wallet.',
          needsDeposit: true,
        }
    : null;

  const outputDecimals =
    targetToken.decimals ?? CANONICAL_SOLANA_TOKENS[params.mintAddress]?.decimals ?? 6;
  const expectedOutputUi = fromRawAmount(order.outAmount, outputDecimals);
  const expiresAt = new Date(Date.now() + QUOTE_TTL_MS).toISOString();
  const estimatedFeeSol =
    ((order.signatureFeeLamports || 0) + (order.prioritizationFeeLamports || 0)) /
      1_000_000_000 || 0.0005;

  const supabase = getSupabaseAdmin();
  const { data: txRow, error } = await supabase
    .from('transactions')
    .insert({
      user_id: params.profile.id,
      conversation_id: params.conversationId,
      transaction_type: 'buy',
      input_mint: chosenInputMint,
      output_mint: params.mintAddress,
      amount_in: inputAmountUi,
      amount_out: Number(expectedOutputUi),
      status: hasTransaction ? 'quoted' : 'failed',
      error_message: mappedOrderError?.message || null,
      metadata: {
        requestId: order.requestId,
        transactionBase64: order.transaction || '',
        quoteResponse: order,
        signatureFeePayer: order.signatureFeePayer || null,
        isGasless,
        hasTransaction,
        orderErrorCode: order.errorCode ?? null,
        tokenSafety,
        expiresAt,
        inputSymbol,
        outputSymbol: targetToken.symbol,
        inputDecimals,
        outputDecimals,
      },
    })
    .select('id')
    .single();

  if (error || !txRow) {
    console.error('Failed to record buy quote:', error?.code);
    throw new Error('Failed to record swap quote');
  }

  return {
    kind: 'swap_preview',
    transactionId: txRow.id,
    action: 'buy',
    inputMint: chosenInputMint,
    inputSymbol,
    inputDecimals,
    inputAmountUi: inputAmountUi.toFixed(inputDecimals === 9 ? 5 : 2).replace(/\.?0+$/, ''),
    inputAmountRaw,
    outputMint: params.mintAddress,
    outputSymbol: targetToken.symbol,
    outputDecimals,
    expectedOutputUi,
    expectedOutputRaw: order.outAmount,
    priceImpactPct,
    slippageBps: order.slippageBps,
    estimatedFeeSol,
    signatureFeePayer: order.signatureFeePayer ?? null,
    isGasless,
    hasTransaction,
    orderErrorCode: order.errorCode ?? null,
    orderErrorMessage: mappedOrderError?.message ?? null,
    needsDeposit: mappedOrderError?.needsDeposit ?? false,
    tokenSafety,
    quoteResponse: order,
    expiresAt,
    status: hasTransaction ? 'quoted' : 'failed',
  };
}

export async function prepareSellTokenAction(params: {
  profile: Profile;
  wallet: WalletRecord;
  conversationId: string | null;
  mintAddress: string;
  amount?: number;
  percentage?: number;
  outputMint?: string;
}): Promise<SwapPreviewMetadata> {
  if (!isValidSolanaAddress(params.mintAddress)) {
    throw new SafeDomainError('Invalid Solana token mint address');
  }

  const portfolio = await getWalletPortfolio(params.wallet.public_address);
  const holding = portfolio.holdings.find((h) => h.mint === params.mintAddress);
  if (!holding || holding.uiBalance <= 0) {
    throw new SafeDomainError('You do not hold a positive balance of that token');
  }

  const maxSellable = holding.isNativeSol
    ? Math.max(0, holding.uiBalance - SOL_FEE_BUFFER)
    : holding.uiBalance;

  if (maxSellable <= 0) {
    throw new SafeDomainError(
      `Insufficient SOL above the ${SOL_FEE_BUFFER} SOL network fee reserve`
    );
  }

  let sellAmountUi: number;
  if (params.percentage !== undefined) {
    if (params.percentage <= 0 || params.percentage > 100) {
      throw new SafeDomainError('Sell percentage must be between 1 and 100');
    }
    sellAmountUi = (maxSellable * params.percentage) / 100;
  } else if (params.amount !== undefined) {
    if (params.amount <= 0) {
      throw new SafeDomainError('Sell amount must be greater than zero');
    }
    if (params.amount > maxSellable) {
      throw new SafeDomainError(
        `Insufficient ${holding.symbol} balance. Available: ${maxSellable.toFixed(6)}`
      );
    }
    sellAmountUi = params.amount;
  } else {
    throw new SafeDomainError('Specify either a token amount or percentage to sell');
  }

  const chosenOutputMint =
    params.outputMint && isValidSolanaAddress(params.outputMint)
      ? params.outputMint
      : params.mintAddress === USDC_MINT
      ? NATIVE_SOL_MINT
      : USDC_MINT;

  if (chosenOutputMint === params.mintAddress) {
    throw new SafeDomainError(`Cannot sell ${holding.symbol} into itself`);
  }

  const outputCanon = CANONICAL_SOLANA_TOKENS[chosenOutputMint];
  const outputToken =
    outputCanon || (await getSolanaTokenByMint(chosenOutputMint));
  const outputSymbol = outputToken?.symbol || 'USDC';
  const outputDecimals = outputToken?.decimals ?? 6;

  const inputAmountRaw = toRawAmount(sellAmountUi, holding.decimals);
  const order = await jupiterService.getJupiterOrder({
    inputMint: params.mintAddress,
    outputMint: chosenOutputMint,
    amountRaw: inputAmountRaw,
    taker: params.wallet.public_address,
  });

  const hasTransaction = Boolean(order.transaction);
  const estimatedSellUsd =
    params.mintAddress === USDC_MINT
      ? sellAmountUi
      : holding.priceUsd
      ? sellAmountUi * holding.priceUsd
      : null;
  const isGasless =
    typeof jupiterService.isGaslessSwapEligible === 'function'
      ? jupiterService.isGaslessSwapEligible({
          order,
          takerAddress: params.wallet.public_address,
          estimatedUsdValue: estimatedSellUsd,
        })
      : Boolean(
          hasTransaction &&
            order.signatureFeePayer &&
            order.signatureFeePayer !== params.wallet.public_address
        );
  const mappedOrderError = !hasTransaction
    ? typeof jupiterService.mapJupiterOrderErrorCode === 'function'
      ? jupiterService.mapJupiterOrderErrorCode(
          order.errorCode,
          order.errorMessage || order.error
        )
      : {
          message:
            order.errorMessage ||
            order.error ||
            'Jupiter could not construct an executable swap transaction for this wallet.',
          needsDeposit: true,
        }
    : null;

  const expectedOutputUi = fromRawAmount(order.outAmount, outputDecimals);
  const expiresAt = new Date(Date.now() + QUOTE_TTL_MS).toISOString();
  const estimatedFeeSol =
    ((order.signatureFeeLamports || 0) + (order.prioritizationFeeLamports || 0)) /
      1_000_000_000 || 0.0005;

  const supabase = getSupabaseAdmin();
  const { data: txRow, error } = await supabase
    .from('transactions')
    .insert({
      user_id: params.profile.id,
      conversation_id: params.conversationId,
      transaction_type: 'sell',
      input_mint: params.mintAddress,
      output_mint: chosenOutputMint,
      amount_in: sellAmountUi,
      amount_out: Number(expectedOutputUi),
      status: hasTransaction ? 'quoted' : 'failed',
      error_message: mappedOrderError?.message || null,
      metadata: {
        requestId: order.requestId,
        transactionBase64: order.transaction || '',
        quoteResponse: order,
        signatureFeePayer: order.signatureFeePayer || null,
        isGasless,
        hasTransaction,
        orderErrorCode: order.errorCode ?? null,
        expiresAt,
        inputSymbol: holding.symbol,
        outputSymbol,
        inputDecimals: holding.decimals,
        outputDecimals,
      },
    })
    .select('id')
    .single();

  if (error || !txRow) {
    console.error('Failed to record sell quote:', error?.code);
    throw new Error('Failed to record swap quote');
  }

  return {
    kind: 'swap_preview',
    transactionId: txRow.id,
    action: 'sell',
    inputMint: params.mintAddress,
    inputSymbol: holding.symbol,
    inputDecimals: holding.decimals,
    inputAmountUi: sellAmountUi.toFixed(Math.min(holding.decimals, 6)).replace(/\.?0+$/, ''),
    inputAmountRaw,
    outputMint: chosenOutputMint,
    outputSymbol,
    outputDecimals,
    expectedOutputUi,
    expectedOutputRaw: order.outAmount,
    priceImpactPct: order.priceImpactPct ? Number(order.priceImpactPct) : null,
    slippageBps: order.slippageBps,
    estimatedFeeSol,
    signatureFeePayer: order.signatureFeePayer ?? null,
    isGasless,
    hasTransaction,
    orderErrorCode: order.errorCode ?? null,
    orderErrorMessage: mappedOrderError?.message ?? null,
    needsDeposit: mappedOrderError?.needsDeposit ?? false,
    quoteResponse: order,
    expiresAt,
    status: hasTransaction ? 'quoted' : 'failed',
  };
}

export async function prepareTransferAction(params: {
  profile: Profile;
  wallet: WalletRecord;
  conversationId: string | null;
  transferKind: 'p2p_transfer' | 'withdrawal';
  mint: string;
  amount: number;
  recipientUsername?: string;
  destinationAddress?: string;
}): Promise<TransferPreviewMetadata> {
  if (!isValidSolanaAddress(params.mint)) {
    throw new SafeDomainError('Invalid Solana token mint address');
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new SafeDomainError('Transfer amount must be greater than zero');
  }

  const supabase = getSupabaseAdmin();
  let recipientUserId: string | undefined;
  let recipientUsername: string | undefined;
  let resolvedDestination: string;

  if (params.transferKind === 'p2p_transfer') {
    if (params.mint !== NATIVE_SOL_MINT) {
      throw new SafeDomainError('P2P transfers only support native SOL', 400);
    }
    if (params.destinationAddress !== undefined) {
      throw new SafeDomainError(
        'Recipient wallet address cannot be supplied for P2P transfers',
        400
      );
    }

    const cleanUsername = normalizeUsername(params.recipientUsername || '');
    if (!cleanUsername) {
      throw new SafeDomainError('Recipient @username is required');
    }
    if (cleanUsername === params.profile.username) {
      throw new SafeDomainError('Cannot send a transfer to yourself');
    }

    const { data: recipientProfiles, error: profileErr } = await supabase
      .from('profiles')
      .select('id, username')
      .eq('username', cleanUsername);

    if (profileErr) {
      throw new SafeDomainError('Unable to resolve recipient profile', 500);
    }
    if (!recipientProfiles || recipientProfiles.length === 0) {
      throw new SafeDomainError(`User @${cleanUsername} was not found on Rita`, 404);
    }
    if (recipientProfiles.length > 1) {
      throw new SafeDomainError(
        'Ambiguous recipient profile record; transfer blocked for safety',
        409
      );
    }

    const recipientProfile = recipientProfiles[0];
    if (recipientProfile.id === params.profile.id) {
      throw new SafeDomainError('Cannot send a transfer to yourself');
    }

    const { data: recipientWallets, error: walletErr } = await supabase
      .from('wallets')
      .select('id, user_id, public_address, network')
      .eq('user_id', recipientProfile.id);

    if (walletErr) {
      throw new SafeDomainError('Unable to verify recipient wallet', 500);
    }
    if (!recipientWallets || recipientWallets.length === 0) {
      throw new SafeDomainError(
        `User @${cleanUsername} does not have an active wallet yet`
      );
    }
    if (recipientWallets.length > 1) {
      throw new SafeDomainError(
        'Ambiguous recipient wallet records; transfer blocked for safety',
        409
      );
    }

    const recipientWallet = recipientWallets[0];
    if (
      recipientWallet.user_id !== undefined &&
      recipientWallet.user_id !== recipientProfile.id
    ) {
      throw new SafeDomainError(
        'Recipient wallet ownership mismatch; transfer blocked for safety',
        409
      );
    }
    if (
      recipientWallet.network !== undefined &&
      recipientWallet.network !== 'solana-mainnet'
    ) {
      throw new SafeDomainError('Recipient wallet is not on Solana Mainnet', 400);
    }

    const addr = (recipientWallet.public_address || '').trim();
    if (!isValidSolanaAddress(addr)) {
      throw new SafeDomainError('Recipient has an invalid Solana wallet address');
    }
    try {
      new PublicKey(addr);
    } catch {
      throw new SafeDomainError('Recipient has an invalid Solana public key');
    }
    if (addr === params.wallet.public_address) {
      throw new SafeDomainError('Cannot send a transfer to yourself');
    }

    recipientUserId = recipientProfile.id;
    recipientUsername = recipientProfile.username;
    resolvedDestination = addr;
  } else {
    const dest = (params.destinationAddress || '').trim();
    if (!isValidSolanaAddress(dest)) {
      throw new SafeDomainError('Invalid destination Solana address');
    }
    try {
      new PublicKey(dest);
    } catch {
      throw new SafeDomainError('Invalid destination Solana public key');
    }
    if (dest === params.wallet.public_address) {
      throw new SafeDomainError('Destination address cannot be your own Rita wallet');
    }
    resolvedDestination = dest;
  }

  const portfolio = await getWalletPortfolio(params.wallet.public_address);
  const holding = portfolio.holdings.find((h) => h.mint === params.mint);
  if (!holding || holding.uiBalance <= 0) {
    throw new SafeDomainError('Insufficient token balance for this transfer');
  }

  const req = await inspectTransferRequirements({
    senderAddress: params.wallet.public_address,
    recipientAddress: resolvedDestination,
    mint: params.mint,
  });

  const solReserveNeeded = req.estimatedFeeSol + req.ataRentSol + SOL_TRANSFER_RENT_RESERVE;
  if (params.mint === NATIVE_SOL_MINT) {
    if (holding.uiBalance < params.amount + req.estimatedFeeSol + SOL_TRANSFER_RENT_RESERVE) {
      throw new SafeDomainError(
        `Insufficient SOL balance. Available: ${holding.uiBalance.toFixed(
          5
        )} SOL (keep at least ${SOL_TRANSFER_RENT_RESERVE} SOL + network fee reserve).`
      );
    }
  } else {
    if (holding.uiBalance < params.amount) {
      throw new SafeDomainError(
        `Insufficient ${holding.symbol} balance. Available: ${holding.uiBalance.toFixed(6)}`
      );
    }
    if (portfolio.solBalance < solReserveNeeded) {
      throw new SafeDomainError(
        `Insufficient SOL for network fees${
          req.requiresAtaCreation ? ' and recipient token account creation (~0.00204 SOL)' : ''
        }. Need at least ${solReserveNeeded.toFixed(5)} SOL, have ${portfolio.solBalance.toFixed(
          5
        )} SOL.`
      );
    }
  }

  const amountRaw = toRawAmount(params.amount, req.decimals);
  const expiresAt = new Date(Date.now() + 120_000).toISOString();

  const { data: txRow, error } = await supabase
    .from('transactions')
    .insert({
      user_id: params.profile.id,
      conversation_id: params.conversationId,
      transaction_type: params.transferKind,
      input_mint: params.mint,
      output_mint: params.mint,
      amount_in: params.amount,
      amount_out: params.amount,
      recipient_user_id: recipientUserId || null,
      destination_address: resolvedDestination,
      status: 'quoted',
      metadata: {
        symbol: holding.symbol,
        decimals: req.decimals,
        amountRaw,
        requiresAtaCreation: req.requiresAtaCreation,
        ataRentSol: req.ataRentSol,
        estimatedFeeSol: req.estimatedFeeSol,
        recipientUsername: recipientUsername || null,
        expiresAt,
      },
    })
    .select('id')
    .single();

  if (error || !txRow) {
    console.error('Failed to record transfer quote:', error?.code);
    throw new Error('Failed to prepare transfer');
  }

  const totalDebitSol =
    params.mint === NATIVE_SOL_MINT
      ? Number((params.amount + req.estimatedFeeSol).toFixed(9))
      : undefined;

  return {
    kind: 'transfer_preview',
    transactionId: txRow.id,
    transferKind: params.transferKind,
    mint: params.mint,
    symbol: holding.symbol,
    decimals: req.decimals,
    amountUi: String(params.amount),
    amountRaw,
    recipientUserId,
    recipientUsername,
    destinationAddress: resolvedDestination,
    requiresAtaCreation: req.requiresAtaCreation,
    ataRentSol: req.ataRentSol,
    estimatedFeeSol: req.estimatedFeeSol,
    totalDebitSol,
    expiresAt,
    status: 'quoted',
  };
}
