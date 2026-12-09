import assert from 'node:assert/strict';
import test from 'node:test';
import { isEmailDeliverySimulated } from './emailServices.js';

test('file mode is not provider acceptance, including in production', () => {
  const previousMode = process.env.EMAIL_MODE;
  const previousEnvironment = process.env.NODE_ENV;
  try {
    process.env.EMAIL_MODE = 'file';
    process.env.NODE_ENV = 'production';
    assert.equal(isEmailDeliverySimulated(), true);
    process.env.EMAIL_MODE = 'smtp';
    assert.equal(isEmailDeliverySimulated(), false);
  } finally {
    if (previousMode === undefined) delete process.env.EMAIL_MODE;
    else process.env.EMAIL_MODE = previousMode;
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
});

test('campaign mail never falls back to the transactional account', async () => {
  const saved = { ...process.env };
  try {
    process.env.EMAIL_MODE = 'smtp';
    process.env.EMAIL_USER = 'gmail-user';
    process.env.EMAIL_PASS = 'gmail-pass';
    for (const name of ['CAMPAIGN_SMTP_HOST', 'CAMPAIGN_SMTP_USER', 'CAMPAIGN_SMTP_PASS', 'CAMPAIGN_EMAIL_FROM']) process.env[name] = '';
    const { isCampaignEmailConfigured, sendEmail } = await import('./emailServices.js');

    assert.equal(isCampaignEmailConfigured(), false);
    await assert.rejects(
      sendEmail({ to: 'x@example.com', subject: 's', templateName: 'reviewRequest', data: {}, channel: 'campaign' }),
      /CAMPAIGN_SMTP/
    );

    Object.assign(process.env, { CAMPAIGN_SMTP_HOST: 'smtp-relay.brevo.com', CAMPAIGN_SMTP_USER: 'u', CAMPAIGN_SMTP_PASS: 'p', CAMPAIGN_EMAIL_FROM: 'hola@modista-app.com' });
    assert.equal(isCampaignEmailConfigured(), true);
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
  }
});
