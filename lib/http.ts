import 'server-only';

/** Route Handlers don't get Server Actions' built-in Origin check. */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export const jsonError = (error: string, status: number, code?: string) => Response.json({ error, code }, { status });

/**
 * Wraps an async generator of events as an NDJSON streaming response with heartbeats
 * (so proxies don't drop idle connections). onCancel runs if the client disconnects.
 */
export function ndjsonResponse<T>(iter: AsyncGenerator<T>, heartbeat: T, onCancel: () => Promise<unknown> | void): Response {
  const enc = new TextEncoder();
  const line = (e: T) => enc.encode(`${JSON.stringify(e)}\n`);
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  const shutdown = () => {
    closed = true;
    clearInterval(timer);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      timer = setInterval(() => {
        if (!closed) controller.enqueue(line(heartbeat));
      }, 15_000);
    },
    async pull(controller) {
      try {
        const { value, done } = await iter.next();
        if (done) {
          shutdown();
          controller.close();
          return;
        }
        if (!closed) controller.enqueue(line(value));
      } catch (err) {
        shutdown();
        controller.error(err);
      }
    },
    async cancel() {
      shutdown();
      await onCancel();
      await iter.return(undefined as never);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

/** RFC 6266 / 5987 Content-Disposition that survives non-ASCII table names. */
export function attachment(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
