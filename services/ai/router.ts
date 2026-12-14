import { CANONICAL_BY_SYMBOL, CANONICAL_SOLANA_TOKENS } from '@/lib/constants/tokens';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import {
  extractTokenReferences,
  isRitaBalanceCommand,
} from '@/lib/tokens/mentions';
import { isValidSolanaAddress } from '@/lib/validation';
import {
  getSolanaTokenByMint,
  getTokenMarketChart,
  getUsdPricesByMints,
  searchSolanaTokens,
} from '@/services/coingecko';
import { analyzeSolanaToken } from '@/services/coingecko/analysis';
import { getWalletPortfolio } from '@/services/solana';
import {
  prepareBuyTokenAction,
  prepareSellTokenAction,
  prepareTransferAction,
} from '@/services/transactions/prepare';
import type { RitaInvocationResult } from '@/services/ai';
import type {
  DiscussedTokenItem,
  Profile,
  TokenSnapshot,
  WalletRecord,
} from '@/types';

const OFF_TOPIC_HINT =
  'I only handle Solana token & wallet commands. Try: @Rita balance, @Rita discussed, @Rita analysis $SOL, @Rita compare $SOL $BONK, @Rita buy $10 of $BONK, @Rita sell 50% of $BONK, or @Rita send 0.1 SOL to @username.';

const SUPPORTED_INTENT_REGEX =
  /\b(buy|purchase|swap|sell|send|transfer|pay|tx|transaction|status|signature|find|search|lookup|price|worth|balance|balances|wallet|portfolio|analyse|analyze|analysis|compare|discussed|check|safe|sketchy|audit|liquidity|holders|bonding|launchpad|token|ca|mint|contract|info|details)\b/i;

function stripRitaPrefix(prompt: string): string {
  return prompt.replace(/(^|\s)@rita\b[:,\s]*/gi, ' ').trim();
}

async function resolveTokenQuery(raw: string): Promise<TokenSnapshot | null> {
  const clean = raw.trim().replace(/^\$/, '');
  if (!clean) return null;

  if (isValidSolanaAddress(clean)) {
    return await getSolanaTokenByMint(clean);
  }

  const canon = CANONICAL_BY_SYMBOL[clean.toUpperCase()];
  if (canon) {
    return (await getSolanaTokenByMint(canon.mint)) || {
      mint: canon.mint,
      symbol: canon.symbol,
      name: canon.name,
      logoUrl: canon.logoUrl,
      coingeckoId: canon.coingeckoId,
      network: 'solana',
      decimals: canon.decimals,
      priceUsd: null,
      change24h: null,
      marketCapUsd: null,
      volume24hUsd: null,
      liquidityUsd: null,
      lastUpdated: new Date().toISOString(),
    };
  }

  const matches = await searchSolanaTokens(clean);
  return (
    matches.find((m) => m.symbol.toUpperCase() === clean.toUpperCase()) ||
    matches[0] ||
    null
  );
}

async function logRouterAction(params: {
  userId: string;
  conversationId: string;
  toolName: string;
  inputParameters: Record<string, unknown>;
  executionStatus: 'success' | 'error';
}) {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from('agent_actions').insert({
      user_id: params.userId,
      conversation_id: params.conversationId,
      tool_name: params.toolName,
      input_parameters: params.inputParameters,
      execution_status: params.executionStatus,
    });
  } catch {
    // Best-effort audit logging
  }
}

