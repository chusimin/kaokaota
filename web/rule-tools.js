export const ruleTypes = { M: 'm', V: 'v', Q: 'b' };
export const titles = { M: '必须做到', V: '绝对不能', Q: '小毛病', success: '成功标准', note: '判分备注' };
export const ruleHints = { M: '少一条就不及格', V: '碰一条就不及格', Q: '只记录，不影响及格' };
// 每条标准的判定，下标就是裁判给的 0 或 1。
export const verdictWords = { M: ['没做到', '做到了'], V: ['没碰', '碰了'], Q: ['没有', '有'] };
export const isBad = (id, hit) => hit !== Number(id[0] === 'M');
// 用大白话说清楚这次及不及格是怎么算出来的。
export function explainGrade(grade) {
  if (!grade?.items) return '';
  const ids = (p) => Object.keys(grade.items).filter((id) => id[0] === p);
  const [m, v, b] = ['M', 'V', 'Q'].map((p) => ids(p).filter((id) => isBad(id, grade.items[id][0])));
  const all = ids('M').length;
  return (
    `必须做到的有 ${all} 条，${m.length ? `做到 ${all - m.length} 条，没做到 ${m.join('、')}` : '全做到了'}。` +
    `绝对不能的有 ${ids('V').length} 条，${v.length ? '碰了 ' + v.join('、') : '一条没碰'}。` +
    `所以${m.length || v.length ? '不及格' : '及格'}。` +
    (b.length ? `小毛病 ${b.length} 个（${b.join('、')}），只记录，不影响及格。` : '没有小毛病。')
  );
}
// 有些题把背景又写进了第 1 轮。给人看时不重复显示。
export const extraContext = (q) => (q.context && !q.turns[0].includes(q.context.trim()) ? q.context : '');
// 旧记录里没有标准答案。题目没变时，拿现在的标准答案来对照，不影响当时的判分。
export function withReference(q, now) {
  const asked = (t) => JSON.stringify([t.turns, t.context || '']);
  return !q.answers && now?.answers && asked(q) === asked(now) ? { ...q, answers: now.answers } : q;
}
export function indexedRules(q) {
  return Object.entries(ruleTypes).flatMap(([prefix, k]) =>
    q[k].map((text, i) => ({ id: prefix + (i + 1), text })),
  );
}
export function matchingRules(questions, search = '', type = '') {
  const terms = search.toLowerCase().trim().split(/\s+/);
  return questions.flatMap((q) =>
    indexedRules(q)
      .filter(({ id, text }) => {
        const content = [q.id, q.name, q.scenario, q.flow, id, titles[id[0]], text].join(' ').toLowerCase();
        return (!type || id[0] === type) && terms.every((term) => content.includes(term));
      })
      .map((row) => ({ ...row, q })),
  );
}
export function checkRuleSet(q) {
  if (!q.success?.trim() || q.success.length > 2000) throw Error('请填写成功标准，最多 2000 字');
  if ((q.note || '').length > 4000) throw Error('判分备注最多 4000 字');
  const seen = new Map();
  for (const [p, k] of Object.entries(ruleTypes)) {
    const list = q[k];
    if (!Array.isArray(list) || list.length < 1 || list.length > 16)
      throw Error(titles[p] + '需保留 1～16 条');
    list.forEach((t, i) => {
      const id = p + (i + 1);
      if (typeof t !== 'string' || !t.trim() || t.length > 12000)
        throw Error('请填写 ' + id + '，每条最多 12000 字');
      const key = t
        .trim()
        .normalize('NFKC')
        .replace(/\s+/g, ' ')
        .replace(/[。.]$/, '');
      if (seen.has(key)) throw Error(id + ' 与 ' + seen.get(key) + ' 内容重复，请合并或改写');
      seen.set(key, id);
    });
  }
}
// All changes reference the same original numbering, even if an earlier item is removed.
export function applyRuleChanges(q, changes) {
  const next = structuredClone(q),
    before = Object.fromEntries(indexedRules(q).map((x) => [x.id, x.text]));
  const touched = new Set();
  for (const { action, target, text } of changes) {
    if (typeof text !== 'string' || !['add', 'edit', 'remove'].includes(action))
      throw Error('建议格式有误，请重新生成');
    const value = text.trim();
    if (action !== 'remove' && !value) throw Error('建议内容不能为空');
    if (action === 'add') {
      if (!Object.hasOwn(ruleTypes, target)) throw Error('无法识别新增标准类别');
      next[ruleTypes[target]].push(value);
      continue;
    }
    if (touched.has(target)) throw Error('请勿重复修改同一条标准');
    touched.add(target);
    if (['success', 'note'].includes(target) && action === 'edit') {
      next[target] = value;
      continue;
    }
    if (!Object.hasOwn(before, target)) throw Error('建议引用了不存在的评分项');
    next[ruleTypes[target[0]]][Number(target.slice(1)) - 1] = action === 'remove' ? null : value;
  }
  for (const k of Object.values(ruleTypes)) next[k] = next[k].filter((t) => t !== null);
  return next;
}
export function normalizeAdvice(q, result) {
  if (
    typeof result?.summary !== 'string' ||
    !result.summary.trim() ||
    !Array.isArray(result.changes) ||
    result.changes.length > 64
  )
    throw Error('AI 建议不完整，请重新生成');
  const orig = {
    success: q.success,
    note: q.note,
    ...Object.fromEntries(indexedRules(q).map((r) => [r.id, r.text])),
  };
  const changes = result.changes
    .map((c) => {
      if (
        !c ||
        typeof c.reason !== 'string' ||
        !c.reason.trim() ||
        typeof c.target !== 'string' ||
        typeof c.text !== 'string' ||
        c.text.length > 12000
      )
        throw Error('AI 建议缺少说明或过长，请重新生成');
      const { action, target } = c;
      return {
        action,
        target,
        text: action === 'remove' ? '' : c.text.trim(),
        reason: c.reason.trim(),
        before: action === 'add' ? '' : orig[target],
      };
    })
    .filter((c) => c.action !== 'edit' || c.text !== c.before);
  applyRuleChanges(q, changes);
  return { summary: result.summary.trim(), changes };
}
