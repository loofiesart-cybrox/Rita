import { GoogleGenAI, type Content } from '@google/genai';
import { getSupabaseAdmin } from '@/lib/database/supabase';
import {
  isValidSolanaAddress,
  isValidSolanaSignature,
  isValidUuid,
} from '@/lib/validation';
import { searchSolanaTokens } from '@/services/coingecko';
import { analyzeSolanaToken } from '@/services/coingecko/analysis';
import { routeRitaCommand } from '@/services/ai/router';
import {
  getWalletPortfolio,
  verifySolanaTransactionOnChain,
} from '@/services/solana';
import {
  prepareBuyTokenAction,
  prepareSellTokenAction,
  prepareTransferAction,
} from '@/services/transactions/prepare';
import {
  RITA_SYSTEM_PROMPT,
  RITA_TOOL_DECLARATIONS,
  toOpenAITools,
} from '@/services/ai/tools';
import type {
  AgentResponseMetadata,
  MessageMetadata,
  MessageType,
  Profile,
  SwapPreviewMetadata,
  TokenSnapshot,
  TransferPreviewMetadata,
  WalletPortfolio,
  WalletRecord,
} from '@/types';

const GROQ_CHAT_COMPLETIONS_URL =
  'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_PRIMARY_MODEL = 'openai/gpt-oss-120b';
const GROQ_FALLBACK_MODEL = 'openai/gpt-oss-20b';
const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

const PRIVATE_TOOLS = new Set([
  'get_wallet_balance',
  'prepare_buy_token',
  'prepare_sell_token',
  'prepare_send_token',
  'get_transaction_status',
]);

export interface RitaInvocationResult {
  replyText: string;
  messageType: MessageType;
  metadata: MessageMetadata;
  isPrivateToRequester: boolean;
  isEphemeral?: boolean;
  providerUsed?: string;
}

interface ToolExecutionState {
  isPrivate: boolean;
  lastToolUsed?: string;
  lastToken?: TokenSnapshot;
  lastCandidates?: TokenSnapshot[];
  lastBalances?: WalletPortfolio;
  lastPreview?: SwapPreviewMetadata | TransferPreviewMetadata;
  lastAnalysis?: import('@/types').TokenTechnicalAnalysis;
}

class ProviderFallbackError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function logAgentAction(params: {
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
  } catch (err) {
    console.warn('Failed to log agent action:', err);
  }
}

