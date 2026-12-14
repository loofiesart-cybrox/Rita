/**
 * Vercel-safe Supabase Realtime Broadcast helper.
 * Uses Supabase's stateless HTTP Broadcast API so Next.js serverless routes
 * never open persistent WebSockets.
 */
export async function broadcastRealtimeEvent(
  topic: string,
  event: string,
  payload: Record<string, unknown>
): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return;

  try {
    const endpoint = `${url.replace(/\/$/, '')}/realtime/v1/api/broadcast`;
    await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            topic,
            event,
            payload,
          },
        ],
      }),
    });
  } catch (err) {
    console.warn(
      'Realtime broadcast skipped:',
      err instanceof Error ? err.message : err
    );
  }
}
