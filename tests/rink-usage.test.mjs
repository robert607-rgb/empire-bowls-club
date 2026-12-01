import test from 'node:test';import assert from 'node:assert/strict';import {rinkUsage,rinkUsageForPeriod,usageRange} from '../lib/rink-usage.ts';
test('usage weights the longer evening slot and excludes maintenance',()=>{
 const day='2026-01-02',slots=['10:00–12:00','12:00–14:00','14:00–16:00','16:00–18:00','18:00–21:00'];
 const usage=rinkUsage(day,slots,2,[{booking_date:day,rink:1,booking_time:'18:00',duration_minutes:180}],[{booking_date:day,rink:2,booking_time:'10:00',duration_minutes:120}],[]);
 const result=usage.daily.at(-1);assert.equal(result.rinks[0].percentage,27.3);assert.equal(result.total.percentage,15);assert.equal(result.total.availableMinutes,1200);
});

test('selected usage dates resolve to a whole day, Monday–Sunday week, or calendar month', () => {
  assert.deepEqual(usageRange('2028-02-01', 'day'), { start: '2028-02-01', end: '2028-02-01' });
  assert.deepEqual(usageRange('2028-02-01', 'week'), { start: '2028-01-31', end: '2028-02-06' });
  assert.deepEqual(usageRange('2028-02-06', 'week'), { start: '2028-01-31', end: '2028-02-06' });
  assert.deepEqual(usageRange('2028-02-01', 'month'), { start: '2028-02-01', end: '2028-02-29' });
});

test('selected usage includes the full week and excludes scheduled maintenance', () => {
  const { start, end } = usageRange('2028-02-01', 'week');
  const sessions = ['10:00–12:00', '12:00–14:00', '14:00–16:00', '16:00–18:00', '18:00–21:00'];
  const bookings = [
    { booking_date: end, rink: 1, booking_time: '18:00', duration_minutes: 180 },
    { booking_date: '2028-02-04', rink: 2, booking_time: '10:00', duration_minutes: 120 },
  ];
  const closures = [1, 2].map(rink => ({ booking_date: '2028-02-04', rink, booking_time: '10:00', duration_minutes: 120 }));
  const usage = rinkUsageForPeriod(start, end, sessions, 2, bookings, closures);
  assert.equal(usage.rinks[0].percentage, 4);
  assert.equal(usage.rinks[1].percentage, 0);
  assert.deepEqual(usage.total, { bookedMinutes: 180, availableMinutes: 9000, percentage: 2 });
});
