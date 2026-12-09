/** Days after the payment before asking: time to have started the course. */
export const FIRST_REQUEST_AFTER_DAYS = 7;
/** Days after the first email before the only reminder, if the link was never opened. */
export const REMINDER_AFTER_DAYS = 7;
/** Older purchases are never asked automatically (the admin can still send by hand). */
export const MAX_PURCHASE_AGE_DAYS = 365;
/** Window in which a person gets at most one email, whatever the course. */
export const ONE_EMAIL_PER_HOURS = 20;
/** A send still `sending` after this long is treated as stuck and can be retried by hand. */
export const STUCK_SENDING_MINUTES = 15;
/** Emails per cron run: small enough to finish well inside the function timeout. */
export const CRON_BATCH_LIMIT = 40;
/** Automatic attempts of the first request (failed or stuck sends are retried on later days). */
export const MAX_ATTEMPTS = 3;
/** A run stops after this many failures in a row: bad credentials or the provider down. */
export const MAX_CONSECUTIVE_FAILURES = 5;
