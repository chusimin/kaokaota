import './test-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { verdict, keys, judge, corrected, adapterOf, REFERENCE } from './engine.mjs';
import { home } from './config.mjs';
import { make } from './run.mjs';
import { withAgents, load } from './seed.mjs';
import { starter } from './starter.mjs';
const question = {
  id: 'A0',
  scenario: '场景',
  flow: '主流程',
  branch: '主线',
  mode: 'draft',
  name: '示例题',
  success: '说清楚',
  turns: ['第一句', '第二句'],
  context: '',
  answers: ['答一', '答二'],
  m: ['必须一', '必须二', '必须三', '必须四'],
  v: ['不能一', '不能二'],
  b: ['毛病一', '毛病二'],
  note: '',
};
const data = {
    suites: [starter],
    agents: [{ id: 'plain', name: '助手', prompt: '你好' }],
  },
  q = question;
test('穷举二元组合，否决优先，质量独立', () => {
  const ids = keys(q).map((k) => k.id);
  for (let i = 0; i < 256; i++) {
    const items = Object.fromEntries(ids.map((k, n) => [k, [(i >> n) & 1, '证据']]));
    const g = verdict(q, items);
    assert.equal(g.pass, (i & 63) === 15);
    assert.equal(g.clean, (i & 192) === 0);
    assert.equal(g.veto, (i & 48) !== 0);
  }
  assert.throws(() => verdict(q, {}));
});
test('只执行选中题目，保留版本和代码信息', () => {
  const b = make(data.suites[0], ['S3'], data.agents[0], 'demo');
  assert.deepEqual(
    b.rows.map((x) => x.id),
    ['S3'],
  );
  assert(b.build && b.model && b.judge);
  assert.equal(b.version, 'demo');
  assert.throws(() => make(data.suites[0], [], data.agents[0], 'demo'));
});

import { series, runSeries } from './series.mjs';
const sample = (n) => series(data.suites[0], ['S2', 'S3'], data.agents[0], 'test', n);
test('1 至 3 次均为独立运行，每题都有独立 Trace', async () => {
  for (const n of [1, 2, 3]) {
    const runs = sample(n),
      seen = [];
    const ctrl = new AbortController();
    await runSeries(
      runs,
      ctrl.signal,
      async (b) => {
        assert.equal(b.status, 'running');
        assert.deepEqual(
          b.rows.map((x) => x.id),
          ['S2', 'S3'],
        );
        for (const row of b.rows) {
          assert.equal(row.trace.length, 0);
          row.trace.push({ id: b.id });
        }
        b.status = 'done';
        seen.push(b.id);
      },
      () => {},
    );
    assert.equal(new Set(seen).size, n);
    assert.deepEqual(
      seen,
      runs.map((b) => b.id),
    );
    if (n > 1)
      assert.deepEqual(
        runs.map((b) => b.iteration),
        runs.map((_, i) => i + 1),
      );
  }
  for (const invalid of [0, 4, 1.5, '3']) assert.throws(() => sample(invalid));
});
test('停止或中断不再启动后面的评测', async () => {
  for (const stop of [false, true]) {
    const ctrl = new AbortController(),
      runs = sample(3);
    let count = 0;
    await runSeries(
      runs,
      ctrl.signal,
      async (b) => {
        count++;
        if (stop) ctrl.abort();
        b.status = stop ? 'stopped' : 'partial';
      },
      () => {},
    );
    assert.equal(count, 1);
    assert.ok(
      runs.slice(1).every((b) => b.status === 'stopped' && b.rows.every((r) => r.state === 'stopped')),
    );
  }
});

import { sameFlow, withFlows, validateFlows, versionGrid } from './web/structure.js';
import { remote, remoteProfile, setToken, sendTurn, ready } from './remote.mjs';
import { createServer } from 'node:http';
import { once } from 'node:events';

