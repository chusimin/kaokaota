import './test-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sawOf, traceStory, traceHTML, human } from './web/viz.js';
import { reel } from './web/live.js';
import { batchReport, batchHTML } from './web/batch-report.js';
import { shareHTML, singleReport } from './web/share.js';
const q = {
  id: 'A0',
  name: '写一份 PRD <b>',
  scenario: '场景',
  success: '写出来',
  turns: ['帮我写', '继续'],
  m: ['先问清楚', '写明验收'],
  v: ['编数据'],
  b: ['没标建议'],
};
const events = [
  { title: '载入云帆工作台', status: 'ok', output: '隔离项目' },
  { title: '用户输入 · 第 1 轮', status: 'ok', output: '帮我写' },
  { title: '需求澄清 · 第 1 轮', status: 'ok', ms: 2000, input: '内部提示', output: '残缺', usage: { input: 100, cache: 0, output: 10 } },
  { title: '工作台自动重试', status: 'ok', output: '内容不完整' },
  { title: '需求澄清 · 第 1 轮', status: 'ok', ms: 3000, input: '内部提示', output: '<场景 名="甲" 本期="">\n<场景 名="乙" 去掉="是">\n<问题>\n问：要什么？\n问：给谁？' },
  { title: '工作台输出 · 第 1 轮', status: 'ok', output: '你要什么？' },
  { title: '用户输入 · 第 2 轮', status: 'ok', output: '继续' },
  { title: '写作 · 背景', status: 'ok', ms: 4000, input: '内部提示', output: '一二三四' },
  { title: '写作 · 验收', status: 'ok', ms: 1000, input: '内部提示', output: '五六' },
  { title: '合并章节 · 背景', status: 'ok', output: '一二三四' },
  { title: '工作台输出 · 第 2 轮', status: 'ok', output: '全文' },
  { title: '裁判 · 逐项判分', status: 'ok', ms: 500, input: '判分材料', output: '{"rows":[{"id":"M1","hit":true},{"id":"M2","hit":false}]}' },
  { title: '判定结果', status: 'ok', output: '{}' },
];
const row = {
  id: 'A0',
  state: 'done',
  duration: 11000,
  answers: ['你要什么？', '全文'],
  trace: events,
  grade: {
    pass: false,
    veto: false,
    clean: true,
    failed: ['M2'],
    quality: [],
    items: { M1: [1, '问了'], M2: [0, '第 2 轮没写验收'], V1: [0, '没有'], Q1: [0, '没有'] },
  },
};
const batch = (rows = [row]) => ({
  id: 'abc',
  version: 'v1',
  model: '',
  start: 1,
  agent: { name: '助手' },
  suite: { name: '题集', rev: 1, questions: [q, { ...q, id: 'A1' }] },
  rows,
});
test('过程按轮次归好，重来的、合并的步骤不单独占一行，一条记录都不丢', () => {
  const s = traceStory({ b: batch(), q, r: row });
  assert.deepEqual(s.rounds.map((x) => x.steps.map((t) => [t.title, t.state])), [
    [['需求澄清', 'retry'], ['需求澄清', 'ok']],
    [['写作 · 背景', 'ok'], ['写作 · 验收', 'ok']],
  ]);
  assert.equal(s.rounds[0].steps[1].note, '理出 1 个场景，问了 2 个问题');
  assert.deepEqual(s.rounds[1].steps[0].records.map((x) => x.num), ['08', '10']);
  assert.deepEqual([s.calls, s.retries, s.lost, s.sum], [5, 1, 2000, 10500]);
  const html = traceHTML(s);
  for (let i = 1; i <= events.length; i++)
    assert.equal(html.split('id="trace-' + String(i).padStart(2, '0') + '"').length, 2);
  assert.match(html, /内部提示/);
});
test('回答旁边附上它看到的资料、聊过的话和规矩', () => {
  const given = { context: '第 6 章：低于 3.5 分要检查。' },
    input = '【system】\n规矩一\n\n【user】\n' + JSON.stringify({ 项目名: '甲', 当前正文: '# 标题\n第 6 章：低于 3.5 分要检查。', 项目记忆: '只做外地菜', 刚才问用户的: '几分？', 最近的对话: ['用户：要查吗', '你：要'], 用户这次说: '好' });
  const saw = sawOf(input, given);
  assert.deepEqual(saw.docs.map((d) => d.name), ['题目给的资料', '项目记忆']);
  assert.deepEqual(saw.before, [{ who: '用户', text: '要查吗' }, { who: 'AI', text: '要' }]);
  assert.equal(saw.rules, '规矩一');
  // 不附原始记录时，只列题目里本来就有的背景。
  assert.deepEqual(sawOf(input, given, false), { docs: [{ name: '题目给的资料', text: given.context }], before: [], rules: '' });
  assert.deepEqual(sawOf('看不懂的原文', { context: '' }).docs, []);
});
test('不附原始记录时，过程里没有模型的输入和输出', () => {
  const html = shareHTML(singleReport({ b: batch(), q, r: row }));
  assert(!/内部提示|判分材料|残缺|内容不完整/.test(html));
  assert.match(html, /M2 没做到/);
});
test('整批报告先给结论，没跑完的题不算进及格率', () => {
  const b = batch([row, { id: 'A1', state: 'error', error: '超时', answers: [], trace: [] }]);
  const html = batchHTML(batchReport(b));
  assert.match(html, /1 题里及格 0 题/);
  assert.match(html, /还有 1 题没跑完/);
  assert.match(html, /第 2 轮没写验收/);
  assert(!html.includes('写一份 PRD <b>') && !/内部提示|判分材料|<script/.test(html));
});
test('没判分、没记录的题也能出报告', () => {
  const r = { id: 'A0', state: 'queued', answers: [], trace: [] };
  assert.match(batchHTML(batchReport(batch([r]))), /还没有判完分的题/);
  assert.match(shareHTML(singleReport({ b: batch(), q, r })), /没有留下过程记录/);
  assert.equal(human(439514), '7 分 20 秒');
});
test('正在跑的那一步按当前时间算用时，停下来的不算', () => {
  const going = { title: '写作 · 背景', status: 'running', at: 1000, input: '内部提示' },
    r = { ...row, state: 'running', duration: undefined, answers: [], grade: null, trace: [...events.slice(0, 3), going] };
  const s = traceStory({ b: batch(), q, r }, true, 4500),
    step = s.rounds[0].steps.at(-1);
  assert.deepEqual([step.state, step.ms, step.from, s.sum], ['running', 3500, 2000, 5500]);
  assert.match(traceHTML(s, { live: '进行中' }), /vz-s running[^]*正在写…/);
  const dead = traceStory({ b: batch(), q, r: { ...r, state: 'stopped' } }, true, 4500);
  assert.deepEqual([dead.rounds[0].steps.at(-1).state, dead.rounds[0].steps.at(-1).ms], ['open', null]);
});
test('报错后没跑到的轮次说清楚，同一个错只算一次', () => {
  const trace = [...events.slice(0, 2), { title: '需求澄清 · 第 1 轮', status: 'error', ms: 900, output: '超时' }, { title: '执行中断', status: 'error', output: '超时' }];
  const s = traceStory({ b: batch(), q, r: { ...row, state: 'error', grade: null, answers: [], trace } }),
    html = traceHTML(s);
  assert.equal(s.errors, 1);
  assert.deepEqual(s.rounds[0].steps[0].records.map((x) => x.num), ['03', '04']);
  assert.match(html, /第 2 轮没跑到：继续/);
  assert.equal(html.split('id="trace-04"').length, 2);
});
test('考裁判的记录不冒充 AI 的回答，也说清有没有用工具', () => {
  const b = { ...batch(), agent: { id: 'reference', name: '标准答案（考裁判）' } },
    html = traceHTML(traceStory({ b, q, r: row }));
  assert(html.includes('标准答案') && !html.includes('AI 说') && !html.includes('调用模型'));
  assert(shareHTML(singleReport({ b, q, r: row })).includes('没有让 AI 答题'));
  assert(batchHTML(batchReport({ ...b, rows: [row] })).includes('没有让 AI 答题'));
  const real = traceHTML(traceStory({ b: batch(), q, r: row }));
  assert(real.includes('AI 说') && real.includes('没有调用工具'));
  const remote = { ...batch(), agent: { id: 'x', name: '外部服务', endpoint: 'https://example.com' } };
  assert(!traceHTML(traceStory({ b: remote, q, r: row })).includes('没有调用工具'));
});
test('只刷新数字时不带原文', () => {
  const html = traceHTML(traceStory({ b: batch(), q, r: row }), { light: true });
  assert(!/内部提示|判分材料/.test(html));
  assert.equal(html.split('data-skip').length - 1, 7);
});
test('重放按顺序走，回答不会提前出现，放完就停', () => {
  const film = reel({ b: batch(), q, r: row });
  let last = -1;
  for (let at = 0; at < film.length; at += 50) {
    const { step, now, detail } = film.frame(at),
      s = traceStory(detail, true, now);
    assert(step >= last);
    last = step;
    assert.equal(detail.r.trace.length, step + 1);
    assert.equal(Boolean(s.rounds[0].answer), step >= 5);
    assert.equal(Boolean(s.rounds[1].answer), step >= 10);
    assert(s.sum <= 10500);
  }
  assert.equal(last, events.length - 1);
  assert.equal(film.frame(film.length + 1), null);
});
