import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTemplate } from '../fsTemplate.js';
import { buildReviewRequestMessage } from './mail.js';

const ID = '64b7f0c2a1b2c3d4e5f60718';
const TOKEN = 'a'.repeat(64);
const email = { inscriptionId: ID, to: 'lucia@example.com', nombre: 'Lucía<b> Pérez', courseTitle: 'Curso $& Online', token: TOKEN, kind: 'first' as const };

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
    assert.equal(message.data.name, 'Lucía&lt;b&gt;', 'first name only, escaped');
    assert.ok(message.data.intro.includes('Curso &#36;&amp; Online'));
  } finally {
    if (previous === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = previous;
  }
});

test('the subject is personal: first name and course, as plain text', () => {
  const subject = buildReviewRequestMessage({ ...email, nombre: 'Ariel', courseTitle: 'Camisas & más' }).subject;
  assert.equal(subject, 'Ariel, ¿nos contás cómo te fue con "Camisas & más"?');
});

test('the first name is capitalized however it was typed', () => {
  assert.ok(buildReviewRequestMessage({ ...email, nombre: 'ARIEL josé' }).subject.startsWith('Ariel, '));
  assert.ok(buildReviewRequestMessage({ ...email, nombre: 'ángela' }).subject.startsWith('Ángela, '));
});

test('it is signed by Mica and sent under her name', () => {
  const message = buildReviewRequestMessage(email);
  assert.equal(message.fromName, 'Mica de Modista App');
  assert.equal(message.data.signature, 'Mica');
});

test('each star links to the review page with that rating already chosen', () => {
  const { data } = buildReviewRequestMessage(email);
  for (const rating of [1, 2, 3, 4, 5]) {
    assert.ok(data.stars.includes(`/resena/${TOKEN}?rating=${rating}"`), `star ${rating}`);
  }
});

test('the email says the review is published to help others decide, and never asks to reply', async () => {
  const html = await renderTemplate('reviewRequest', buildReviewRequestMessage(email).data);
  assert.ok(html.includes('Publicamos tu reseña en la página del curso'));
  assert.ok(html.includes('ayuda a otras personas a decidirse'), 'preheader');
  assert.equal(/respond[eé]/i.test(html), false);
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
