import assert from 'node:assert/strict';
import test from 'node:test';
import winston from 'winston';
import Transport from 'winston-transport';
import { WinstonTransport as AxiomTransport } from '@axiomhq/winston';
import { flushTransports, trackDeliveries } from './logger.js';

type Ingest = (dataset: string, events: unknown[]) => Promise<unknown>;

/** The real Axiom transport, with `ingest` replaced so nothing leaves the machine. */
const axiomTransport = (ingest: Ingest) => {
  const transport = new AxiomTransport({ token: 'xaat-test', dataset: 'test' });
  (transport as unknown as { client: { ingest: Ingest } }).client.ingest = ingest;
  trackDeliveries(transport);
  return transport;
};

const loggerWith = (transport: Transport) => winston.createLogger({ level: 'info', transports: [transport] });
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('sends every record written in the same tick in one ingest, without waiting for the 1 s timer', async () => {
  const batches: unknown[][] = [];
  const transport = axiomTransport(async (_dataset, events) => {
    batches.push(events);
    return {};
  });
  const log = loggerWith(transport);
  log.info('a');
  log.warn('b');
  log.error('c');

  assert.equal(await flushTransports([transport], 500), 'flushed');
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 3);
});

test('also waits for a delivery the transport timer already started', async () => {
  let earlierDone = false;
  const transport = axiomTransport(async () => {
    await later(60);
    earlierDone = true;
    return {};
  });
  loggerWith(transport).info('written during the enrollment');
  await later(5);
  (transport as unknown as { flush: () => void }).flush(); // what the 1 s timer does

  assert.equal(await flushTransports([transport], 500), 'flushed');
  assert.equal(earlierDone, true);
});

test('stops waiting at the cap when Axiom does not answer', async () => {
  let answer: (value: unknown) => void = () => undefined;
  const transport = axiomTransport(() => new Promise((resolve) => { answer = resolve; }));
  loggerWith(transport).info('enrollment.result');

  const started = Date.now();
  assert.equal(await flushTransports([transport], 30), 'timeout');
  assert.ok(Date.now() - started < 500);
  answer({}); // @axiomhq/js gives up after 20 s; release it so later tests start clean
});

test('does not call Axiom when nothing is waiting to be sent', async () => {
  let calls = 0;
  const transport = axiomTransport(async () => {
    calls += 1;
    return {};
  });

  assert.equal(await flushTransports([transport, new winston.transports.Console()], 500), 'flushed');
  assert.equal(calls, 0);
});

test('on Vercel, deliverLogs answers at once and hands the delivery to waitUntil', async () => {
  const contextKey = Symbol.for('@vercel/request-context');
  const handed: unknown[] = [];
  const globals = globalThis as Record<symbol, unknown>;
  globals[contextKey] = { get: () => ({ waitUntil: (promise: unknown) => handed.push(promise) }) };
  try {
    const { deliverLogs } = await import('./logger.js');
    await deliverLogs();
    assert.equal(handed.length, 1);
    assert.equal(typeof (handed[0] as Promise<unknown>).then, 'function');
  } finally {
    delete globals[contextKey];
  }
});
