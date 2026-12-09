import assert from 'node:assert/strict';
import test from 'node:test';
import { moderationFlags } from './moderation.js';

test('a normal review has no flags', () => {
  assert.deepEqual(moderationFlags('Me encantó el curso, aprendí a forrar un saco y a hacer el molde.'), []);
});

test('insults are flagged even with accents, uppercase or letters swapped by numbers', () => {
  for (const text of ['Son unos PELOTUDOS', 'una mierdä de curso', 'p3l0tud0s', 'Qué estafa', 'hdp']) {
    assert.deepEqual(moderationFlags(text), ['profanity'], text);
  }
});

test('sewing words and surnames that look like insults are not flagged', () => {
  for (const text of ['El forro quedó perfecto', 'Gracias García', 'me dio vergüenza al principio', 'la cultura del oficio', 'computadora']) {
    assert.deepEqual(moderationFlags(text), [], text);
  }
});

test('links and phone numbers are flagged as spam', () => {
  assert.deepEqual(moderationFlags('mirá https://spam.example'), ['link']);
  assert.deepEqual(moderationFlags('entrá a www.spam.com'), ['link']);
  assert.deepEqual(moderationFlags('escribime al 381 555 1234'), ['contact']);
});

test('a text can carry several flags at once', () => {
  assert.deepEqual(moderationFlags('estafa, vean www.otro.com'), ['profanity', 'link']);
});

test('a missing space after a period, years and prices are not links or phones', () => {
  for (const text of ['Excelente curso.Me encantó', 'Lo hice en 2024-2025', 'pagué 20.900 y valió 100.000 más']) {
    assert.deepEqual(moderationFlags(text), [], text);
  }
});

test('a comment made of @ signs is checked fast (no catastrophic backtracking)', () => {
  const started = performance.now();
  moderationFlags('@'.repeat(1000));
  moderationFlags('a@'.repeat(500));
  assert.ok(performance.now() - started < 50, 'took too long');
  assert.ok(moderationFlags('escribime a ana.p@gmail.com').includes('contact'));
});
