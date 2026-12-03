import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import RecoveryCampaign from '../../models/RecoveryCampaign/index.js';
import Inscription from '../../models/Inscription.js';
import WhatsAppContactPreference from '../../models/WhatsAppContactPreference/index.js';
import { listCandidates, processCampaignBatch } from './index.js';

const now = new Date();
/** 12:00 in Argentina, inside the sending window. */
const insideWindow = new Date('2026-12-03T15:00:00Z');
const eligibleInscription = () => ({
  _id: '507f1f77bcf86cd799439011', paymentStatus: 'pending', recoveryMessageSent: false,
  whatsappCampaignConsentAt: now, whatsappCampaignConsentEvidence: 'Formulario firmado #123',
  fechaInscripcion: now, celular: '5493815551234', nombre: 'Ana', courseTitle: 'Camisas',
});
const campaign = () => ({
  _id: '507f1f77bcf86cd799439012', status: 'running', leaseUntil: now,
  templateName: 'recordatorio_inscripcion_v1', languageCode: 'es_AR',
  recipients: [{ inscriptionId: '507f1f77bcf86cd799439011', status: 'pending' as string, reason: '' }],
  async save() { return this; },
});

const fakeCampaignQueries = (row: ReturnType<typeof campaign>) => {
  let claimed = false;
  mock.method(RecoveryCampaign, 'findOneAndUpdate', async () => {
    if (claimed) return null;
    claimed = true;
    return row;
  });
  mock.method(RecoveryCampaign, 'findById', () => ({ select: async () => ({ status: row.status }) }));
  mock.method(RecoveryCampaign, 'findOne', () => ({ sort: async () => null }));
  mock.method(WhatsAppContactPreference, 'findOne', () => ({ lean: async () => ({ optedInAt: now }) }));
};

test('concurrent workers claim a campaign once; paid recipients are skipped', async () => {
  const row = campaign();
  fakeCampaignQueries(row);
  mock.method(Inscription, 'findById', async () => ({ ...eligibleInscription(), paymentStatus: 'paid' }));
  const send = mock.fn(async () => true);
  try {
    const results = await Promise.all([processCampaignBatch(send, 15_000, insideWindow), processCampaignBatch(send, 15_000, insideWindow)]);
    assert.deepEqual(results.map(result => result.processed).sort(), [0, 1]);
    assert.equal(row.recipients[0].status, 'skipped');
    assert.equal(send.mock.callCount(), 0);
  } finally { mock.restoreAll(); }
});

test('an uncertain timeout stays reserved and needs manual review', async () => {
  const row = campaign();
  fakeCampaignQueries(row);
  mock.method(Inscription, 'findById', async () => eligibleInscription());
  const claim = mock.fn(async () => eligibleInscription());
  mock.method(Inscription, 'findOneAndUpdate', claim);
  const send = mock.fn(() => new Promise<boolean>(() => {}));
  try {
    assert.deepEqual(await processCampaignBatch(send, 1, insideWindow), { processed: 1 });
    assert.equal(claim.mock.callCount(), 1);
    assert.equal(row.recipients[0].status, 'failed');
    assert.equal(row.status, 'needs_review');
    assert.equal(send.mock.callCount(), 1);
  } finally { mock.restoreAll(); }
});

test('revoked permission is skipped before claim; a pause stops the next recipient', async () => {
  const row = campaign();
  row.recipients.push({ inscriptionId: '507f1f77bcf86cd799439013', status: 'pending', reason: '' });
  row.recipients.push({ inscriptionId: '507f1f77bcf86cd799439014', status: 'pending', reason: '' });
  fakeCampaignQueries(row);
  let lookup = 0;
  mock.method(Inscription, 'findById', async () => {
    lookup++;
    return lookup === 1
      ? { ...eligibleInscription(), whatsappCampaignConsentRevokedAt: now }
      : eligibleInscription();
  });
  const claim = mock.fn(async () => { row.status = 'paused'; return eligibleInscription(); });
  mock.method(Inscription, 'findOneAndUpdate', claim);
  const send = mock.fn(async () => true);
  try {
    assert.deepEqual(await processCampaignBatch(send, 15_000, insideWindow), { processed: 2 });
    assert.equal(row.recipients[0].status, 'skipped');
    assert.equal(row.recipients[1].status, 'sent');
    assert.equal(row.recipients[2].status, 'pending');
    assert.equal(row.status, 'paused');
    assert.equal(claim.mock.callCount(), 1);
    assert.equal(send.mock.callCount(), 1);
  } finally { mock.restoreAll(); }
});

test('a crash after the last recipient is reconciled into manual review', async () => {
  const row = campaign();
  row.recipients[0].status = 'processing';
  const updates: unknown[] = [];
  mock.method(RecoveryCampaign, 'findOneAndUpdate', async (...args: unknown[]) => {
    updates.push(args);
    return updates.length === 1 ? null : row;
  });
  mock.method(RecoveryCampaign, 'findOne', () => ({ sort: async () => row }));
  try {
    assert.deepEqual(await processCampaignBatch(undefined, undefined, insideWindow), { processed: 0 });
    assert.equal(updates.length, 2);
    assert.deepEqual((updates[1] as unknown[])[1], { $set: { status: 'needs_review' } });
  } finally { mock.restoreAll(); }
});

test('one phone opt-out suppresses every matching inscription in the candidate list', async () => {
  const rows = [eligibleInscription(), { ...eligibleInscription(), _id: '507f1f77bcf86cd799439013' }];
  mock.method(Inscription, 'find', () => ({ select: () => ({ sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => rows }) }) }) }) }));
  mock.method(Inscription, 'countDocuments', async () => 2);
  mock.method(WhatsAppContactPreference, 'find', () => ({ lean: async () => [{ phone: '543815551234', optedInAt: new Date(now.getTime() - 1000), optedOutAt: now }] }));
  try {
    const result = await listCandidates();
    assert.deepEqual(result.rows.map(row => row.contactPermission), [false, false]);
  } finally { mock.restoreAll(); }
});

test('outside 09-20 Argentina time a batch neither claims a campaign nor sends', async () => {
  const claim = mock.fn(async () => campaign());
  mock.method(RecoveryCampaign, 'findOneAndUpdate', claim);
  const send = mock.fn(async () => true);
  try {
    assert.deepEqual(await processCampaignBatch(send, 15_000, new Date('2026-12-03T07:00:00Z')), { processed: 0 });
    assert.equal(claim.mock.callCount(), 0);
    assert.equal(send.mock.callCount(), 0);
  } finally { mock.restoreAll(); }
});
