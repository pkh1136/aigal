// 도착 통계. 글 ID·날짜에서만 계산하고, 잠금 해제 후 메모리에서만 쓴다.
import { addDays, dayOf, daysBetween, minutesToTime, timeOf, todayKst } from './dates.js';

export function computeStats(posts) {
  const byDay = new Map();
  for (const post of posts) {
    const day = dayOf(post);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(post);
  }
  const days = [...byDay.keys()].sort();
  if (!days.length) return { byDay, days, total: 0, current: 0 };

  const first = days[0];
  const last = days.at(-1);
  const today = todayKst();

  let longest = 0;
  let run = 0;
  let prev = null;
  for (const day of days) {
    run = prev && daysBetween(prev, day) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = day;
  }

  // 오늘 글이 아직 안 왔으면 어제까지의 연속을 센다.
  let current = 0;
  let cursor = byDay.has(today) ? today : addDays(today, -1);
  while (byDay.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }

  const minutes = posts.map((p) => {
    const [h, m] = timeOf(p).split(':').map(Number);
    return h * 60 + m;
  }).filter(Number.isFinite);
  const avg = minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : 0;
  const byTime = [...posts].sort((a, b) => timeOf(a).localeCompare(timeOf(b)) || a.id.localeCompare(b.id));

  return {
    byDay,
    days,
    total: posts.length,
    first,
    last,
    missing: daysBetween(first, last) + 1 - days.length,
    longest,
    current,
    avg: minutesToTime(avg),
    earliest: byTime[0],
    latest: byTime.at(-1),
  };
}
