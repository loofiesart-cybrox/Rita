import { getCoinGeckoConfig } from '@/lib/coingecko-cache';
import type { LiveStreamUpdate } from '@/types';

const COINGECKO_WS_URL = 'wss://stream.coingecko.com/v1';

export interface WsSubscriptionTarget {
  mint: string;
  coingeckoId?: string | null;
  poolAddress?: string | null;
}

type StreamListener = (update: LiveStreamUpdate) => void;

interface ActiveSubscription {
  target: WsSubscriptionTarget;
  listeners: Set<StreamListener>;
}

class CoinGeckoWsRelay {
  private ws: WebSocket | null = null;
  private isOpen = false;
  private connecting = false;
  private subscriptions = new Map<string, ActiveSubscription>();
  private subscribedChannels = new Set<string>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;

  subscribe(
    target: WsSubscriptionTarget,
    listener: StreamListener
  ): () => void {
    let entry = this.subscriptions.get(target.mint);
    if (!entry) {
      entry = { target, listeners: new Set() };
      this.subscriptions.set(target.mint, entry);
    } else {
      // Merge newly discovered poolAddress / coingeckoId
      if (target.poolAddress && !entry.target.poolAddress) {
        entry.target.poolAddress = target.poolAddress;
      }
      if (target.coingeckoId && !entry.target.coingeckoId) {
        entry.target.coingeckoId = target.coingeckoId;
      }
    }

    entry.listeners.add(listener);
    this.ensureConnected();
    if (this.isOpen) {
      this.sendChannelSubscriptions(entry.target);
    }

    return () => {
      const current = this.subscriptions.get(target.mint);
      if (!current) return;
      current.listeners.delete(listener);
      if (current.listeners.size === 0) {
        this.subscriptions.delete(target.mint);
        this.sendChannelUnsubscriptions(current.target);
      }
      if (this.subscriptions.size === 0) {
        this.teardown();
      }
    };
  }

  hasActiveWs(): boolean {
    return this.isOpen;
  }