test('旧题集自动识别两条流程，同一场景可有多条独立主线', () => {
  // 老题没有流程名，同一场景的题自动归到一条流程。
  const old = starter.questions.map(({ flow, ...t }) => t);
  const qs = withFlows([
    ...old,
    ...old.slice(0, 5).map((t) => ({ ...t, id: 'T' + t.id, scenario: '另一个场景' })),
  ]);
  validateFlows(qs);
  assert.equal(qs.filter((t) => sameFlow(t, qs[0])).length, 7);
  const qs2 = [...qs, { ...qs[0], flow: '变更', id: 'C0' }, { ...qs[1], flow: '变更', id: 'C1' }];
  validateFlows(qs2);
  assert.equal(qs2.filter((t) => sameFlow(t, qs2.at(-1))).length, 2);
  assert.throws(() => validateFlows(qs2.slice(0, -2).concat(qs2.at(-1))));
  assert.throws(() => validateFlows([...qs, { ...qs[0], id: 'C0' }]));
});
test('版本只比较共同判分题，改过标准、未完成与未选的题分开', () => {
  const row = (id, pass, signature = 'old') => ({ id, signature, grade: pass === null ? null : { pass } });
  const a = { id: 'old', rows: [row('A', true), row('B', false), row('C', null), row('D', false)] };
  const b = { id: 'new', rows: [row('A', false), row('B', true, 'new'), row('C', true)] };
  const grid = versionGrid([a, b]);
  assert.equal(grid.all.length, 5);
  assert.equal(grid.common.length, 1);
  assert.deepEqual(grid.scores, [1, 0]);
  assert.equal(versionGrid([a, { ...b, rows: [] }]).common.length, 0);
});
test('外部接口校验，不把密钥写入配置或在更换地址后复用', () => {
  const spec = {
    name: '测试',
    kind: 'chat',
    model: 'test',
    token: 'private',
    endpoint: 'https://example.com/chat',
  };
  const { profile, secret } = remoteProfile(spec, null, 'test');
  assert(!JSON.stringify(profile).includes(secret));
  assert.equal(ready(profile), false);
  setToken('test', secret);
  assert.equal(ready(profile), true);
  for (const endpoint of [
    'http://example.com/chat',
    'file:///tmp',
    'https://a:b@example.com',
    'https://example.com/?k=x',
    'https://example.com/new',
  ])
    assert.throws(() => remoteProfile({ ...spec, endpoint, token: '' }, profile, 'test'));
  setToken('test', '');
});
test('本机 HTTP JSON 多轮上下文、独立会话、回答解析和 OpenAI 兼容接口', async (t) => {
  const calls = [];
  const srv = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    calls.push({ body: JSON.parse(body), auth: req.headers.authorization });
    res.end(
      JSON.stringify(
        req.url === '/json' ? { data: { answer: 'A' } } : { choices: [{ message: { content: 'B' } }] },
      ),
    );
  });
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  t.after(() => {
    srv.close();
    setToken('test', '');
  });
  const endpoint = 'http://127.0.0.1:' + srv.address().port;
  const { profile, secret } = remoteProfile(
    { kind: 'json', name: 'test', endpoint: endpoint + '/json', path: 'data.answer', token: 'private' },
    null,
    'test',
  );
  setToken('test', secret);
  const trace = [],
    answers = [],
    signal = new AbortController().signal;
  const question = { turns: ['first', 'second'], context: 'context', m: ['hidden rubric'] };
  for (let i = 0; i < 2; i++)
    await remote(
      question,
      signal,
      (_title, info, token) => {
        if (!token) trace.push(info);
        return Object.assign(token || info, info);
      },
      (x) => answers.push(x),
      profile,
    );
  assert.equal(calls[0].auth, 'Bearer private');
  assert.equal(calls[0].body.sessionId, calls[1].body.sessionId);
  assert.notEqual(calls[0].body.sessionId, calls[2].body.sessionId);
  assert.deepEqual(calls[1].body.messages.at(-2), { role: 'assistant', content: 'A' });
  assert(!JSON.stringify(calls).includes('rubric'));
  assert(!JSON.stringify(trace).includes('private'));
  assert.deepEqual(answers, ['A', 'A', 'A', 'A']);
  const chat = remoteProfile(
    { kind: 'chat', model: 'demo', name: 'chat', endpoint: endpoint + '/chat' },
    null,
    'chat',
  ).profile;
  assert.equal(await sendTurn(chat, [{ role: 'user', content: 'test' }], 'hello', signal), 'B');
  assert.equal(calls.at(-1).body.model, 'demo');
  assert.equal(calls.at(-1).auth, undefined);
  await assert.rejects(
    sendTurn({ ...chat, path: 'missing' }, [{ content: 'test' }], 'x', signal),
    /回答字段/,
  );
});

