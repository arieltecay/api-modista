import winston from 'winston';
import { WinstonTransport as AxiomTransport } from '@axiomhq/winston';
import { waitUntil } from '@vercel/functions';

const transports: winston.transport[] = [new winston.transports.Console()];

if (process.env.AXIOM_TOKEN) {
  transports.push(
    new AxiomTransport({
      dataset: process.env.AXIOM_DATASET || 'api-modista',
      token: process.env.AXIOM_TOKEN,
    })
  );
}

export const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.errors({ stack: true }),
    winston.format.timestamp(),
    winston.format.json()
  ),
  defaultMeta: { service: 'api-modista' },
  transports,
});

export const logError = (controllerName: string, error: Error, additionalInfo?: any) => {
    logger.error({
        controller: controllerName,
        message: error.message,
        stack: error.stack,
        ...additionalInfo
    });
};

interface BatchingTransport {
  flush: (callback?: () => void) => void;
  batch?: unknown[];
  client?: { ingest: (...args: unknown[]) => Promise<unknown> };
}

export type FlushOutcome = 'flushed' | 'timeout';

/** Ingests to Axiom that have not answered yet, including the ones the transport's own 1 s timer started. */
const inFlight = new Set<Promise<unknown>>();

/** Wraps the transport's client so every ingest it starts can be awaited before the function freezes. */
export const trackDeliveries = (transport: unknown): void => {
  const client = (transport as BatchingTransport).client;
  if (!client) return;
  const ingest = client.ingest.bind(client);
  client.ingest = (...args: unknown[]) => {
    const delivery = ingest(...args);
    inFlight.add(delivery);
    delivery.then(() => inFlight.delete(delivery), () => inFlight.delete(delivery));
    return delivery;
  };
};

for (const transport of transports) trackDeliveries(transport);

const isBatching = (transport: unknown): transport is BatchingTransport =>
  typeof (transport as BatchingTransport | undefined)?.flush === 'function';

/**
 * Sends what the batching transports (Axiom) still hold and waits, at most `timeoutMs`, for every ingest
 * in flight. Axiom sends its batch 1 s after the first record; on Vercel the function freezes once it
 * answers, so without this the batch is lost (the "TimeoutError" of `@axiomhq/js` seen in production).
 */
export const flushTransports = async (targets: unknown[], timeoutMs: number): Promise<FlushOutcome> => {
  // Winston hands each record to its transports on a later tick.
  await new Promise((resolve) => setImmediate(resolve));
  for (const transport of targets.filter(isBatching)) {
    if (!Array.isArray(transport.batch) || transport.batch.length > 0) transport.flush();
  }
  if (inFlight.size === 0) return 'flushed';

  const delivery = Promise.allSettled([...inFlight]).then((): FlushOutcome => 'flushed');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<FlushOutcome>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  const outcome = await Promise.race([delivery, cap]);
  clearTimeout(timer);
  // Past the cap the answer goes out anyway; Vercel keeps the function alive until the logs leave.
  if (outcome === 'timeout') waitUntil(delivery);
  return outcome;
};

const REQUEST_CONTEXT = Symbol.for('@vercel/request-context');

/** True inside a Vercel request that accepts `waitUntil` (the function stays alive after answering). */
const canWaitUntil = (): boolean => {
  const context = (globalThis as Record<symbol, { get?: () => { waitUntil?: unknown } } | undefined>)[REQUEST_CONTEXT];
  return typeof context?.get?.()?.waitUntil === 'function';
};

/**
 * Call before answering a request whose logs must reach Axiom. On Vercel with request context the logs
 * leave after the answer (no added latency); elsewhere it waits, capped at `timeoutMs`.
 */
export const deliverLogs = async (timeoutMs = 1000): Promise<void> => {
  if (canWaitUntil()) {
    waitUntil(flushTransports(logger.transports, 15_000));
    return;
  }
  await flushTransports(logger.transports, timeoutMs);
};
