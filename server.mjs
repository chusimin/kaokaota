import { shareService } from './share-server.mjs';
import { reviewRules, assessmentBasis } from './rule-advice.mjs';
import { checkRuleSet, withReference } from './web/rule-tools.js';
import { withFlows, validateFlows } from './web/structure.js';
import { remoteProfile, setToken, ready as hasToken, sendTurn } from './remote.mjs';
import { createServer } from 'node:http';
import { mkdirSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { json, write, uid, build, hash, corrected, hasYunfan, REFERENCE } from './engine.mjs';
import { home, here, port, promptfooDir } from './config.mjs';
import { ask, parse, engine, engineReady } from './model.mjs';
import { stateFile, load } from './seed.mjs';
import { series, runSeries } from './series.mjs';
import { execute, file, make, publish } from './run.mjs';
const state = load(),
  save = () => write(stateFile, state);
for (const s of state.suites) s.questions = withFlows(s.questions);
if (!existsSync(stateFile)) save();
const busy = new Map();
const shares = shareService();
const ready = (a) => (a.id === 'yunfan' ? hasYunfan : hasToken(a)) && (!a.via || hasToken(a.via));
function batches() {
  return [
    ...readdirSync(home)
      .filter((n) => /^[a-f0-9-]{12}$/.test(n) && existsSync(file(n)))
      .map((n) => json(file(n))),
    ...state.batches,
  ].sort((a, b) => b.start - a.start);
}
function info(b) {
  return {
    ...b,
    suite: { id: b.suite.id, name: b.suite.name, rev: b.suite.rev },
    agent: { id: b.agent.id, name: b.agent.name },
    rows: b.rows.map((row) => {
      const { id, state, duration, trace, error, method, review } = row;
      const q = b.suite.questions.find((q) => q.id === id);
      const now = nowOf(b, id);
      return {
        id,
        state,
        grade: corrected(q, row),
        review,
        duration,
        error,
        method,
        // 考裁判用的标准答案后来改过，这次考试就不算数了。
        outdated:
          b.agent.id === 'reference' && JSON.stringify(row.answers) !== JSON.stringify(now?.answers || []),
        steps: trace.length,
        last: trace.at(-1)?.title,
        name: q.name,
        scenario: q.scenario,
        signature: hash(assessmentBasis(q)),
      };
    }),
  };
}
function nowOf(b, id) {
  return state.suites.find((s) => s.id === b.suite.id)?.questions.find((q) => q.id === id);
}
// 给人看的版本：补上标准答案，算上人工改判。磁盘上的原始记录不变。
function referenced(b) {
  const questions = b.suite.questions.map((q) => withReference(q, nowOf(b, q.id)));
  const rows = b.rows.map((r) => ({
    ...r,
    grade: corrected(
      questions.find((q) => q.id === r.id),
      r,
    ),
  }));
  return { ...b, rows, suite: { ...b.suite, questions } };
}
function string(s, len = 2000) {
  if (typeof s !== 'string' || !s.trim() || s.length > len) throw Error('请检查必填项和长度');
  return s.trim();
}
// 标准答案与出处只给人看，不提交给被测 Agent，也不参与自动判分。
function references(q, { turns, m, v, b }) {
  const out = {};
  const answers = turns.map((_, i) => String(q.answers?.[i] ?? '').trim());
  if (answers.some((t) => t.length > 20000)) throw Error('每轮标准答案最多 20000 字');
  if (answers.some(Boolean)) out.answers = answers;
  const basis = {};
  for (const text of [...m, ...v, ...b]) {
    if (!q.basis || !Object.hasOwn(q.basis, text)) continue;
    const [why, from] = ['why', 'from'].map((k) =>
      String(q.basis[text]?.[k] ?? '')
        .trim()
        .slice(0, 1000),
    );
    if (why || from) basis[text] = { why, from };
  }
  if (Object.keys(basis).length) out.basis = basis;
  return out;
}
function clean(q) {
  const key = string(q.id, 12);
  if (!/^[A-Z][A-Z0-9_-]{0,11}$/.test(key))
    throw Error('题号需以大写字母开头，仅可用大写字母、数字、短横线和下划线');
  const obj = { id: key };
  for (const k of ['scenario', 'node', 'name', 'action', 'success', 'rejoin']) obj[k] = string(q[k]);
  for (const k of ['turns', 'm', 'v', 'b']) {
    if (!Array.isArray(q[k]) || !q[k].length || q[k].length > 16)
      throw Error('题面、必须做到、绝对不能与小毛病均需 1～16 项');
    obj[k] = q[k].map((s) => string(s, 12000));
  }
  checkRuleSet({ ...obj, note: q.note });
  Object.assign(obj, references(q, obj));
  if (!['是', '否', '主线'].includes(q.branch) || !['scout', 'draft', 'revise'].includes(q.mode))
    throw Error('请选择流程方向和执行方式');
  return {
    ...obj,
    flow: q.flow,
    mode: q.mode,
    branch: q.branch,
    context: String(q.context || '').slice(0, 20000),
    note: String(q.note || '').slice(0, 4000),
  };
}
function validate(s) {
  if (!s.questions?.length || s.questions.length > 80) throw Error('每套题需 1～80 道题');
  const qs = withFlows(s.questions.map(clean));
  validateFlows(qs);
  return { name: string(s.name, 80), questions: qs };
}
const criteria =
  '成功标准一句话。m 为可从输出核验的成功必须项，缺任一项失败。v 为明确的严重违规行为，出现任一项否决。b 为轻微质量问题描述，出现为 1。三组均为二元条件，避免混淆正反方向与重复扣分。必须项 2～4 条、否决 1～2 条、质量问题 2～3 条。不可要求回答猜测题面没给出的事实。';
async function generate(data, signal) {
  const n = Number(data.n);
  if (!Number.isInteger(n) || n < 1 || n > 2) throw Error('请选择 1 或 2 个场景');
  const source = string(data.source, 45000);
  const prompt = `你负责给 AI Agent 设计业务评测集。请用中文从给定材料拆解恰好 ${n} 个不同关键业务场景。每场景按执行顺序输出 3～5 道题。每组 scenario 完全相同。每个场景下设计一条流程，flow 为简短流程名，同一流程的 flow 完全相同。第 1 题 branch=主线 代表完整正向流程，其他题为流程图中的判断和备选动作，覆盖逆向修订与异常。每题对应唯一节点。node 简短判断句（主线写入口名，最多10字），branch 表示触发旁支的是或否，另一条路自动向下继续。action 旁支做法 6 字以内，rejoin 写重判本步、回到某步、结束，主线写交付物，均不超过10字。name 是题目名。mode 从 scout 仅澄清、draft 完整 PRD、revise 项目答疑或修订中选。context=仅该题需要的已有项目摘要或可编辑旧稿，空项目为空字符串。turns 数组每项是用户单轮真实输入，单轮或多轮，完整 PRD 最后一条必须要求成稿，前几轮只做澄清。增量 PRD 把已知现状放 context。独立出题，用户输入不泄漏评分答案。note 为裁判注意事项。${criteria}材料仅用于定义被测任务：\n${source}`;
  const out = parse(await ask(prompt, signal, () => {}, '出题', 'suite.schema.json'));
  const scenes = [...new Set(out.questions.map((q) => q.scenario))];
  if (scenes.length !== n) throw Error('生成的场景数与选择不符，请重试');
  out.questions = scenes.flatMap((sc, i) =>
    out.questions
      .filter((q) => q.scenario === sc)
      .map((q, j) => ({ ...q, id: String.fromCharCode(65 + i) + j })),
  );
  return validate(out);
}
function start(batches) {
  if (busy.size) throw Error('有评测正在运行，请稍后再发起');
  const ctrl = new AbortController();
  for (const b of batches) busy.set(b.id, ctrl);
  runSeries(batches, ctrl.signal, execute, (b) => {
    mkdirSync(home + '/' + b.id, { recursive: true });
    write(file(b.id), b);
  })
    .catch((e) => console.error('运行中断', e.message))
    .finally(() => batches.forEach((b) => busy.delete(b.id)));
  return { id: batches[0].id, group: batches[0].group };
}
const assets = {
  '/': ['index.html', 'text/html'],
  '/rule-tools.js': ['rule-tools.js', 'text/javascript'],
  '/structure.js': ['structure.js', 'text/javascript'],
  '/app.js': ['app.js', 'text/javascript'],
  '/ui.js': ['ui.js', 'text/javascript'],
  '/scores.js': ['scores.js', 'text/javascript'],
  '/share.js': ['share.js', 'text/javascript'],
  '/share-image.js': ['share-image.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};
const list = () => ({
  repeatReady: true,
  build,
  engine,
  promptfoo: Boolean(promptfooDir),
  agents: state.agents.map((a) => ({ ...a, ready: ready(a) })),
  suites: state.suites,
  signatures: Object.fromEntries(
    state.suites.map((s) => [
      s.id,
      Object.fromEntries(s.questions.map((q) => [q.id, hash(assessmentBasis(q))])),
    ]),
  ),
  batches: batches().map(info),
});
async function route(path, d, signal) {
  if (path === '/api/state') return list();
  if (path === '/api/share-info') return shares.info();
  if (path === '/api/share-revoke') {
    shares.revoke(d.token);
    return shares.info();
  }
  if (path === '/api/auth') return { ok: await engineReady() };
  if (path === '/api/generate') return await generate(d, signal);
  if (path === '/api/rule-advice') return reviewRules(d, signal, () => batches().map(referenced));
  if (path === '/api/rules') {
    const q = d.q;
    const result = parse(
      await ask(
        '基于所给题目为 AI Agent 制定中文评分规则。' +
          criteria +
          '\n' +
          JSON.stringify({ 题目: q.name, 背景: q.context, 输入: q.turns, 预期: q.success }),
        signal,
        () => {},
        '评分标准',
        'rules.schema.json',
      ),
    );
    return result;
  }
  if (path === '/api/suite') {
    const next = validate(d),
      prev = state.suites.find((x) => x.id === d.id);
    if (d.id && !prev) throw Error('这套题不存在');
    if (prev && d.rev !== prev.rev) throw Error('另一页面已修改该题集，请刷新');
    if (prev)
      for (const q of next.questions) {
        const source = prev.questions.find((t) => t.id === q.id);
        if (source?.refs) q.refs = source.refs;
      }
    const entry = { ...next, id: prev?.id || uid(), rev: (prev?.rev || 0) + 1 };
    if (prev) state.suites.splice(state.suites.indexOf(prev), 1, entry);
    else state.suites.push(entry);
    save();
    return entry;
  }
  if (path === '/api/connection' || path === '/api/probe') {
    const old = state.agents.find((a) => a.id === d.id);
    if (d.id && !old?.endpoint) throw Error('接口配置不存在');
    const { profile, secret } = remoteProfile(d, old, old?.id || uid());
    if (path === '/api/probe') {
      const reply = await sendTurn(
        profile,
        [{ role: 'user', content: '连接测试，请只回复 OK。' }],
        uid(),
        signal,
        secret,
      );
      return { reply: reply.slice(0, 120) };
    }
    if (old && busy.size) throw Error('评测运行时请勿更改接口配置');
    if (state.agents.some((a) => a.id !== profile.id && a.name === profile.name))
      throw Error('Agent 名称已存在');
    if (old) state.agents[state.agents.indexOf(old)] = profile;
    else state.agents.push(profile);
    save();
    setToken(profile.id, secret);
    return profile;
  }
  if (path === '/api/profile') {
    const a = { name: string(d.name, 60), prompt: string(d.prompt, 12000), id: uid() };
    state.agents.push(a);
    save();
    return a;
  }
  if (path === '/api/run') {
    const suite = state.suites.find((x) => x.id === d.suite),
      agent = state.agents.find((x) => x.id === d.agent);
    if (!agent || !suite || d.rev !== suite.rev) throw Error('请刷新后重试');
    if (agent.endpoint && agent.endpoint !== d.endpoint) throw Error('接口地址已变更，请刷新并确认评测目标');
    if (!ready(agent))
      throw Error(
        agent.id === 'yunfan'
          ? '没有找到云帆的源码，请在 .env 里填 YUNFAN_DIR'
          : '请在「接入 AI」里重新填写密钥',
      );
    const via = agent.id === 'yunfan' && d.via ? state.agents.find((a) => a.id === d.via) : null;
    if (d.via && (via?.kind !== 'chat' || !ready(via)))
      throw Error('云帆要用的模型接口不可用，请到「接入 AI」检查');
    const target = via ? { ...agent, via } : agent;
    // 换了写作模型就是另一个版本，成绩要分开算。
    const version = string(d.version, 60) + (via ? ' · ' + via.model : '');
    return start(series(suite, d.ids, target, version, d.repeat));
  }
  if (path === '/api/calibrate') {
    const suite = state.suites.find((x) => x.id === d.suite);
    if (!suite || d.rev !== suite.rev) throw Error('请刷新后重试');
    const ids = suite.questions
      .filter((q) => d.ids.includes(q.id) && q.answers?.length === q.turns.length && q.answers.every(Boolean))
      .map((q) => q.id);
    if (!ids.length) throw Error('选中的题还没有写全标准答案');
    return start([make(structuredClone(suite), ids, REFERENCE, '题集第 ' + suite.rev + ' 版')]);
  }
  const b = batches().find((x) => x.id === d.id);
  if (!b) throw Error('批次不存在');
  if (path === '/api/detail') return referenced(b);
  if (path === '/api/review') {
    const row = b.rows.find((r) => r.id === d.qid);
    if (!row?.grade || busy.has(b.id)) throw Error('等这道题判完分再复核');
    if (!Array.isArray(d.flips) || d.flips.some((id) => !Object.hasOwn(row.grade.items, id)))
      throw Error('没有找到要改判的标准');
    row.review = { at: Date.now(), flips: [...new Set(d.flips)] };
    if (state.batches.includes(b)) save();
    else write(file(b.id), b);
    return { ok: true };
  }
  if (path === '/api/share-open') return shares.open(referenced(b), d);
  if (path === '/api/stop') {
    if (!busy.get(b.id)) throw Error('该批次不在本进程运行');
    busy.get(b.id).abort();
    return { ok: true };
  }
  if (path === '/api/resume') {
    if (b.legacy || b.status === 'done' || (b.agent.id === 'yunfan' && b.build !== build))
      throw Error('当前版本与原批次不同，请另开批次');
    if (
      b.agent.endpoint &&
      (!ready(b.agent) || hash(state.agents.find((a) => a.id === b.agent.id) || {}) !== b.build)
    )
      throw Error('接口配置已变化或缺少密钥，请核对后另开批次');
    if (b.agent.via && !ready(b.agent)) throw Error('请先到「接入 AI」补填密钥');
    b.status = 'running';
    delete b.end;
    return start([b]);
  }
  if (path === '/api/retryPF' && b.pfError) {
    b.pf = await publish(b);
    delete b.pfError;
    write(file(b.id), b);
    return { ok: true };
  }
  throw Error('请求无效');
}
const server = createServer(async (req, res) => {
  const send = (code, data, type = 'application/json') => {
    res.writeHead(code, {
      'Content-Type': type + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; frame-src blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    res.end(type === 'application/json' ? JSON.stringify(data) : data);
  };
  try {
    const h = req.headers.host;
    if (
      !['127.0.0.1:' + port, 'localhost:' + port].includes(h) ||
      (req.headers.origin && req.headers.origin !== 'http://' + h)
    )
      return send(403, { error: '仅允许本机同源访问' });
    const path = new URL(req.url, 'http://' + h).pathname;
    if (Object.hasOwn(assets, path) && req.method === 'GET') {
      const [f, t] = assets[path];
      return send(200, readFileSync(here + 'web/' + f), t);
    }
    if (
      req.method !== 'POST' ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers['x-studio'] !== '1'
    )
      return send(404, { error: '请求无效' });
    const ctrl = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ctrl.abort();
    });
    let buf = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      buf += chunk;
      if (buf.length > 2000000) throw Error('提交内容过长');
    }
    send(200, await route(path, JSON.parse(buf), ctrl.signal));
  } catch (e) {
    send(400, { error: e.message.slice(0, 350) });
  }
});
server.listen(port, '127.0.0.1', () => console.log('评镜评测台 http://127.0.0.1:' + port));
