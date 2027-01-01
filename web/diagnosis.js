import { indexedRules, isBad } from './rule-tools.js';
export const causes = ['评测体系', 'Agent', '混合', '证据不足'];
export const kinds = ['内容错误', '内容遗漏', '前后矛盾', '执行中断', '裁判误判', '待定位'];
export const families = [
  '题面缺条件',
  '判分边界',
  '证据误读',
  '需求澄清',
  '决策与假设',
  '数值边界',
  '图文一致性',
  '验收覆盖',
  '交付完整性',
  '运行异常',
  '其他',
];
export function locate(row, step, quote = '') {
  const out = row.trace[step - 1]?.output;
  if (!Number.isInteger(step) || !row.trace[step - 1]) return null;
  const lines =
    quote && typeof out === 'string'
      ? out.split('\n').flatMap((l, i) => (l.includes(quote) ? [i + 1] : []))
      : [];
  return { step, line: lines.length === 1 ? lines[0] : 0, quote: lines.length === 1 ? quote : '' };
}
export function issuesOf(q, r, notes = {}) {
  const bad = indexedRules(q).filter((t) => r.grade?.items[t.id] && isBad(t.id, r.grade.items[t.id][0]));
  if (r.state === 'error' || r.trace.some((t) => t.status === 'error' && !r.grade))
    bad.push({ id: 'ERR', text: '执行未完成' });
  return bad.map(({ id, text }) => {
    const key = r.id + '.' + id;
    const why = r.grade?.items[id]?.[1] || r.error || '执行中断';
    const judgement = r.trace.findLastIndex((t) => /判分|裁判/.test(t.title)) + 1;
    const n =
      Number((why + ' ' + text).match(/第\s*(\d+)\s*轮/)?.[1]) ||
      (/首轮|第一轮/.test(why + text) ? 1 : r.answers.length);
    const step =
      id === 'ERR'
        ? r.trace.findLastIndex((t) => t.status === 'error') + 1
        : r.trace.findLastIndex((t) => t.output === r.answers[n - 1] && !/判分|用户输入/.test(t.title)) + 1;
    const refs = [];
    if (step && id !== 'ERR')
      for (const match of why.matchAll(/[“「"]([^”」"\n]{3,160})[”」"]/g)) {
        const x = locate(r, step, match[1]);
        if (x?.line) refs.push(x);
      }
    const kind =
      id === 'ERR'
        ? '执行中断'
        : /遗漏|没有|未[给说问写测做列提指标]|缺少/.test(why)
          ? '内容遗漏'
          : refs.length
            ? '内容错误'
            : '待定位';
    if (!refs.length || kind === '内容遗漏')
      refs.splice(0, refs.length, locate(r, step || judgement || r.trace.length));
    const base = {
      key,
      qid: r.id,
      id,
      rule: text,
      why,
      kind,
      cause: '证据不足',
      family: id === 'ERR' ? '运行异常' : '其他',
      refs: refs.filter(Boolean),
      reason: why,
      fix: '',
      confidence: '待复核',
      priority: /^[VE]/.test(id) ? 'P0' : id.startsWith('M') ? 'P1' : 'P2',
    };
    const note = notes[key];
    return note?.why === why ? { ...base, ...note } : base;
  });
}
export const inputKey = (q) => JSON.stringify([q.context || '', q.turns, q.mode]);
export const gradeKey = (q) => JSON.stringify([inputKey(q), q.m, q.v, q.b, q.success, q.note || '']);
export function measure(r) {
  const calls = r.trace.filter((t) => !/(裁判|判分|判定结果)/.test(t.title) && t.input && t.status === 'ok');
  return {
    ms:
      calls.length && calls.every((t) => Number.isFinite(t.ms)) ? calls.reduce((n, t) => n + t.ms, 0) : null,
    tokens:
      calls.length && calls.every((t) => t.usage && Number.isFinite(t.usage.input + t.usage.output))
        ? calls.reduce((n, t) => n + t.usage.input + t.usage.output, 0)
        : null,
  };
}
export function difference(left, right, peers = [right]) {
  const grading = right.loop?.mode === 'score';
  const rows = [];
  const ids = new Set([...left.rows, ...right.rows].map((r) => r.id));
  for (const id of ids) {
    const pair = [left, right].map((b) => b.rows.find((r) => r.id === id));
    const [a, b] = pair.map((r) => r?.grade),
      [q, t] = [left, right].map((b) => b.suite.questions.find((x) => x.id === id));
    const reason =
      !a || !b
        ? '未双评'
        : inputKey(q) !== inputKey(t)
          ? '题面已变'
          : grading && right.loop.root === left.id
            ? left.judge === right.judge
              ? ''
              : '裁判不同'
            : gradeKey(q) !== gradeKey(t)
              ? '标准已变'
              : left.model !== right.model
                ? '模型不同'
                : left.judge !== right.judge
                  ? '裁判不同'
                  : '';
    const list = (g) => (g ? [...g.failed, ...g.quality] : []);
    const plus = list(b).filter((x) => !list(a).includes(x)),
      minus = list(a).filter((x) => !list(b).includes(x));
    const changed = !!(q && t && gradeKey(q) !== gradeKey(t));
    const evidence = [a, b].map((g) => list(g).map((k) => [k, g.items[k]?.[1]?.slice(0, 240)]));
    const repeats = peers.map((batch) => batch.rows.find((x) => x.id === id)?.grade);
    rows.push({
      id,
      name: (t || q).name,
      reason,
      evidence,
      changed,
      plus,
      minus,
      old: list(a),
      now: list(b),
      before: a?.pass,
      after: b?.pass,
      result:
        reason ||
        (grading && changed ? '规则修订 · ' : '') +
          (a.pass !== b.pass ? (b.pass ? '转为通过' : '新增退化') : a.pass ? '保持通过' : '仍未通过'),
      complete: repeats.every(Boolean),
      stable: repeats.every((g) => g?.pass),
      costs: pair.map((r) => r && measure(r)),
      grades: [a, b],
    });
  }
  const same = rows.filter((x) => !x.reason);
  const metrics = [0, 1].map((i) => {
    const count = (fn) => same.filter((x) => fn(x.grades[i])).length;
    const avg = (k) =>
      same.length && same.every((x) => x.costs[i][k] != null)
        ? Math.round(same.reduce((n, x) => n + x.costs[i][k], 0) / same.length)
        : null;
    return {
      pass: count((g) => g.pass),
      veto: count((g) => g.veto),
      quality: count((g) => g.quality.length > 0),
      ms: avg('ms'),
      tokens: avg('tokens'),
    };
  });
  return {
    left: left.id,
    right: right.id,
    grading,
    total: same.length,
    metrics,
    stability:
      peers.length > 1
        ? [same.filter((t) => t.stable).length, same.filter((t) => t.complete).length, peers.length]
        : null,
    rows: rows.map(({ grades, costs, ...x }) => x),
  };
}
