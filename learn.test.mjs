// 讲解页：五个小案例的题、标准、真跑记录对得上，页面不多说也不漏说。
import test from 'node:test';
import assert from 'node:assert/strict';
import { learnHTML, steps } from './web/learn.js';
import { cases, caseSuite, versions } from './web/cases.js';
import { ran } from './web/cases-runs.js';
import { withCases } from './seed.mjs';
import { verdict } from './engine.mjs';
import { validateFlows } from './web/structure.js';

test('每个案例都有两版真跑记录，及格没及格和逐条判分对得上', () => {
  for (const v of versions)
    for (const q of cases) {
      const run = ran.runs[v.id][q.id];
      assert(run.answer, q.id);
      assert.equal(run.pass, verdict(q, run.items).pass, v.id + q.id);
    }
});
test('一页上五步齐全，不及格时说清是哪一条', () => {
  assert.equal(steps.length, 5);
  cases.forEach((q, at) => {
    const page = learnHTML({ at, v: 'v1' }),
      { pass, items } = ran.runs.v1[q.id];
    for (const s of steps) assert(page.includes(`<h2>${s}</h2>`), s);
    assert(page.includes(pass ? '>及格<' : '>不及格<'));
    if (!pass) assert.match(page, /没做到。|它这么做了。/);
    assert(Object.keys(items).length >= 4);
  });
});
test('看得到过程：它怎么想、查了哪份资料、怎么说', () => {
  for (const { id } of versions)
    cases.forEach((q, at) => {
      const page = learnHTML({ at, v: id }),
        run = ran.runs[id][q.id];
      assert(run.think && page.includes('它想') && page.includes('它说'), id + q.id);
      assert(page.includes(run.looked ? `「${run.looked}」` : '没查，'), id + q.id);
      assert(page.includes(`第 ${at + 1} 题 · ${q.skill}`));
    });
});
test('一步一步看时，后面的步骤先不露出来', () => {
  const page = learnHTML({ step: 1 });
  assert.equal(page.split('class="step wait"').length - 1, 3);
  assert.equal(page.split('inert').length - 1, 3);
  assert.match(page, /下一步：AI 来答/);
});
test('小案例也是一套能跑的题，已有的不覆盖', () => {
  validateFlows(caseSuite.questions);
  for (const q of caseSuite.questions) {
    assert.equal(q.answers.length, q.turns.length);
    for (const k of ['m', 'v', 'b']) for (const t of q[k]) assert(q.basis[t].why, t);
  }
  const state = withCases({ suites: [{ id: 'dish' }] });
  assert.deepEqual(state.suites.map((s) => s.id), ['dish', 'cases']);
  state.suites[1].name = '改过';
  assert.equal(withCases(state).suites[1].name, '改过');
});