async function executeRitaTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: {
    conversationId: string;
    requester: Profile;
    requesterWallet: WalletRecord | null;
  },
  state: ToolExecutionState
): Promise<Record<string, unknown>> {
  state.lastToolUsed = toolName;
  if (PRIVATE_TOOLS.has(toolName)) {
    state.isPrivate = true;
  }

  let toolResult: Record<string, unknown>;
  let execStatus: 'success' | 'error' = 'success';

  try {
    if (toolName === 'find_token') {
      const query = String(args.query || '');
      const matches = await searchSolanaTokens(query);
      if (matches.length === 1) {
        state.lastToken = matches[0];
      } else if (matches.length > 1) {
        state.lastCandidates = matches.slice(0, 5);
      }
      toolResult = {
        count: matches.length,
        tokens: matches.slice(0, 5),
      };
    } else if (toolName === 'get_token_analysis') {
      const mint = String(args.mint_address || '');
      if (!isValidSolanaAddress(mint)) {
        throw new Error('Invalid Solana mint address');
      }
      const { token: snapshot, analysis } = await analyzeSolanaToken(mint);
      state.lastToken = snapshot;
      state.lastAnalysis = analysis;
      toolResult = {
        token: snapshot,
        analysis: {
          bias: analysis.bias,
          ma7d: analysis.ma7d,
          rsi14: analysis.rsi14,
          supportZone: analysis.supportZone,
          resistanceZone: analysis.resistanceZone,
          fdvUsd: analysis.fdvUsd ?? null,
          liquidityUsd: analysis.liquidityUsd ?? null,
          gtVerified: analysis.gtVerified ?? null,
          top10HoldersPct: analysis.top10HoldersPct ?? null,
          isBondingCurve: analysis.isBondingCurve ?? false,
          isNsfw: analysis.isNsfw ?? null,
          bullets: analysis.bullets,
        },
      };
    } else if (toolName === 'get_wallet_balance') {
      if (!ctx.requesterWallet) {
        throw new Error('No embedded Solana wallet is linked to your account yet');
      }
      const portfolio = await getWalletPortfolio(ctx.requesterWallet.public_address);
      state.lastBalances = portfolio;
      toolResult = { portfolio };
    } else if (toolName === 'prepare_buy_token') {
      if (!ctx.requesterWallet) {
        throw new Error('No embedded Solana wallet found');
      }
      const preview = await prepareBuyTokenAction({
        profile: ctx.requester,
        wallet: ctx.requesterWallet,
        conversationId: ctx.conversationId,
        mintAddress: String(args.mint_address || ''),
        amount: Number(args.amount || 0),
        amountUnit: (args.amount_unit as 'usd' | 'sol' | 'usdc') || 'usd',
        inputMint: args.input_mint ? String(args.input_mint) : undefined,
      });
      state.lastPreview = preview;
      toolResult = { preview };
    } else if (toolName === 'prepare_sell_token') {
      if (!ctx.requesterWallet) {
        throw new Error('No embedded Solana wallet found');
      }
      const preview = await prepareSellTokenAction({
        profile: ctx.requester,
        wallet: ctx.requesterWallet,
        conversationId: ctx.conversationId,
        mintAddress: String(args.mint_address || ''),
        amount: args.amount !== undefined ? Number(args.amount) : undefined,
        percentage:
          args.percentage !== undefined ? Number(args.percentage) : undefined,
        outputMint: args.output_mint ? String(args.output_mint) : undefined,
      });
      state.lastPreview = preview;
      toolResult = { preview };
    } else if (toolName === 'prepare_send_token') {
      if (!ctx.requesterWallet) {
        throw new Error('No embedded Solana wallet found');
      }
      const preview = await prepareTransferAction({
        profile: ctx.requester,
        wallet: ctx.requesterWallet,
        conversationId: ctx.conversationId,
        transferKind: 'p2p_transfer',
        mint: String(args.token_mint || ''),
        amount: Number(args.amount || 0),
        recipientUsername: String(args.recipient_username || ''),
      });
      state.lastPreview = preview;
      toolResult = { preview };
    } else if (toolName === 'get_transaction_status') {
      const supabase = getSupabaseAdmin();
      const txId = args.transaction_id ? String(args.transaction_id) : null;
      const sig = args.signature ? String(args.signature) : null;
      let query = supabase
        .from('transactions')
        .select(
          'id, transaction_type, status, amount_in, amount_out, created_at, error_message, transaction_signature'
        )
        .eq('user_id', ctx.requester.id);

      if (txId && isValidUuid(txId)) {
        query = query.eq('id', txId);
      } else if (sig && isValidSolanaSignature(sig)) {
        query = query.eq('transaction_signature', sig.trim());
      } else {
        throw new Error('Provide a valid transaction_id or signature');
      }

      const { data: tx } = await query.maybeSingle();
      if (!tx) {
        throw new Error('Transaction not found for your account');
      }
      const onChainStatus = tx.transaction_signature
        ? await verifySolanaTransactionOnChain(
            tx.transaction_signature,
            ctx.requesterWallet?.public_address
          )
        : null;
      toolResult = {
        transaction: {
          id: tx.id,
          transaction_type: tx.transaction_type,
          status: tx.status,
          amount_in: tx.amount_in,
          amount_out: tx.amount_out,
          created_at: tx.created_at,
          error_message: tx.error_message,
        },
        onChainStatus,
      };
    } else {
      throw new Error(`Unsupported tool: ${toolName}`);
    }
  } catch (err) {
    execStatus = 'error';
    toolResult = {
      error: err instanceof Error ? err.message : 'Tool execution failed',
    };
  }

  await logAgentAction({
    userId: ctx.requester.id,
    conversationId: ctx.conversationId,
    toolName,
    inputParameters: args,
    executionStatus: execStatus,
  });

  return toolResult;
}