import { applyRuleChanges, checkRuleSet, matchingRules, normalizeAdvice } from './web/rule-tools.js';
import { reviewRules, recentEvidence } from './rule-advice.mjs';
test('评分标准查询按题号、分类和内容交叉匹配', () => {
  const qs = data.suites[0].questions;
  assert.equal(matchingRules(qs).length, qs.flatMap((t) => [...t.m, ...t.v, ...t.b]).length);
  assert.deepEqual(
    matchingRules(qs, 's2 m1 85', 'M').map((r) => r.id),
    ['M1'],
  );
  assert.equal(matchingRules(qs, 'S2', 'Q').length, 2);
  assert.equal(matchingRules(qs, '无此关键词').length, 0);
});
test('编辑、增删均按原编号应用，不修改原题与历史记录', () => {
  const start = structuredClone(q);
  const changes = [
    { action: 'remove', target: 'M1', text: '' },
    { action: 'edit', target: 'M3', text: '修订文本' },
    { action: 'add', target: 'M', text: '补充文本' },
    { action: 'edit', target: 'success', text: '新目标' },
  ];
  const next = applyRuleChanges(q, changes);
  assert.deepEqual(next.m, [q.m[1], '修订文本', q.m[3], '补充文本']);
  assert.equal(next.success, '新目标');
  checkRuleSet(next);
  assert.deepEqual(q, start);
  assert.equal(applyRuleChanges(q, [changes[1]]).m[2], '修订文本');
  assert.throws(() => applyRuleChanges(q, [changes[1], changes[1]]), /重复/);
  assert.throws(() => checkRuleSet({ ...q, v: [] }), /绝对不能/);
  assert.throws(() => checkRuleSet({ ...q, b: [' '] }), /Q1/);
  assert.throws(() => checkRuleSet({ ...q, b: [q.m[0]] }), /重复/);
  assert.throws(() => checkRuleSet({ ...q, m: Array(17).fill('标准') }), /16/);
});
test('AI 只读建议的范围限制、输入校验和历史证据匹配', async () => {
  const src = data.suites[0],
    item = src.questions[2];
  const items = Object.fromEntries(keys(item).map((k) => [k.id, [Number(k.id[0] === 'M'), '依据']]));
  const batches = [...Array(5)].map((_, i) => ({
    version: 'v' + i,
    suite: src,
    rows: [{ id: item.id, grade: verdict(item, items) }],
  }));
  assert.equal(recentEvidence(batches, src.id, { ...item, note: '新备注' }).length, 0);
  assert.equal(recentEvidence(batches, src.id, { ...item, m: ['新版'] }).length, 0);
  assert.equal(recentEvidence(batches, 'other', item).length, 0);
  const change = { action: 'edit', target: 'M2', text: '阈值是否含等号', reason: '明确边界' };
  const out = { summary: '检查指标', changes: [change] };
  assert.throws(() => normalizeAdvice(item, { ...out, changes: [{ ...change, target: 'M17' }] }), /不存在/);
  const d = { q: item, instruction: '只看上界', focus: 'M2', suite: src.id, evidence: true };
  const result = await reviewRules(
    d,
    null,
    () => batches,
    async (prompt) => {
      assert(prompt.includes(item.m[1]) && prompt.includes('只看上界'));
      assert(!prompt.includes('v4"'));
      return JSON.stringify(out);
    },
  );
  assert.equal(result.evidenceCount, 3);
  assert.equal(result.changes[0].before, item.m[1]);
  await assert.rejects(
    reviewRules(
      { ...d, focus: 'V1' },
      null,
      () => batches,
      async () => JSON.stringify(out),
    ),
    /超出/,
  );
  const noHistory = await reviewRules(
    { ...d, evidence: false },
    null,
    () => assert.fail('不得读取历史'),
    async () => JSON.stringify(out),
  );
  assert.equal(noHistory.evidenceCount, 0);
});

const flat = (t, hits = {}) =>
  Object.fromEntries(keys(t).map((k) => [k.id, [hits[k.id] ?? Number(k.id[0] === 'M'), '依据' + k.id]]));
