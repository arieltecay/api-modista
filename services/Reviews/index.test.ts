import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import mongoose from 'mongoose';
import Inscription from '../../models/Inscription.js';
import Review from '../../models/Review/index.js';
import { listIndexKeys, startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import {
  buildDisplayName,
  getCourseReviews,
  getReviewInvitation,
  issueReviewToken,
  listReviewsForAdmin,
  moderateReview,
  submitReview,
} from './index.js';

let stopDb: () => Promise<void>;
before(async () => {
  stopDb = await startTestDb();
  await Promise.all([Inscription.init(), Review.init()]);
});
after(async () => stopDb());
beforeEach(async () => {
  await Promise.all([Inscription.deleteMany({}), Review.deleteMany({})]);
});

let counter = 0;
const createInscription = (overrides: Record<string, unknown> = {}) => {
  counter += 1;
  return Inscription.create({
    nombre: 'maría josé',
    apellido: 'gonzález',
    email: `maria${counter}@example.com`,
    celular: '3815551234',
    courseId: 'course-uuid',
    courseTitle: 'Curso Online de Modista',
    coursePrice: 20900,
    paymentStatus: 'paid',
    ...overrides,
  });
};

const validInput = { rating: 5, comment: 'Excelente curso, muy claro todo.', avatarId: 'avatar-03' };

const reviewFor = async (overrides: Record<string, unknown> = {}, input = validInput) => {
  const inscription = await createInscription(overrides);
  const token = await issueReviewToken(String(inscription._id));
  assert.ok(token);
  const result = await submitReview(token, input);
  assert.equal(result.ok, true);
  return result.ok ? result.review : undefined;
};

// ---- display name ----

test('the public name is the first name plus the initial of the surname', () => {
  assert.equal(buildDisplayName('maría josé', 'gonzález'), 'María G.');
  assert.equal(buildDisplayName('  ANA ', ''), 'Ana');
});

// ---- token ----

test('a token is issued only for paid inscriptions, and always the same one', async () => {
  const paid = await createInscription();
  const pending = await createInscription({ paymentStatus: 'pending' });
  const partial = await createInscription({ paymentStatus: 'partial' });

  const token = await issueReviewToken(String(paid._id));
  assert.match(token ?? '', /^[a-f0-9]{64}$/);
  assert.equal(await issueReviewToken(String(paid._id)), token);
  assert.equal(await issueReviewToken(String(pending._id)), null);
  assert.equal(await issueReviewToken(String(partial._id)), null);
  assert.equal(await issueReviewToken(String(new mongoose.Types.ObjectId())), null);
  assert.equal(await issueReviewToken('not-an-id'), null);
});

test('inscriptions without a token do not collide on the unique token index', async () => {
  await createInscription();
  await createInscription();
  assert.equal(await Inscription.countDocuments(), 2);
});

// ---- invitation ----

test('opening the link records the first click and shows the course and the public name', async () => {
  const inscription = await createInscription();
  const token = (await issueReviewToken(String(inscription._id)))!;

  const invitation = await getReviewInvitation(token);
  assert.deepEqual(invitation, {
    courseId: 'course-uuid',
    courseTitle: 'Curso Online de Modista',
    displayName: 'María G.',
    alreadyReviewed: false,
  });
  const firstClick = (await Inscription.findById(inscription._id))?.reviewRequest?.clickedAt;
  assert.ok(firstClick);

  await getReviewInvitation(token);
  assert.deepEqual((await Inscription.findById(inscription._id))?.reviewRequest?.clickedAt, firstClick);
});

test('an unknown token, or one whose payment was reverted, has no invitation', async () => {
  const inscription = await createInscription();
  const token = (await issueReviewToken(String(inscription._id)))!;
  await Inscription.updateOne({ _id: inscription._id }, { paymentStatus: 'pending' });

  assert.equal(await getReviewInvitation(token), null);
  assert.equal(await getReviewInvitation('f'.repeat(64)), null);
});

// ---- submit ----

test('a review starts pending, with the public name taken from the inscription', async () => {
  const review = await reviewFor();

  assert.equal(review?.status, 'pending');
  assert.equal(review?.displayName, 'María G.');
  assert.equal(review?.courseId, 'course-uuid');
  assert.deepEqual(review?.flags, []);
  const inscription = await Inscription.findById(review?.inscriptionId);
  assert.ok(inscription?.reviewRequest?.reviewedAt);
});

test('one review per inscription: the second one is rejected', async () => {
  const inscription = await createInscription();
  const token = (await issueReviewToken(String(inscription._id)))!;

  assert.equal((await submitReview(token, validInput)).ok, true);
  assert.deepEqual(await submitReview(token, validInput), { ok: false, reason: 'already_reviewed' });
  assert.equal((await getReviewInvitation(token))?.alreadyReviewed, true);
  assert.equal(await Review.countDocuments(), 1);
});

test('sending again repairs the "reviewed" mark if it was lost, so no reminder goes out', async () => {
  const inscription = await createInscription();
  const token = (await issueReviewToken(String(inscription._id)))!;
  assert.equal((await submitReview(token, validInput)).ok, true);
  await Inscription.updateOne({ _id: inscription._id }, { $unset: { 'reviewRequest.reviewedAt': 1 } });

  assert.deepEqual(await submitReview(token, validInput), { ok: false, reason: 'already_reviewed' });
  assert.ok((await Inscription.findById(inscription._id).lean())?.reviewRequest?.reviewedAt);
});

test('a review with insults or links is kept but flagged for the admin', async () => {
  const review = await reviewFor({}, { ...validInput, comment: 'Una estafa, vean www.spam.com' });
  assert.deepEqual(review?.flags, ['profanity', 'link']);
  assert.equal(review?.status, 'pending');
});

test('submitting with an unknown token creates nothing', async () => {
  assert.deepEqual(await submitReview('f'.repeat(64), validInput), { ok: false, reason: 'not_found' });
  assert.equal(await Review.countDocuments(), 0);
});

// ---- public listing ----

test('the course page shows only approved reviews, newest first, with their average', async () => {
  const first = await reviewFor({}, { ...validInput, rating: 4 });
  const second = await reviewFor({}, { ...validInput, rating: 5 });
  await reviewFor(); // pending
  const rejected = await reviewFor({}, { ...validInput, rating: 1 });
  await reviewFor({ courseId: 'other-course' });
  await moderateReview(String(first?._id), { status: 'approved' }, 'admin@example.com');
  await moderateReview(String(second?._id), { status: 'approved', adminReply: '¡Gracias!' }, 'admin@example.com');
  await moderateReview(String(rejected?._id), { status: 'rejected' }, 'admin@example.com');

  const result = await getCourseReviews('course-uuid', { page: 1, limit: 10 });

  assert.deepEqual(result.summary, { average: 4.5, count: 2 });
  assert.equal(result.total, 2);
  assert.deepEqual(
    result.items.map((item) => [item.rating, item.adminReply]),
    [
      [5, '¡Gracias!'],
      [4, null],
    ]
  );
  assert.deepEqual(Object.keys(result.items[0]).sort(), ['adminReply', 'avatarId', 'comment', 'createdAt', 'displayName', 'id', 'rating']);
});

test('a course without approved reviews has an empty summary', async () => {
  assert.deepEqual(await getCourseReviews('course-uuid', { page: 1, limit: 10 }), {
    summary: { average: null, count: 0 },
    items: [],
    total: 0,
  });
});

// ---- admin ----

test('the admin list filters by status and course and counts each status', async () => {
  const approved = await reviewFor();
  await reviewFor();
  await reviewFor({ courseId: 'other-course' });
  await moderateReview(String(approved?._id), { status: 'approved' }, 'admin@example.com');

  const pending = await listReviewsForAdmin({ status: 'pending', page: 1, limit: 10 });
  assert.equal(pending.total, 2);
  assert.deepEqual(pending.counts, { pending: 2, approved: 1, rejected: 0 });
  assert.equal(pending.items[0].email.endsWith('@example.com'), true);
  assert.equal(pending.items[0].courseTitle, 'Curso Online de Modista');

  const ofCourse = await listReviewsForAdmin({ status: 'pending', courseId: 'other-course', page: 1, limit: 10 });
  assert.equal(ofCourse.total, 1);
  assert.deepEqual(ofCourse.counts, { pending: 1, approved: 0, rejected: 0 });
});

test('moderating records who did it; clearing the reply removes it; unknown ids return null', async () => {
  const review = await reviewFor();
  const id = String(review?._id);

  const approved = await moderateReview(id, { status: 'approved', adminReply: 'Gracias' }, 'admin@example.com');
  assert.equal(approved?.status, 'approved');
  assert.equal(approved?.moderatedBy, 'admin@example.com');
  assert.ok(approved?.moderatedAt);

  assert.equal((await moderateReview(id, { adminReply: null }, 'admin@example.com'))?.adminReply, null);
  assert.equal(await moderateReview(String(new mongoose.Types.ObjectId()), { status: 'rejected' }, 'x'), null);
  assert.equal(await moderateReview('not-an-id', { status: 'rejected' }, 'x'), null);
});

// ---- indexes ----

test('indexes: one review per inscription, listing by course and status, unique review token', async () => {
  const reviewKeys = await listIndexKeys(Review);
  assert.ok(reviewKeys.some((key) => JSON.stringify(key) === JSON.stringify({ inscriptionId: 1 })));
  assert.ok(reviewKeys.some((key) => JSON.stringify(key) === JSON.stringify({ courseId: 1, status: 1, createdAt: -1 })));
  const inscriptionKeys = await listIndexKeys(Inscription);
  assert.ok(inscriptionKeys.some((key) => JSON.stringify(key) === JSON.stringify({ 'reviewRequest.token': 1 })));
});
