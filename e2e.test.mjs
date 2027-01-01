// 用一个假的模型接口，把整条流程真跑一遍：考裁判 → 评测 → 判分 → 人工改判 → 重启后还在。
import './test-env.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';

const calls = [];
// 假模型出的三道题。故意把主线标错、场景名写乱，看服务端能不能理顺。
const drafts = ['先问清楚', '过期了怎么办', '改主意了'].map((name, i) => ({
  scenario: i ? '别的名字' : '用户来退货',
  flow: '随便写的',
  node: '能退吗',
  action: '查规定',
  branch: i === 1 ? '主线' : '否',
  rejoin: '结束',
  mode: 'revise',
  name,
  success: '照规定答。',
  context: '',
  turns: ['能退吗？'],
  answers: ['能退。'],
  m: ['说了能退。'],
  v: ['说不能退。'],
  b: ['没说怎么退。'],
  note: '',
}));
const fake = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  const { model, messages } = JSON.parse(body),
    text = messages.at(-1).content;
  calls.push({ url: req.url, key: req.headers.authorization, model, text });
  // 裁判的请求里有规则。被测回答里出现「坏答案」，就判第一条没做到。
  const judging = text.includes('"规则":');
  const content = text.includes('AI Agent 的评测题集')
    ? JSON.stringify({ name: '', questions: drafts })
    : !judging
    ? '坏答案'
    : '```json\n' +
      JSON.stringify({
        rows: [...text.matchAll(/"([MVQ]\d)":/g)].map(([, id]) => ({
          id,
          hit: id[0] === 'M' && !(id === 'M1' && text.includes('坏答案')),
          evidence: '依据' + id,
        })),
      }) +
      '\n```';
  res.end(JSON.stringify({ choices: [{ message: { content } }] }));
});
fake.listen(0, '127.0.0.1');
await once(fake, 'listening');
after(() => fake.close());
const base = `http://127.0.0.1:${fake.address().port}`;
async function boot(port, env) {
  const app = spawn(process.execPath, ['server.mjs'], {
    cwd: import.meta.dirname,
    env: { ...process.env, STUDIO_PORT: String(port), YUNFAN_DIR: '', PROMPTFOO_DIR: '', ...env },
  });
  let log = '';
  app.stderr.on('data', (x) => (log += x));
  await Promise.race([once(app.stdout, 'data'), once(app, 'exit').then(() => assert.fail(log))]);
  const api = async (name, data = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Studio': '1' },
      body: JSON.stringify(data),
    });
    const x = await r.json();
    if (!r.ok) throw Error(x.error);
    return x;
  };
  const finish = async (id) => {
    for (let i = 0; i < 100; i++) {
      const b = (await api('state')).batches.find((t) => t.id === id);
      if (b && !['running', 'waiting', 'syncing'].includes(b.status)) return b;
      await wait(50);
    }
    assert.fail('评测没有结束');
  };
  return { api, finish, stop: () => (app.kill(), once(app, 'exit')) };
}
test('没有 Codex 时，用模型接口走完整条流程', { timeout: 30000 }, async (t) => {
  const home = mkdtempSync(tmpdir() + '/pingjing-e2e-'),
    port = 20000 + (process.pid % 20000),
    env = {
      DATA_DIR: home,
      MODEL_BASE_URL: base + '/v1/',
      MODEL_NAME: 'fake-1',
      MODEL_API_KEY: 'secret-key-1',
    };
  let app = await boot(port, env);
  t.after(() => app.stop());
  const state = await app.api('state'),
    suite = state.suites[0],
    ids = ['S1', 'S2'];
  assert.equal(state.engine, 'fake-1');
  assert.deepEqual(await app.api('auth'), { ok: true });

  const exam = await app.finish((await app.api('calibrate', { suite: suite.id, rev: suite.rev, ids })).id);
  assert.equal(exam.status, 'done');
  assert(exam.rows.every((r) => r.grade.pass && !r.outdated));
  assert.equal(calls.length, 2, '考裁判每题只调用一次');

  const run = { suite: suite.id, rev: suite.rev, ids, agent: 'plain', version: 'v1', repeat: 1 };
  const batch = await app.finish((await app.api('run', run)).id);
  assert.deepEqual(
    batch.rows.map((r) => r.grade.failed),
    [['M1'], ['M1']],
  );
  assert.equal(calls.length, 6);
  assert.deepEqual(await app.api('live', { id: batch.id, qid: 'S1' }), { over: true }, '跑完就不用再问了');
  assert(
    calls.every(
      (c) => c.url === '/v1/chat/completions' && c.key === 'Bearer secret-key-1' && c.model === 'fake-1',
    ),
  );
  const answer = suite.questions.find((q) => q.id === 'S2').answers[0].slice(0, 20);
  assert(
    calls.slice(2).every((c) => !c.text.includes(answer)),
    '标准答案不能发给被测 AI 和裁判',
  );

  await app.api('review', { id: batch.id, qid: 'S1', flips: ['M1'] });
  await assert.rejects(app.api('review', { id: batch.id, qid: 'S1', flips: ['M9'] }), /没有找到/);
  await assert.rejects(app.api('run', { ...run, agent: 'none' }), /刷新/);
  await app.stop();

  app = await boot(port, env);
  const after = (await app.api('state')).batches.find((b) => b.id === batch.id);
  assert.deepEqual(
    after.rows.map((r) => r.grade.pass),
    [true, false],
  );
  assert.deepEqual(after.rows[0].review.flips, ['M1']);
  const saved = readdirSync(home, { recursive: true })
    .filter((f) => f.endsWith('.json'))
    .map((f) => readFileSync(home + '/' + f, 'utf8'));
  assert(saved.length > 2 && saved.every((s) => !s.includes('secret-key-1')), '密钥不能写进记录');
});

