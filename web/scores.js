// 成绩怎么归类、怎么对比。只算数，不碰页面。
export const isExam = (b) => b.agent.id === 'reference';
export const live = (b) => ['running', 'syncing', 'waiting'].includes(b.status);
// 直接回答「够不够用」。只跑一两次可能是碰巧，单独列出来，不下结论。
export const levels = {
  steady: { name: '稳定及格', tone: 'good', hint: '跑过至少 3 次，次次及格' },
  mixed: { name: '时好时坏', tone: 'warn', hint: '跑过至少 3 次，有时及格有时不及格' },
  never: { name: '一次没及格', tone: 'bad', hint: '跑过至少 3 次，最该先改' },
  few: { name: '还没跑够', tone: '', hint: '不到 3 次，说不准' },
  none: { name: '还没成绩', tone: '', hint: '没跑过，或者改了标准后没重跑' },
};
// 这道题在这些评测里的记录，顺序不变。same 表示当时的题目和标准跟现在一样。
export const historyOf = (batches, id, signature) =>
  batches.flatMap((b) =>
    b.rows.filter((r) => r.id === id).map((r) => ({ b, r, same: r.signature === signature })),
  );
// 只有标准没变、已经判完的才能算成绩。
export const fair = (runs) => runs.filter((x) => x.same && x.r.grade);
export const passes = (runs) => runs.filter((x) => x.r.grade.pass).length;
export function levelOf(runs) {
  const n = runs.length,
    ok = passes(runs);
  return !n ? 'none' : n < 3 ? 'few' : ok === n ? 'steady' : ok ? 'mixed' : 'never';
}
// 每条标准出了几次问题。
export function missesOf(runs) {
  const out = {};
  for (const { r } of runs)
    for (const id of [...r.grade.failed, ...r.grade.quality]) out[id] = (out[id] || 0) + 1;
  return out;
}
// 对比表的列，从早到晚。按版本时，同一版本跑几次合在一起；按每次时，一次一列。只留最近 6 列。
export function columnsOf(batches, each) {
  const groups = new Map();
  for (const b of [...batches].sort((x, y) => x.start - y.start)) {
    const key = each ? b.id : b.version;
    if (!groups.has(key)) groups.set(key, { key, version: b.version, start: b.start, batches: [] });
    groups.get(key).batches.unshift(b);
  }
  return [...groups.values()].slice(-6);
}
