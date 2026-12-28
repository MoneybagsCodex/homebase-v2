// Next scheduled Radar runs, computed in America/Los_Angeles wall-clock time (independent of the machine timezone).
//  - Daily "AI Agent Competitive Watch": every day ~8:00 AM PT
//  - Weekly "Ecosystem Review": Mondays ~8:00 AM PT

const PT = 'America/Los_Angeles';
const CUTOFF_MIN = 8 * 60; // 8:00 AM PT, minutes since PT midnight
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const ptParts = new Intl.DateTimeFormat('en-US', {
  timeZone: PT, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
});
const utcLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

// Current PT calendar date + minutes since PT midnight.
function nowPT(now) {
  const p = Object.fromEntries(ptParts.formatToParts(now).map((x) => [x.type, x.value]));
  return {
    y: Number(p.year), m: Number(p.month), d: Number(p.day),
    wd: WD[p.weekday], minutes: Number(p.hour) * 60 + Number(p.minute),
  };
}

// Calendar arithmetic done in UTC on pure date values, so no local-timezone effects.
function addDays({ y, m, d }, n) {
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: dt.getUTCDay() };
}

const dayLabel = ({ y, m, d }) => utcLabel.format(new Date(Date.UTC(y, m - 1, d))); // "Sun, Dec 27"

export function nextRadarSchedule(now = new Date()) {
  const t = nowPT(now);
  const beforeCutoff = t.minutes < CUTOFF_MIN;

  // Daily: today if before 8:00 AM PT, otherwise tomorrow.
  const dayWhen = beforeCutoff ? 'Today' : 'Tomorrow';
  const dailyDate = beforeCutoff ? t : addDays(t, 1);
  const daily = {
    when: dayWhen,
    label: `${dayWhen} ~8:00 AM PT`,
    dateLabel: dayLabel(dailyDate),
    full: `${dayWhen} ~8:00 AM PT (${dayLabel(dailyDate)})`,
  };

  // Weekly: this Monday if today is Monday and before 8:00 AM PT; otherwise the next Monday.
  const toMon = t.wd === 1 && beforeCutoff ? 0 : ((1 - t.wd + 7) % 7) || 7;
  const monday = addDays(t, toMon);
  const weekly = {
    isToday: toMon === 0,
    dateLabel: dayLabel(monday),
    label: `${dayLabel(monday)} ~8:00 AM PT`,
  };

  return { daily, weekly };
}
