// 用一个假的 codex 命令，试新版、旧版、没登录、太旧，还有 Windows 上怎么找到它。
import './test-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { explain, hints, locate, options, status } from './codex.mjs';
import { ask, needEngine } from './model.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'pingjing-codex-'));
const { PATH } = process.env;
const modern = '--ignore-user-config --ephemeral --no-subagents --web-search --effort',
  older = '--ignore-user-config --ephemeral';
// 认识的参数写在 help 里，遇到不认识的就像真的一样报错退出。
function fake(help, { login = 'Logged in using ChatGPT', says = '好', refuse = help } = {}) {
  const at = dir(),
    seen = join(at, 'seen.json');
  writeFileSync(
    join(at, 'codex'),
    `#!${process.execPath}
const args = process.argv.slice(2), fs = require('node:fs');
if (args[0] === 'login') { console.log(${JSON.stringify(login)}); process.exit(/^Not/.test(${JSON.stringify(login)}) ? 1 : 0); }
if (args.includes('--help')) { console.log(${JSON.stringify(help)}); process.exit(0); }
const bad = args.find((a) => ['--no-subagents', '--web-search', '--effort'].includes(a) && !${JSON.stringify(refuse)}.includes(a));
if (bad) { console.error("error: unexpected argument '" + bad + "' found"); process.exit(2); }
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args, key: process.env.CODEX_API_KEY || '' }));
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: ${JSON.stringify(says)} } }));
console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }));
`,
  );
  chmodSync(join(at, 'codex'), 0o755);
  process.env.PATH = at + delimiter + PATH;
  explain('unexpected argument'); // 让它重新问一遍认哪些参数
  return () => JSON.parse(readFileSync(seen, 'utf8'));
}
const say = () => ask('你好', new AbortController().signal, () => ({}), '试一句');
const unix = { skip: process.platform === 'win32' && '假的 codex 是 Mac 和 Linux 的写法' };

test('新版和旧版的 Codex 都跑得通，也都关掉联网、调低思考', unix, async () => {
  const cases = [
    [modern, ['--web-search', '--effort', '--no-subagents']],
    [older, ['web_search=disabled', 'model_reasoning_effort=low']],
  ];
  for (const [help, want] of cases) {
    const seen = fake(help);
    assert.equal(await say(), '好');
    for (const x of [...want, 'read-only', '--ephemeral']) assert(seen().args.includes(x), x);
  }
});
test('电脑里设过的 API 密钥不会传给 Codex', unix, async (t) => {
  process.env.CODEX_API_KEY = 'paid-key';
  t.after(() => delete process.env.CODEX_API_KEY);
  const seen = fake(modern);
  await say();
  assert.equal(seen().key, '');
});
test('连不上时说清是哪种情况，该怎么办', unix, async () => {
  fake(modern, { refuse: older });
  await assert.rejects(say(), { message: hints.old });
  fake(modern, { login: 'Not logged in' });
  assert.deepEqual(await status(), { ok: false, why: 'login' });
  await assert.rejects(needEngine(), { message: hints.login });
  fake(modern, { login: 'API key configured - sk-xxx' });
  assert.deepEqual(await status(), { ok: true, why: 'key' });
  fake(modern);
  assert.deepEqual(await status(), { ok: true });
  await needEngine();
  process.env.PATH = dir();
  assert.deepEqual(await status(), { ok: false, why: 'missing' });
  await assert.rejects(needEngine(), { message: hints.missing });
  await assert.rejects(say(), { message: hints.missing });
  assert.match(explain("You've hit your usage limit"), /额度/);
  assert.equal(explain('别的错'), '');
  process.env.PATH = PATH;
  await options();
});
test('Windows 上，装的是程序还是 npm 包都找得到', () => {
  const [app, npm, none] = [dir(), dir(), dir()],
    script = join(npm, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  writeFileSync(join(app, 'codex.exe'), '');
  writeFileSync(join(npm, 'codex.cmd'), '');
  mkdirSync(join(script, '..'), { recursive: true });
  writeFileSync(script, '');
  assert.deepEqual(locate('win32', [none, app, npm].join(';')), [join(app, 'codex.exe')]);
  assert.deepEqual(locate('win32', `"${none}";${npm}`), [process.execPath, script]);
  assert.deepEqual(locate('win32', none), ['codex']);
  assert.deepEqual(locate('darwin', npm), ['codex']);
});
