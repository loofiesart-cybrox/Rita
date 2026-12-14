import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  toSafeErrorResponse,
} from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { solanaAddressSchema } from '@/lib/validation';
import { getSolanaTokenByMint } from '@/services/coingecko';
import { coinGeckoWsRelay } from '@/services/coingecko/ws';
import type { LiveStreamUpdate } from '@/types';

export async function GET(
  req: Request,
  context: { params: Promise<{ mint: string }> }
) {
  try {
    const { profile } = await requireAuthenticatedUser(req);
    const rate = checkRateLimit(`token_stream:${profile.id}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many live stream connections.' },
        { status: 429 }
      );
    }

    const { mint } = await context.params;
    const cleanMint = solanaAddressSchema.parse(
      decodeURIComponent(mint || '')
    );

    const url = new URL(req.url);
    const poolAddress = url.searchParams.get('pool') || null;
    const coingeckoId = url.searchParams.get('cgId') || null;

    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        let lastWsEventAt = 0;

        const sendEvent = (payload: LiveStreamUpdate) => {
          if (closed) return;
          try {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
            );
          } catch {
            closed = true;
          }
        };

        const unsubscribe = coinGeckoWsRelay.subscribe(
          { mint: cleanMint, poolAddress, coingeckoId },
          (update) => {
            lastWsEventAt = Date.now();
            sendEvent(update);
          }
        );

        sendEvent({
          type: 'status',
          mint: cleanMint,
          timestamp: new Date().toISOString(),
          source: coinGeckoWsRelay.hasActiveWs()
            ? 'CoinGecko Pro WS'
            : 'CoinGecko REST Cache',
          data: {},
        });

        // Fallback cached REST tick every 15s only when WS has not delivered recent updates
        const fallbackInterval = setInterval(async () => {
          if (closed) return;
          if (Date.now() - lastWsEventAt < 12_000) return;
          try {
            const snap = await getSolanaTokenByMint(cleanMint);
            if (!snap || closed) return;
            sendEvent({
              type: 'price',
              mint: cleanMint,
              timestamp: snap.lastUpdated || new Date().toISOString(),
              source: coinGeckoWsRelay.hasActiveWs()
                ? 'CoinGecko Pro WS'
                : 'CoinGecko REST Cache',
              data: {
                priceUsd: snap.priceUsd,
                change24h: snap.change24h,
                volume24hUsd: snap.volume24hUsd,
                liquidityUsd: snap.liquidityUsd,
              },
            });
          } catch {
            // Keep stream alive silently on transient error
          }
        }, 15_000);

        const abortHandler = () => {
          if (closed) return;
          closed = true;
          clearInterval(fallbackInterval);
          unsubscribe();
          try {
            controller.close();
          } catch {
            // already closed
          }
        };

        req.signal.addEventListener('abort', abortHandler);
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (err) {
    return toSafeErrorResponse(err, 'Failed to open live token stream');
  }
}