test('云帆换一个模型写稿：密钥各用各的，成绩按模型分开', { timeout: 30000 }, async (t) => {
  // 只有一个动作的假云帆：把用户的话发给模型，原样返回。
  const yunfan = mkdtempSync(tmpdir() + '/pingjing-yunfan-');
  mkdirSync(yunfan + '/src');
  mkdirSync(yunfan + '/ui');
  writeFileSync(
    yunfan + '/src/writer.mjs',
    `export const parts = [];
export const draft = async ({ doc }) => ({ sections: [{ name: '怎么测', body: doc.title + '：' + doc.ask.split('\\n')[0] }] });
export const revise = async ({ message }) =>
  message.includes('120～200')
    ? { reply: '改好了', sections: [{ name: '项目背景', body: '只改了字数' }] }
    : { reply: '另建一份', sections: [], create: { title: '检查清单', ask: '写清步骤' } };
export async function scout({ request, signal, message }) {
  const { content } = await request({}, [{ role: 'user', content: message }], [], signal);
  return { reply: content, scenes: [], questions: [], focus: '', done: true };
}`,
  );
  writeFileSync(yunfan + '/ui/prddoc.js', "module.exports = { MARK: '〔待〕', mergeScenes: (a) => a, merge: (a, b) => b, join: (n, s) => '# ' + n + s.map((x) => '## ' + x.name + x.body) };");
  const app = await boot(20001 + (process.pid % 20000), {
    DATA_DIR: mkdtempSync(tmpdir() + '/pingjing-e2e-'),
    YUNFAN_DIR: yunfan,
    MODEL_BASE_URL: base + '/v1/',
    MODEL_NAME: 'judge-1',
    MODEL_API_KEY: 'judge-key',
  });
  t.after(() => app.stop());
  const suite = (await app.api('state')).suites[0],
    writer = await app.api('connection', {
      name: '写作模型',
      kind: 'chat',
      endpoint: base + '/writer',
      model: 'writer-1',
      token: 'writer-key',
    }),
    run = { suite: suite.id, rev: suite.rev, ids: ['S1'], agent: 'yunfan', version: 'v1', repeat: 1 };
  const versions = [],
    judge = ['/v1/chat/completions', 'Bearer judge-key', 'judge-1'];
  for (const via of ['', writer.id]) {
    calls.length = 0;
    const b = await app.finish((await app.api('run', { ...run, via })).id);
    assert.equal(b.status, 'done');
    versions.push(b.version);
    assert.deepEqual(
      calls.map((c) => [c.url, c.key, c.model]),
      [
        via ? ['/writer', 'Bearer writer-key', 'writer-1'] : judge,
        judge,
      ],
    );
  }
  assert.deepEqual(versions, ['v1', 'v1 · writer-1']);
  // 改旧稿的题：评测台自己加的标题不能算到云帆头上。
  const { id } = await app.api('run', { ...run, ids: ['S6'] });
  await app.finish(id);
  assert.deepEqual((await app.api('detail', { id })).rows[0].answers, ['改好了\n\n修订后正文\n只改了字数']);
  // 云帆说要另建一份文档，真产品会接着写完。只记一句「要新建」就判分，是冤枉它。
  const made = await app.api('run', { ...run, ids: ['S4'] });
  await app.finish(made.id);
  assert.deepEqual((await app.api('detail', made)).rows[0].answers, ['另建一份\n\n# 检查清单## 怎么测检查清单：写清步骤']);
});

