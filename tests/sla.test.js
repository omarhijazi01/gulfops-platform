import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addBusinessMinutes, businessMinutesBetween, validateCalendar, slaState } from '../server/sla.js';
import { encryptBackup, decryptBackup } from '../server/backup.js';
import { groupCounts } from '../server/metrics.js';

const calendar = {
  name:'Test support', timezone:'Asia/Amman', weekdays:[0,1,2,3,4],
  start_minute:540, end_minute:1020, holidays:[],
};
test('SLA moves after-hours targets over the Friday/Saturday weekend', () => {
  const start='2026-11-26T13:30:00Z';
  const due=addBusinessMinutes(start,60,calendar);
  assert.equal(due.toISOString(),'2026-11-29T06:30:00.000Z');
  assert.equal(businessMinutesBetween(start,due,calendar),60);
});
test('SLA respects holidays and begins before-hours work at opening', () => {
  const holiday={...calendar,holidays:['2026-11-29']};
  assert.equal(addBusinessMinutes('2026-11-29T04:00:00Z',60,holiday).toISOString(),'2026-11-30T07:00:00.000Z');
});
test('SLA handles DST changes across a weekend', () => {
  const dst={...calendar,timezone:'America/New_York',weekdays:[1,2,3,4,5]};
  const start='2026-03-06T21:30:00Z';
  const due=addBusinessMinutes(start,60,dst);
  assert.equal(due.toISOString(),'2026-03-09T13:30:00.000Z');
  assert.equal(businessMinutesBetween(start,due,dst),60);
});
test('calendar validation rejects impossible schedules and dates', () => {
  assert.throws(()=>validateCalendar({...calendar,weekdays:[]}));
  assert.throws(()=>validateCalendar({...calendar,holidays:['2026-02-30']}));
  assert.throws(()=>validateCalendar({...calendar,start_minute:1200,end_minute:1000}));
  assert.throws(()=>validateCalendar({...calendar,timezone:'Invalid/Zone'}));
  assert.throws(()=>validateCalendar({...calendar,timezone:undefined}));
  assert.throws(()=>validateCalendar({...calendar,timezone:null}));
  assert.throws(()=>validateCalendar({...calendar,weekdays:'01234'}));
  assert.throws(()=>validateCalendar({...calendar,holidays:[20261129]}));
  assert.deepEqual(validateCalendar(calendar).weekdays,calendar.weekdays);
});
test('report grouping supports arbitrary labels without losing counts', () => {
  assert.deepEqual(groupCounts([{label:'constructor'},{label:'__proto__'},{label:'constructor'},{label:null}], 'label'), [
    {label:'constructor',count:2},{label:'__proto__',count:1},{label:'Unassigned',count:1}
  ]);
});
test('resolved incidents retain missed SLA results', () => {
  const ticket={response_due:'2026-01-01T10:00Z',due:'2026-01-01T12:00Z',responded:'2026-01-01T11:00Z',resolved:'2026-01-01T13:00Z'};
  assert.deepEqual(slaState(ticket),{response:'Breached',resolution:'Breached'});
});
test('encrypted backup authenticates both contents and passphrase', async () => {
  const payload={format:'gulfops-logical-v2',tables:{incidents:[{id:1}]}};
  const bytes=await encryptBackup(payload,'test-backup-password-2026');
  assert.deepEqual(await decryptBackup(bytes,'test-backup-password-2026'),payload);
  await assert.rejects(decryptBackup(bytes,'wrong-backup-password'));
  const tampered=JSON.parse(bytes.toString());
  tampered.data=Buffer.alloc(Buffer.from(tampered.data,'base64').length).toString('base64');
  await assert.rejects(decryptBackup(Buffer.from(JSON.stringify(tampered)),'test-backup-password-2026'));
});
