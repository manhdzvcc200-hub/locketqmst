/** Streaks derived from accessible Locket history, never an official Locket counter. */
export const STREAK_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const DAY_MS = 86_400_000;
const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: STREAK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

function validDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function timestamp(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Unix seconds and epoch milliseconds are both accepted; the API uses ISO dates.
    return Math.abs(value) < 100_000_000_000 ? value * 1000 : value;
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    || !validDay(value.slice(0, 10))) return NaN;
  return Date.parse(value);
}

/** Return a calendar date in Vietnam. Ambiguous timestamps without a zone are rejected. */
export function dayKey(value) {
  const at = timestamp(value);
  if (!Number.isFinite(at) || !Number.isFinite(new Date(at).getTime())) return null;
  const parts = Object.fromEntries(dayFormatter.formatToParts(at).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Shift calendar dates without depending on the browser's local timezone. */
export function shiftDay(date, amount) {
  if (!validDay(date) || !Number.isInteger(amount)) return null;
  const shifted = new Date(Date.parse(`${date}T00:00:00Z`) + amount * DAY_MS);
  return Number.isFinite(shifted.getTime()) ? shifted.toISOString().slice(0, 10) : null;
}

function momentDays(moments, userId, now) {
  if (typeof userId !== 'string' || !userId) return [];
  const entries = new Map();
  for (const moment of Array.isArray(moments) ? moments : []) {
    if (!moment || moment.userId !== userId) continue;
    const at = timestamp(moment.createdAt);
    if (!Number.isFinite(at) || at > now) continue;
    const date = dayKey(new Date(at));
    if (!date) continue;
    const key = moment.id || `${userId}|${at}|${moment.imageUrl || ''}|${moment.videoUrl || ''}`;
    const previous = entries.get(key);
    const media = `${moment.imageUrl || ''}|${moment.videoUrl || ''}`;
    if (!previous || at > previous.at || (at === previous.at && media > previous.media)) {
      entries.set(key, { moment, at, date, media });
    }
  }
  const days = new Map();
  for (const entry of [...entries.values()].sort((a, b) => b.at - a.at || b.media.localeCompare(a.media))) {
    if (!days.has(entry.date)) days.set(entry.date, { date: entry.date, moments: [], thumbnailUrl: '', count: 0 });
    const day = days.get(entry.date);
    day.moments.push(entry.moment);
    day.count++;
    if (!day.thumbnailUrl && typeof entry.moment.imageUrl === 'string') day.thumbnailUrl = entry.moment.imageUrl;
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function consecutiveBefore(dates, end) {
  let count = 0;
  for (let date = end; date && dates.has(date); date = shiftDay(date, -1)) count++;
  return count;
}

function longestRun(dates) {
  let longest = 0, length = 0, previous = null;
  for (const date of [...dates].sort()) {
    length = previous && shiftDay(previous, 1) === date ? length + 1 : 1;
    longest = Math.max(longest, length);
    previous = date;
  }
  return longest;
}

/**
 * Only this account's posts count. Multiple posts per Vietnam day count once.
 * A missed yesterday is recoverable during today only, and only with an older
 * chain ending the day before yesterday. No rescue is applied by this function.
 */
export function calculateStreak(moments, { userId = '', now = Date.now(), historyComplete = false, protectedDays = [] } = {}) {
  const nowMs = timestamp(now);
  const today = dayKey(new Date(nowMs));
  if (!today) throw new RangeError('Invalid streak clock');
  const yesterday = shiftDay(today, -1);
  const dayBeforeYesterday = shiftDay(today, -2);
  const dayEnd = Date.parse(`${shiftDay(today, 1)}T00:00:00+07:00`);
  const days = momentDays(moments, userId, nowMs);
  const dates = new Set(days.map(day => day.date));
  // Only server-confirmed website shield dates enter this option. They never
  // become photo records or shared posting days in calculateFriendStreaks.
  const shieldDates = typeof userId === 'string' && userId ? [...new Set((Array.isArray(protectedDays) ? protectedDays : [])
    .filter(date => validDay(date) && date < today))].sort() : [];
  for (const date of shieldDates) dates.add(date);
  const postedToday = dates.has(today);
  const postedYesterday = dates.has(yesterday);
  const canRescue = !postedYesterday && dates.has(dayBeforeYesterday) && nowMs < dayEnd;
  const status = postedToday ? 'active_today' : postedYesterday ? 'pending_today' : canRescue ? 'broken_yesterday' : 'inactive';
  return {
    status, currentCount: consecutiveBefore(dates, postedToday ? today : yesterday),
    longestCount: longestRun(dates), today, yesterday, dayEnd,
    countdownMs: Math.max(0, dayEnd - nowMs),
    canRescue, rescueDay: canRescue ? yesterday : null, rescueUntil: canRescue ? dayEnd : null,
    recoverableCount: canRescue ? consecutiveBefore(dates, dayBeforeYesterday) + 1 + Number(postedToday) : 0,
    days, protectedDays: shieldDates, scope: 'website', isPartial: !historyComplete,
  };
}

/**
 * Shared posting days, not directed interactions: the current API omits recipients
 * and does not expose an official friend streak. Never infer who received a post.
 */
export function calculateFriendStreaks(moments, friends, { userId = '', now = Date.now(), historyComplete = false } = {}) {
  // Group once so each friend's daily deduplication only visits their own posts.
  const byAuthor = new Map();
  for (const moment of Array.isArray(moments) ? moments : []) {
    const id = moment?.userId;
    if (!id) continue;
    if (!byAuthor.has(id)) byAuthor.set(id, []);
    byAuthor.get(id).push(moment);
  }
  const self = calculateStreak(byAuthor.get(userId), { userId, now, historyComplete });
  const ownDates = new Set(self.days.map(day => day.date));
  const nowMs = timestamp(now);
  const seen = new Set();
  return (Array.isArray(friends) ? friends : []).flatMap(friend => {
    const id = friend?.id || friend?.uid;
    if (!id || id === userId || seen.has(id)) return [];
    seen.add(id);
    const sharedDays = momentDays(byAuthor.get(id), id, nowMs).map(day => day.date).filter(date => ownDates.has(date));
    const dates = new Set(sharedDays);
    const status = dates.has(self.today) ? 'active_today' : dates.has(self.yesterday) ? 'pending_today' : 'inactive';
    return [{ ...friend, id, sharedDays, status,
      currentCount: consecutiveBefore(dates, dates.has(self.today) ? self.today : self.yesterday),
      longestCount: longestRun(dates), lastDate: sharedDays[0] || null, isPartial: !historyComplete }];
  }).sort((a, b) => b.currentCount - a.currentCount || String(a.name || a.username || a.id).localeCompare(String(b.name || b.username || b.id), 'vi'));
}
