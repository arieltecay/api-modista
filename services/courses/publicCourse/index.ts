import type { PrivateCourseFields } from './types.js';

/**
 * Public list (`GET /api/courses`): no long description (payload) and no `coursePaid`, the paid-content link.
 * It was public until 2026-12-14: anyone could read it without buying.
 */
export const PUBLIC_COURSE_LIST_PROJECTION =
  '-longDescription -__v -lastMonthlyClosureDate -currentPaymentCycleStartDate -coursePaid';

/** Copy of the course for public responses (detail, landing); the original keeps `coursePaid` for internal use. */
export const toPublicCourse = <T extends PrivateCourseFields>(course: T): Omit<T, 'coursePaid'> => {
  const { coursePaid: _hidden, ...publicCourse } = course;
  return publicCourse;
};
