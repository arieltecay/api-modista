import assert from 'node:assert/strict';
import test from 'node:test';
import { isReviewRequestsEnabled } from './enabled.js';

const CAMPAIGN = { CAMPAIGN_SMTP_HOST: 'smtp-relay.brevo.com', CAMPAIGN_SMTP_USER: 'u', CAMPAIGN_SMTP_PASS: 'p', CAMPAIGN_EMAIL_FROM: 'hola@modista-app.com' };

test('review emails go out only with Brevo configured AND the explicit switch on', () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, CAMPAIGN, { REVIEW_REQUESTS_ENABLED: '' });
    assert.equal(isReviewRequestsEnabled(), false, 'Brevo alone is not enough: the review page may not exist yet');
    process.env.REVIEW_REQUESTS_ENABLED = 'true';
    assert.equal(isReviewRequestsEnabled(), true);
    process.env.CAMPAIGN_SMTP_PASS = '';
    assert.equal(isReviewRequestsEnabled(), false);
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
  }
});