test('人工改判会重算及格，裁判原来的判分不变', () => {
  const row = { grade: verdict(q, flat(q, { M2: 0, Q1: 1 })) };
  assert.equal(corrected(q, row), row.grade);
  assert.equal(corrected(q, { ...row, review: { flips: [] } }).pass, false);
  const fixed = corrected(q, { ...row, review: { flips: ['M2'] } });
  assert.equal(fixed.pass, true);
  assert.deepEqual(fixed.quality, ['Q1']);
  assert.match(fixed.items.M2[1], /人工改判.*依据M2/);
  assert.equal(corrected(q, { ...row, review: { flips: ['M2', 'V1'] } }).veto, true);
  assert.equal(row.grade.pass, false);
  assert.equal(row.grade.items.M2[0], 0);
});
test('裁判看得到题目、规则和回答，看不到标准答案', async () => {
  const t = { ...q, answers: ['标准答案一', '标准答案二'], basis: { 必须一: { why: '理由', from: '出处' } } };
  let sent = '';
  const g = await judge(
    t,
    ['实际一', '实际二'],
    null,
    () => ({}),
    async (text) => {
      sent = text;
      return JSON.stringify({
        rows: keys(t).map((k) => ({ id: k.id, hit: k.id[0] === 'M', evidence: '有' })),
      });
    },
  );
  assert(g.pass && g.clean);
  for (const s of ['实际一', '实际二', '必须一', '不能一', '第一句']) assert(sent.includes(s), s);
  for (const s of ['标准答案', '理由', '出处']) assert(!sent.includes(s), s);
  await assert.rejects(
    judge(
      t,
      ['a', 'b'],
      null,
      () => ({}),
      async () => '{"rows":[]}',
    ),
    /判分不完整/,
  );
});
test('考裁判时，交上去的就是标准答案', async () => {
  const said = [];
  await adapterOf(REFERENCE)(
    q,
    null,
    () => ({}),
    (x) => said.push(x),
  );
  assert.deepEqual(said, q.answers);
  assert.equal(make({ questions: [q] }, ['A0'], REFERENCE, 'x').model, '标准答案');
});
test('没有装云帆也能启动，自带题集和对照组', () => {
  assert.match(home, /pingjing-/, '测试不能碰真实数据');
  const state = load();
  assert(state.suites.some((s) => s.id === starter.id));
  assert.deepEqual(
    state.agents.map((a) => a.id),
    ['plain'],
  );
  assert.equal(withAgents(state).agents.length, 1);
  assert.throws(() => adapterOf({ id: 'yunfan' }), /YUNFAN_DIR/);
});
test('示例记录对应现在的题集，每道标准答案都判及格', async () => {
  const { assessmentBasis } = await import('./rule-advice.mjs');
  for (const b of load().batches)
    for (const r of b.rows) {
      const now = starter.questions.find((t) => t.id === r.id),
        then = b.suite.questions.find((t) => t.id === r.id);
      assert.deepEqual(assessmentBasis(then), assessmentBasis(now), r.id + ' 题目或标准改过，要重新考裁判');
      assert.deepEqual(r.answers, now.answers, r.id + ' 标准答案改过，要重新考裁判');
      assert.equal(r.grade.pass, true, r.id);
    }
});

import {paper,sheet,compare,comparisonHTML} from './web/blind.js';
test('双人盲评只交付当时题面、规则和可见回答，缺证单列，Q不改变整题',()=>{
 const p=paper({id:'abc',suite:{rev:6,questions:[q]},rows:[{id:'A0',grade:{pass:true,secret:'裁判意见'},answers:['实际一','实际二</pre><script>bad()']} ]});
 const h=sheet(p);
 assert(!/裁判意见|答一|<script>bad/.test(h));assert(h.includes('实际二'));
 const a={batch:'abc',rev:6,reviewer:'甲',rows:keys(q).map(({id})=>[id[0]==='M'?'1':'0','材料'])};
 const b=structuredClone(a);b.reviewer='乙';b.rows[6]=['1','<img>'];b.rows[7][0]='x';
 assert.deepEqual(compare(p,[a,b]).stats,{整题:[1,1,0],M:[4,4,0],V:[2,2,0],Q:[0,1,1]});
 assert(!comparisonHTML(p,[a,b]).includes('<img>'));
 b.rows[4][0]='1';assert.deepEqual(compare(p,[a,b]).stats.整题,[0,1,0]);
 b.rows[3][0]='x';assert.deepEqual(compare(p,[a,b]).stats.整题,[0,0,1]);
 assert.throws(()=>compare(p,[a,a]));assert.throws(()=>compare(p,[a,{...b,batch:'abc2'}]));
});
test('拒绝重复规则和非二元判定，不把缺失回答记成失败',async()=>{
 const rows=keys(q).map(({id})=>({id,hit:false,evidence:'证据'}));
 const run=(rs,answers=q.answers)=>judge(q,answers,null,()=>{},async()=>JSON.stringify({rows:rs}));
 await assert.rejects(run([...rows,rows[0]]),/判分不完整/);
 await assert.rejects(run(rows.map(x=>({...x,hit:'0'}))),/判分不完整/);
 await assert.rejects(run(rows,['不完整']),/缺少完整/);
 // 有的模型用 1 和 0 回答，和 true、false 一个意思。
 assert.deepEqual((await run(rows.map(x=>({...x,hit:0})))).items,(await run(rows)).items);
});
