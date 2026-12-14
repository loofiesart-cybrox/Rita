# RITA — Master Product & Engineering Specification

**Document type:** Product Requirements Document + Technical Implementation Brief  
**Product name:** Rita  
**AI agent handle:** `@Rita`  
**Product category:** Consumer Social Crypto Application  
**Initial blockchain:** Solana (Mainnet)  
**Market data provider:** CoinGecko  
**Primary development environment:** Google Antigravity  
**Status:** v1 Hackathon Implementation  

---

## 0. PRE-FLIGHT CREDENTIALS & ENVIRONMENT VARIABLES

Create `.env.local` (never committed) and `.env.example` (committed) using these exact variable names across the entire codebase:

```bash
# App
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Privy (Sole Auth Provider + Embedded Solana Wallets)
NEXT_PUBLIC_PRIVY_APP_ID=
PRIVY_APP_SECRET=

# Supabase (PostgreSQL Database + Realtime Messaging ONLY — not Auth)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# CoinGecko Market Data
COINGECKO_API_KEY=
COINGECKO_API_TIER=demo # "demo" | "pro" (determines base URL & header automatically)

# Solana Mainnet RPC (Helius or QuickNode — never rely on public mainnet-beta RPC)
SOLANA_RPC_URL=
NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta

# Jupiter Swap API
JUPITER_API_KEY= # optional depending on current Jupiter Swap API tier requirements

# AI Agent (@Rita)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
```

---

## 1. PRODUCT VISION

### 1.1 The central idea

**Talk about tokens. Understand tokens. Act on tokens. Send tokens. All without leaving the conversation.**

Rita is a consumer-first social cryptocurrency application that combines messaging, token discovery, market intelligence, AI-assisted interactions (`@Rita`), embedded Solana wallets, and cryptocurrency transactions into one cohesive experience.

Ordinary people should be able to message friends, discuss tokens, inspect live charts, compare assets, buy and sell tokens, and send crypto to `@username` handles without switching apps, installing browser wallet extensions, or navigating a trading terminal.

### 1.2 Product philosophy

Build Rita around five principles:

1. **Simplicity:** Complex blockchain operations are accessed through clean interfaces and natural language.
2. **Precision:** The system always resolves the exact token mint, network, amount, and recipient before any financial action.
3. **Context:** Market intelligence and transactions live natively inside conversations.
4. **Accessibility:** Welcoming to everyday consumers, not exclusively experienced crypto traders.
5. **User ownership:** Every user controls their own embedded wallet, authorizations, and transactions.

**Explicit product anti-goals:**
- Do not turn Rita into a conventional trading terminal.
- Do not make it feel like a technical block explorer.
- Do not prioritize speculative trading clutter over the social conversation experience.
- **The conversation is the primary interface.**

---

## 2. PRODUCT SCOPE (v1 HACKATHON CORE)

Rita consists of six tightly integrated systems operating as one product:

1. Social networking & real-time messaging (private + group chats).
2. Cryptocurrency discovery & market intelligence (CoinGecko).
3. Contextual token dashboards & 2-token side-by-side comparisons inside chat.
4. Personal AI agent (`@Rita`) with structured tool calling.
5. Embedded Solana wallets (Privy).
6. Token swaps (Jupiter) & username-based peer-to-peer transfers.

**Explicit v1 scope boundaries (deferred to v2):**
- Use a single **Friends / Contacts** relationship model (defer separate Followers/Following graphs to v2).
- Use lightweight profiles (`@username`, display name, short bio, preset color/initials avatar) — defer custom image upload pipelines and group photo uploads to v2.
- Use **4 primary navigation tabs**: **Chats** (default landing tab), **Discover**, **Wallet**, and **Profile** (defer a separate 5th Home dashboard tab to v2).
- Use unread badges and in-app toasts for incoming messages and payments (defer a separate Notifications inbox table/page to v2).
- Support **2-token side-by-side comparisons** (defer 3+ multi-token chart matrices to v2).

