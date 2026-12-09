import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTemplate } from '../fsTemplate.js';
import { buildReviewRequestMessage } from './mail.js';

const ID = '64b7f0c2a1b2c3d4e5f60718';
const TOKEN = 'a'.repeat(64);
const email = { inscriptionId: ID, to: 'lucia@example.com', nombre: 'Lucía <b>', courseTitle: 'Curso $& Online', token: TOKEN, kind: 'first' as const };

test('the message goes through the campaign channel, tagged with the inscription', () => {
  const previous = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = 'https://modista-app.com/';
  try {
    const message = buildReviewRequestMessage(email);
    assert.equal(message.channel, 'campaign');
    assert.equal(message.to, 'lucia@example.com');
    assert.equal(message.templateName, 'reviewRequest');
    assert.equal(message.headers['X-Mailin-custom'], `review:${ID}`);
    assert.equal(message.headers['List-Unsubscribe'], `<https://modista-app.com/resena/${TOKEN}/baja>`);
    assert.equal(message.data.reviewUrl, `https://modista-app.com/resena/${TOKEN}`);
    assert.equal(message.data.unsubscribeUrl, `https://modista-app.com/resena/${TOKEN}/baja`);
    assert.equal(message.data.nombre, 'Lucía &lt;b&gt;');
    assert.equal(message.data.courseTitle, 'Curso &#36;&amp; Online');
  } finally {
    if (previous === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = previous;
  }
});

test('the reminder has its own subject', () => {
  assert.notEqual(buildReviewRequestMessage(email).subject, buildReviewRequestMessage({ ...email, kind: 'reminder' }).subject);
});

test('the template fills every placeholder', async () => {
  const html = await renderTemplate('reviewRequest', buildReviewRequestMessage(email).data);
  assert.equal(/{{\w+}}/.test(html), false);
  assert.ok(html.includes(`/resena/${TOKEN}`));
  assert.ok(html.includes(`/resena/${TOKEN}/baja`));
});
