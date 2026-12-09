import Inscription from '../../models/Inscription.js';
import { logger } from '../logger.js';
import { issueReviewToken } from '../Reviews/index.js';
import {
  FIRST_REQUEST_AFTER_DAYS,
  MAX_ATTEMPTS,
  MAX_CONSECUTIVE_FAILURES,
  MAX_PURCHASE_AGE_DAYS,
  ONE_EMAIL_PER_HOURS,
  REMINDER_AFTER_DAYS,
  STUCK_SENDING_MINUTES,
} from './config.js';
import type {
  BatchOptions,
  BatchResult,
  EmailEvent,
  ManualSendResult,
  RequestKind,
  RequestList,
  RequestListQuery,
  RequestRow,
  RequestSummary,
  ReviewRequestSender,
} from './types.js';

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const TOKEN = /^[a-f0-9]{64}$/;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const before = (now: Date, ms: number) => new Date(now.getTime() - ms);
const underMaxAttempts = { 'reviewRequest.attempts': { $not: { $gte: MAX_ATTEMPTS } } };

/**
 * Paid buyers whose access email was accepted, 7 days to a year ago, without a review, and never asked —
 * or whose last attempt failed on an earlier day, or got stuck in `sending` (the function died mid-send).
 */
/** Retries are only for a first email that never went out: a failed manual resend must not trigger another one. */
const neverSent = { ...underMaxAttempts, 'reviewRequest.sentAt': { $exists: false } };

const eligibleFilter = (now: Date, skipEmails: string[]) => ({
  paymentStatus: 'paid',
  accessEmailStatus: 'accepted',
  paymentDate: { $lte: before(now, FIRST_REQUEST_AFTER_DAYS * DAY), $gte: before(now, MAX_PURCHASE_AGE_DAYS * DAY) },
  'reviewRequest.reviewedAt': { $exists: false },
  email: { $nin: skipEmails },
  $or: [
    { 'reviewRequest.status': { $exists: false } },
    { 'reviewRequest.status': 'failed', 'reviewRequest.claimedAt': { $lte: before(now, ONE_EMAIL_PER_HOURS * HOUR) }, ...neverSent },
    { 'reviewRequest.status': 'sending', 'reviewRequest.claimedAt': { $lte: before(now, STUCK_SENDING_MINUTES * MINUTE) }, ...neverSent },
  ],
});

/** Asked once, 7+ days ago, never opened the link nor reviewed, and not reminded yet. */
const reminderFilter = (now: Date, skipEmails: string[]) => ({
  paymentStatus: 'paid',
  'reviewRequest.status': 'sent',
  'reviewRequest.sentAt': { $lte: before(now, REMINDER_AFTER_DAYS * DAY) },
  'reviewRequest.clickedAt': { $exists: false },
  'reviewRequest.reviewedAt': { $exists: false },
  'reviewRequest.reminderSentAt': { $exists: false },
  email: { $nin: skipEmails },
});

/** Emails that actually went out within the window, by any course. */
const recentlySent = (now: Date) => {
  const since = before(now, ONE_EMAIL_PER_HOURS * HOUR);
  return [{ 'reviewRequest.sentAt': { $gte: since } }, { 'reviewRequest.reminderSentAt': { $gte: since } }];
};

/**
 * Old inscriptions kept the email as typed (`Ana@x.com` and `ana@x.com` are one person): every query that compares
 * emails ignores case, or an opt-out on one spelling would not stop the other.
 */
const SAME_EMAIL = { locale: 'en', strength: 2 } as const;

/** Emails never to write again: they opted out or bounced on any course. */
const blockedEmails = () => Inscription.distinct('email', { 'reviewRequest.status': { $in: ['opted_out', 'bounced'] } });

const emailsToSkip = async (now: Date): Promise<string[]> => {
  const [blocked, recent] = await Promise.all([blockedEmails(), Inscription.distinct('email', { $or: recentlySent(now) })]);
  return [...blocked, ...recent];
};

interface Claimed {
  _id: unknown;
  email: string;
  nombre: string;
  courseTitle: string;
}

/**
 * Another course of the same person was emailed in the window, or is being sent right now by a parallel run:
 * this claim steps back (both may step back; the person is then asked the next day).
 */
