import { test, expect } from '@playwright/test';
import { ago, bucketLabel, duration, formatDate, formatDateTime } from '../src/utils/date';

// The app's one way of saying a duration, an age and a date, without a page.

const HOUR = 3600;

test('a duration reads as the downloads write it: minutes, hours and minutes, then days and hours', () => {
  // The same cases as test_lateness_is_said_as_every_duration_is in the backend.
  expect([0.2, 2.5, 23.4, 23.6, 24, 36, 60].map((h) => duration(h * HOUR))).toEqual([
    '12m', '2h 30m', '23h 24m', '23h 36m', '1d', '1d 12h', '2d 12h',
  ]);
  expect([duration(8100), duration(101_760), duration(900), duration(7200), duration(null)]).toEqual([
    '2h 15m', '1d 4h', '15m', '2h', '—',
  ]);
  // The rounding cases of the backend's test, which must read the same.
  expect([0, 29, 3570, 86_376, 86_400].map((s) => duration(s))).toEqual(['0m', '0m', '1h', '1d', '1d']);
});

test('how long ago says just now, then minutes, hours and days, then the date from a week', () => {
  const now = new Date(2026, 11, 10, 12, 0).getTime();
  const before = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  expect([0, 5, 59, 60, 23 * 60, 24 * 60, 6 * 1440].map((m) => ago(before(m), now))).toEqual([
    'just now', '5m ago', '59m ago', '1h ago', '23h ago', '1d ago', '6d ago',
  ]);
  expect(ago(before(8 * 1440), now)).toBe(formatDate(before(8 * 1440)));
  expect(ago(before(-5), now)).toBe('just now');  // a server clock a little ahead of the browser's
});

test('a date has its day before its month, and its year only when it is not this year or is asked for', () => {
  const year = new Date().getFullYear();
  expect(formatDate(new Date(year, 10, 25, 9).toISOString())).toBe('25 Nov');
  expect(formatDate(new Date(year, 10, 25, 9).toISOString(), true)).toBe(`25 Nov ${year}`);
  expect(formatDate(new Date(year - 1, 10, 25, 9).toISOString())).toBe(`25 Nov ${year - 1}`);
  expect(formatDateTime(new Date(year, 10, 25, 14, 30).toISOString())).toBe('25 Nov, 14:30');
  expect(bucketLabel(new Date(year, 10, 19, 9).toISOString(), 'day', 0)).toBe('19 Nov');
});