---

## 3. CORE FEATURE ONE: SOCIAL NETWORKING & MESSAGING

### 3.1 User accounts & unified authentication

**Authentication architecture:** Privy is the **sole authentication provider** (email, Google, or supported social login). Do **not** run Supabase Auth in parallel.

- On first sign-in via Privy, the user automatically receives an embedded Solana wallet and completes a lightweight onboarding step to claim a unique `@username` and display name.
- Every user has an internal `UUID` in Supabase `profiles` mapped 1:1 to their `privy_user_id` (Privy DID).
- Usernames must be unique, lowercase-normalized, and case-insensitive (`^[a-z0-9_]{3,20}$`).
- A `@username` always resolves server-side to an internal user ID and their verified embedded wallet — never to a client-supplied address.
- All protected Next.js API routes verify the caller's Privy access token server-side using `@privy-io/server-auth`.

### 3.2 Friends & user search

Support:
- Searching users by `@username` or display name.
- Sending, accepting, declining, and removing friend requests.
- Viewing contacts/friends list and starting a chat directly from a contact.

### 3.3 Private messaging

Users must be able to:
- Send and receive text messages in real time via Supabase Realtime.
- Share interactive token references (`$TICKER` or Solana mint addresses).
- Share verified transaction receipts natively in the message stream.
- Reply to messages, view timestamps, and see conversation history.

### 3.4 Group messaging

Users must be able to:
- Create group conversations with a group name and initial members.
- Add/remove members (group creator/admin) and view member lists.
- Share tokens, launch contextual dashboards, and invoke `@Rita` inside the group.

**Critical group privacy & wallet isolation rules:**
1. Every group member retains an independent wallet and permissions. One group member can never view, access, or authorize transactions from another member's wallet.
2. **Private agent replies in groups:** Whenever a user invokes `@Rita` for personal financial actions inside a group (e.g., `@Rita show my balance`, `@Rita buy $10 of $BONK`, `@Rita sell 50% of my $BONK`), the balance readout and transaction preview/confirmation card MUST be stored with `visible_to_user_id = requester_id` so **only the requesting user sees them**.
3. Public group items: Token lookups (`@Rita find ...`), token analyses (`@Rita analyse $BONK`), and completed peer-to-peer transfer receipts appear publicly in the group stream.

---

## 4. CORE FEATURE TWO: COINGECKO INTEGRATION

CoinGecko is the primary cryptocurrency market-data provider for token discovery, search, metadata, contract-address resolution, prices, historical charts, market cap, volume, and available liquidity data.

### 4.1 API tier handling & server-side architecture

- CoinGecko credentials (`COINGECKO_API_KEY`) must **never** be exposed to frontend JS, public env variables, client-side requests, or logs.
- Build a dedicated server-side module in `services/coingecko/` handling authentication, REST requests, response normalization, short-TTL in-memory/edge caching, rate-limit backoff, and error handling.
- Route requests dynamically based on `COINGECKO_API_TIER`:
  - `demo` -> `https://api.coingecko.com/api/v3` with header `x-cg-demo-api-key`
  - `pro` -> `https://pro-api.coingecko.com/api/v3` with header `x-cg-pro-api-key`
- Never fabricate missing market fields. If an endpoint or metric (such as DEX liquidity) is unavailable for the token or plan tier, return `null` and display **"Unavailable"** in the UI — never `0` or `$0.00`.

### 4.2 Vercel-safe live price updates

Because Rita deploys on **Vercel serverless functions**, do **not** open persistent stateful CoinGecko WebSocket singletons inside Next.js API routes (serverless functions terminate between requests and drop sockets in production).

- **v1 Live Updates Strategy:** Use server-side cached REST endpoints (`services/coingecko/`) combined with clean client-side polling (`5–15s` intervals via SWR or TanStack Query while a token dashboard or chart is open, pausing when backgrounded or closed).
- Do not depend on CoinGecko webhooks.
- Keep `services/coingecko/` cleanly abstracted so an optional external WebSocket relay service (e.g., on Railway/Fly.io) can be plugged in later without touching UI components.

