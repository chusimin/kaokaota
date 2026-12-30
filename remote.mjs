import { randomUUID } from 'node:crypto';
// Bearer tokens are deliberately kept out of state, snapshots and exports.
const tokens = new Map();
export const ready = (a) => !a.requiresToken || tokens.has(a.id);
function text(s, label, n = 200) {
  if (typeof s !== 'string' || !s.trim() || s.length > n) throw Error('请检查' + label);
  return s.trim();
}
export function remoteProfile(d, old, id) {
  const name = text(d.name, 'Agent 名称');
  if (!['chat', 'json'].includes(d.kind)) throw Error('请选择接口协议');
  let url;
  try {
    url = new URL(text(d.endpoint, '接口地址', 2048));
  } catch {
    throw Error('请填写完整的接口地址');
  }
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw Error('远程接口请使用 HTTPS，本机 localhost 或 127.0.0.1 可使用 HTTP');
  if (url.username || url.password || url.search || url.hash)
    throw Error('地址中请勿包含账号、密钥、查询参数或片段');
  const model = d.kind === 'chat' ? text(d.model, '模型名称') : '';
  const path = d.kind === 'json' ? text(d.path, '回答字段') : 'choices.0.message.content';
  if (!/^[\w-]+(?:\.[\w-]+)*$/.test(path)) throw Error('回答字段示例为 data.answer');
  const token = String(d.token || '').trim();
  if (token.length > 4096 || /[^\x21-\x7e]/.test(token)) throw Error('密钥包含无效字符或过长');
  if (!token && old?.requiresToken && !d.clearToken && (old.endpoint !== url.href || !ready(old)))
    throw Error('接口地址已变更或密钥已失效，请重新填写密钥或选择无需密钥');
  const secret = token || (!d.clearToken && old?.endpoint === url.href ? tokens.get(id) : '') || '';
  return {
    profile: { id, name, kind: d.kind, endpoint: url.href, model, path, requiresToken: Boolean(secret) },
    secret,
  };
}
export function setToken(id, secret) {
  if (secret) tokens.set(id, secret);
  else tokens.delete(id);
}
export async function sendTurn(a, messages, sessionId, signal, secret = tokens.get(a.id)) {
  if (a.requiresToken && !secret) throw Error('请在 Agent 接入页重新填写密钥');
  const last = messages.at(-1);
  const payload =
    a.kind === 'chat'
      ? { model: a.model, messages, stream: false }
      : { sessionId, input: last.content, messages };
  let response;
  const limit = AbortSignal.timeout(a.timeout || 120000);
  try {
    response = await fetch(a.endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(secret ? { Authorization: 'Bearer ' + secret } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.any([signal, limit]),
    });
  } catch {
    throw Error(
      signal.aborted ? '已停止' : limit.aborted ? '接口响应超时' : '接口连接失败，请检查地址与服务状态',
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw Error('接口返回 HTTP ' + response.status + '，请检查地址、授权与模型配置');
  }
  let data;
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      if ((size += chunk.length) > 4 * 1024 * 1024) throw Error();
      chunks.push(chunk);
    }
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Error('未收到有效的非流式 JSON 回复，最大 4 MB');
  }
  const value = a.path.split('.').reduce((x, k) => (x && Object.hasOwn(x, k) ? x[k] : undefined), data);
  if (typeof value !== 'string' || !value.trim()) throw Error('未找到非空文本，请检查回答字段 ' + a.path);
  return secret ? value.replaceAll(secret, '[已隐藏]') : value;
}
export async function remote(q, signal, trace, record, a) {
  const session = randomUUID(),
    messages = [];
  if (q.context) messages.push({ role: 'user', content: '项目背景或旧稿（供参考）\n' + q.context });
  for (const [i, turn] of q.turns.entries()) {
    messages.push({ role: 'user', content: turn });
    const title = 'Agent 接口 · 第 ' + (i + 1) + ' 轮';
    const start = Date.now(),
      event = trace(title, { status: 'running', input: JSON.stringify(messages, null, 2) });
    try {
      const answer = await sendTurn(a, messages, session, signal);
      trace(title, { status: 'ok', ms: Date.now() - start, output: answer }, event);
      messages.push({ role: 'assistant', content: answer });
      record(answer);
    } catch (err) {
      trace(title, { status: 'error', ms: Date.now() - start, output: err.message }, event);
      throw err;
    }
  }
}