const hasSameDayClash = async (claimed: Claimed, now: Date): Promise<boolean> => {
  const inFlight = { 'reviewRequest.status': 'sending', 'reviewRequest.claimedAt': { $gt: before(now, STUCK_SENDING_MINUTES * MINUTE) } };
  return Boolean(
    await Inscription.exists({ _id: { $ne: claimed._id }, email: claimed.email, $or: [...recentlySent(now), inFlight] }).collation(SAME_EMAIL)
  );
};

const deliver = async (claimed: Claimed, kind: RequestKind, send: ReviewRequestSender): Promise<boolean> => {
  const inscriptionId = String(claimed._id);
  try {
    const token = await issueReviewToken(inscriptionId);
    if (!token) return false;
    await send({ inscriptionId, to: claimed.email, nombre: claimed.nombre, courseTitle: claimed.courseTitle, token, kind });
    return true;
  } catch (error) {
    logger.error('review_request.send_failed', { inscriptionId, kind, error: error instanceof Error ? error.name : 'unknown' });
    return false;
  }
};

/** Closes a first request only if it is still ours: a bounce or opt-out that arrived meanwhile wins. */
const finishFirstRequest = (claimed: Claimed, ok: boolean, now: Date) =>
  Inscription.updateOne(
    { _id: claimed._id, 'reviewRequest.status': 'sending' },
    { $set: ok ? { 'reviewRequest.status': 'sent', 'reviewRequest.sentAt': now } : { 'reviewRequest.status': 'failed' } }
  );

const CLAIMED_FIELDS = 'email nombre courseTitle';

/** Shared loop state: emails to skip, totals, and failures in a row. */
interface RunState {
  skip: string[];
  result: BatchResult;
  failuresInARow: number;
}

const canContinue = ({ result, failuresInARow }: RunState, limit: number) =>
  failuresInARow < MAX_CONSECUTIVE_FAILURES && result.sent + result.reminders + result.failed < limit;

const record = (state: RunState, ok: boolean, kind: RequestKind) => {
  if (!ok) {
    state.result.failed += 1;
    state.failuresInARow += 1;
    return;
  }
  state.failuresInARow = 0;
  if (kind === 'first') state.result.sent += 1;
  else state.result.reminders += 1;
};

const sendReminders = async ({ now, limit, send }: BatchOptions, state: RunState): Promise<void> => {
  while (canContinue(state, limit)) {
    // Claiming = stamping the reminder: a reminder is never sent twice, even if it fails.
    const claimed = await Inscription.findOneAndUpdate(
      reminderFilter(now, state.skip),
      { $set: { 'reviewRequest.reminderSentAt': now } },
      { sort: { 'reviewRequest.sentAt': 1, _id: 1 }, new: true, projection: CLAIMED_FIELDS, collation: SAME_EMAIL }
    ).lean<Claimed>();
    if (!claimed) return;
    state.skip.push(claimed.email);

    if (await hasSameDayClash(claimed, now)) {
      await Inscription.updateOne({ _id: claimed._id }, { $unset: { 'reviewRequest.reminderSentAt': 1 } });
      continue;
    }
    record(state, await deliver(claimed, 'reminder', send), 'reminder');
  }
};

const sendFirstRequests = async ({ now, limit, send }: BatchOptions, state: RunState): Promise<void> => {
  while (canContinue(state, limit)) {
    const claimed = await Inscription.findOneAndUpdate(
      eligibleFilter(now, state.skip),
      { $set: { 'reviewRequest.status': 'sending', 'reviewRequest.claimedAt': now }, $inc: { 'reviewRequest.attempts': 1 } },
      { sort: { paymentDate: 1, _id: 1 }, new: true, projection: CLAIMED_FIELDS, collation: SAME_EMAIL }
    ).lean<Claimed>();
    if (!claimed) return;
    state.skip.push(claimed.email);

    if (await hasSameDayClash(claimed, now)) {
      await Inscription.updateOne(
        { _id: claimed._id },
        { $unset: { 'reviewRequest.status': 1, 'reviewRequest.claimedAt': 1 }, $inc: { 'reviewRequest.attempts': -1 } }
      );
      continue;
    }
    const ok = await deliver(claimed, 'first', send);
    await finishFirstRequest(claimed, ok, now);
    record(state, ok, 'first');
  }
};