export async function routeRitaCommand(params: {
  prompt: string;
  conversationId: string;
  conversationType: 'private' | 'group';
  requester: Profile;
  requesterWallet: WalletRecord | null;
}): Promise<RitaInvocationResult | null> {
  const cmd = stripRitaPrefix(params.prompt);
  if (!cmd) {
    return {
      replyText: OFF_TOPIC_HINT,
      messageType: 'agent_response',
      metadata: { kind: 'agent_response', toolUsed: 'help' },
      isPrivateToRequester: params.conversationType === 'group',
      providerUsed: 'deterministic:help',
    };
  }

  // 1. BALANCE FAST PATH (0 LLM tokens, strictly ephemeral / never persisted to chat)
  if (isRitaBalanceCommand(params.prompt)) {
    if (!params.requesterWallet) {
      return {
        replyText: 'Your embedded Solana wallet is still provisioning. Please retry in a moment.',
        messageType: 'agent_response',
        metadata: { kind: 'agent_response', toolUsed: 'get_wallet_balance' },
        isPrivateToRequester: true,
        isEphemeral: true,
        providerUsed: 'deterministic:balance',
      };
    }

    const portfolio = await getWalletPortfolio(
      params.requesterWallet.public_address
    );
    await logRouterAction({
      userId: params.requester.id,
      conversationId: params.conversationId,
      toolName: 'get_wallet_balance',
      inputParameters: {},
      executionStatus: 'success',
    });

    return {
      replyText: `Your wallet holds ${portfolio.solBalance.toFixed(4)} SOL across ${portfolio.holdings.length} asset${portfolio.holdings.length === 1 ? '' : 's'}.`,
      messageType: 'agent_response',
      metadata: {
        kind: 'agent_response',
        toolUsed: 'get_wallet_balance',
        balances: portfolio,
      },
      isPrivateToRequester: true,
      isEphemeral: true,
      providerUsed: 'deterministic:balance',
    };
  }

  // 2. DISCUSSED FAST PATH (0 LLM tokens, aggregates entire conversation)
  if (
    /^(tokens?\s+)?discussed(\s+(here|in\s+chat|so\s+far))?$/i.test(cmd) ||
    /^what(\s+tokens)?(\s+(were|have\s+been))?\s+discussed\??$/i.test(cmd)
  ) {
    const supabase = getSupabaseAdmin();
    const { data: rows } = await supabase
      .from('messages')
      .select('content, metadata, created_at')
      .eq('conversation_id', params.conversationId)
      .is('visible_to_user_id', null)
      .order('created_at', { ascending: false })
      .limit(500);

    const counts = new Map<
      string,
      {
        mint: string;
        symbol: string;
        name: string;
        logoUrl: string | null;
        coingeckoId: string | null;
        mentionCount: number;
        lastMentionedAt: string;
      }
    >();

    const recordToken = (
      mint: string,
      symbol: string,
      name: string,
      createdAt: string,
      logoUrl?: string | null,
      coingeckoId?: string | null
    ) => {
      const existing = counts.get(mint);
      if (existing) {
        existing.mentionCount += 1;
        if (!existing.coingeckoId && coingeckoId) {
          existing.coingeckoId = coingeckoId;
        }
        if (new Date(createdAt) > new Date(existing.lastMentionedAt)) {
          existing.lastMentionedAt = createdAt;
        }
      } else {
        const canon = CANONICAL_SOLANA_TOKENS[mint];
        counts.set(mint, {
          mint,
          symbol: symbol || canon?.symbol || mint.slice(0, 4).toUpperCase(),
          name: name || canon?.name || 'Solana Token',
          logoUrl: logoUrl ?? canon?.logoUrl ?? null,
          coingeckoId: coingeckoId ?? canon?.coingeckoId ?? null,
          mentionCount: 1,
          lastMentionedAt: createdAt,
        });
      }
    };

    for (const row of rows || []) {
      const meta = (row.metadata || {}) as Record<string, unknown>;
      let foundInMeta = false;

      if (Array.isArray(meta.tokens)) {
        for (const t of meta.tokens as Array<{
          mint?: string;
          symbol?: string;
          name?: string;
          coingeckoId?: string | null;
        }>) {
          if (t?.mint && isValidSolanaAddress(t.mint)) {
            foundInMeta = true;
            recordToken(
              t.mint,
              t.symbol || '',
              t.name || '',
              row.created_at,
              null,
              t.coingeckoId ?? null
            );
          }
        }
      }

      if (
        meta.kind === 'token_share' &&
        meta.token &&
        typeof meta.token === 'object'
      ) {
        const tok = meta.token as TokenSnapshot;
        if (tok.mint && isValidSolanaAddress(tok.mint)) {
          foundInMeta = true;
          recordToken(
            tok.mint,
            tok.symbol,
            tok.name,
            row.created_at,
            tok.logoUrl,
            tok.coingeckoId ?? null
          );
        }
      }

      // Fallback extraction for legacy messages without metadata.tokens
      if (!foundInMeta && row.content) {
        const refs = extractTokenReferences(row.content);
        for (const sym of refs.cashtags) {
          const canon = CANONICAL_BY_SYMBOL[sym.toUpperCase()];
          if (canon) {
            recordToken(
              canon.mint,
              canon.symbol,
              canon.name,
              row.created_at,
              canon.logoUrl
            );
          }
        }
        for (const m of refs.mints) {
          const canon = CANONICAL_SOLANA_TOKENS[m];
          recordToken(
            m,
            canon?.symbol || m.slice(0, 4).toUpperCase(),
            canon?.name || 'Solana Token',
            row.created_at,
            canon?.logoUrl || null
          );
        }
      }
    }

    const sorted = Array.from(counts.values())
      .sort((a, b) => b.mentionCount - a.mentionCount)
      .slice(0, 10);

    const prices =
      sorted.length > 0
        ? await getUsdPricesByMints(sorted.map((s) => s.mint)).catch(() => ({}))
        : {};

    const discussedTokens: DiscussedTokenItem[] = sorted.map((item) => {
      const p = (
        prices as Record<
          string,
          { priceUsd: number | null; change24h: number | null }
        >
      )[item.mint];
      return {
        ...item,
        priceUsd: p?.priceUsd ?? null,
        change24h: p?.change24h ?? null,
      };
    });

    await logRouterAction({
      userId: params.requester.id,
      conversationId: params.conversationId,
      toolName: 'discussed_tokens',
      inputParameters: { count: discussedTokens.length },
      executionStatus: 'success',
    });

    return {
      replyText:
        discussedTokens.length > 0
          ? `Found ${discussedTokens.length} token${discussedTokens.length === 1 ? '' : 's'} discussed in this chat.`
          : 'No tokens have been mentioned in this conversation yet. Try mentioning $SOL or $BONK!',
      messageType: 'agent_response',
      metadata: {
        kind: 'agent_response',
        toolUsed: 'discussed_tokens',
        discussedTokens,
      },
      isPrivateToRequester: false,
      providerUsed: 'deterministic:discussed',
    };
  }

  // 3. COMPARE $A $B FAST PATH (0 LLM tokens)
  const compareMatch = cmd.match(/^compare\s+(.+)$/i);
  if (compareMatch) {
    const rawArgs = compareMatch[1]
      .replace(/\b(vs|and|with)\b/gi, ' ')
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean);

    if (rawArgs.length < 2) {
      return {
        replyText: 'Specify two tokens to compare, e.g. @Rita compare $SOL $BONK.',
        messageType: 'agent_response',
        metadata: { kind: 'agent_response', toolUsed: 'compare_tokens' },
        isPrivateToRequester: params.conversationType === 'group',
        providerUsed: 'deterministic:compare',
      };
    }

    const [tokenA, tokenB] = await Promise.all([
      resolveTokenQuery(rawArgs[0]),
      resolveTokenQuery(rawArgs[1]),
    ]);

    if (!tokenA || !tokenB) {
      return {
        replyText: `Could not resolve both tokens (${rawArgs[0]}, ${rawArgs[1]}) on Solana. Try explicit symbols like @Rita compare $SOL $BONK.`,
        messageType: 'agent_response',
        metadata: { kind: 'agent_response', toolUsed: 'compare_tokens' },
        isPrivateToRequester: params.conversationType === 'group',
        providerUsed: 'deterministic:compare',
      };
    }

    const [chartA, chartB] = await Promise.all([
      getTokenMarketChart(tokenA.mint, '7'),
      getTokenMarketChart(tokenB.mint, '7'),
    ]);

    await logRouterAction({
      userId: params.requester.id,
      conversationId: params.conversationId,
      toolName: 'compare_tokens',
      inputParameters: { tokenA: tokenA.mint, tokenB: tokenB.mint },
      executionStatus: 'success',
    });

    return {
      replyText: `Side-by-side 7-day comparison: $${tokenA.symbol} vs $${tokenB.symbol}.`,
      messageType: 'agent_response',
      metadata: {
        kind: 'agent_response',
        toolUsed: 'compare_tokens',
        comparison: { tokenA, tokenB, chartA, chartB },
      },
      isPrivateToRequester: false,
      providerUsed: 'deterministic:compare',
    };
  }

  // 4. ANALYSIS / ANALYSE FAST PATH (also triggers when user pastes a Solana CA directly to @Rita)
  const analysisMatch = cmd.match(
    /^(?:analysis|analyse|analyze|inspect|scan|ca)\s+(.+)$/i
  );
  const directMintTarget = isValidSolanaAddress(cmd)
    ? cmd
    : (() => {
        const singleCheck = cmd.match(
          /^(?:check|lookup|look\s+up|info)\s+(\$?[A-Za-z0-9]{2,44})\??$/i
        );
        if (!singleCheck) return null;
        const candidate = singleCheck[1].trim();
        return isValidSolanaAddress(candidate) || candidate.startsWith('$')
          ? candidate
          : null;
      })();

  if (analysisMatch || directMintTarget) {
    const targetRaw = directMintTarget || analysisMatch![1].trim().split(/\s+/)[0];
    const token = await resolveTokenQuery(targetRaw);
    if (!token) {
      return {
        replyText: `Could not resolve "${targetRaw}" as a verified Solana token. Try @Rita analysis $SOL or paste a Solana mint address.`,
        messageType: 'agent_response',
        metadata: { kind: 'agent_response', toolUsed: 'get_token_analysis' },
        isPrivateToRequester: false,
        providerUsed: 'deterministic:analysis',
      };
    }

    const { token: freshToken, analysis } = await analyzeSolanaToken(
      token.mint,
      token
    );

    await logRouterAction({
      userId: params.requester.id,
      conversationId: params.conversationId,
      toolName: 'get_token_analysis',
      inputParameters: { mint_address: freshToken.mint },
      executionStatus: 'success',
    });

    return {
      replyText: `${freshToken.name} ($${freshToken.symbol}) — ${analysis.bias} outlook`,
      messageType: 'agent_response',
      metadata: {
        kind: 'agent_response',
        toolUsed: 'get_token_analysis',
        token: freshToken,
        analysis,
      },
      isPrivateToRequester: false,
      providerUsed: 'analysis:coingecko+groq',
    };
  }

  // 5. FIND FAST PATH (0 LLM tokens)
  const findMatch = cmd.match(/^find\s+(.+)$/i);
  if (findMatch) {
    const matches = await searchSolanaTokens(findMatch[1].trim());
    await logRouterAction({
      userId: params.requester.id,
      conversationId: params.conversationId,
      toolName: 'find_token',
      inputParameters: { query: findMatch[1].trim() },
      executionStatus: 'success',
    });

    if (matches.length === 0) {
      return {
        replyText: `No Solana token matched "${findMatch[1].trim()}".`,
        messageType: 'agent_response',
        metadata: { kind: 'agent_response', toolUsed: 'find_token' },
        isPrivateToRequester: false,
        providerUsed: 'deterministic:find',
      };
    }

    return {
      replyText:
        matches.length === 1
          ? `Found ${matches[0].name} ($${matches[0].symbol}) on Solana.`
          : `Found ${Math.min(matches.length, 5)} Solana matches for "${findMatch[1].trim()}".`,
      messageType: 'agent_response',
      metadata: {
        kind: 'agent_response',
        toolUsed: 'find_token',
        token: matches.length === 1 ? matches[0] : undefined,
        candidates: matches.length > 1 ? matches.slice(0, 5) : undefined,
      },
      isPrivateToRequester: false,
      providerUsed: 'deterministic:find',
    };
  }

  // 6. STRUCTURED BUY / SELL / SEND FAST PARSERS (0 LLM tokens when exact)
  const buyMatch = cmd.match(
    /^buy\s+(\$?)([0-9]+(?:\.[0-9]+)?)\s*(usd|usdc|sol)?\s+(?:of\s+)?(\$?[A-Za-z0-9]{2,44})$/i
  );
  if (buyMatch && params.requesterWallet) {
    const hasDollar = Boolean(buyMatch[1]);
    const amount = Number(buyMatch[2]);
    const rawUnit = (buyMatch[3] || (hasDollar ? 'usd' : 'usd')).toLowerCase();
    const unit: 'usd' | 'sol' | 'usdc' =
      rawUnit === 'sol' ? 'sol' : rawUnit === 'usdc' ? 'usdc' : 'usd';
    const token = await resolveTokenQuery(buyMatch[4]);

    if (token) {
      try {
        const preview = await prepareBuyTokenAction({
          profile: params.requester,
          wallet: params.requesterWallet,
          conversationId: params.conversationId,
          mintAddress: token.mint,
          amount,
          amountUnit: unit,
        });
        await logRouterAction({
          userId: params.requester.id,
          conversationId: params.conversationId,
          toolName: 'prepare_buy_token',
          inputParameters: { mint_address: token.mint, amount, amount_unit: unit },
          executionStatus: 'success',
        });
        return {
          replyText: `Prepared buy preview for $${token.symbol}. Review and confirm within 25s.`,
          messageType: 'tx_preview',
          metadata: preview,
          isPrivateToRequester: params.conversationType === 'group',
          providerUsed: 'deterministic:buy',
        };
      } catch (err) {
        return {
          replyText: err instanceof Error ? err.message : 'Unable to prepare buy quote.',
          messageType: 'agent_response',
          metadata: { kind: 'agent_response', toolUsed: 'prepare_buy_token' },
          isPrivateToRequester: params.conversationType === 'group',
          providerUsed: 'deterministic:buy',
        };
      }
    }
  }

  const sellMatch = cmd.match(
    /^sell\s+([0-9]+(?:\.[0-9]+)?)\s*(%)?\s+(?:of\s+(?:my\s+)?)?(\$?[A-Za-z0-9]{2,44})$/i
  );
  if (sellMatch && params.requesterWallet) {
    const val = Number(sellMatch[1]);
    const isPct = Boolean(sellMatch[2]);
    const token = await resolveTokenQuery(sellMatch[3]);

    if (token) {
      try {
        const preview = await prepareSellTokenAction({
          profile: params.requester,
          wallet: params.requesterWallet,
          conversationId: params.conversationId,
          mintAddress: token.mint,
          percentage: isPct ? val : undefined,
          amount: isPct ? undefined : val,
        });
        await logRouterAction({
          userId: params.requester.id,
          conversationId: params.conversationId,
          toolName: 'prepare_sell_token',
          inputParameters: { mint_address: token.mint, val, isPct },
          executionStatus: 'success',
        });
        return {
          replyText: `Prepared sell preview for $${token.symbol}. Review and confirm within 25s.`,
          messageType: 'tx_preview',
          metadata: preview,
          isPrivateToRequester: params.conversationType === 'group',
          providerUsed: 'deterministic:sell',
        };
      } catch (err) {
        return {
          replyText: err instanceof Error ? err.message : 'Unable to prepare sell quote.',
          messageType: 'agent_response',
          metadata: { kind: 'agent_response', toolUsed: 'prepare_sell_token' },
          isPrivateToRequester: params.conversationType === 'group',
          providerUsed: 'deterministic:sell',
        };
      }
    }
  }

  const sendMatch = cmd.match(
    /^send\s+([0-9]+(?:\.[0-9]+)?)\s+(\$?[A-Za-z0-9]{2,44})\s+to\s+@?([a-zA-Z0-9_]{3,20})$/i
  );
  if (sendMatch && params.requesterWallet) {
    const amount = Number(sendMatch[1]);
    const token = await resolveTokenQuery(sendMatch[2]);
    const recipient = sendMatch[3];

    if (token) {
      try {
        const preview = await prepareTransferAction({
          profile: params.requester,
          wallet: params.requesterWallet,
          conversationId: params.conversationId,
          transferKind: 'p2p_transfer',
          mint: token.mint,
          amount,
          recipientUsername: recipient,
        });
        await logRouterAction({
          userId: params.requester.id,
          conversationId: params.conversationId,
          toolName: 'prepare_send_token',
          inputParameters: {
            token_mint: token.mint,
            amount,
            recipient_username: recipient,
          },
          executionStatus: 'success',
        });
        return {
          replyText: `Prepared transfer of ${amount} $${token.symbol} to @${recipient.toLowerCase()}.`,
          messageType: 'tx_preview',
          metadata: preview,
          isPrivateToRequester: params.conversationType === 'group',
          providerUsed: 'deterministic:send',
        };
      } catch (err) {
        return {
          replyText: err instanceof Error ? err.message : 'Unable to prepare transfer.',
          messageType: 'agent_response',
          metadata: { kind: 'agent_response', toolUsed: 'prepare_send_token' },
          isPrivateToRequester: params.conversationType === 'group',
          providerUsed: 'deterministic:send',
        };
      }
    }
  }

  // 7. OFF-TOPIC REJECTION (0 LLM tokens)
  const tokenRefs = extractTokenReferences(cmd);
  const hasTokenReference =
    tokenRefs.mints.length > 0 || tokenRefs.cashtags.length > 0;
  if (!SUPPORTED_INTENT_REGEX.test(cmd) && !hasTokenReference) {
    return {
      replyText: OFF_TOPIC_HINT,
      messageType: 'agent_response',
      metadata: { kind: 'agent_response', toolUsed: 'rejected_off_topic' },
      isPrivateToRequester: true,
      providerUsed: 'deterministic:rejected_off_topic',
    };
  }

  // Fall through to Groq/Gemini LLM tool-calling ONLY for freeform supported intents
  return null;
}
