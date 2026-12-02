import test from 'node:test';
import assert from 'node:assert/strict';
import { isEligible, type RecoveryCandidate } from './eligibility.js';

const now = new Date('2026-12-01T12:00:00Z');
const candidate = (): RecoveryCandidate => ({
  paymentStatus: 'pending', recoveryMessageSent: false,
  whatsappCampaignConsentAt: now, whatsappCampaignConsentEvidence: 'Formulario firmado #123',
  fechaInscripcion: new Date('2026-11-30T12:00:00Z'), celular: '5493815551234',
});

test('only recent unpaid inscriptions with recorded WhatsApp permission qualify', () => {
  assert.equal(isEligible(candidate(), now), true);
  assert.equal(isEligible({ ...candidate(), paymentStatus: 'paid' }, now), false);
  assert.equal(isEligible({ ...candidate(), recoveryMessageSent: true }, now), false);
  assert.equal(isEligible({ ...candidate(), whatsappCampaignConsentEvidence: ' ' }, now), false);
  assert.equal(isEligible({ ...candidate(), whatsappCampaignConsentAt: undefined }, now), false);
  assert.equal(isEligible({ ...candidate(), whatsappCampaignConsentRevokedAt: now }, now), false);
  assert.equal(isEligible({ ...candidate(), celular: 'abc' }, now), false);
  assert.equal(isEligible({ ...candidate(), fechaInscripcion: new Date('2026-10-01T12:00:00Z') }, now), false);
});