/**
 * One run of the cron: reminders first, then first requests, up to `limit` emails.
 * Each inscription is claimed atomically before sending, so parallel runs never send the same email twice,
 * and a person gets at most one email per window whatever the course. Five failures in a row stop the run.
 */
export const runReviewRequestBatch = async (options: BatchOptions): Promise<BatchResult> => {
  const state: RunState = { skip: await emailsToSkip(options.now), result: { sent: 0, reminders: 0, failed: 0 }, failuresInARow: 0 };
  await sendReminders(options, state);
  await sendFirstRequests(options, state);
  logger.info('review_request.batch', state.result);
  return state.result;
};

/**
 * Admin "send now" for one inscription: no waiting days nor access-email check, but never to an email
 * that opted out or bounced (on any course), nor after a review, nor while another send is in flight.
 */
export const sendReviewRequestNow = async (
  inscriptionId: string,
  sentBy: string,
  { now, send }: { now: Date; send: ReviewRequestSender }
): Promise<ManualSendResult> => {
  if (!OBJECT_ID.test(inscriptionId)) return { ok: false, reason: 'not_found' };

  const stuckBefore = before(now, STUCK_SENDING_MINUTES * MINUTE);
  const claimed = await Inscription.findOneAndUpdate(
    {
      _id: inscriptionId,
      paymentStatus: 'paid',
      email: { $nin: await blockedEmails() },
      'reviewRequest.reviewedAt': { $exists: false },
      $or: [
        { 'reviewRequest.status': { $exists: false } },
        { 'reviewRequest.status': { $in: ['sent', 'failed'] } },
        { 'reviewRequest.status': 'sending', 'reviewRequest.claimedAt': { $not: { $gt: stuckBefore } } },
      ],
    },
    {
      $set: { 'reviewRequest.status': 'sending', 'reviewRequest.claimedAt': now, 'reviewRequest.sentBy': sentBy },
      $inc: { 'reviewRequest.attempts': 1 },
    },
    { new: true, projection: CLAIMED_FIELDS, collation: SAME_EMAIL }
  ).lean<Claimed>();
  if (!claimed) {
    return { ok: false, reason: (await Inscription.exists({ _id: inscriptionId })) ? 'not_allowed' : 'not_found' };
  }

  const ok = await deliver(claimed, 'first', send);
  await finishFirstRequest(claimed, ok, now);
  return ok ? { ok: true } : { ok: false, reason: 'send_failed' };
};

/** "No quiero recibir más": from the link token; true if the token exists. */
export const optOutByToken = async (token: string): Promise<boolean> => {
  if (!TOKEN.test(token)) return false;
  const { matchedCount } = await Inscription.updateOne({ 'reviewRequest.token': token }, { $set: { 'reviewRequest.status': 'opted_out' } });
  return matchedCount > 0;
};

const FIRST_TIME_FIELD = { delivered: 'deliveredAt', opened: 'openedAt', clicked: 'clickedAt' } as const;

/** Provider events: dates are kept the first time only; bounces and complaints stop every future email. */
export const applyEmailEvents = async (events: EmailEvent[]): Promise<number> => {
  let applied = 0;
  for (const event of events) {
    if (!OBJECT_ID.test(event.inscriptionId)) continue;
    applied += 1;
    if (event.type === 'bounced' || event.type === 'opted_out') {
      // A complaint is final; a bounce never overwrites it.
      const filter = event.type === 'bounced' ? { 'reviewRequest.status': { $ne: 'opted_out' } } : {};
      await Inscription.updateOne({ _id: event.inscriptionId, ...filter }, { $set: { 'reviewRequest.status': event.type } });
      continue;
    }
    const field = `reviewRequest.${FIRST_TIME_FIELD[event.type]}`;
    await Inscription.updateOne({ _id: event.inscriptionId, [field]: { $exists: false } }, { $set: { [field]: event.at } });
  }
  return applied;
};

