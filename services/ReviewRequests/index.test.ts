import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import mongoose from 'mongoose';
import Inscription from '../../models/Inscription.js';
import Review from '../../models/Review/index.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { issueReviewToken, submitReview } from '../Reviews/index.js';
import {
  applyEmailEvents,
  getRequestSummary,
  listRequests,
  optOutByToken,
  runReviewRequestBatch,
  sendReviewRequestNow,
} from './index.js';
import type { ReviewRequestEmail, ReviewRequestSender } from './types.js';

let stopDb: () => Promise<void>;
before(async () => {
  stopDb = await startTestDb();
  await Promise.all([Inscription.init(), Review.init()]);
});
after(async () => stopDb());
beforeEach(async () => {
  await Promise.all([Inscription.deleteMany({}), Review.deleteMany({})]);
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-10T13:30:00Z');
const daysAgo = (days: number, from = NOW) => new Date(from.getTime() - days * DAY);

let counter = 0;
const paid = (overrides: Record<string, unknown> = {}) => {
  counter += 1;
  return Inscription.create({
    nombre: 'Lucía',
    apellido: 'Pérez',
    email: `lucia${counter}@example.com`,
    celular: '3815551234',
    courseId: 'course-uuid',
    courseTitle: 'Curso Online de Modista',
    coursePrice: 20900,
    paymentStatus: 'paid',
    paymentDate: daysAgo(10),
    accessEmailStatus: 'accepted',
    ...overrides,
  });
};

const recorder = (fail = false) => {
  const sent: ReviewRequestEmail[] = [];
  const send: ReviewRequestSender = async (email) => {
    if (fail) throw new Error('smtp down');
    sent.push(email);
  };
  return { sent, send };
};

const requestOf = async (id: unknown) => (await Inscription.findById(id).lean())?.reviewRequest;

// ---- who gets the first email ----

test('only paid buyers who got their access email, between 7 days and a year ago, are asked', async () => {
  const eligible = await paid();
  await paid({ paymentStatus: 'pending' });
  await paid({ paymentStatus: 'partial' });
  await paid({ accessEmailStatus: 'failed' });
  await paid({ accessEmailStatus: undefined });
  await paid({ paymentDate: daysAgo(3) });
  await paid({ paymentDate: daysAgo(400) });
  const { sent, send } = recorder();

  const result = await runReviewRequestBatch({ now: NOW, limit: 50, send });

  assert.deepEqual(result, { sent: 1, reminders: 0, failed: 0 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].inscriptionId, String(eligible._id));
  assert.equal(sent[0].kind, 'first');
  assert.equal(sent[0].nombre, 'Lucía');
  assert.match(sent[0].token, /^[a-f0-9]{64}$/);
  const request = await requestOf(eligible._id);
  assert.equal(request?.status, 'sent');
  assert.deepEqual(request?.sentAt, NOW);
});

test('nobody gets the same email twice, not even with two runs at the same time', async () => {
  for (let i = 0; i < 5; i += 1) await paid();
  const { sent, send } = recorder();

  await Promise.all([
    runReviewRequestBatch({ now: NOW, limit: 50, send }),
    runReviewRequestBatch({ now: NOW, limit: 50, send }),
  ]);
  await runReviewRequestBatch({ now: new Date(NOW.getTime() + DAY), limit: 50, send });

  assert.equal(sent.length, 5);
  assert.equal(new Set(sent.map((email) => email.inscriptionId)).size, 5);
});

test('a person with several courses gets at most one email per day', async () => {
  await paid({ email: 'ana@example.com', courseId: 'a' });
  await paid({ email: 'ana@example.com', courseId: 'b' });
  const { sent, send } = recorder();

  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  assert.equal(sent.length, 1);
  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  assert.equal(sent.length, 1);
  await runReviewRequestBatch({ now: new Date(NOW.getTime() + DAY), limit: 50, send });
  assert.equal(sent.length, 2);
});

test('the limit caps each run', async () => {
  for (let i = 0; i < 4; i += 1) await paid();
  const { sent, send } = recorder();

  await runReviewRequestBatch({ now: NOW, limit: 3, send });
  assert.equal(sent.length, 3);
});

test('a failed send is retried on later days, three attempts in total', async () => {
  const inscription = await paid();
  const failing = recorder(true).send;

  assert.deepEqual(await runReviewRequestBatch({ now: NOW, limit: 50, send: failing }), { sent: 0, reminders: 0, failed: 1 });
  assert.equal((await requestOf(inscription._id))?.status, 'failed');
  // Same day: no retry.
  assert.equal((await runReviewRequestBatch({ now: new Date(NOW.getTime() + 60 * 60 * 1000), limit: 50, send: failing })).failed, 0);
  await runReviewRequestBatch({ now: new Date(NOW.getTime() + DAY), limit: 50, send: failing });
  await runReviewRequestBatch({ now: new Date(NOW.getTime() + 2 * DAY), limit: 50, send: failing });
  assert.equal((await requestOf(inscription._id))?.attempts, 3);

  const { sent, send } = recorder();
  await runReviewRequestBatch({ now: new Date(NOW.getTime() + 3 * DAY), limit: 50, send });
  assert.equal(sent.length, 0);
});

test('a run stops after 5 failures in a row (bad credentials, provider down)', async () => {
  for (let i = 0; i < 8; i += 1) await paid();
  assert.equal((await runReviewRequestBatch({ now: NOW, limit: 50, send: recorder(true).send })).failed, 5);
  assert.equal(await Inscription.countDocuments({ 'reviewRequest.status': { $exists: false } }), 3);
});

test('a send left in "sending" by a crash is taken again by a later run', async () => {
  const stuck = await paid({ reviewRequest: { status: 'sending', claimedAt: new Date(NOW.getTime() - 60 * 60 * 1000), attempts: 1 } });
  const fresh = await paid({ reviewRequest: { status: 'sending', claimedAt: new Date(NOW.getTime() - 60 * 1000), attempts: 1 } });
  const { sent, send } = recorder();

  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  assert.deepEqual(sent.map((email) => email.inscriptionId), [String(stuck._id)]);
  assert.equal((await requestOf(fresh._id))?.status, 'sending');
});

test('a bounce or opt-out that arrives while sending is not overwritten', async () => {
  const inscription = await paid();
  const send: ReviewRequestSender = async (email) => {
    await applyEmailEvents([{ inscriptionId: email.inscriptionId, type: 'opted_out', at: NOW }]);
  };

  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  assert.equal((await requestOf(inscription._id))?.status, 'opted_out');
});

test('an email that opted out or bounced is never asked again, for any course', async () => {
  await paid({ email: 'ana@example.com', courseId: 'a', reviewRequest: { status: 'opted_out' } });
  await paid({ email: 'ana@example.com', courseId: 'b' });
  await paid({ email: 'beto@example.com', courseId: 'a', reviewRequest: { status: 'bounced' } });
  await paid({ email: 'beto@example.com', courseId: 'b' });
  const { sent, send } = recorder();

  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  assert.equal(sent.length, 0);
});

test('the same email written with other capitals is the same person (old inscriptions were not lowercased)', async () => {
  await paid({ email: 'Ana@Example.com', courseId: 'a', reviewRequest: { status: 'opted_out' } });
  await paid({ email: 'ana@example.com', courseId: 'b' });
  await paid({ email: 'beto@example.com', courseId: 'a' });
  await paid({ email: 'Beto@Example.com', courseId: 'b' });
  const { sent, send } = recorder();

  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  assert.deepEqual(sent.map(({ to }) => to.toLowerCase()), ['beto@example.com'], 'opt-out honored and one email per day');
});

// ---- reminder ----

test('one reminder 7 days later only if the link was not opened; never a second one', async () => {
  const quiet = await paid();
  const clicked = await paid();
  const { sent, send } = recorder();
  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  await Inscription.updateOne({ _id: clicked._id }, { $set: { 'reviewRequest.clickedAt': NOW } });

  await runReviewRequestBatch({ now: new Date(NOW.getTime() + 3 * DAY), limit: 50, send });
  assert.equal(sent.length, 2);

  const later = new Date(NOW.getTime() + 8 * DAY);
  assert.deepEqual(await runReviewRequestBatch({ now: later, limit: 50, send }), { sent: 0, reminders: 1, failed: 0 });
  assert.equal(sent[sent.length - 1]?.inscriptionId, String(quiet._id));
  assert.equal(sent[sent.length - 1]?.kind, 'reminder');
  assert.deepEqual((await requestOf(quiet._id))?.reminderSentAt, later);

  await runReviewRequestBatch({ now: new Date(NOW.getTime() + 30 * DAY), limit: 50, send });
  assert.equal(sent.length, 3);
});

test('no reminder after the person left the review', async () => {
  const inscription = await paid();
  const { sent, send } = recorder();
  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  await submitReview(sent[0].token, { rating: 5, comment: 'Muy buen curso, gracias.', avatarId: 'avatar-01' });

  await runReviewRequestBatch({ now: new Date(NOW.getTime() + 8 * DAY), limit: 50, send });
  assert.equal(sent.length, 1);
  assert.ok((await requestOf(inscription._id))?.reviewedAt);
});

// ---- manual send ----

test('the admin can send one by hand, even recent or without access tracking, and it is recorded', async () => {
  const inscription = await paid({ paymentDate: daysAgo(1), accessEmailStatus: undefined });
  const { sent, send } = recorder();

  assert.deepEqual(await sendReviewRequestNow(String(inscription._id), 'admin@example.com', { now: NOW, send }), { ok: true });
  assert.equal(sent.length, 1);
  const request = await requestOf(inscription._id);
  assert.equal(request?.status, 'sent');
  assert.equal(request?.sentBy, 'admin@example.com');

  // A manual send blocks the automatic one.
  await runReviewRequestBatch({ now: new Date(NOW.getTime() + 10 * DAY), limit: 50, send });
  assert.equal(sent.filter((email) => email.kind === 'first').length, 1);
});

test('manual send refuses an email that opted out or bounced on another course', async () => {
  await paid({ email: 'ana@example.com', courseId: 'a', reviewRequest: { status: 'opted_out' } });
  const other = await paid({ email: 'ana@example.com', courseId: 'b' });
  const { sent, send } = recorder();

  assert.deepEqual(await sendReviewRequestNow(String(other._id), 'a', { now: NOW, send }), { ok: false, reason: 'not_allowed' });
  assert.equal(sent.length, 0);
});

test('manual send refuses unpaid, opted-out, reviewed or unknown inscriptions', async () => {
  const { send } = recorder();
  const pending = await paid({ paymentStatus: 'pending' });
  const optedOut = await paid({ reviewRequest: { status: 'opted_out' } });
  const reviewed = await paid({ reviewRequest: { status: 'sent', reviewedAt: NOW } });

  assert.deepEqual(await sendReviewRequestNow(String(pending._id), 'a', { now: NOW, send }), { ok: false, reason: 'not_allowed' });
  assert.deepEqual(await sendReviewRequestNow(String(optedOut._id), 'a', { now: NOW, send }), { ok: false, reason: 'not_allowed' });
  assert.deepEqual(await sendReviewRequestNow(String(reviewed._id), 'a', { now: NOW, send }), { ok: false, reason: 'not_allowed' });
  assert.deepEqual(await sendReviewRequestNow(String(new mongoose.Types.ObjectId()), 'a', { now: NOW, send }), { ok: false, reason: 'not_found' });
  assert.deepEqual(await sendReviewRequestNow('nope', 'a', { now: NOW, send }), { ok: false, reason: 'not_found' });
});

test('a send stuck in "sending" can be retried by hand only after 15 minutes', async () => {
  const inscription = await paid({ reviewRequest: { status: 'sending', claimedAt: daysAgo(0, new Date(NOW.getTime() - 5 * 60 * 1000)) } });
  const { send } = recorder();

  assert.deepEqual(await sendReviewRequestNow(String(inscription._id), 'a', { now: NOW, send }), { ok: false, reason: 'not_allowed' });
  const later = new Date(NOW.getTime() + 20 * 60 * 1000);
  assert.deepEqual(await sendReviewRequestNow(String(inscription._id), 'a', { now: later, send }), { ok: true });
});

test('a failed manual send is reported and left as failed', async () => {
  const inscription = await paid();
  assert.deepEqual(await sendReviewRequestNow(String(inscription._id), 'a', { now: NOW, send: recorder(true).send }), {
    ok: false,
    reason: 'send_failed',
  });
  assert.equal((await requestOf(inscription._id))?.status, 'failed');
});

test('a failed manual resend never makes the cron send the first email again', async () => {
  const inscription = await paid({ reviewRequest: { status: 'sent', sentAt: daysAgo(3), attempts: 1 } });
  await sendReviewRequestNow(String(inscription._id), 'a', { now: NOW, send: recorder(true).send });

  const { sent, send } = recorder();
  for (const days of [1, 2, 8]) await runReviewRequestBatch({ now: new Date(NOW.getTime() + days * DAY), limit: 10, send });
  assert.equal(sent.length, 0);
});

test('manual send refuses an opted-out email written with other capitals', async () => {
  await paid({ email: 'ANA@example.com', courseId: 'a', reviewRequest: { status: 'bounced' } });
  const other = await paid({ email: 'ana@example.com', courseId: 'b' });
  assert.deepEqual(await sendReviewRequestNow(String(other._id), 'a', { now: NOW, send: recorder().send }), { ok: false, reason: 'not_allowed' });
});

// ---- opt-out and provider events ----

test('opting out with the link token stops every future email', async () => {
  const inscription = await paid();
  const token = (await issueReviewToken(String(inscription._id)))!;

  assert.equal(await optOutByToken(token), true);
  assert.equal((await requestOf(inscription._id))?.status, 'opted_out');
  assert.equal(await optOutByToken('f'.repeat(64)), false);
  assert.equal(await optOutByToken('bad'), false);
});

test('provider events fill the funnel: first time only, and bounces or complaints stop the emails', async () => {
  const a = await paid();
  const b = await paid();
  const c = await paid();
  const { send } = recorder();
  await runReviewRequestBatch({ now: NOW, limit: 50, send });
  const later = new Date(NOW.getTime() + 60 * 1000);

  const applied = await applyEmailEvents([
    { inscriptionId: String(a._id), type: 'delivered', at: NOW },
    { inscriptionId: String(a._id), type: 'opened', at: NOW },
    { inscriptionId: String(a._id), type: 'opened', at: later },
    { inscriptionId: String(a._id), type: 'clicked', at: later },
    { inscriptionId: String(b._id), type: 'bounced', at: NOW },
    { inscriptionId: String(c._id), type: 'opted_out', at: NOW },
    { inscriptionId: 'not-an-id', type: 'opened', at: NOW },
  ]);

  assert.equal(applied, 6);
  const first = await requestOf(a._id);
  assert.deepEqual(first?.deliveredAt, NOW);
  assert.deepEqual(first?.openedAt, NOW);
  assert.deepEqual(first?.clickedAt, later);
  assert.equal(first?.status, 'sent');
  assert.equal((await requestOf(b._id))?.status, 'bounced');
  assert.equal((await requestOf(c._id))?.status, 'opted_out');
});

test('a late "delivered" never brings back an email that bounced or opted out', async () => {
  const inscription = await paid({ reviewRequest: { status: 'opted_out' } });
  await applyEmailEvents([{ inscriptionId: String(inscription._id), type: 'delivered', at: NOW }]);
  assert.equal((await requestOf(inscription._id))?.status, 'opted_out');
});

// ---- admin tab ----

test('the summary counts the funnel and who can still be asked, per course', async () => {
  await paid(); // eligible
  await paid({ courseId: 'other' }); // eligible, other course
  const asked = await paid({ paymentDate: daysAgo(20) });
  const { sent, send } = recorder();
  await sendReviewRequestNow(String(asked._id), 'admin', { now: NOW, send });
  await applyEmailEvents([
    { inscriptionId: String(asked._id), type: 'delivered', at: NOW },
    { inscriptionId: String(asked._id), type: 'opened', at: NOW },
    { inscriptionId: String(asked._id), type: 'clicked', at: NOW },
  ]);
  await submitReview(sent[0].token, { rating: 5, comment: 'Muy buen curso, gracias.', avatarId: 'avatar-01' });

  assert.deepEqual(await getRequestSummary({ now: NOW, courseId: 'course-uuid' }), {
    eligible: 1,
    sending: 0,
    sent: 1,
    failed: 0,
    bounced: 0,
    optedOut: 0,
    delivered: 1,
    opened: 1,
    clicked: 1,
    reminded: 0,
    reviewed: 1,
  });
  assert.equal((await getRequestSummary({ now: NOW })).eligible, 2);
});

test('the list shows each person with their state, and never the link token', async () => {
  await paid();
  const asked = await paid({ nombre: 'Ana', apellido: 'Gómez' });
  await sendReviewRequestNow(String(asked._id), 'admin', { now: NOW, send: recorder().send });

  const eligible = await listRequests({ status: 'eligible', page: 1, limit: 10 }, NOW);
  assert.equal(eligible.total, 1);
  assert.equal(eligible.items[0].status, null);

  const sentList = await listRequests({ status: 'sent', page: 1, limit: 10 }, NOW);
  assert.equal(sentList.total, 1);
  assert.equal(sentList.items[0].buyerName, 'Ana Gómez');
  assert.equal(sentList.items[0].sentBy, 'admin');
  assert.equal(JSON.stringify(sentList).includes('token'), false);
});
