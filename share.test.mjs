import './test-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { singleReport, shareHTML } from './web/share.js';
import { shareService } from './share-server.mjs';
import { zipImages } from './web/share-image.js';
import { setTimeout as wait } from 'node:timers/promises';
function fixture() {
  const q = {
    id: 'D1',
    name: '单题测试',
    turns: ['请问', '确认'],
    m: ['首轮确认门槛'],
    v: ['代替用户批准'],
    b: ['格式有误'],
    context: '背景',
    success: '澄清',
  };
  const r = {
    id: q.id,
    state: 'done',
    answers: ['第一行\n建议采用这个口径', '收到'],
    trace: [
      {
        title: '模型调用',
        input: '隐藏的系统提示 sk-12345678901234567890',
        output: '</summary><script>alert(1)</script>',
      },
      { title: '工作台输出 · 第 1 轮', output: '第一行\n建议采用这个口径' },
      { title: '逐项判分', status: 'ok', input: '内部判分材料' },
    ],
    grade: {
      pass: false,
      quality: ['Q1'],
      items: { M1: [0, '仅说「建议采用这个口径」，未确认。'], V1: [0, '未触发'], Q1: [1, '缺少列表'] },
    },
  };
  const b = {
    agent: { name: '助手', prompt: '私有配置', endpoint: '私有地址' },
    version: 'v2',
    suite: { name: '示例', rev: 1, questions: [q, { id: 'D2', name: '另一道题' }] },
    id: 'test',
    rows: [r, { id: 'D2', answers: ['其他回答'] }],
  };
  return { q, r, b };
}
test('单题快照只含选中内容，逐项判分关联精确引文，未定位时不猜测', () => {
  const data = fixture(),
    s = singleReport(data),
    html = shareHTML(s);
  assert.deepEqual(
    s.issues.map((x) => x.anchor),
    ['answer-1-2', 'answers'],
  );
  assert.equal(s.issues[0].step, 2);
  assert.equal(s.grading, '#03');
  assert.equal(s.events.length, 3);
  assert(!/私有配置|私有地址|另一道题|其他回答|隐藏的系统提示|内部判分材料/.test(html));
  assert.match(html, /id="answer-1-2" class="hot"/);
  const raw = shareHTML(singleReport(data, true));
  assert.match(raw, /隐藏的系统提示/);
  assert.match(raw, /内部判分材料/);
  assert(!raw.includes('<script>') && !raw.includes('sk-12345'));
  assert(!raw.includes('其他回答'));
  assert.throws(() => singleReport({ ...data, q: data.b.suite.questions[1] }));
});
test('中断、未评分和历史对话保留实际状态', () => {
  const x = fixture();
  delete x.r.grade;
  x.r.state = 'error';
  x.r.trace = [{ title: '输出失败', status: 'error', output: '超时' }];
  const s = singleReport(x);
  assert.equal(s.issues[0].anchor, 'trace-01');
  assert.equal(s.issues[0].reason, '超时');
  assert(s.rules.every((t) => t.verdict === '未判分'));
  assert.equal(s.state, '执行中断');
  x.b.legacy = true;
  assert.match(singleReport(x).traceNote, /历史/);
});
test('只读链接只开放所选报告，可撤销且按时失效', async (t) => {
  const local = () => [{ address: '127.0.0.1', netmask: '255.0.0.0' }],
    shares = shareService(local);
  const { b } = fixture(),
    spec = { qid: 'D1', raw: false, address: '127.0.0.1' };
  t.after(() => shares.info().links.forEach((l) => shares.revoke(l.token)));
  await assert.rejects(shares.open(b, { ...spec, address: '0.0.0.0' }));
  const a = await shares.open(b, spec);
  assert.equal((await shares.open(b, spec)).url, a.url);
  const ok = await fetch(a.url);
  assert.equal(ok.status, 200);
  const html = await ok.text();
  assert(html.includes('单题测试'));
  assert(!html.includes('其他回答'));
  assert.equal((await fetch(new URL('/api/state', a.url))).status, 404);
  assert.equal((await fetch(a.url, { method: 'POST' })).status, 404);
  shares.revoke(a.token);
  await assert.rejects(fetch(a.url));
  assert.equal(shares.info().links.length, 0);
  // 到期的另开一份来测。有效期太短，电脑忙的时候上面的检查还没做完就过期了。
  const brief = shareService(local, 350),
    second = await brief.open(b, spec);
  await wait(420);
  assert.equal(brief.info().links.length, 0);
  await assert.rejects(fetch(second.url));
});
test('多页 PNG 文件打包为单个 zip', async () => {
  const zip = await zipImages([new Blob(['abc']), new Blob(['def'])]);
  const data = Buffer.from(await zip.arrayBuffer());
  assert.equal(data.readUInt32LE(0), 0x04034b50);
  assert.equal(data.readUInt32LE(14), 0x352441c2);
  assert.equal(data.readUInt16LE(data.length - 12), 2);
  assert(data.includes('page-002.png'));
});
