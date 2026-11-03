import { z } from 'zod';
import { getSession, poolId } from '@/lib/auth/session';
import { RunQueryRequestSchema, type QueryEvent } from '@/lib/query/types';
import { splitStatements, SplitError } from '@/lib/query/split-statements';
import { runBatch } from '@/lib/query/execute';
import { cancelQuery, countRunning, isRunning } from '@/lib/query/registry';

const MAX_BODY_BYTES = 2_000_000;
const MAX_CONCURRENT_PER_SESSION = 3;
const HEARTBEAT_MS = 15_000;

const json = (body: unknown, status: number) => Response.json(body, { status });

/** Route Handlers don't get Server Actions' built-in Origin check. */
function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: 'Forbidden' }, 403);
  if (!req.headers.get('content-type')?.includes('application/json')) {
    return json({ error: 'Expected JSON' }, 415);
  }
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return json({ error: 'Query too large' }, 413);
  }

  const cfg = await getSession();
  if (!cfg) return json({ error: 'Not connected', code: 'UNAUTHENTICATED' }, 401);

  const parsed = RunQueryRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return json({ error: 'Invalid request', fieldErrors: z.flattenError(parsed.error).fieldErrors }, 400);
  }
  const body = parsed.data;

  let statements: string[];
  try {
    statements = splitStatements(body.sql);
  } catch (e) {
    if (e instanceof SplitError) return json({ error: e.message, code: 'PARSE' }, 400);
    throw e;
  }
  if (statements.length === 0) return json({ error: 'No statements to run' }, 400);

  const owner = poolId(cfg);
  if (isRunning(body.queryId)) return json({ error: 'Duplicate queryId' }, 409);
  if (countRunning(owner) >= MAX_CONCURRENT_PER_SESSION) {
    return json({ error: `Max ${MAX_CONCURRENT_PER_SESSION} concurrent queries`, code: 'BUSY' }, 429);
  }

  const iter = runBatch({
    queryId: body.queryId,
    cfg,
    ownerPoolId: owner,
    database: body.database,
    statements,
    readOnly: body.readOnly,
    maxRows: body.maxRows,
    timeoutMs: body.timeoutMs,
    stopOnError: body.stopOnError,
  });

  const enc = new TextEncoder();
  const line = (e: QueryEvent) => enc.encode(`${JSON.stringify(e)}\n`);
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  const shutdown = () => {
    closed = true;
    clearInterval(heartbeat);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(line({ type: 'heartbeat' }));
      }, HEARTBEAT_MS);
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
      // client disconnected / aborted fetch
      shutdown();
      await cancelQuery(body.queryId);
      await iter.return(undefined); // runs the generator's finally → destroys connection
    },
  });

  req.signal.addEventListener('abort', () => void cancelQuery(body.queryId), { once: true });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no', // tell nginx not to buffer
    },
  });
}