function finalizeResult(
  replyText: string,
  state: ToolExecutionState,
  conversationType: 'private' | 'group',
  providerUsed: string
): RitaInvocationResult {
  const cleanText =
    replyText.trim() ||
    'I completed that check for you. Let me know if you need anything else.';

  if (state.lastPreview) {
    return {
      replyText: cleanText,
      messageType: 'tx_preview',
      metadata: state.lastPreview,
      isPrivateToRequester: conversationType === 'group' ? true : state.isPrivate,
      providerUsed,
    };
  }

  const agentMeta: AgentResponseMetadata = {
    kind: 'agent_response',
    toolUsed: state.lastToolUsed,
    token: state.lastToken,
    candidates: state.lastCandidates,
    balances: state.lastBalances,
    analysis: state.lastAnalysis,
  };

  const isBalanceTool =
    state.lastToolUsed === 'get_wallet_balance' || Boolean(state.lastBalances);

  return {
    replyText: cleanText,
    messageType: 'agent_response',
    metadata: agentMeta,
    isPrivateToRequester: isBalanceTool
      ? true
      : conversationType === 'group'
      ? state.isPrivate
      : false,
    isEphemeral: isBalanceTool,
    providerUsed,
  };
}

interface GroqToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface GroqChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: GroqToolCall[];
  tool_call_id?: string;
  name?: string;
}

interface GroqChatCompletionResponse {
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: GroqToolCall[];
    };
  }>;
  error?: { message?: string };
}

async function runWithGroqModel(params: {
  apiKey: string;
  model: string;
  userTurnPrompt: string;
  conversationId: string;
  conversationType: 'private' | 'group';
  requester: Profile;
  requesterWallet: WalletRecord | null;
}): Promise<RitaInvocationResult> {
  const messages: GroqChatMessage[] = [
    { role: 'system', content: RITA_SYSTEM_PROMPT },
    { role: 'user', content: params.userTurnPrompt },
  ];

  const tools = toOpenAITools();
  const state: ToolExecutionState = { isPrivate: false };

  for (let step = 0; step < 5; step++) {
    const res = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.2,
      }),
    });

    if (res.status === 429 || res.status === 503) {
      const body = await res.text().catch(() => '');
      throw new ProviderFallbackError(
        `Groq ${params.model} returned ${res.status}: ${body.slice(0, 160)}`,
        res.status
      );
    }

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(
        `Groq ${params.model} error (${res.status}): ${body.slice(0, 200)}`
      );
    }

    const data = (await res.json()) as GroqChatCompletionResponse;
    const msg = data.choices?.[0]?.message;
    const toolCalls = msg?.tool_calls;

    if (!toolCalls || toolCalls.length === 0) {
      return finalizeResult(
        msg?.content || '',
        state,
        params.conversationType,
        `groq:${params.model}`
      );
    }

    messages.push({
      role: 'assistant',
      content: msg?.content ?? null,
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function.arguments || '{}') as Record<
          string,
          unknown
        >;
      } catch {
        parsedArgs = {};
      }

      const toolResult = await executeRitaTool(
        tc.function.name,
        parsedArgs,
        {
          conversationId: params.conversationId,
          requester: params.requester,
          requesterWallet: params.requesterWallet,
        },
        state
      );

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: tc.function.name,
        content: JSON.stringify(toolResult),
      });
    }
  }

  return finalizeResult(
    state.lastPreview
      ? 'Review the transaction preview below and click Confirm to sign with your wallet.'
      : 'I ran into a step limit processing that request. Please try phrasing it slightly more directly.',
    state,
    params.conversationType,
    `groq:${params.model}`
  );
}

async function runWithGeminiFallback(params: {
  apiKey: string;
  model: string;
  userTurnPrompt: string;
  conversationId: string;
  conversationType: 'private' | 'group';
  requester: Profile;
  requesterWallet: WalletRecord | null;
}): Promise<RitaInvocationResult> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const contents: Content[] = [
    { role: 'user', parts: [{ text: params.userTurnPrompt }] },
  ];
  const state: ToolExecutionState = { isPrivate: false };

  for (let step = 0; step < 5; step++) {
    const response = await ai.models.generateContent({
      model: params.model,
      contents,
      config: {
        systemInstruction: RITA_SYSTEM_PROMPT,
        tools: [{ functionDeclarations: RITA_TOOL_DECLARATIONS }],
        temperature: 0.2,
      },
    });

    const calls = response.functionCalls;
    if (!calls || calls.length === 0) {
      return finalizeResult(
        response.text || '',
        state,
        params.conversationType,
        `gemini:${params.model}`
      );
    }

    const functionResponseParts = [];
    for (const call of calls) {
      const toolName = call.name || '';
      const args = (call.args || {}) as Record<string, unknown>;
      const toolResult = await executeRitaTool(
        toolName,
        args,
        {
          conversationId: params.conversationId,
          requester: params.requester,
          requesterWallet: params.requesterWallet,
        },
        state
      );

      functionResponseParts.push({
        functionResponse: {
          name: toolName,
          response: toolResult,
        },
      });
    }

    contents.push({
      role: 'model',
      parts: calls.map((call) => ({ functionCall: call })),
    });
    contents.push({
      role: 'user',
      parts: functionResponseParts,
    });
  }

  return finalizeResult(
    state.lastPreview
      ? 'Review the transaction preview below and click Confirm to sign with your wallet.'
      : 'I ran into a step limit processing that request. Please try phrasing it slightly more directly.',
    state,
    params.conversationType,
    `gemini:${params.model}`
  );
}

