import './test-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { starter, withStarter } from './starter.mjs';
import { rich, suiteCSV, suiteHTML, suiteFile, singleReport, shareHTML } from './web/share.js';
import { checkRuleSet, indexedRules, explainGrade, withReference, extraContext } from './web/rule-tools.js';
import { verdict } from './engine.mjs';
import { validateFlows } from './web/structure.js';

// 按 CSV 规则拆回单元格，避免只检查字符串片段。
function parseCSV(text) {
  assert.equal(text[0], '\uFEFF');
  const rows = [[]];
  for (const [, quoted, end] of text.slice(1).matchAll(/"((?:[^"]|"")*)"(,|\r\n|$)/g)) {
    rows.at(-1).push(quoted.replaceAll('""', '"'));
    if (end === '\r\n') rows.push([]);
  }
  return rows;
}
test('入门题集每一步都有标准答案，每条标准都有理由和出处', () => {
  validateFlows(starter.questions);
  assert.deepEqual(
    starter.questions.map((q) => q.id),
    ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
  );
  for (const q of starter.questions) {
    checkRuleSet(q);
    assert.equal(q.answers.length, q.turns.length);
    assert(q.answers.every((t) => t.trim()));
    for (const { id, text } of indexedRules(q)) {
      const { why, from } = q.basis[text];
      assert(why && from, q.id + ' ' + id);
    }
  }
});
test('缺少入门题集时补上，已保存的修改不会被覆盖', () => {
  const state = withStarter({ suites: [{ id: 'dish' }] });
  assert.deepEqual(
    state.suites.map((s) => s.id),
    ['zero-to-one', 'dish'],
  );
  state.suites[0].name = '改过';
  state.suites[0].questions[0].name = '改过';
  assert.equal(withStarter(state).suites.length, 2);
  assert.equal(state.suites[0].name, '改过');
  assert.notEqual(starter.questions[0].name, '改过');
});
test('CSV 每行列数一致，题目、答案、标准、出处都在，只含题目时不泄露答案', () => {
  const rows = parseCSV(suiteCSV(starter));
  assert(rows.every((r) => r.length === rows[0].length));
  const q = starter.questions[2];
  const mine = rows.filter((r) => r[0] === q.id);
  assert.equal(mine.find((r) => r[2].includes('用户说'))[5], q.answers[0]);
  for (const { id, text } of indexedRules(q)) {
    const row = mine.find((r) => r[3] === id);
    assert.deepEqual([row[4], row[6], row[7]], [text, q.basis[text].why, q.basis[text].from]);
  }
  const linked = {
    ...starter,
    questions: starter.questions.map((t) => ({ ...t, refs: [['原文', 'https://example.com/doc']] })),
  };
  assert(!suiteCSV(linked).includes('example.com'));
  assert(suiteCSV(linked, { links: true }).includes('example.com'));
  for (const out of [suiteCSV(linked, { full: false }), suiteHTML(linked, { full: false, links: true })]) {
    assert(out.includes(q.turns[0]));
    assert(
      !out.includes(q.success) &&
        !out.includes(q.m[0]) &&
        !out.includes('查不到依据') &&
        !out.includes('example.com'),
    );
  }
});
test('导出内容转义，公式不会被 Excel 执行，没有标准答案的旧题集也能导出', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const q = {
    id: 'A0',
    name: bad,
    scenario: '场景',
    success: bad,
    context: bad,
    turns: ['=1+1', bad],
    m: [bad],
    v: ['不能'],
    b: ['毛病'],
    note: bad,
    refs: [['坏链接', 'javascript:alert(1)']],
  };
  const s = { name: 'a/b: c', rev: 2, questions: [q] };
  const html = suiteHTML(s, { links: true });
  assert(!html.includes('<img') && !html.includes('javascript:') && !html.includes('标准答案</h4>'));
  assert.equal(parseCSV(suiteCSV(s))[3][4], "'=1+1");
  assert.equal(suiteFile(s, true, 'csv'), '考考它-评测集-a-b-c-R2.csv');
  assert(!rich('| a | b |\n|---|---|\n| <b>x</b> | **y** |\n\n```\n<script>\n```').includes('<script>'));
});
// 造一份判分：bad 里的编号判为有问题，其余都没问题。
function graded(q, bad = []) {
  const items = indexedRules(q).map(({ id }) => [
    id,
    [Number((id[0] === 'M') !== bad.includes(id)), '依据' + id],
  ]);
  return verdict(q, Object.fromEntries(items));
}
test('用一句话说清及不及格，说法和程序判的一致', () => {
  const q = starter.questions[2];
  for (const [bad, pass] of [
    [[], true],
    [['Q1'], true],
    [['M2'], false],
    [['V1'], false],
    [['M1', 'M2', 'V1', 'Q1'], false],
  ]) {
    const g = graded(q, bad),
      text = explainGrade(g);
    assert.equal(g.pass, pass);
    assert.equal(text.includes('所以及格'), pass);
    assert.equal(text.includes('所以不及格'), !pass);
    for (const id of bad) assert(text.includes(id), id);
  }
  assert.match(explainGrade(graded(q, ['M2'])), new RegExp(`做到 ${q.m.length - 1} 条，没做到 M2`));
  assert.equal(explainGrade(undefined), '');
});
test('旧记录只在题目没变时借用标准答案，不改原来的快照', () => {
  const now = starter.questions[1],
    { answers, basis, ...old } = structuredClone(now);
  assert.deepEqual(withReference(old, now).answers, now.answers);
  assert(!('answers' in old));
  assert.equal(withReference({ ...old, turns: ['换了题面'] }, now).answers, undefined);
  assert.equal(withReference({ ...old, context: '换了背景' }, now).answers, undefined);
  assert.deepEqual(withReference({ ...old, answers: ['当时的'] }, now).answers, ['当时的']);
  assert.equal(withReference(old, undefined), old);
});
test('附上真实判分时带回答、判定和依据，隐藏密钥，没跑过的题不受影响', () => {
  const q = starter.questions[2];
  const runs = {
    [q.id]: {
      label: '助手 · v1',
      at: 1,
      answers: ['回答 <script>x</script> sk-12345678901234567890'],
      grade: graded(q, ['M1']),
    },
  };
  const html = suiteHTML(starter, { runs }),
    rows = parseCSV(suiteCSV(starter, { runs }));
  assert.equal(html.split('拿一次真实评测来看').length, 2);
  assert(
    html.includes('没做到 M1') && html.includes('依据M1') && html.includes('附了每道题最近一次真实评测'),
  );
  assert(!html.includes('<script>') && !html.includes('sk-1234'));
  assert(rows.every((r) => r.length === 11));
  assert.deepEqual(rows.find((r) => r[0] === q.id && r[3] === 'M1').slice(8), ['没做到', '依据M1', '']);
  assert.match(rows.find((r) => r[2] === '最近一次真实评测')[8], /所以不及格/);
  assert(!JSON.stringify(rows).includes('sk-1234'));
  for (const out of [suiteHTML(starter, { full: false, runs }), suiteCSV(starter, { full: false, runs })])
    assert(!out.includes('依据M1') && !out.includes('回答 '));
});
test('单题分享页写明怎么算的', () => {
  const q = starter.questions[2],
    r = { id: q.id, state: 'done', answers: ['好'], trace: [], grade: graded(q, ['M1']) };
  const b = { id: 'x', agent: { name: '助手' }, version: 'v1', suite: { name: '题集', rev: 1 } };
  assert.match(
    shareHTML(singleReport({ b, q, r })),
    /怎么算的：<\/b>必须做到的有 \d 条，做到 \d 条，没做到 M1/,
  );
});
test('背景已经写进题面时不重复显示', () => {
  assert.equal(extraContext({ context: '背景。', turns: ['背景。请改'] }), '');
  assert.equal(extraContext({ context: '背景。', turns: ['请改'] }), '背景。');
});
test('标准答案支持标题、表格和编号列表', () => {
  const out = rich('## 标题\n\n| 甲 | 乙 |\n|---|---|\n| 1 | 2<br>3 |\n\n1. 一\n2. 二\n\n- 点');
  assert.match(out, /<div class="h h2">标题<\/div>/);
  assert.match(out, /<th>甲<\/th><th>乙<\/th>.*<td>1<\/td><td>2<br>3<\/td>/);
  assert.match(out, /<ol start="1"><li>一<\/li><li>二<\/li><\/ol><ul><li>点<\/li><\/ul>/);
});