test('AI 加场景、补一道题：排好题号和主线，保存前不动原来的题', { timeout: 30000 }, async (t) => {
  const app = await boot(20002 + (process.pid % 20000), {
    DATA_DIR: mkdtempSync(tmpdir() + '/pingjing-e2e-'),
    MODEL_BASE_URL: base + '/v1/',
    MODEL_NAME: 'fake-1',
  });
  t.after(() => app.stop());
  const s = (await app.api('state')).suites[0],
    { scenario, flow } = s.questions[0],
    ask = (kind, wish = '') => app.api('grow', { name: s.name, questions: s.questions, kind, wish, scenario, flow });
  calls.length = 0;
  const scene = (await ask('scene', '过期退货')).questions;
  assert(calls[0].text.includes('出题人想考：过期退货') && calls[0].text.includes(s.questions[1].name));
  assert.deepEqual(scene.map((q) => [q.id, q.branch, q.scenario, q.flow]), [
    ['A0', '主线', '用户来退货', '用户来退货'],
    ['A1', '否', '用户来退货', '用户来退货'],
    ['A2', '否', '用户来退货', '用户来退货'],
  ]);
  assert.deepEqual(scene[0].answers, ['能退。'], '标准答案一起写好');
  const [one, ...more] = (await ask('question')).questions;
  assert.deepEqual([one.id, one.branch, one.scenario, one.flow, more.length], ['S7', '否', scenario, flow, 0]);
  assert(calls[1].text.includes('没有说'));
  assert.deepEqual((await app.api('state')).suites[0], s, '没点保存，题集不变');
  const saved = await app.api('suite', { ...s, questions: [...s.questions, ...scene, one] });
  assert.equal(saved.questions.length, s.questions.length + 4);
  assert.equal(saved.rev, s.rev + 1);
  await assert.rejects(app.api('grow', { name: s.name, questions: s.questions, kind: 'question', scenario: '没有', flow }), /刷新/);
});

test('闭环保留原答和初版题集，撤回也生成版本，案例可重新调用同一 Agent', {timeout:30000}, async t=>{
 const home=mkdtempSync(tmpdir()+'/loop-e2e-');
 const app=await boot(21000+(process.pid%20000),{DATA_DIR:home,MODEL_BASE_URL:base+'/v1/',MODEL_NAME:'fake-1',MODEL_API_KEY:'test-only'});
 t.after(()=>app.stop());
 const s=(await app.api('state')).suites[0];
 const {id}=await app.api('run',{suite:s.id,rev:s.rev,agent:'plain',ids:['S1'],version:'first'});
 await app.finish(id);
 const {issues}=await app.api('analysis',{id});
 const f=issues[0];
 assert.equal(f.key,'S1.M1');
 const note={id,key:f.key,refs:[{step:1,quote:'坏答案'}],reason:'验收',kind:'内容错误',cause:'混合'};
 await app.api('annotate',note);
 assert.equal((await app.api('library',{id})).length,1);
 const changes=[{key:f.key,old:f.rule,text:f.rule+' 允许等义表达。'}];
 const s2=await app.api('save-rules',{id,rev:s.rev,changes});
 await assert.rejects(app.api('save-rules',{id,rev:s.rev,changes}),/更新/);
 const b=await app.finish((await app.api('retest',{id,mode:'score',rev:s2.rev})).id);
 const snap=await app.api('detail',{id});
 const after=await app.api('detail',{id:b.id});
 assert.equal(after.rows[0].trace.filter(t=>!t.title.includes('判分')&&t.input).length,1);
 assert.deepEqual(after.rows[0].answers,snap.rows[0].answers);
 assert.equal(snap.suite.rev,s.rev);
 const s3=await app.api('undo-rules',{id,rev:s2.rev});
 assert.equal(s3.rev,s.rev+2);
 assert.deepEqual(s3.questions[0].m,s.questions[0].m);
 const retest=await app.finish((await app.api('retest',{id,mode:'cases',rev:s3.rev})).id);
 assert.equal(retest.rows.length,1);
 assert.equal((await app.api('library',{id}))[0].status,'仍有问题');
 await app.api('review',{id,qid:'S1',flips:['M1']});
 assert.equal((await app.api('library',{id})).length,0);
});
