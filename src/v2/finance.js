// Finance helpers: latest snapshot display, duplicate line-item review and its CSV export (pure, no deps).
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// One snapshot per date (daily > weekly > monthly), newest date first.
export function latestDisplaySnapshot(snapshots) {
  const priority = { daily: 3, weekly: 2, monthly: 1 };
  const byDate = new Map();
  for (const snapshot of snapshots || []) {
    if (!snapshot.date) continue;
    const current = byDate.get(snapshot.date);
    if (!current || (priority[snapshot.time_horizon] || 0) > (priority[current.time_horizon] || 0)) byDate.set(snapshot.date, snapshot);
  }
  return [...byDate.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] ?? null;
}

// "MMM d, yyyy" (e.g. "Dec 28, 2026"); null when the date is missing or not a real calendar date.
export function formatSnapshotDate(snapshot) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(snapshot?.date || '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return `${MON[mo - 1]} ${d}, ${y}`;
}

function addMatch(groups, firstRows, key, row) {
  if (!groups.has(key)) groups.set(key, [firstRows.get(key)]);
  groups.get(key).push(row);
}

// Possible duplicates, per calendar month:
//  * TRUE_DUP: same date and amount.
//  * CROSS_DATE: same merchant and amount on different dates (recurring charges and income are skipped).
export function reviewDuplicates(transactions) {
  const byMonth = new Map();
  for (const row of transactions || []) {
    if (!row.date || row.amount == null) continue;
    const month = row.date.slice(0, 7);
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(row);
  }
  const ids = new Set();
  const groups = [];
  for (const [month, rows] of byMonth) {
    const dates = new Map();
    const merchants = new Map();
    const sameDate = new Map();
    const crossDate = new Map();
    for (const row of rows) {
      const amount = parseFloat(row.amount).toFixed(2);
      const dateKey = `${row.date}|${amount}`;
      if (dates.has(dateKey)) {
        ids.add(row.id);
        ids.add(dates.get(dateKey).id);
        addMatch(sameDate, dates, dateKey, row);
      } else {
        dates.set(dateKey, row);
      }
      const merchant = (row.merchant || '').toLowerCase().trim();
      if (!merchant || row.is_recurring || row.lane === 'recurring' || row.type === 'income') continue;
      const merchantKey = `${merchant}|${amount}`;
      if (merchants.has(merchantKey)) {
        ids.add(row.id);
        ids.add(merchants.get(merchantKey).id);
        if (!sameDate.has(dateKey)) addMatch(crossDate, merchants, merchantKey, row);
      } else {
        merchants.set(merchantKey, row);
      }
    }
    for (const [type, matches] of [['TRUE_DUP', sameDate], ['CROSS_DATE', crossDate]]) {
      for (const [key, matched] of matches) {
        matched.sort((a, b) => (a.created_date || '').localeCompare(b.created_date || ''));
        groups.push({ type, month, key, rows: matched });
      }
    }
  }
  return { ids, groups };
}

export function duplicateReviewCsv(groups) {
  const rows = [['group_type', 'month', 'match_key', 'date', 'merchant', 'amount', 'txn_id', 'created_date', 'recommendation']];
  for (const type of ['TRUE_DUP', 'CROSS_DATE']) {
    for (const group of groups.filter((g) => g.type === type)) {
      group.rows.forEach((row, index) => {
        const recommendation = type === 'CROSS_DATE' ? 'LIKELY LEGIT (review)' : index === 0 ? 'KEEP (oldest)' : 'EXCLUDE';
        rows.push([type, group.month, group.key, row.date, row.merchant, row.amount, row.id, row.created_date, recommendation]);
      });
    }
  }
  return rows.map((row) => row.map((cell) => {
    const value = String(cell ?? '');
    return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  }).join(',')).join('\n');
}