### 4.3 Strict token identification

- Solana tokens MUST be identified internally by their exact **Solana base58 token mint address** — never solely by symbol.
- Maintain a verified canonical mapping for top Solana assets (e.g., native `SOL` -> `So11111111111111111111111111111111111111112`, `USDC` -> `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, `BONK`, `JUP`, etc.) backed by CoinGecko Solana contract resolution.
- When a user pastes a contract address:
  1. Validate Solana base58 mint format (32–44 valid base58 characters).
  2. Resolve the exact Solana asset via CoinGecko's Solana contract endpoint.
  3. Display name, symbol, logo, mint address, network (`Solana`), and available market metrics.
  4. Never substitute a similar-sounding token if resolution fails.

### 4.4 Market data presentation

For supported tokens, display:
- Token name, symbol, and logo
- Current USD price & 24h percentage change
- Market capitalization & 24h trading volume
- Interactive historical price chart (`24H`, `7D`, `30D`)
- Solana mint address (with copy button) & network badge
- Liquidity (when returned by CoinGecko; clearly labeled unavailable if absent)
- Last-updated timestamp

---

## 5. CORE FEATURE THREE: CONTEXTUAL TOKEN INTERACTIONS

### 5.1 Reliable token mention detection

Detect and render interactive inline token pills inside chat messages **only** for:
1. **Explicit cashtags:** `$SOL`, `$BONK`, `$JUP`, `$USDC`, etc. (`\$[A-Za-z][A-Za-z0-9]{1,9}`)
2. **Valid Solana mint addresses:** Verified base58 strings resolving to a Solana token.

Do **not** auto-link bare unprefixed English words (such as `ME`, `CAT`, `RAY`, `POP`, `WIF`) to prevent constant false positives in normal conversation.

### 5.2 Contextual token dashboard

Tapping any inline token pill or shared token card opens an overlay drawer/sheet **directly over the active conversation**:
- Mobile: smooth bottom sheet (`80–85%` viewport height, swipe or tap backdrop to dismiss).
- Desktop: clean right-side contextual panel or centered modal that preserves chat scroll position underneath.
- Displays: token header (logo, name, symbol, mint), live price + 24h delta, interactive chart, market cap, volume, liquidity (if available), plus direct **Buy**, **Sell**, and **Compare** buttons.
- Dismissing the dashboard returns the user to their exact scroll position in chat with zero route loss.

### 5.3 2-Token side-by-side comparison

Users can tap **Compare** from a token dashboard or inside Discover to compare **two tokens side by side** without losing chat context:
- Token names, logos, current prices, 24h % changes
- Market cap, 24h volume, available liquidity
- Normalized percentage-change comparison chart over the same timeframe
- Keep metrics focused and scannable for everyday users.

---

## 6. CORE FEATURE FOUR: PERSONAL AI AGENT (`@Rita`)

Every authenticated user can invoke `@Rita` inside private chats and group chats using natural language:

- `@Rita analyse $BONK`
- `@Rita find DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`
- `@Rita buy $10 of $BONK`
- `@Rita sell 50% of my $BONK`
- `@Rita show my balance`
- `@Rita send 0.1 SOL to @manuel`

### 6.1 Orchestration architecture

- Build a custom server-side orchestration layer in `services/ai/`.
- Default model: **Gemini 2.5 Flash** via `@google/genai` with strict structured function/tool calling. Keep the model adapter isolated so providers can be swapped without modifying business logic.
- **Security invariant:** The LLM is strictly a natural-language intent and parameter parser. It **never** holds keys, constructs raw transactions, queries another user's wallet, or executes trades. Every financial tool call is validated and built deterministically by backend TypeScript services and signed explicitly by the user via Privy.

### 6.2 Structured agent tools

Implement exactly these seven backend tools:

1. **`find_token`**
   - Input: `query` (symbol, name, or Solana mint address).
   - Output: Exact Solana mint, name, symbol, logo, CoinGecko ID, and current market snapshot. If multiple Solana tokens match an ambiguous symbol, return top candidates and ask the user to confirm before acting.
2. **`get_token_analysis`**
   - Input: `mint_address` (verified Solana mint).
   - Output: Live price, 24h/7d performance, market cap, volume, available liquidity, and recent historical range from CoinGecko. `@Rita` summarizes what the metrics mean plainly without giving financial advice or inventing unsupported claims.
3. **`get_wallet_balance`**
   - Input: `requester_user_id` (injected server-side from verified Privy session — never trusted from LLM input).
   - Output: User's Solana public address, SOL balance, SPL token holdings, and USD values via CoinGecko. In group chats, response is saved with `visible_to_user_id = requester_user_id`.
4. **`prepare_buy_token`**
   - Input: `mint_address`, `amount`, `amount_unit` (`usd` | `sol` | `usdc`), `input_mint` (optional).
   - **Default USD spend rule:** When a user writes `buy $10 of $BONK` without naming a payment asset, check their wallet balances: spend `USDC` if they hold enough; otherwise convert `$10` to `SOL` using CoinGecko's live SOL/USD price (retaining a small SOL buffer of `0.01 SOL` for network fees). If neither suffices, explain the exact shortfall clearly.
   - Output: Validated Jupiter swap quote, expected output, price impact, slippage, fees, `expires_at` (25 seconds), and an interactive **Confirm Swap** card (private to requester in group chats).
5. **`prepare_sell_token`**
   - Input: `mint_address`, `amount` or `percentage` (`1–100`), `output_mint` (defaults to `USDC` or `SOL`).
   - Calculates exact raw token amount from the user's actual on-chain balance and returns a **Confirm Swap** preview card with 25-second quote expiry.
6. **`prepare_send_token`**
   - Input: `token_mint` (or native `SOL`), `amount`, `recipient_username`.
   - Resolves `@recipient_username` server-side to internal user ID and verified Solana address, checks sender balance + fee reserve + recipient Associated Token Account (ATA) rent requirement, and returns a **Confirm Transfer** preview card.
7. **`get_transaction_status`**
   - Input: `transaction_id` or `signature` (scoped to `requester_user_id`).
   - Verifies real on-chain status (`pending`, `confirmed`, `failed`, `expired`) via Solana RPC.

### 6.3 Strict agent guardrails

`@Rita` must **never**:
- Guess a contract address or silently substitute a token.
- Fabricate a quote, balance, or transaction confirmation.
- Access another user's wallet or treat another group member's message as authorization.
- Execute a transaction without explicit user button click + Privy signature.
- Request seed phrases or private keys.

---

## 7. CORE FEATURE FIVE: EMBEDDED SOLANA WALLETS (PRIVY)

- Every user automatically gets a dedicated embedded **Solana Mainnet** wallet via Privy upon onboarding (`createOnLogin: 'users-without-wallets'`).
- Never build custom key storage. Never store plaintext private keys or seed phrases in Supabase or logs.
- Maintain a verified `wallets` record linking `user_id`, `privy_wallet_id`, `public_address`, and `network = 'solana-mainnet'`.
- On every financial API route, verify `authenticated_user_id === wallet.user_id` server-side.
- Fetch SOL balances, SPL token accounts, and recent transaction history via `SOLANA_RPC_URL` (Helius / QuickNode), enriched with CoinGecko USD prices.

### 7.1 Wallet tab interface

Display in plain, approachable language:
- Total portfolio USD value (with clear indication if any minor token lacks price data)
- SOL balance & SPL token holdings list (tapping any token opens its contextual dashboard)
- **Deposit** modal (copyable Solana address + QR code + Solana Mainnet warning)
- **Withdraw** form (external Solana destination address, asset selector, amount/Max, validation, explicit preview + Privy signing)
- Recent transaction history with Solana Explorer links

---

## 8. CORE FEATURE SIX: BUYING & SELLING TOKENS (JUPITER)

- **Network:** Solana Mainnet.
- **Swap engine:** Jupiter Swap API (inspect official current Jupiter Swap API documentation before coding; build all quote and swap-transaction calls in `services/jupiter/`).

### 8.1 Exact 4-step signing & execution loop

Do **not** attempt silent backend signing. Implement this exact flow for every buy and sell:

1. **Quote & preview (Backend):** User requests a buy/sell via `@Rita` or the contextual token dashboard. Backend validates balance and mints, fetches a Jupiter quote, and returns a preview card displaying token, mint, input amount, expected output, price impact, slippage tolerance, estimated network fee, and a **25-second quote expiry countdown** (with a **Refresh Quote** button if expired).
2. **Unsigned transaction build (Backend):** When the user taps **Confirm**, the backend requests the serialized unsigned swap transaction from Jupiter for the user's verified public address and returns it to the client.
3. **Client-side Privy signing (Frontend):** The frontend signs and broadcasts the transaction using Privy's Solana embedded wallet hook (`useSignAndSendTransaction` / current Privy Solana SDK equivalent).
4. **On-chain verification & receipt (Backend):** The frontend sends the returned transaction signature to `/api/transactions/verify`. The backend confirms finalization on Solana RPC, updates the `transactions` audit record, and posts a verified transaction receipt card in the conversation (or shows a clear error state if failed/expired/rejected).

---

## 9. CORE FEATURE SEVEN: SENDING TOKENS LIKE MESSAGES

Users can send SOL or supported SPL tokens to any Rita user by `@username` inside a chat (e.g., `@Rita send 0.1 SOL to @manuel` or via a quick **Send** action in the chat composer).

### 9.1 Server-side username resolution & SPL ATA handling

- Resolve `@username` strictly server-side against `profiles` + `wallets`. Never trust a recipient wallet address sent from the client for a username transfer.
- **SPL Token Account (ATA) safety:** When sending an SPL token (e.g., USDC or BONK) to a user who has never held that token before, the backend transaction builder MUST prepend `createAssociatedTokenAccountIdempotentInstruction` (from `@solana/spl-token`) with the sender as fee payer.
- Calculate and display both the Solana network fee and any one-time ATA creation rent (~0.00204 SOL) transparently on the confirmation preview card before signing.
- Execute via the same 4-step loop: Backend builds unsigned transfer tx -> User confirms & signs via Privy -> Backend verifies on-chain confirmation -> System inserts a native **Payment Sent / Received** message card into the conversation linked to the verified signature and Solana Explorer URL.

### 9.2 External withdrawals

- Available exclusively from the **Wallet** tab (never executed silently from casual chat text).
- Validate Solana base58 destination address, verify non-zero amount within available balance (preserving rent/fee buffer), display a clear confirmation review screen, sign via Privy, verify on-chain, and record in `transactions`.

---

## 10. USER INTERFACE & DESIGN SYSTEM

### 10.1 Design philosophy

Minimal, calm, modern, editorial, and consumer-friendly. Use CoinGecko as a reference for clear market presentation without copying its layout or turning Rita into a dense pro trading terminal.

### 10.2 Color system

**Light mode (default):**
- Primary background: Milky white (`#FAFAF8`)
- Supporting surfaces / cards: Soft white (`#FFFFFF`) and warm light grey (`#F2F3F0`)
- Primary accent: Restrained botanical/market green (`#1F8A5B` / hover `#18704A`)
- Text: Near-black (`#181A19`) and deep muted grey (`#5C6360`)
- Borders: Subtle hairline grey (`#E5E7E3`)

**Dark mode:**
- Primary background: Muted ash charcoal (`#1C1E1D`) — never pure harsh `#000000`
- Supporting surfaces: Soft dark ash (`#242725` / `#2C302E`)
- Primary accent: Muted sage green (`#34A873`)
- Text: Soft white (`#F2F4F2`) and muted ash (`#9CA39F`)
- Borders: Subtle dark grey (`#343936`)

**Explicit exclusions:**
- No gold accents, no neon glows, no aggressive black terminal backgrounds, no heavy gradients, no excessive drop shadows, no decorative animation clutter.

### 10.3 Typography & motion

- Clean modern sans-serif (e.g., `Inter` or `Plus Jakarta Sans`).
- Apply `tabular-nums` (`font-variant-numeric: tabular-nums`) to all prices, percentages, balances, and timestamps.
- Restraint in motion: crisp, lightweight transitions (`150–220ms`) for opening/closing token sheets, expanding comparison cards, and revealing transaction confirmation states.

### 10.4 Responsive layout & 4-tab navigation

Design **mobile-first** with a proper adaptive desktop layout (split-pane chat list + active thread + optional right contextual token drawer on desktop; bottom tab bar on mobile):

1. **Chats** *(default landing tab)*: Private & group threads, unread badges, search, New Chat, New Group.
2. **Discover**: CoinGecko token search, trending Solana tokens, contract address lookup, watchlists, and 2-token Compare tool.
3. **Wallet**: Portfolio overview, SOL & SPL holdings, Deposit, Withdraw, and transaction history.
4. **Profile**: User card (`@username`, display name, bio), Friends / Contacts list, friend requests, theme toggle (Light / Ash Dark), and sign out.

---

## 11. TECHNICAL ARCHITECTURE

| Layer | Technology |
| :--- | :--- |
| **Development environment** | Google Antigravity |
| **Framework** | Next.js (App Router) + TypeScript |
| **Styling & UI** | Tailwind CSS + accessible primitives (Radix / shadcn-style headless components) |
| **Authentication & Embedded Wallets** | Privy (`@privy-io/react-auth`, `@privy-io/server-auth`) |
| **Database & Real-time Messaging** | Supabase PostgreSQL + Supabase Realtime |
| **Market Data** | CoinGecko REST API (`services/coingecko/`) with server caching & client polling |
| **AI Agent (`@Rita`)** | Gemini 2.5 Flash (`@google/genai`) with structured tool calling (`services/ai/`) |
| **Blockchain & RPC** | Solana Mainnet (`@solana/web3.js`, `@solana/spl-token`) via Helius/QuickNode RPC |
| **Swap Execution** | Jupiter Swap API (`services/jupiter/`) |
| **Deployment** | Vercel + GitHub |

### 11.1 Project structure

```text
rita/
├── app/
│   ├── (auth)/login/
│   ├── onboarding/
│   ├── (main)/
│   │   ├── chats/
│   │   ├── discover/
│   │   ├── wallet/
│   │   └── profile/
│   └── api/
│       ├── auth/sync/
│       ├── users/
│       ├── friends/
│       ├── conversations/
│       ├── messages/
│       ├── tokens/
│       ├── wallet/
│       ├── agent/
│       └── transactions/
├── components/
│   ├── messaging/
│   ├── tokens/
│   ├── wallet/
│   ├── agent/
│   ├── transactions/
│   └── shared/
├── services/
│   ├── coingecko/
│   ├── ai/
│   ├── privy/
│   ├── jupiter/
│   ├── solana/
│   └── messaging/
├── lib/
│   ├── auth/
│   ├── validation/
│   ├── security/
│   └── database/
├── types/
├── hooks/
├── supabase/migrations/
├── tests/
├── .env.example
├── README.md
└── package.json
```

---

## 12. DATABASE DESIGN (SUPABASE POSTGRESQL)

All database writes from authenticated actions run through server-side Next.js API routes verified with Privy tokens (using Supabase service-role client on the server with strict authorization checks), while Supabase Realtime subscriptions stream scoped conversation updates safely.

Core tables:

- **`profiles`**: `id (uuid PK)`, `privy_user_id (text UNIQUE NOT NULL)`, `username (text UNIQUE NOT NULL)`, `display_name (text)`, `avatar_color (text)`, `biography (text)`, `created_at`
- **`wallets`**: `id (uuid PK)`, `user_id (uuid FK -> profiles.id UNIQUE)`, `provider (text DEFAULT 'privy')`, `provider_wallet_id (text)`, `public_address (text UNIQUE NOT NULL)`, `network (text DEFAULT 'solana-mainnet')`, `created_at`
- **`friendships`**: `id (uuid PK)`, `requester_id (uuid FK)`, `recipient_id (uuid FK)`, `status ('pending' | 'accepted' | 'declined')`, `created_at`
- **`conversations`**: `id (uuid PK)`, `type ('private' | 'group')`, `title (text)`, `created_by (uuid FK)`, `created_at`
- **`conversation_members`**: `id (uuid PK)`, `conversation_id (uuid FK)`, `user_id (uuid FK)`, `role ('admin' | 'member')`, `joined_at`
- **`messages`**: `id (uuid PK)`, `conversation_id (uuid FK)`, `sender_id (uuid FK nullable for @Rita)`, `message_type ('text' | 'token_share' | 'agent_response' | 'tx_preview' | 'tx_receipt')`, `content (text)`, `metadata (jsonb)`, `visible_to_user_id (uuid FK nullable — NULL = public to conversation, UUID = private ephemeral/agent card visible ONLY to that user)`, `reply_to_message_id (uuid FK nullable)`, `created_at`
- **`token_watchlists`**: `id (uuid PK)`, `user_id (uuid FK)`, `token_mint (text)`, `network (text DEFAULT 'solana-mainnet')`, `created_at`
- **`transactions`**: `id (uuid PK)`, `user_id (uuid FK)`, `conversation_id (uuid FK nullable)`, `transaction_type ('buy' | 'sell' | 'p2p_transfer' | 'withdrawal')`, `input_mint (text)`, `output_mint (text)`, `amount_in (numeric)`, `amount_out (numeric nullable)`, `recipient_user_id (uuid FK nullable)`, `destination_address (text nullable)`, `transaction_signature (text UNIQUE nullable)`, `status ('quoted' | 'pending' | 'confirmed' | 'failed' | 'expired' | 'rejected')`, `error_message (text nullable)`, `created_at`, `updated_at`
- **`agent_actions`**: `id (uuid PK)`, `user_id (uuid FK)`, `conversation_id (uuid FK)`, `tool_name (text)`, `input_parameters (jsonb)`, `execution_status (text)`, `created_at`

Add foreign keys, composite indexes (`messages(conversation_id, created_at)`, `conversation_members(user_id, conversation_id)`, `profiles(lower(username))`), and Row Level Security policies protecting all tables.

---

## 13. IMPLEMENTATION STRATEGY (VERTICAL SLICES)

Build in strict vertical slices — each phase must connect real UI to real backend services and pass verification before advancing.

- **Phase 1: Foundation & Unified Auth** — Next.js + Tailwind design system (Light + Ash Dark themes), Supabase schema migrations, Privy login + automatic embedded Solana wallet creation, `@username` onboarding, and 4-tab responsive shell.
- **Phase 2: Social & Real-Time Messaging** — User search, Friends requests/list, Private & Group chats, Supabase Realtime message sync, and `visible_to_user_id` filtering.
- **Phase 3: CoinGecko Market Intelligence & Contextual UX** — `services/coingecko/` (REST + tier handling + caching), Discover tab (search, trending, mint lookup, watchlist), `$TICKER` & mint inline pills in chat, contextual token overlay dashboard with polled live updates, and 2-token side-by-side comparison.
- **Phase 4: Wallet Interface** — Solana RPC balance + SPL holdings service (`services/solana/`), CoinGecko USD portfolio pricing, Wallet tab, Deposit QR/address, and Transaction history.
- **Phase 5: `@Rita` AI Agent** — `services/ai/` with Gemini structured tool calling (`find_token`, `get_token_analysis`, `get_wallet_balance`, `get_transaction_status`), `@Rita` mention detection in private & group chats, and private-reply enforcement in groups.
- **Phase 6: Jupiter Swaps (Buy & Sell)** — `services/jupiter/`, `prepare_buy_token` & `prepare_sell_token`, 25s quote expiry preview card, Privy client-side signing, backend on-chain verification, and chat receipt cards.
- **Phase 7: Peer-to-Peer Transfers & Withdrawals** — Server-side `@username` resolution, SOL & SPL transfers with `createAssociatedTokenAccountIdempotentInstruction`, native payment chat cards, incoming payment toasts, and Wallet tab external withdrawals.
- **Phase 8: Testing, Hardening & Vercel Deployment** — End-to-end verification of Journeys A–I, security audit, error state polish, README/env docs, and live Vercel deployment.

---

## 14. DEFINITION OF DONE (JOURNEYS A–I)

Rita is complete only when all nine journeys work end-to-end against real services:

- **Journey A (Social):** User signs in via Privy, claims `@username`, receives embedded Solana wallet automatically, adds a friend, and exchanges real-time messages.
- **Journey B (Discovery):** User searches a token or pastes a Solana mint in Discover, inspects live CoinGecko data, and shares it into a chat.
- **Journey C (Contextual Analysis):** Recipient taps `$BONK` / shared card, inspects the overlay dashboard + chart, compares 2 tokens side-by-side, and dismisses back to the exact chat scroll position.
- **Journey D (`@Rita` Analysis):** User tags `@Rita analyse $BONK` in chat and receives a grounded analysis built from real CoinGecko metrics.
- **Journey E (Buy):** User triggers `@Rita buy $2 of $BONK` (or taps Buy on the token sheet), sees an exact preview with 25s quote timer, signs via Privy, and receives a verified Solana receipt card.
- **Journey F (Sell):** User triggers `@Rita sell 50% of my $BONK`, reviews preview, signs via Privy, and receives on-chain confirmation.
- **Journey G (P2P Transfer):** User runs `@Rita send 0.01 SOL to @friend` (or an SPL token to a friend with no prior ATA), signs via Privy, and both users see a verified native payment card in chat.
- **Journey H (Withdrawal):** User withdraws funds to an external Solana address from the Wallet tab and gets a verified receipt.
- **Journey I (Group Isolation):** Multiple users chat in a group, invoke `@Rita` independently, see public analyses together, and never see or access another member's private balance, trade preview, or wallet.

---

## 15. DEVELOPMENT RULES FOR GOOGLE ANTIGRAVITY

1. **Inspect official docs first:** Before writing code for CoinGecko, Privy Solana embedded wallets, Jupiter Swap API, Supabase Realtime, or `@google/genai`, inspect their current official APIs and SDK versions. Do not guess endpoints or use deprecated SDK patterns.
2. **Zero secrets in client code:** Never expose `COINGECKO_API_KEY`, `PRIVY_APP_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, or `GEMINI_API_KEY` to the browser.
3. **Never fake financial results:** Automated tests may mock external services, but production UI must never fabricate balances, quotes, or confirmed transaction receipts.
4. **Keep Vercel compatibility strict:** No persistent stateful WebSockets or local filesystem writes in Next.js API routes.
5. **Maintain live status tracking:** Report progress clearly at each slice using: `Completed`, `In progress`, `Blocked`, `Requires external credentials`, or `Not yet implemented`.
6. **Begin immediately:** Inspect the workspace, verify official SDK compatibility, create a concise Phase 1–8 checklist, and start implementing Phase 1 right away.
