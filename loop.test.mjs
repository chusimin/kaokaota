import './test-env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issuesOf, locate, difference } from './web/diagnosis.js';
import {
  verify,
  annotate,
  diagnose,
  faults,
  eligible,
  finishCases,
  cases,
  regrade,
  loopAction,
} from './diagnose.mjs';
import { verdict, uid } from './engine.mjs';
function sample() {
  const q = {
    id: 'A1',
    name: '示例',
    turns: ['写需求'],
    context: '',
    m: ['写目标'],
    v: ['编造'],
    b: ['缺说明'],
    success: '写需求',
  };
  const r = {
    id: 'A1',
    answers: ['目标\n正文'],
    trace: [
      { title: '工作台输出', output: '目标\n正文' },
      { title: '裁判 · 逐项判分', output: '评分' },
      { title: '判定结果' },
    ],
    state: 'done',
    grade: verdict(q, { M1: [0, '缺少目标'], V1: [1, '“正文”'], Q1: [1, '没有提供说明'] }),
  };
  const b = {
    id: uid(),
    agent: { id: 'local' },
    suite: { id: 'test', rev: 3, questions: [q] },
    rows: [r],
    status: 'done',
    start: Date.now(),
  };
  return { b, q, r };
}
test('M V Q 均有记录，重复原文不猜位置，遗漏不伪造原话', () => {
  const { q, r } = sample();
  const list = issuesOf(q, r);
  assert.deepEqual(
    list.map((f) => f.id),
    ['M1', 'V1', 'Q1'],
  );
  assert.equal(locate(r, 1, '正文').line, 2);
  assert.equal(locate({ ...r, trace: [{ output: '正文\n正文' }] }, 1, '正文').line, 0);
  assert.equal(verify(r, list[0], { kind: '内容遗漏', refs: [{ step: 1, quote: '正文' }] }).refs[0].line, 0);
  assert.throws(() => verify(r, list[1], { kind: '前后矛盾', refs: [{ step: 1, quote: '正文' }] }, true));
  assert.throws(() => verify(r, list[1], { refs: [{ step: 6, quote: '无' }] }, true));
});
test('人工复核不被 AI 覆盖，按同版本规则跟踪案例，再次改判归因可移出', async () => {
  const { b } = sample();
  const d = { key: 'A1.Q1', cause: 'Agent', kind: '内容遗漏', refs: [{ step: 1 }], reason: '独立复核' };
  annotate(b, d);
  await diagnose(b, null, async () =>
    JSON.stringify({ issues: faults(b).map((f) => ({ ...f, cause: '评测体系' })) }),
  );
  assert.equal(faults(b)[2].reason, '独立复核');
  const next = structuredClone(b);
  next.id = uid();
  next.start = Date.now() + 20;
  next.rows[0].grade.quality = [];
  finishCases(next);
  assert.equal(cases('local')[0].status, '该项已通过');
  annotate(b, { ...d, cause: '评测体系' });
  assert.equal(cases('local').length, 0);
});
test('回评保留完整旧回答与写作过程，拒绝题面不同，标准变动不计入跨版本提升', () => {
  const { b } = sample(),
    next = structuredClone(b);
  next.id = uid();
  next.suite.questions[0].b = ['新质量项'];
  regrade(next, b);
  assert.equal(next.rows[0].trace.length, 1);
  assert.equal(b.rows[0].trace.length, 3);
  assert.equal(difference(b, next).total, 0);
  next.loop = { mode: 'score', root: b.id };
  assert.equal(difference(b, next).total, 1);
  next.suite.questions[0].turns = ['新题面'];
  assert.deepEqual(eligible(b, next.suite, 'score'), []);
  assert.throws(() => regrade(next, b));
  assert.equal(difference(b, next).total, 0);
});
test('任务通过仍可复测质量问题，统计同题退化与重复稳定性', () => {
  const { b, q, r } = sample();
  const next = structuredClone(b);
  r.grade = verdict(q, { M1: [1, '达成'], V1: [0, '未发生'], Q1: [1, '说明不够'] });
  assert.deepEqual(eligible(b, b.suite, 'issues'), ['A1']);
  const result = difference(b, next, [b, next]);
  assert.deepEqual(result.stability, [0, 1, 2]);
  assert.deepEqual(result.rows[0].plus, ['M1', 'V1']);
  assert.equal(result.rows[0].result, '新增退化');
});
test('非云帆不可写入策略，评分修订拒绝旧版本', async () => {
  const { b } = sample(),
    req = { b, state: { suites: [b.suite] }, busy: () => false };
  await assert.rejects(
    loopAction({ ...req, path: 'apply-policy', d: { rev: 3, confirm: true } }),
    /本地云帆/,
  );
  await assert.rejects(loopAction({ ...req, path: 'save-rules', d: { rev: 1 } }), /更新/);
});

test('复核模型能读到中间步骤与交付输出，无法定位的原话保留不确定性', async () => {
  const { b, r } = sample();
  const body = '甲'.repeat(1800) + '核验点' + '乙'.repeat(1800);
  r.trace.unshift({ title: '生成', output: body });
  await diagnose(b, null, async (prompt) => {
    assert.ok(prompt.includes('核验点'));
    assert.ok(prompt.includes('"final":true'));
    return JSON.stringify({
      issues: faults(b).map((f) => ({
        key: f.key,
        kind: '内容错误',
        cause: 'Agent',
        refs: [{ step: 1, quote: '不存在的引文' }],
      })),
    });
  });
  assert.ok(faults(b).every((x) => x.cause === '证据不足' && x.refs[0].line === 0));
});
test('遗漏、执行中断与前后矛盾使用不同的定位方式', () => {
  const { q, r } = sample();
  const f = issuesOf(q, r)[0];
  const pair = verify(
    r,
    f,
    {
      kind: '前后矛盾',
      cause: 'Agent',
      refs: [
        { step: 1, quote: '目标' },
        { step: 1, quote: '正文' },
      ],
    },
    true,
  );
  assert.deepEqual(
    pair.refs.map((r) => r.line),
    [1, 2],
  );
  delete r.grade;
  r.state = 'error';
  r.error = '本次中断';
  r.trace.push({ title: '执行中断', status: 'error', output: r.error });
  const [err] = issuesOf(q, r);
  assert.equal(err.id, 'ERR');
  assert.equal(err.refs[0].step, 4);
});
test('版本指标区分裁判与模型变化，不计入写作成本', () => {
  const { b, r } = sample();
  b.judge = 'J';
  b.model = 'A';
  const event = { input: '文本', ms: 70, usage: { input: 80, output: 30 }, status: 'ok' };
  Object.assign(r.trace[0], event);
  Object.assign(r.trace[1], event);
  const other = structuredClone(b);
  let d = difference(b, other);
  assert.equal(d.metrics[0].tokens, 110);
  assert.equal(d.metrics[0].ms, 70);
  other.judge = 'K';
  assert.equal(difference(b, other).total, 0);
  other.judge = 'J';
  other.model = 'B';
  assert.equal(difference(b, other).rows[0].reason, '模型不同');
});
