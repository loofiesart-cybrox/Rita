# Rita — Your shortcut to social finance on Solana.

**From discovering markets to trading and sharing assets, everything happens right inside your conversations.**

Rita is a consumer-first social finance platform built on Solana with Next.js (App Router), TypeScript, Tailwind CSS, Privy (auth + embedded Solana wallets), Supabase (PostgreSQL + Realtime), CoinGecko (market data), Groq (`openai/gpt-oss-120b`) + Gemini fallback (`@Rita`), Solana Mainnet (`@solana/web3.js` + `@solana/spl-token`), and Jupiter Swap API v2.

## Architecture

- **Authentication & Embedded Wallets:** Privy (`@privy-io/react-auth` v3 Solana hooks + `@privy-io/node` server verification). Every user automatically receives an embedded Solana Mainnet wallet and claims a unique `@username`.
- **Database & Real-Time Messaging:** Supabase PostgreSQL (`supabase/migrations/001_initial_schema.sql`) with Row Level Security enabled across all tables. All writes and scoped reads run through server-side Next.js API routes after Privy token verification, paired with stateless Vercel-safe Supabase Realtime Broadcast.
- **Market Data:** `services/coingecko/` routes dynamically between CoinGecko Demo (`x-cg-demo-api-key`) and Pro (`x-cg-pro-api-key`) tiers with server-side caching, rate-limit backoff, and client polling (never persistent server WebSockets).
- **`@Rita` AI Agent:** `services/ai/` combines a deterministic zero-LLM command router (`balance`, `discussed`, `compare`, off-topic rejection, exact `buy`/`sell`/`send`) with Groq (`openai/gpt-oss-120b` → `openai/gpt-oss-20b`) and Gemini fallback over seven deterministic backend tools. Personal balance & trade previews in group chats are strictly scoped with `visible_to_user_id`.
- **Swaps & Transfers:** `services/jupiter/` & `services/solana/` implement the 4-step signing loop: Jupiter Swap API v2 `GET /swap/v2/order` (25s quote expiry) → client-side Privy `useSignTransaction` → backend `POST /swap/v2/execute` & RPC verification → verified chat receipt. P2P transfers & withdrawals use `useSignAndSendTransaction` and SPL transfers automatically prepend `createAssociatedTokenAccountIdempotentInstruction` for first-time recipients.

## Setup

1. Copy `.env.example` to `.env.local` and fill in your credentials:
   ```bash
   cp .env.example .env.local
   ```
   Required variables:
   - `NEXT_PUBLIC_PRIVY_APP_ID`, `PRIVY_APP_SECRET`
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `COINGECKO_API_KEY`, `COINGECKO_API_TIER` (`demo` or `pro`)
   - `SOLANA_RPC_URL` (Helius or QuickNode Solana Mainnet RPC)
   - `JUPITER_API_KEY` (optional for `lite-api.jup.ag`, recommended for `api.jup.ag`)
   - `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-2.5-flash`)

2. Apply the database migration in your Supabase SQL Editor:
   - Run `supabase/migrations/001_initial_schema.sql`.

3. Run locally:
   ```bash
   npm install --legacy-peer-deps
   npm run dev
   ```

4. Run verification checks:
   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   ```
