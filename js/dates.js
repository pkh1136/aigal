// 글 날짜는 한국 시간 'YYYY-MM-DD HH:mm' 문자열이다. 날짜 계산은 UTC 자정 기준 일수로 한다.
const pad = (n) => String(n).padStart(2, '0');
const ms = (day) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));

export const todayKst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dayOf = (post) => post.date.slice(0, 10);
export const timeOf = (post) => post.date.slice(11, 16);
export const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(ms(s));
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / 864e5);
export const addDays = (day, n) => new Date(ms(day) + n * 864e5).toISOString().slice(0, 10);
export const weekday = (day) => new Date(ms(day)).getUTCDay();
export const dotted = (day) => day.replaceAll('-', '.');
export const minutesToTime = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

// 메타에 날짜가 없거나 이상하면 글 ID(YYYYMMDD-HHmm)에서 되살린다.
export function normalizeDate(date, id) {
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(date)) return date;
  const m = id.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : '0000-00-00 00:00';
}

// 같은 시드면 같은 결과 (오늘의 추천을 하루 동안 고정)
export function seededIndex(seed, n) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % n;
}

// 월/일만 보고 1년을 한 바퀴로 쳤을 때의 거리
export function monthDayDistance(a, b) {
  const at = Date.UTC(2001, Number(a.slice(5, 7)) - 1, Number(a.slice(8, 10)));
  const bt = Date.UTC(2001, Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)));
  const d = Math.abs(at - bt) / 864e5;
  return Math.min(d, 365 - d);
}
