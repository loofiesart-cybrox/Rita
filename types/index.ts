export type MessageType =
  | 'text'
  | 'token_share'
  | 'agent_response'
  | 'tx_preview'
  | 'tx_receipt';

export type FriendshipStatus = 'pending' | 'accepted' | 'declined';

export type ConversationType = 'private' | 'group';

export type ConversationRole = 'admin' | 'member';

export type TransactionType = 'buy' | 'sell' | 'p2p_transfer' | 'withdrawal';

export type TransactionStatus =
  | 'quoted'
  | 'pending'
  | 'confirmed'
  | 'failed'
  | 'expired'
  | 'rejected';

export interface Profile {
  id: string;
  privy_user_id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  biography: string;
  created_at: string;
}

export interface PublicProfile {
  id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  biography: string;
}

export interface WalletRecord {
  id: string;
  user_id: string;
  provider: string;
  provider_wallet_id: string | null;
  public_address: string;
  network: string;
  created_at: string;
}

export interface FriendshipRecord {
  id: string;
  requester_id: string;
  recipient_id: string;
  status: FriendshipStatus;
  created_at: string;
  requester?: PublicProfile;
  recipient?: PublicProfile;
}

export interface ConversationMemberRecord {
  id: string;
  conversation_id: string;
  user_id: string;
  role: ConversationRole;
  last_read_at: string;
  joined_at: string;
  profile?: PublicProfile;
}

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  title: string | null;
  created_by: string | null;
  created_at: string;
  members: ConversationMemberRecord[];
  last_message: MessageRecord | null;
  unread_count: number;
}

export interface LaunchpadDetails {
  graduationPercentage: number | null;
  completed: boolean | null;
  completedAt?: string | null;
  migratedDestinationPoolAddress?: string | null;
}

export interface TokenSnapshot {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  coingeckoId: string | null;
  network: 'solana';
  decimals: number | null;
  priceUsd: number | null;
  change24h: number | null;
  change7d?: number | null;
  marketCapUsd: number | null;
  fdvUsd?: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  lastUpdated: string;
  gtScore?: number | null;
  gtVerified?: boolean | null;
  top10HoldersPct?: number | null;
  isNsfw?: boolean | null;
  description?: string | null;
  launchpadDetails?: LaunchpadDetails | null;
  isBondingCurve?: boolean;
  topPoolAddress?: string | null;
}

export interface MarketChartPoint {
  timestamp: number;
  priceUsd: number;
}

export interface TokenChartData {
  mint: string;
  days: '1' | '7' | '30';
  points: MarketChartPoint[];
  lastUpdated: string;
}

export interface OhlcCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type TechnicalBias = 'Bullish' | 'Neutral' | 'Bearish';

export interface TokenTechnicalAnalysis {
  mint: string;
  symbol: string;
  name: string;
  coingeckoId?: string | null;
  priceUsd: number | null;
  change24h: number | null;
  change7d: number | null;
  marketCapUsd: number | null;
  fdvUsd?: number | null;
  volume24hUsd: number | null;
  liquidityUsd?: number | null;
  supportZone: { low: number; high: number } | null;
  resistanceZone: { low: number; high: number } | null;
  ma7d: number | null;
  rsi14: number | null;
  bias: TechnicalBias;
  bullets: string[];
  candles: OhlcCandle[];
  lastUpdated: string;
  gtScore?: number | null;
  gtVerified?: boolean | null;
  top10HoldersPct?: number | null;
  isNsfw?: boolean | null;
  launchpadDetails?: LaunchpadDetails | null;
  isBondingCurve?: boolean;
}

export interface DiscussedTokenItem {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  coingeckoId?: string | null;
  mentionCount: number;
  lastMentionedAt: string;
  priceUsd: number | null;
  change24h: number | null;
}

export interface TokenComparisonPayload {
  tokenA: TokenSnapshot;
  tokenB: TokenSnapshot;
  chartA: TokenChartData | null;
  chartB: TokenChartData | null;
}

export interface JupiterTokenAudit {
  mintAuthorityDisabled: boolean | null;
  freezeAuthorityDisabled: boolean | null;
  topHoldersPercentage: number | null;
  isSus: boolean;
}

export interface TokenSafetyInfo {
  mint: string;
  isVerified: boolean | null;
  organicScore: number | null;
  audit: JupiterTokenAudit | null;
  warnings: string[];
  hasRiskFlag: boolean;
}

export interface SwapPreviewMetadata {
  kind: 'swap_preview';
  transactionId: string;
  action: 'buy' | 'sell';
  inputMint: string;
  inputSymbol: string;
  inputDecimals: number;
  inputAmountUi: string;
  inputAmountRaw: string;
  outputMint: string;
  outputSymbol: string;
  outputDecimals: number;
  expectedOutputUi: string;
  expectedOutputRaw: string;
  priceImpactPct: number | null;
  slippageBps: number;
  estimatedFeeSol: number;
  signatureFeePayer?: string | null;
  isGasless?: boolean;
  hasTransaction?: boolean;
  orderErrorCode?: number | null;
  orderErrorMessage?: string | null;
  needsDeposit?: boolean;
  tokenSafety?: TokenSafetyInfo | null;
  quoteResponse: unknown;
  expiresAt: string;
  status: TransactionStatus;
}