  private ensureConnected() {
    if (this.ws || this.connecting || this.subscriptions.size === 0) return;
    const { tier, apiKey } = getCoinGeckoConfig();
    if (tier !== 'pro' || !apiKey || typeof WebSocket === 'undefined') {
      return;
    }

    this.connecting = true;
    try {
      const url = `${COINGECKO_WS_URL}?x_cg_pro_api_key=${encodeURIComponent(apiKey)}`;
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.addEventListener('open', () => {
        this.connecting = false;
        this.isOpen = true;
        this.reconnectAttempts = 0;
        for (const sub of this.subscriptions.values()) {
          this.sendChannelSubscriptions(sub.target);
        }
      });

      socket.addEventListener('message', (event) => {
        this.handleMessage(String(event.data || ''));
      });

      socket.addEventListener('close', () => {
        this.connecting = false;
        this.isOpen = false;
        this.ws = null;
        this.subscribedChannels.clear();
        this.scheduleReconnect();
      });

      socket.addEventListener('error', () => {
        this.connecting = false;
        this.isOpen = false;
      });
    } catch {
      this.connecting = false;
      this.isOpen = false;
      this.ws = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer || this.subscriptions.size === 0) return;
    const delay = Math.min(30_000, 1500 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureConnected();
    }, delay);
  }

  private teardown() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.subscribedChannels.clear();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.isOpen = false;
    this.connecting = false;
  }

  private sendActionCable(command: 'subscribe' | 'unsubscribe', identifierObj: Record<string, unknown>) {
    if (!this.ws || !this.isOpen) return;
    const identifier = JSON.stringify(identifierObj);
    if (command === 'subscribe' && this.subscribedChannels.has(identifier)) return;
    if (command === 'unsubscribe' && !this.subscribedChannels.has(identifier)) return;

    try {
      this.ws.send(JSON.stringify({ command, identifier }));
      if (command === 'subscribe') {
        this.subscribedChannels.add(identifier);
      } else {
        this.subscribedChannels.delete(identifier);
      }
    } catch {
      // ignore send errors on closing socket
    }
  }

  private sendChannelSubscriptions(target: WsSubscriptionTarget) {
    // 1. Onchain Simple Token Price (Solana mint)
    this.sendActionCable('subscribe', {
      channel: 'OnchainSimpleTokenPrice',
      network_id: 'solana',
      token_addresses: [target.mint],
    });

    // 2. Simple Price (if CoinGecko coin ID is available)
    if (target.coingeckoId) {
      this.sendActionCable('subscribe', {
        channel: 'SimplePrice',
        coin_id: target.coingeckoId,
      });
    }

    // 3. Pool-level channels: Trades, OHLCV, Pool Stats
    if (target.poolAddress) {
      this.sendActionCable('subscribe', {
        channel: 'OnchainTrade',
        network_id: 'solana',
        pool_address: target.poolAddress,
      });
      this.sendActionCable('subscribe', {
        channel: 'OnchainOHLCV',
        network_id: 'solana',
        pool_address: target.poolAddress,
        interval: '1m',
      });
      this.sendActionCable('subscribe', {
        channel: 'OnchainPoolStats',
        network_id: 'solana',
        pool_address: target.poolAddress,
      });
    }
  }

  private sendChannelUnsubscriptions(target: WsSubscriptionTarget) {
    this.sendActionCable('unsubscribe', {
      channel: 'OnchainSimpleTokenPrice',
      network_id: 'solana',
      token_addresses: [target.mint],
    });
    if (target.coingeckoId) {
      this.sendActionCable('unsubscribe', {
        channel: 'SimplePrice',
        coin_id: target.coingeckoId,
      });
    }
    if (target.poolAddress) {
      this.sendActionCable('unsubscribe', {
        channel: 'OnchainTrade',
        network_id: 'solana',
        pool_address: target.poolAddress,
      });
      this.sendActionCable('unsubscribe', {
        channel: 'OnchainOHLCV',
        network_id: 'solana',
        pool_address: target.poolAddress,
        interval: '1m',
      });
      this.sendActionCable('unsubscribe', {
        channel: 'OnchainPoolStats',
        network_id: 'solana',
        pool_address: target.poolAddress,
      });
    }
  }

  private handleMessage(raw: string) {
    if (!raw) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (parsed.type === 'ping' || parsed.type === 'welcome' || parsed.type === 'confirm_subscription') {
      return;
    }

    const message = (parsed.message || parsed.data || parsed) as Record<string, unknown>;
    const identifierRaw = typeof parsed.identifier === 'string' ? parsed.identifier : '';
    let channel = '';
    let idObj: Record<string, unknown> = {};
    if (identifierRaw) {
      try {
        idObj = JSON.parse(identifierRaw) as Record<string, unknown>;
        channel = String(idObj.channel || '');
      } catch {
        // ignore
      }
    }

    const now = new Date().toISOString();

    for (const [mint, sub] of this.subscriptions.entries()) {
      const matchesToken =
        (Array.isArray(idObj.token_addresses) && idObj.token_addresses.includes(mint)) ||
        (sub.target.coingeckoId && idObj.coin_id === sub.target.coingeckoId) ||
        (sub.target.poolAddress && idObj.pool_address === sub.target.poolAddress) ||
        message.token_address === mint;

      if (!matchesToken) continue;

      let update: LiveStreamUpdate | null = null;

      if (channel === 'OnchainSimpleTokenPrice' || channel === 'SimplePrice') {
        const price = Number(message.p ?? message.usd ?? message.price_usd);
        const chg = message.p24h !== undefined ? Number(message.p24h) : undefined;
        if (Number.isFinite(price)) {
          update = {
            type: 'price',
            mint,
            timestamp: now,
            source: 'CoinGecko Pro WS',
            data: {
              priceUsd: price,
              change24h: Number.isFinite(chg) ? chg : undefined,
            },
          };
        }
      } else if (channel === 'OnchainTrade') {
        const vol = Number(message.vo ?? message.volume_in_usd);
        const px = Number(message.pt ?? message.price_usd);
        const kindRaw = String(message.ty || message.kind || '').toLowerCase();
        update = {
          type: 'trade',
          mint,
          timestamp: now,
          source: 'CoinGecko Pro WS',
          data: {
            priceUsd: Number.isFinite(px) ? px : undefined,
            trade: {
              txHash: typeof message.tx === 'string' ? message.tx : null,
              timestamp: now,
              kind: kindRaw === 'b' || kindRaw === 'buy' ? 'buy' : kindRaw === 's' || kindRaw === 'sell' ? 'sell' : 'unknown',
              volumeUsd: Number.isFinite(vol) ? vol : null,
              priceUsd: Number.isFinite(px) ? px : null,
              tokenAmount: null,
              makerAddress: typeof message.mk === 'string' ? message.mk : null,
              poolAddress: sub.target.poolAddress || null,
            },
          },
        };
      } else if (channel === 'OnchainPoolStats') {
        const liq = Number(message.lq ?? message.reserve_in_usd);
        const vol = Number(message.v24 ?? message.volume_24h_usd);
        update = {
          type: 'pool_stats',
          mint,
          timestamp: now,
          source: 'CoinGecko Pro WS',
          data: {
            liquidityUsd: Number.isFinite(liq) ? liq : undefined,
            volume24hUsd: Number.isFinite(vol) ? vol : undefined,
          },
        };
      } else if (channel === 'OnchainOHLCV') {
        const o = Number(message.o);
        const h = Number(message.h);
        const l = Number(message.l);
        const c = Number(message.c);
        const t = Number(message.t);
        if ([o, h, l, c].every(Number.isFinite)) {
          update = {
            type: 'ohlcv',
            mint,
            timestamp: now,
            source: 'CoinGecko Pro WS',
            data: {
              priceUsd: c,
              ohlcv: {
                timestamp: Number.isFinite(t) ? (t < 1e12 ? t * 1000 : t) : Date.now(),
                open: o,
                high: h,
                low: l,
                close: c,
              },
            },
          };
        }
      }

      if (update) {
        for (const listener of sub.listeners) {
          listener(update);
        }
      }
    }
  }
}

export const coinGeckoWsRelay = new CoinGeckoWsRelay();
