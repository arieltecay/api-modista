import assert from 'node:assert/strict';
import test from 'node:test';
import { PUBLIC_COURSE_LIST_PROJECTION, toPublicCourse } from './index.js';

const course = {
  uuid: 'c-1',
  title: 'Batas para todos',
  price: 15000,
  coursePaid: 'https://drive.example/secret-folder',
  mpPaymentLink: 'https://mpago.la/x',
};

test('a public course never carries the paid-content link', () => {
  const result = toPublicCourse(course);
  assert.equal('coursePaid' in result, false);
  assert.deepEqual(result, { uuid: 'c-1', title: 'Batas para todos', price: 15000, mpPaymentLink: 'https://mpago.la/x' });
});

test('the public list projection leaves coursePaid out of the query', () => {
  assert.match(PUBLIC_COURSE_LIST_PROJECTION, /(^|\s)-coursePaid(\s|$)/);
  assert.match(PUBLIC_COURSE_LIST_PROJECTION, /(^|\s)-longDescription(\s|$)/);
});
