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
const fake = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  const { model, messages } = JSON.parse(body),
    text = messages.at(-1).content;
  calls.push({ url: req.url, key: req.headers.authorization, model, text });
  // 裁判的请求里有规则。被测回答里出现「坏答案」，就判第一条没做到。
  const judging = text.includes('"规则":');
  const content = !judging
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
export const draft = null, revise = null;
export async function scout({ request, signal, message }) {
  const { content } = await request({}, [{ role: 'user', content: message }], [], signal);
  return { reply: content, scenes: [], questions: [], focus: '', done: true };
}`,
  );
  writeFileSync(yunfan + '/ui/prddoc.js', "module.exports = { MARK: '〔待〕', mergeScenes: (a) => a };");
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
});