function buildConversationScopedPrompt(params: {
  prompt: string;
  requesterUsername: string;
  recentMessages: Array<{ senderUsername: string | null; content: string }>;
}): string {
  const contextLines = params.recentMessages
    .slice(-8)
    .map((m) => `${m.senderUsername ? `@${m.senderUsername}` : '@Rita'}: ${m.content}`)
    .join('\n');

  return contextLines
    ? `Recent conversation context:\n${contextLines}\n\nCurrent request from @${params.requesterUsername}:\n${params.prompt}`
    : `Request from @${params.requesterUsername}:\n${params.prompt}`;
}

export async function runRitaAgent(params: {
  prompt: string;
  conversationId: string;
  conversationType: 'private' | 'group';
  recentMessages: Array<{ senderUsername: string | null; content: string }>;
  requester: Profile;
  requesterWallet: WalletRecord | null;
}): Promise<RitaInvocationResult> {
  const boundedPrompt = params.prompt.trim().slice(0, 1000);

  // Deterministic command router first (0-LLM fast paths & off-topic rejection)
  const routed = await routeRitaCommand({
    prompt: boundedPrompt,
    conversationId: params.conversationId,
    conversationType: params.conversationType,
    requester: params.requester,
    requesterWallet: params.requesterWallet,
  });
  if (routed) {
    return routed;
  }

  const groqApiKey = process.env.GROQ_API_KEY?.trim();
  const groqPrimaryModel =
    process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_PRIMARY_MODEL;
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiModel =
    process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_FALLBACK_MODEL;

  const userTurnPrompt = buildConversationScopedPrompt({
    prompt: boundedPrompt,
    requesterUsername: params.requester.username,
    recentMessages: params.recentMessages,
  });

  if (groqApiKey) {
    try {
      return await runWithGroqModel({
        apiKey: groqApiKey,
        model: groqPrimaryModel,
        userTurnPrompt,
        conversationId: params.conversationId,
        conversationType: params.conversationType,
        requester: params.requester,
        requesterWallet: params.requesterWallet,
      });
    } catch (primaryErr) {
      const shouldFallback =
        primaryErr instanceof ProviderFallbackError ||
        (primaryErr instanceof Error &&
          /(429|503|rate limit|unavailable)/i.test(primaryErr.message));

      if (!shouldFallback) {
        throw primaryErr;
      }

      console.warn(
        `Primary Groq model (${groqPrimaryModel}) hit fallback condition, switching to ${GROQ_FALLBACK_MODEL}:`,
        primaryErr instanceof Error ? primaryErr.message : primaryErr
      );

      if (groqPrimaryModel !== GROQ_FALLBACK_MODEL) {
        try {
          return await runWithGroqModel({
            apiKey: groqApiKey,
            model: GROQ_FALLBACK_MODEL,
            userTurnPrompt,
            conversationId: params.conversationId,
            conversationType: params.conversationType,
            requester: params.requester,
            requesterWallet: params.requesterWallet,
          });
        } catch (secondaryErr) {
          console.warn(
            `Fallback Groq model (${GROQ_FALLBACK_MODEL}) failed, trying Gemini fallback:`,
            secondaryErr instanceof Error ? secondaryErr.message : secondaryErr
          );
        }
      }
    }
  }

  if (geminiApiKey) {
    return await runWithGeminiFallback({
      apiKey: geminiApiKey,
      model: geminiModel,
      userTurnPrompt,
      conversationId: params.conversationId,
      conversationType: params.conversationType,
      requester: params.requester,
      requesterWallet: params.requesterWallet,
    });
  }

  return {
    replyText:
      '@Rita is temporarily unavailable right now. Please try again shortly.',
    messageType: 'agent_response',
    metadata: { kind: 'agent_response' },
    isPrivateToRequester: false,
    providerUsed: 'none',
  };
}
