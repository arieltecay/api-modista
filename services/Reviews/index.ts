import crypto from 'node:crypto';
import Inscription from '../../models/Inscription.js';
import Review from '../../models/Review/index.js';
import { REVIEW_STATUSES } from '../../models/Review/rules.js';
import { logger } from '../logger.js';
import { moderationFlags } from './moderation.js';
import type {
  AdminReview,
  AdminReviewList,
  AdminReviewQuery,
  CourseReviews,
  Pagination,
  PublicReview,
  ReviewInput,
  ReviewInvitation,
  ReviewModeration,
  ReviewStatus,
  StoredReview,
  SubmitReviewResult,
} from './types.js';

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const TOKEN = /^[a-f0-9]{64}$/;
const DUPLICATE_KEY = 11000;

const capitalize = (word: string): string => word.charAt(0).toLocaleUpperCase('es') + word.slice(1).toLocaleLowerCase('es');

/** "maría josé" + "gonzález" → "María G.": enough to be real, not enough to find the person. */
export const buildDisplayName = (nombre: string, apellido: string): string => {
  const [firstName = ''] = nombre.trim().split(/\s+/);
  const initial = apellido.trim().charAt(0).toLocaleUpperCase('es');
  return [capitalize(firstName), initial && `${initial}.`].filter(Boolean).join(' ');
};

/** The review link token of a paid inscription, created the first time; null if it is not paid. */
export const issueReviewToken = async (inscriptionId: string): Promise<string | null> => {
  if (!OBJECT_ID.test(inscriptionId)) return null;

  await Inscription.updateOne(
    { _id: inscriptionId, paymentStatus: 'paid', 'reviewRequest.token': { $exists: false } },
    { $set: { 'reviewRequest.token': crypto.randomBytes(32).toString('hex') } }
  );
  const inscription = await Inscription.findOne({ _id: inscriptionId, paymentStatus: 'paid' }).select('+reviewRequest.token').lean();
  return inscription?.reviewRequest?.token ?? null;
};

/** Only paid inscriptions answer to their token: a reverted payment closes the link. */
const findByToken = (token: string) =>
  TOKEN.test(token) ? Inscription.findOne({ 'reviewRequest.token': token, paymentStatus: 'paid' }).lean() : null;

/** What the review link shows; the first visit is recorded as the click of the email. */
export const getReviewInvitation = async (token: string): Promise<ReviewInvitation | null> => {
  const inscription = await findByToken(token);
  if (!inscription) return null;

  await Inscription.updateOne(
    { _id: inscription._id, 'reviewRequest.clickedAt': { $exists: false } },
    { $set: { 'reviewRequest.clickedAt': new Date() } }
  );
  return {
    courseId: inscription.courseId,
    courseTitle: inscription.courseTitle,
    displayName: buildDisplayName(inscription.nombre, inscription.apellido),
    alreadyReviewed: Boolean(await Review.exists({ inscriptionId: inscription._id })),
  };
};

/** Stops every review email for this inscription; keeps the first date if it was already set. */
const markReviewed = (inscriptionId: unknown) =>
  Inscription.updateOne(
    { _id: inscriptionId, 'reviewRequest.reviewedAt': { $exists: false } },
    { $set: { 'reviewRequest.reviewedAt': new Date() } }
  );

/** Stores the review as pending; the unique index on the inscription stops a second one. */
export const submitReview = async (token: string, input: ReviewInput): Promise<SubmitReviewResult> => {
  const inscription = await findByToken(token);
  if (!inscription) return { ok: false, reason: 'not_found' };

  try {
    const created = await Review.create({
      ...input,
      inscriptionId: inscription._id,
      courseId: inscription.courseId,
      displayName: buildDisplayName(inscription.nombre, inscription.apellido),
      flags: moderationFlags(input.comment),
    });
    await markReviewed(inscription._id);
    const review = created.toObject() as unknown as StoredReview;
    logger.info('review.submitted', { courseId: review.courseId, rating: review.rating, flags: review.flags });
    return { ok: true, review };
  } catch (error) {
    if ((error as { code?: number }).code !== DUPLICATE_KEY) throw error;
    // The review exists: repair the mark in case it was lost after the insert, so no reminder goes out.
    await markReviewed(inscription._id);
    return { ok: false, reason: 'already_reviewed' };
  }
};

const toPublic = (review: StoredReview): PublicReview => ({
  id: String(review._id),
  rating: review.rating,
  comment: review.comment,
  displayName: review.displayName,
  avatarId: review.avatarId,
  adminReply: review.adminReply ?? null,
  createdAt: review.createdAt,
});

const NEWEST_FIRST = { createdAt: -1, _id: -1 } as const;

/** Approved reviews of a course, newest first, with their average and count. */
export const getCourseReviews = async (courseId: string, { page, limit }: Pagination): Promise<CourseReviews> => {
  const filter = { courseId, status: 'approved' };
  const [items, [stats]] = await Promise.all([
    Review.find(filter).sort(NEWEST_FIRST).skip((page - 1) * limit).limit(limit).lean<StoredReview[]>(),
    Review.aggregate<{ average: number; count: number }>([
      { $match: filter },
      { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]),
  ]);
  const count = stats?.count ?? 0;
  return {
    summary: { average: stats ? Math.round(stats.average * 10) / 10 : null, count },
    items: items.map(toPublic),
    total: count,
  };
};

const countByStatus = async (courseId?: string): Promise<Record<ReviewStatus, number>> => {
  const groups = await Review.aggregate<{ _id: ReviewStatus; count: number }>([
    { $match: courseId ? { courseId } : {} },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const counts = Object.fromEntries(REVIEW_STATUSES.map((status) => [status, 0])) as Record<ReviewStatus, number>;
  for (const group of groups) counts[group._id] = group.count;
  return counts;
};

/** Reviews of one status for the moderator, with the buyer and the course they bought. */
export const listReviewsForAdmin = async ({ status, courseId, page, limit }: AdminReviewQuery): Promise<AdminReviewList> => {
  const filter = { status, ...(courseId ? { courseId } : {}) };
  const [reviews, total, counts] = await Promise.all([
    Review.find(filter).sort(NEWEST_FIRST).skip((page - 1) * limit).limit(limit).lean<StoredReview[]>(),
    Review.countDocuments(filter),
    countByStatus(courseId),
  ]);
  const inscriptions = await Inscription.find({ _id: { $in: reviews.map((review) => review.inscriptionId) } })
    .select('nombre apellido email courseTitle')
    .lean();
  const byId = new Map(inscriptions.map((inscription) => [String(inscription._id), inscription]));

  const items = reviews.map((review): AdminReview => {
    const buyer = byId.get(String(review.inscriptionId));
    return {
      ...toPublic(review),
      courseId: review.courseId,
      status: review.status,
      flags: review.flags,
      moderatedBy: review.moderatedBy ?? null,
      moderatedAt: review.moderatedAt ?? null,
      buyerName: buyer ? `${buyer.nombre} ${buyer.apellido}`.trim() : '',
      email: buyer?.email ?? '',
      courseTitle: buyer?.courseTitle ?? '',
    };
  });
  return { items, total, counts };
};

/** Approves or rejects a review and/or sets its public reply; null when the review does not exist. */
export const moderateReview = async (id: string, changes: ReviewModeration, moderatedBy: string): Promise<StoredReview | null> => {
  if (!OBJECT_ID.test(id)) return null;

  const update = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
  return Review.findByIdAndUpdate(
    id,
    { $set: { ...update, moderatedBy, moderatedAt: new Date() } },
    { new: true, runValidators: true }
  ).lean<StoredReview>();
};
