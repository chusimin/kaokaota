// 本机的 Codex CLI：在哪、认哪些参数、登录了没有。Mac 和 Windows、新版和旧版的差别都收在这里。
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const update = 'npm install -g @openai/codex@latest';
export const hints = {
  missing: '没找到 Codex。请打开「设置」，照步骤装好再来',
  login: 'Codex 还没登录。请在终端运行 codex login，用你的 ChatGPT 账号登录',
  old: 'Codex 版本太旧。请在终端运行 ' + update + '，再试一次',
};
// Windows 上用 npm 装的 codex 是一个 .cmd，Node 不能直接启动它，要改成用 node 跑它背后的脚本。
export function locate(platform = process.platform, path = process.env.PATH || '') {
  if (platform !== 'win32') return ['codex'];
  for (const dir of path.split(';').map((x) => x.replace(/^"|"$/g, '')).filter(Boolean)) {
    if (existsSync(join(dir, 'codex.exe'))) return [join(dir, 'codex.exe')];
    const script = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (existsSync(join(dir, 'codex.cmd')) && existsSync(script)) return [process.execPath, script];
  }
  return ['codex'];
}
// 只用 ChatGPT 账号里的 Codex 额度。电脑里设过的 API 密钥不传过去，免得悄悄按量扣费。
function env() {
  const { CODEX_API_KEY, OPENAI_API_KEY, ...rest } = process.env;
  return { ...rest, RUST_LOG: 'error' };
}
function call(args) {
  const [file, ...head] = locate();
  return new Promise((done) =>
    execFile(file, [...head, ...args], { timeout: 8000, env: env(), windowsHide: true }, (err, out, log) =>
      done({ err, text: out + log }),
    ),
  );
}
// why：missing 没装，login 没登录，slow 没反应，key 用的是按量收费的密钥。
export async function status() {
  const { err, text } = await call(['login', 'status']);
  if (err?.code === 'ENOENT') return { ok: false, why: 'missing' };
  if (err?.killed) return { ok: false, why: 'slow' };
  if (err || /not logged in/i.test(text)) return { ok: false, why: 'login' };
  return /api key/i.test(text) ? { ok: true, why: 'key' } : { ok: true };
}
// 参数的写法换过几次。问一遍它认哪些，新的旧的都能用。
let known;
export function options() {
  return (known ||= call(['exec', '--help']).then(({ err, text }) => {
    if (err) known = undefined;
    const has = (flag) => Boolean(err) || text.includes(flag);
    return [
      ...['--ignore-user-config', '--ephemeral', '--no-subagents'].filter(has),
      ...(has('--web-search') ? ['--web-search', 'disabled'] : ['-c', 'web_search=disabled']),
      ...(has('--effort') ? ['--effort', 'low'] : ['-c', 'model_reasoning_effort=low']),
    ];
  }));
}
export function start(args, cwd) {
  const [file, ...head] = locate();
  return spawn(file, [...head, ...args], { cwd, env: env(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
}
export function stop(sub) {
  // Windows 上只关外面那层，里面的 Codex 还会接着跑，要连着一起关。
  if (process.platform === 'win32' && sub.pid)
    execFile('taskkill', ['/pid', String(sub.pid), '/T', '/F'], () => {});
  else sub.kill('SIGTERM');
}
// 把 Codex 的报错翻成一句看得懂、照着能做的话。认不出来就返回空。
export function explain(log) {
  if (/unexpected argument|newer version of codex|requires a newer/i.test(log)) {
    known = undefined;
    return hints.old;
  }
  if (/not logged in|401 unauthorized|refresh token|sign in again|log in again/i.test(log)) return hints.login;
  if (/usage limit|quota|rate.limit/i.test(log)) return 'Codex 的额度用完了，或者用得太快。等额度恢复再接着跑';
  return '';
}
