import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsvSnapshot, parseCsvRows, parseAmount, normalizeDate, extractFromPrompt, isCsvSnapshotPrompt, shouldSkip } from '../server/csvSnapshotParser.js';

const CSV = '﻿"Date","Description","Original Description","Amount","Transaction Type","Category","Account Name","Labels","Notes"\r\n' +
'12/01/2026,"Anthropic, PBC","ANTHROPIC",$20.00,debit,Software,Visa 1234,,\r\n' +
'12/01/2026,Spotify,SPOTIFY,10.99,debit,Entertainment,Visa 1234,,\r\n' +
'12/02/2026,Trader Joe\'s,TJ,"$1,234.50",debit,Groceries,Visa 1234,,\r\n' +
'12/02/2026,Rent,RENT,"2,000.00",debit,Mortgage & Rent,Checking,,\r\n' +
'12/03/2026,Payroll,ACME,"3,000.00",credit,Paycheck,Checking,,\r\n' +
'12/03/2026,Online Payment Thank You,PMT,500,debit,Credit Card Payment,Visa 1234,,\r\n' +
'12/03/2026,Move to savings,X,300,debit,Transfer,Checking,,\r\n' +
'12/03/2026,Keep the Change Transfer,X,1,debit,Bank,Checking,,\r\n' +
'12/04/2026,St Jude,SJ,25,debit,Charity,Visa 1234,,\r\n';

test('tokenizer: quotes, CRLF, BOM', () => {
  const r = parseCsvRows(CSV);
  assert.equal(r[0][0], 'Date');
  assert.equal(r[1][1], 'Anthropic, PBC');
});
test('amount/date helpers', () => {
  assert.equal(parseAmount('($5.50)'), -5.5);
  assert.equal(parseAmount('-$1,000.10'), -1000.1);
  assert.equal(parseAmount('$1,234.50'), 1234.5);
  assert.equal(normalizeDate('12/01/2026'), '2026-12-01');
  assert.equal(normalizeDate('1/2/26'), '2026-01-02');
});
test('lanes, skips, MTD', () => {
  const s = parseCsvSnapshot(CSV, { behavioral_burn_mtd: 100, total_burn_mtd: 500, systemic_burn_mtd: 5 }, { date: '2026-12-04' });
  assert.equal(s.systemic_burn, 20);
  assert.equal(s.behavioral_burn, 35.99);
  assert.equal(s.recurring_burn, 1234.5);
  assert.equal(s.structural_burn, 2000);
  assert.equal(s.total_spend, 3290.49);
  assert.equal(s.transactions.length, 6);
  assert.equal(s._csv_stats.skipped_transfers, 3);
  assert.equal(s.transactions.find((t) => t.merchant === 'Payroll').burn_layer, 'income');
  assert.equal(s.transactions.find((t) => t.merchant === 'St Jude').is_seasonal, true);
  assert.equal(s.behavioral_burn_mtd, 135.99);
  assert.equal(s.systemic_burn_mtd, 25);
  assert.equal(s.total_burn_mtd, 3790.49);
  assert.equal(s.cash_balance, 0);
});
test('prompt extraction', () => {
  const prompt = 'You are\n\nDATE: 2026-12-04 (Day 4 of 31)\nTIME HORIZON: daily\n\nPREVIOUS SNAPSHOT (for MTD accumulation):\n\n- Previous behavioral_burn_mtd: 12.5\n- Previous total_burn_mtd: 40\n\nFINANCIAL DATA TO PARSE:\n' + CSV + '\n\nTHE INPUT IS A CSV. Parse EACH';
  assert.ok(isCsvSnapshotPrompt(prompt));
  const x = extractFromPrompt(prompt);
  assert.equal(x.prev.behavioral_burn_mtd, 12.5);
  assert.equal(x.ctx.daysInMonth, 31);
  assert.ok(x.csvText.includes('Anthropic'));
  assert.ok(!x.csvText.includes('THE INPUT'));
});
test('shouldSkip: internal transfers skipped, real "Payment" spend kept', () => {
  assert.equal(shouldSkip('Rent Payment - Landlord', 'Mortgage & Rent'), false);
  assert.equal(shouldSkip('Social Online Payments LL', 'Shopping'), false);
  for (const d of ['Mortgage Payment', 'Insurance Payment', 'Lease Payment', 'Utility Payment']) assert.equal(shouldSkip(d, ''), false, d);
  assert.equal(shouldSkip('Payment Thank You', ''), true);
  assert.equal(shouldSkip('Online Payment Thank You', ''), true);
  assert.equal(shouldSkip('Chase Credit Card Payment', ''), true);
  assert.equal(shouldSkip('Payment to Chase card', ''), true);
  assert.equal(shouldSkip('CRD AUTOPAY', ''), true);
  assert.equal(shouldSkip('ACH PMT VISA', ''), true);
  assert.equal(shouldSkip('Online Payment', 'Credit Card Payment'), true);
  assert.equal(shouldSkip('Whatever', 'Transfer'), true);
  assert.equal(shouldSkip('Keep the Change Transfer', 'Bank'), true);
  assert.equal(shouldSkip('Interest Payment', ''), true);
});
test('rent payment row is kept as structural in a full parse', () => {
  const s = parseCsvSnapshot('Date,Description,Amount,Category\n12/01/2026,Rent Payment - Landlord,-1500,Housing\n12/01/2026,Social Online Payments LL,-9,Shopping\n12/01/2026,Payment Thank You,-200,Credit Card Payment\n', {}, { date: '2026-12-01' });
  assert.equal(s.structural_burn, 1500);
  assert.equal(s.behavioral_burn, 9);
  assert.equal(s._csv_stats.skipped_transfers, 1);
});
test('CSV text containing the marker line literally is not truncated', () => {
  const csv = 'Date,Description,Amount\n12/01/2026,Netflix,-15\n\nTHE INPUT IS A CSV.\n12/02/2026,Shell Gas,-40\n';
  const prompt = 'x\n\nDATE: 2026-12-02\nTIME HORIZON: daily\n\nFINANCIAL DATA TO PARSE:\n' + csv + '\n\nTHE INPUT IS A CSV. Parse EACH';
  const x = extractFromPrompt(prompt);
  assert.ok(x.csvText.includes('Shell Gas'));
});
test('negative amounts without type column; range crossing months resets MTD', () => {
  const csv = 'Date,Description,Amount\n11/30/2026,Netflix,-15\n12/01/2026,Shell Gas,-40\n12/02/2026,Refund,10\n';
  const s = parseCsvSnapshot(csv, { total_burn_mtd: 1000, recurring_burn_mtd: 200 }, { mode: 'range', startDate: '2026-11-30', endDate: '2026-12-02' });
  assert.equal(s.total_spend, 55);
  assert.equal(s.total_burn_mtd, 40);
  assert.equal(s.recurring_burn_mtd, 40);
  assert.equal(s.days_in_period, 3);
});
