import mongoose, { Schema } from 'mongoose';
import {
  REVIEW_AVATAR_IDS,
  REVIEW_COMMENT_MAX,
  REVIEW_COMMENT_MIN,
  REVIEW_FLAGS,
  REVIEW_RATING_MAX,
  REVIEW_RATING_MIN,
  REVIEW_REPLY_MAX,
  REVIEW_STATUSES,
} from './rules.js';

const ReviewSchema = new Schema(
  {
    /** One review per paid inscription: the unique index blocks a second one. */
    inscriptionId: { type: Schema.Types.ObjectId, required: true, unique: true },
    /** Course uuid (same key as `Inscription.courseId`). */
    courseId: { type: String, required: true },
    rating: { type: Number, required: true, min: REVIEW_RATING_MIN, max: REVIEW_RATING_MAX },
    comment: { type: String, required: true, trim: true, minlength: REVIEW_COMMENT_MIN, maxlength: REVIEW_COMMENT_MAX },
    /** "María G.": built from the inscription, never typed by the person. */
    displayName: { type: String, required: true },
    avatarId: { type: String, required: true, enum: REVIEW_AVATAR_IDS },
    /** Nothing is public until an admin approves it. */
    status: { type: String, enum: REVIEW_STATUSES, default: 'pending' },
    /** Automatic warnings for the moderator; they never publish or reject by themselves. */
    flags: { type: [{ type: String, enum: REVIEW_FLAGS }], default: [] },
    /** Public answer from Modista under the review. */
    adminReply: { type: String, trim: true, maxlength: REVIEW_REPLY_MAX, default: null },
    moderatedBy: { type: String, default: null },
    moderatedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

ReviewSchema.pre('validate', function () {
  if (!Number.isInteger(this.rating)) this.invalidate('rating', 'La puntuación debe ser un número entero');
});

// Course page (approved, newest first) and admin list (by status and course).
ReviewSchema.index({ courseId: 1, status: 1, createdAt: -1 });
ReviewSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('Review', ReviewSchema);