export interface TransferPreviewMetadata {
  kind: 'transfer_preview';
  transactionId: string;
  transferKind: 'p2p_transfer' | 'withdrawal';
  mint: string;
  symbol: string;
  decimals: number;
  amountUi: string;
  amountRaw: string;
  recipientUserId?: string;
  recipientUsername?: string;
  destinationAddress?: string;
  requiresAtaCreation: boolean;
  ataRentSol: number;
  estimatedFeeSol: number;
  totalDebitSol?: number;
  expiresAt: string;
  status: TransactionStatus;
}

export interface TransactionReceiptMetadata {
  kind: 'tx_receipt';
  transactionId: string;
  transactionType: TransactionType;
  inputMint: string;
  inputSymbol: string;
  inputAmountUi: string;
  outputMint: string;
  outputSymbol: string;
  outputAmountUi: string | null;
  senderUsername?: string;
  recipientUserId?: string;
  recipientUsername?: string;
  status: TransactionStatus;
  confirmedAt: string;
}

export interface WalletTransactionItem {
  id: string;
  direction: 'sent' | 'received' | 'buy' | 'sell' | 'withdrawal';
  input_mint: string;
  output_mint: string;
  inputSymbol: string;
  outputSymbol: string;
  amount_in: number;
  amount_out: number | null;
  counterpartyUsername: string | null;
  networkFeeSol: number | null;
  status: TransactionStatus;
  transaction_signature: string | null;
  explorerUrl: string | null;
  created_at: string;
}

export interface TokenShareMetadata {
  kind: 'token_share';
  token: TokenSnapshot;
}

export interface ChatAttachment {
  path: string;
  mime_type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  width: number | null;
  height: number | null;
  signed_url?: string | null;
}

export interface AgentResponseMetadata {
  kind: 'agent_response';
  toolUsed?: string;
  token?: TokenSnapshot;
  candidates?: TokenSnapshot[];
  balances?: WalletPortfolio;
  analysis?: TokenTechnicalAnalysis;
  comparison?: TokenComparisonPayload;
  discussedTokens?: DiscussedTokenItem[];
}

export type MessageMetadata =
  | Record<string, unknown>
  | TokenShareMetadata
  | AgentResponseMetadata
  | SwapPreviewMetadata
  | TransferPreviewMetadata
  | TransactionReceiptMetadata;

export interface MessageRecord {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  message_type: MessageType;
  content: string;
  metadata: MessageMetadata;
  visible_to_user_id: string | null;
  reply_to_message_id: string | null;
  created_at: string;
  sender?: PublicProfile | null;
  reply_to?: {
    id: string;
    content: string;
    sender_username: string | null;
  } | null;
}

export interface WalletHolding {
  mint: string;
  symbol: string;
  name: string;
  logoUrl: string | null;
  decimals: number;
  rawBalance: string;
  uiBalance: number;
  priceUsd: number | null;
  valueUsd: number | null;
  change24h: number | null;
  isNativeSol: boolean;
}

export interface WalletPortfolio {
  publicAddress: string;
  network: 'solana-mainnet';
  totalUsdValue: number;
  hasUnpricedTokens: boolean;
  solBalance: number;
  holdings: WalletHolding[];
  lastUpdated: string;
}

