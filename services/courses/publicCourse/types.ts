/** Fields that only staff and the post-payment flow may read. */
export interface PrivateCourseFields {
  /** Link to the paid content: sent by mail/WhatsApp after payment, admin-only endpoint otherwise. */
  coursePaid?: unknown;
}
