/** Rules shared by the Review model and the request schemas. */
export const REVIEW_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const REVIEW_FLAGS = ['profanity', 'link', 'contact'] as const;

export const REVIEW_RATING_MIN = 1;
export const REVIEW_RATING_MAX = 5;
export const REVIEW_COMMENT_MIN = 10;
export const REVIEW_COMMENT_MAX = 1000;
export const REVIEW_REPLY_MAX = 500;

/** Illustrated avatars served as static files by modista-app; no photo of the person is ever stored. */
export const REVIEW_AVATAR_IDS = Array.from({ length: 12 }, (_, index) => `avatar-${String(index + 1).padStart(2, '0')}`);
