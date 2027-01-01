import './test-env.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createMonitor, signalOf, usageOf, hide } from './online.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
function event(id = randomUUID()) {
  return {
    id,
    session: 'one',
    at: Date.now(),
    model: 'test',
    mode: '需求澄清',
    question: '帮我写 PRD',
    answer: '',
    status: 'failed',
    duration: 431,
    events: [{ kind: 'blocked', title: '连接失败', ms: 431 }],
    calls: [
      { ok: true, in: 12, out: 5, ms: 200 },
      { ok: false, ms: 231 },
    ],
  };
}
test('多用户隔离、授权、幂等、原文保护、分析和复核', async (t) => {
  const dir = mkdtempSync(tmpdir() + '/observe-test-');
  const m = createMonitor({
    dir,
    port: 0,
    localFile: dir + '/none',
    adminKey: 'locked',
    invoke: async (prompt) => {
      assert.ok(!prompt.includes('sk-abcdefghijklmnop'));
      return JSON.stringify({
        verdict: '疑似问题',
        step: 1,
        reason: '异常',
        cause: '连接失败',
        fix: '检查服务',
        test: '重连',
      });
    },
  });
  t.after(() => m.close());
  await once(m.server, 'listening');
  const url = 'http://127.0.0.1:' + m.server.address().port + '/v1/events';
  await assert.rejects(m.route('list', {}), /口令/);
  const api = (path, d = {}) => m.route(path, { ...d, auth: 'locked' });
  const a = await api('source', { name: '甲' }),
    b = await api('source', { name: '乙' });
  const row = { ...event(), question: 'sk-abcdefghijklmnop', authorization: 'never', actor: 'forged' };
  const post = (token, body) =>
    fetch(url, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    });
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await post('bad', row)).status, 401);
  assert.equal((await post(a.token, {})).status, 400);
  assert.equal((await post(a.token, { ...row, session: null })).status, 400);
  for (const token of [a.token, a.token, b.token]) assert.equal((await post(token, row)).status, 200);
  const s = await api('list');
  assert.equal(s.rows.length, 2);
  assert.equal(new Set(s.rows.map((r) => r.actor)).size, 2);
  assert.ok(!JSON.stringify(s).includes(a.token));
  assert.ok(!JSON.stringify(s).includes('sk-abcdef'));
  const { key } = s.rows[0];
  assert.equal(s.rows[0].usage.total, 17);
  assert.equal(s.rows[0].usage.known, 1);
  const x = await api('detail', { key, raw: true });
  assert.equal(x.session.length, 1);
  assert.ok(!JSON.stringify(x).includes('never'));
  await assert.rejects(api('analyze', { key }), /确认/);
  await api('analyze', { key, confirm: true });
  await api('review', { key, status: 'ok', note: '已核对' });
  const after = await api('detail', { key });
  assert.equal(after.row.bad, 'ok');
  assert.equal(after.row.ai.step, 1);
  await api('source', { revoke: s.sources.find((r) => r.name === '甲').id });
  assert.equal((await post(a.token, event())).status, 401);
  assert.equal((await post(b.token, event())).status, 200);
});
test('未上报用量不当作零，取消不算失败，用户纠正是前一轮的线索', () => {
  assert.equal(usageOf([]).total, null);
  assert.equal(usageOf([{ total: 0, in: 0, out: 0 }]).total, 0);
  assert.deepEqual(signalOf({ ...event(), status: 'cancelled' }), []);
  assert.ok(
    signalOf({ ...event(), status: 'done', answer: '回答' }, { question: '你理解错了，先别写' }).includes(
      '用户纠正',
    ),
  );
  assert.equal(hide('test@example.com 13900000000'), '[邮箱] [手机号]');
});

test('旧版 Node 没有自带数据库时，只有线上日志用不了', () => {
  const code = "const m = (await import('./online.mjs')).createMonitor(); await m.route('list', {}).catch((e) => console.log(e.message)); m.close()";
  const out = spawnSync(process.execPath, ['--no-experimental-sqlite', '--input-type=module', '-e', code], { encoding: 'utf8', env: process.env });
  assert.match(out.stdout, /Node\.js 22\.13/, out.stderr);
});
test('按阻塞证据细分执行失败，正常对话提到超时不会报错', () => {
  const row = { ...event(), events: [] };
  for (const [answer, tag] of [
    ['模型请求连接失败', '连接失败'],
    ['连接超时', '响应超时'],
    ['超出范围的方法', '方法选择被拦截'],
    ['HTTP 503', '模型服务异常'],
    ['服务未返回有效 JSON', '响应格式异常'],
  ]) {
    assert.deepEqual(signalOf({ ...row, answer }), [tag]);
    assert.deepEqual(signalOf({ ...row, answer, calls: [], status: 'done' }), []);
  }
});