export interface TransactionRecord {
  id: string;
  user_id: string;
  conversation_id: string | null;
  transaction_type: TransactionType;
  input_mint: string;
  output_mint: string;
  amount_in: number;
  amount_out: number | null;
  recipient_user_id: string | null;
  destination_address: string | null;
  transaction_signature: string | null;
  status: TransactionStatus;
  error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ============================================================================
// Rita Intelligence Research & Autopsy Layer
// ============================================================================

export type EvidenceClassification =
  | 'verified_fact'
  | 'inferred_pattern'
  | 'unavailable';

export type EvidenceConfidence = 'high' | 'medium' | 'low';

export interface EvidenceMeta {
  classification: EvidenceClassification;
  source: string;
  retrievedAt: string;
  confidence: EvidenceConfidence;
  limitations?: string;
}

export interface EvidencedValue<T> {
  value: T | null;
  evidence: EvidenceMeta;
}

export type RiskTier = 'Healthy' | 'Watch' | 'Risk';

export interface RiskFactor {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'unknown';
  detail: string;
  impact: number; // positive or negative point adjustment
  evidence: EvidenceMeta;
}

export interface RiskAssessment {
  score: number; // 0 - 100 (higher = healthier)
  tier: RiskTier;
  summary: string;
  factors: RiskFactor[];
  evidence: EvidenceMeta;
}

export interface AutopsyTimelineEvent {
  id: string;
  timestamp: string | null;
  title: string;
  description: string;
  category: 'launch' | 'liquidity' | 'price' | 'holders' | 'security';
  severity: 'info' | 'positive' | 'warning' | 'critical';
  evidence: EvidenceMeta;
}

export interface PoolSummary {
  address: string;
  name: string;
  dex: string;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  priceChange24h: number | null;
  buys24h: number | null;
  sells24h: number | null;
  createdAt: string | null;
}

export interface TokenHolderItem {
  rank: number;
  address: string;
  percentage: number | null;
  amount: number | null;
  label: string | null; // Only populated when explicitly provided by CoinGecko
  evidence: EvidenceMeta;
}

export interface HolderChartPoint {
  timestamp: number;
  count: number;
}

export interface TopTraderItem {
  address: string;
  label: string | null;
  boughtUsd: number | null;
  soldUsd: number | null;
  pnlUsd: number | null;
  tradesCount: number | null;
  evidence: EvidenceMeta;
}

export interface TokenTradeItem {
  txHash: string | null;
  timestamp: string;
  kind: 'buy' | 'sell' | 'unknown';
  volumeUsd: number | null;
  priceUsd: number | null;
  tokenAmount: number | null;
  makerAddress: string | null;
  poolAddress: string | null;
}

export interface MintSecurityInfo {
  isMintAccount: boolean | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: string | null;
  decimals: number | null;
  gtScore: number | null;
  gtVerified: boolean | null;
  isNsfw: boolean | null;
  honeypotSignal: 'none_detected' | 'elevated_risk' | 'unavailable';
  evidence: EvidenceMeta;
}

export interface TokenAutopsyReport {
  mint: string;
  chain: 'solana';
  snapshot: TokenSnapshot;
  risk: RiskAssessment;
  overview: {
    chart24h: MarketChartPoint[];
    ohlcv: OhlcCandle[];
    holdersCount: EvidencedValue<number>;
    launchpadStatus: EvidencedValue<LaunchpadDetails>;
    description: EvidencedValue<string>;
  };
  autopsyTimeline: AutopsyTimelineEvent[];
  holders: {
    top10Pct: EvidencedValue<number>;
    totalHolders: EvidencedValue<number>;
    developerHoldingsPct: EvidencedValue<number>;
    topHolders: EvidencedValue<TokenHolderItem[]>;
    holdersChart: EvidencedValue<HolderChartPoint[]>;
  };
  liquidityAndFlow: {
    totalLiquidityUsd: EvidencedValue<number>;
    volume24hUsd: EvidencedValue<number>;
    pools: EvidencedValue<PoolSummary[]>;
    topTraders: EvidencedValue<TopTraderItem[]>;
    buySellPressure: EvidencedValue<{
      buys24h: number;
      sells24h: number;
      buyRatioPct: number;
    }>;
  };
  security: MintSecurityInfo;
  activity: {
    recentTrades: EvidencedValue<TokenTradeItem[]>;
    capitalFlowSummary: EvidencedValue<string>;
  };
  generatedAt: string;
  wsEligible: boolean;
}

export interface LiveStreamUpdate {
  type: 'status' | 'price' | 'trade' | 'ohlcv' | 'pool_stats' | 'new_token';
  mint: string;
  timestamp: string;
  source: 'CoinGecko Pro WS' | 'CoinGecko REST Cache';
  data: {
    priceUsd?: number | null;
    change24h?: number | null;
    volume24hUsd?: number | null;
    liquidityUsd?: number | null;
    trade?: TokenTradeItem;
    ohlcv?: OhlcCandle;
  };
}

// ============================================================================
// Rita Discover (Multi-Asset Curated Discovery)
// ============================================================================

export type DiscoverAssetClass =
  | 'crypto'
  | 'stocks'
  | 'etfs'
  | 'commodities'
  | 'rwa';

export type DiscoverTab =
  | 'all'
  | DiscoverAssetClass
  | 'trending';

export type DiscoverRankingMode = 'trending' | 'movers' | 'new';

export type DiscoverCollection =
  | 'all'
  | 'most_traded'
  | 'deep_liquidity'
  | 'new_arrivals'
  | 'emerging_crypto'
  | 'stock_spotlight'
  | 'commodity_watch';

export interface DiscoverAssetStates {
  dataAvailable: boolean;
  tokenized: boolean;
  issuerVerified: boolean | null;
  solanaDeployed: boolean;
  jupiterTradable: boolean;
}

export interface DiscoverVettingSummary {
  qualified: boolean;
  riskTier?: RiskTier;
  riskScore?: number;
  whyTrending?: string;
  issuer?: string | null;
  venueOrStructure?: string | null;
  backingNote?: string | null;
  dataLimitation?: string | null;
  evidence: EvidenceMeta;
}

export interface DiscoverAssetCard {
  id: string;
  mint: string | null;
  coingeckoId: string | null;
  rwaId?: string | null;
  symbol: string;
  name: string;
  logoUrl: string | null;
  assetClass: DiscoverAssetClass;
  chain?: string | null;
  priceUsd: number | null;
  change24h: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  listedAt?: string | null;
  states: DiscoverAssetStates;
  vetting: DiscoverVettingSummary;
  snapshot?: TokenSnapshot;
}
