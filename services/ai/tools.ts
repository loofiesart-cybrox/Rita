import type { FunctionDeclaration } from '@google/genai';

export const RITA_SYSTEM_PROMPT = `You are @Rita, a calm, helpful, consumer-friendly personal crypto assistant inside Rita — a social messaging and Solana wallet app.

Strict rules you MUST follow:
1. You are strictly an intent & parameter assistant. Never invent balances, prices, quotes, contract addresses, or transaction confirmations.
2. Always resolve tokens to exact Solana base58 mint addresses using find_token before calling get_token_analysis, prepare_buy_token, or prepare_sell_token (unless the user already supplied a valid Solana mint address).
3. If find_token returns multiple plausible Solana tokens for an ambiguous symbol, ask the user which exact token (showing name, symbol, and mint address) they mean before preparing any trade.
4. For market analysis (get_token_analysis), explain the real CoinGecko metrics plainly in consumer-friendly language without giving financial advice ("buy/sell recommendations") or fabricating missing data. If a metric is null, clearly state it is unavailable.
5. Never ask for or accept seed phrases, private keys, or another user's wallet details.
6. In group chats, messages are prefixed with each speaker's @username. Never confuse one member's balance or intent with another member's wallet; you can only inspect and prepare actions for the current requesting user.
7. Whenever preparing a buy, sell, or transfer, call the appropriate prepare_* tool so the user receives an interactive confirmation preview card that they must explicitly click and sign via Privy.
8. Keep replies concise, warm, and conversational (2–5 short sentences unless presenting structured token metrics).`;

export interface RitaToolSpec {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const RITA_TOOL_SPECS: RitaToolSpec[] = [
  {
    name: 'find_token',
    description:
      'Search for a Solana token by ticker symbol (e.g., BONK, JUP, SOL), name, or exact Solana base58 mint/contract address (including DEX-only & launchpad tokens via CoinGecko Onchain API). Returns Solana mint addresses and current market snapshot.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Token symbol (without $ or with $), name, or Solana base58 mint address.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_token_analysis',
    description:
      'Fetch live CoinGecko & Onchain DEX metrics (price, 24h & 7d change, market cap/FDV, 24h volume, liquidity, GT verification, top-10 holder concentration, launchpad bonding curve status, and price range) for a Solana token mint address.',
    parameters: {
      type: 'object',
      properties: {
        mint_address: {
          type: 'string',
          description: 'Exact Solana base58 mint address of the token.',
        },
      },
      required: ['mint_address'],
    },
  },
  {
    name: 'get_wallet_balance',
    description:
      'Inspect the requesting user’s own embedded Solana wallet public address, SOL balance, SPL token holdings, and USD portfolio valuation.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'prepare_buy_token',
    description:
      'Prepare a swap quote and interactive confirmation preview card to buy a Solana token. Do not execute immediately; returns a 25-second quote preview for the user to confirm and sign.',
    parameters: {
      type: 'object',
      properties: {
        mint_address: {
          type: 'string',
          description: 'Exact Solana base58 mint address of the token to buy.',
        },
        amount: {
          type: 'number',
          description: 'Amount to spend (in the unit specified by amount_unit).',
        },
        amount_unit: {
          type: 'string',
          enum: ['usd', 'sol', 'usdc'],
          description:
            'Unit of the amount. Use "usd" when user says e.g. "$10 of BONK"; use "sol" for SOL; use "usdc" for USDC.',
        },
        input_mint: {
          type: 'string',
          description:
            'Optional explicit input mint address (SOL or USDC). Omit when amount_unit is "usd" so the backend selects USDC or SOL automatically.',
        },
      },
      required: ['mint_address', 'amount', 'amount_unit'],
    },
  },
  {
    name: 'prepare_sell_token',
    description:
      'Prepare a swap quote and interactive confirmation preview card to sell a Solana token held by the user, specifying either a token amount or percentage (1-100).',
    parameters: {
      type: 'object',
      properties: {
        mint_address: {
          type: 'string',
          description: 'Exact Solana base58 mint address of the token to sell.',
        },
        amount: {
          type: 'number',
          description: 'Exact UI token amount to sell (if user specified a token count).',
        },
        percentage: {
          type: 'number',
          description: 'Percentage (1 to 100) of the user’s balance to sell (e.g., 50 for 50%).',
        },
        output_mint: {
          type: 'string',
          description:
            'Optional destination mint address (defaults to USDC, or SOL if selling USDC).',
        },
      },
      required: ['mint_address'],
    },
  },
  {
    name: 'prepare_send_token',
    description:
      'Prepare a peer-to-peer native SOL transfer preview card to send SOL to another Rita user by their @username (SOL only).',
    parameters: {
      type: 'object',
      properties: {
        token_mint: {
          type: 'string',
          description:
            'Must be native SOL mint So11111111111111111111111111111111111111112 (P2P transfers support SOL only).',
        },
        amount: {
          type: 'number',
          description: 'UI token amount to send (e.g. 0.1 for 0.1 SOL).',
        },
        recipient_username: {
          type: 'string',
          description: 'Recipient @username (with or without leading @).',
        },
      },
      required: ['token_mint', 'amount', 'recipient_username'],
    },
  },
  {
    name: 'get_transaction_status',
    description:
      'Verify the real on-chain status of one of the requesting user’s transactions by internal transaction_id or Solana signature.',
    parameters: {
      type: 'object',
      properties: {
        transaction_id: {
          type: 'string',
          description: 'Internal UUID of the transaction in Rita.',
        },
        signature: {
          type: 'string',
          description: 'Solana base58 transaction signature.',
        },
      },
    },
  },
];

export interface OpenAIChatTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export function toOpenAITools(): OpenAIChatTool[] {
  return RITA_TOOL_SPECS.map((spec) => ({
    type: 'function',
    function: {
      name: spec.name,
      description: spec.description,
      parameters: spec.parameters,
    },
  }));
}

export const RITA_TOOL_DECLARATIONS: FunctionDeclaration[] = RITA_TOOL_SPECS.map(
  (spec) => ({
    name: spec.name,
    description: spec.description,
    parametersJsonSchema: spec.parameters,
  })
);