const countIf = (condition: unknown) => ({ $sum: { $cond: [condition, 1, 0] } });
const statusIs = (status: string) => countIf({ $eq: ['$reviewRequest.status', status] });
const hasDate = (field: string) => countIf({ $gt: [`$reviewRequest.${field}`, null] });

/** Funnel of the "Envíos de mails" tab, for one course or all. */
export const getRequestSummary = async ({ now, courseId }: { now: Date; courseId?: string }): Promise<RequestSummary> => {
  const course = courseId ? { courseId } : {};
  const [eligible, [funnel]] = await Promise.all([
    blockedEmails().then((blocked) => Inscription.countDocuments({ ...course, ...eligibleFilter(now, blocked) }).collation(SAME_EMAIL)),
    Inscription.aggregate<Omit<RequestSummary, 'eligible'>>([
      { $match: { ...course, 'reviewRequest.status': { $exists: true } } },
      {
        $group: {
          _id: null,
          sending: statusIs('sending'),
          sent: statusIs('sent'),
          failed: statusIs('failed'),
          bounced: statusIs('bounced'),
          optedOut: statusIs('opted_out'),
          delivered: hasDate('deliveredAt'),
          opened: hasDate('openedAt'),
          clicked: hasDate('clickedAt'),
          reminded: hasDate('reminderSentAt'),
          reviewed: hasDate('reviewedAt'),
        },
      },
      { $project: { _id: 0 } },
    ]),
  ]);
  const empty = { sending: 0, sent: 0, failed: 0, bounced: 0, optedOut: 0, delivered: 0, opened: 0, clicked: 0, reminded: 0, reviewed: 0 };
  return { eligible, ...empty, ...funnel };
};

/** Subfields only: naming the parent `reviewRequest` could bring the link token back. */
const ROW_FIELDS = [
  'nombre apellido email courseId courseTitle paymentDate',
  ...['status', 'sentBy', 'sentAt', 'deliveredAt', 'openedAt', 'clickedAt', 'reminderSentAt', 'reviewedAt'].map((field) => `reviewRequest.${field}`),
].join(' ');

interface RowSource {
  _id: unknown;
  nombre: string;
  apellido: string;
  email: string;
  courseId: string;
  courseTitle: string;
  paymentDate?: Date;
  reviewRequest?: Partial<Record<'sentBy' | 'status', string> & Record<'sentAt' | 'deliveredAt' | 'openedAt' | 'clickedAt' | 'reminderSentAt' | 'reviewedAt', Date>>;
}

const toRow = ({ reviewRequest: request = {}, ...inscription }: RowSource): RequestRow => ({
  inscriptionId: String(inscription._id),
  buyerName: `${inscription.nombre} ${inscription.apellido}`.trim(),
  email: inscription.email,
  courseId: inscription.courseId,
  courseTitle: inscription.courseTitle,
  paymentDate: inscription.paymentDate ?? null,
  status: (request.status as RequestRow['status']) ?? null,
  sentBy: request.sentBy ?? null,
  sentAt: request.sentAt ?? null,
  deliveredAt: request.deliveredAt ?? null,
  openedAt: request.openedAt ?? null,
  clickedAt: request.clickedAt ?? null,
  reminderSentAt: request.reminderSentAt ?? null,
  reviewedAt: request.reviewedAt ?? null,
});

/** One page of people in a state, for the "Envíos de mails" tab. */
export const listRequests = async ({ status, courseId, page, limit }: RequestListQuery, now: Date): Promise<RequestList> => {
  const byStatus =
    status === 'eligible'
      ? eligibleFilter(now, await blockedEmails())
      : status === 'reviewed'
        ? { 'reviewRequest.reviewedAt': { $exists: true } }
        : { 'reviewRequest.status': status };
  const filter = { ...byStatus, ...(courseId ? { courseId } : {}) };
  const [rows, total] = await Promise.all([
    Inscription.find(filter).collation(SAME_EMAIL).select(ROW_FIELDS).sort({ paymentDate: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean<RowSource[]>(),
    Inscription.countDocuments(filter).collation(SAME_EMAIL),
  ]);
  return { items: rows.map(toRow), total };
};
