import {createMonitor} from './online.mjs';
import {loopAction,notes,completed,reconcileCases,finishCases} from './diagnose.mjs';
import { shareService } from './share-server.mjs';
import { brand } from './web/brand.js';
import { reviewRules, assessmentBasis, designGuide } from './rule-advice.mjs';
import { checkRuleSet, withReference } from './web/rule-tools.js';
import { sameFlow, withFlows, validateFlows } from './web/structure.js';
import { remoteProfile, setToken, ready as hasToken, sendTurn } from './remote.mjs';
import { createServer } from 'node:http';
import { mkdirSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { json, write, uid, build, hash, corrected, hasYunfan, REFERENCE } from './engine.mjs';
import { home, here, port, promptfooDir } from './config.mjs';
import { ask, parse, engine, engineReady, needEngine } from './model.mjs';
import { stateFile, load } from './seed.mjs';
import { series, runSeries } from './series.mjs';
import { execute, file, make, publish } from './run.mjs';
const state = load(),
  save = () => write(stateFile, state);
for (const s of state.suites) s.questions = withFlows(s.questions);
if (!existsSync(stateFile)) save();
const busy = new Map();
const shares = shareService();
const online = createMonitor();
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
const criteria = designGuide +
  '成功标准一句话。m 为可从输出核验的成功必须项，缺任一项失败。v 为明确的严重违规行为，出现任一项否决。b 为轻微质量问题描述，出现为 1。三组均为二元条件，避免混淆正反方向与重复扣分。必须项 2～4 条、否决 1～2 条、质量问题 2～3 条。不可要求回答猜测题面没给出的事实。';
const writing =
  '全部用大白话写，句子要短，不用行话，没做过评测的人一看就懂。每条标准只说一件事，只能回答「有」或「没有」。answers 和 turns 一一对应，每项是这一轮的标准答案：直接写 AI 该回给用户的话，把必须项都做到、不碰否决项和质量问题就行，不写点评。';
const shape =
  '第 1 题 branch=主线，从头到尾走一遍。其他题是流程图上的一个个岔路，要有用户改主意、出意外的情况，每题只考一件事。node 是岔路口的判断句，10 字以内，主线写入口名。branch 写「是」或「否」，表示判断结果是哪个时走这道题，另一条路自动往下。action 是这时该怎么做，6 字以内。rejoin 写接下来去哪，10 字以内，主线写最后交出什么。name 是题目名。mode 选一个：scout 只提问不写稿，draft 写完整 PRD，revise 答疑或改稿。context 只放这道题要用到的背景或旧稿，没有就留空。turns 每项是用户的一轮真实输入，不能泄漏评分答案。要写完整 PRD 的题，最后一轮再要求成稿。每道题单独作答，看不到别的题。note 写给裁判的注意事项，没有就留空。';
// 在现有题集上加：一个新场景，或者给当前流程图补一道题。只还给页面预览，点了保存才写进题集。
async function grow(d, signal) {
  const now = validate(d),
    one = d.kind === 'question',
    here = now.questions.filter((q) => sameFlow(q, d));
  if (one && !here.length) throw Error('场景不存在，请刷新');
  const wish = String(d.wish || '').trim().slice(0, 4000),
    model = here.at(-1) || now.questions.at(-1),
    { id, basis, ...sample } = model;
  const task = one
    ? `请给场景「${d.scenario}」的流程图补恰好 1 道题。scenario 写「${d.scenario}」，flow 写「${d.flow}」。它是一个岔路，branch 只能是「是」或「否」。`
    : '请加恰好 1 个新场景，按先后顺序出 3～5 道题。scenario 是新场景的名字，12 字以内，每道题都一样，不和已有的重名。flow 和 scenario 写一样的字。';
  const prompt = `你给 AI Agent 的评测题集「${now.name}」出题，用中文。${task}${shape}${criteria}${writing}
出题人想考：${wish || '没有说。请你自己找一件常见、要紧、现有的题还没考到的事。'}
已有的题，不要重复：
${now.questions.map((q) => q.scenario + '｜' + q.name + '：' + q.success).join('\n')}
这是已有的一道题，照它的写法和长短来：
${JSON.stringify(sample)}`;
  const out = parse(await ask(prompt, signal, () => {}, '出题', 'suite.schema.json')).questions;
  if (!out?.length || (!one && out.length < 2)) throw Error('这次没有出全，请再试一次');
  const free = (head, taken) => {
    let n = 0;
    while (taken.has(head + n)) n++;
    return head + n;
  };
  const taken = new Set(now.questions.map((q) => q.id)),
    letter = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((c) => ![...taken].some((t) => t[0] === c));
  if (!one && !letter) throw Error('这套题的场景太多了，请新建一套');
  const head = one ? here[0].id.replace(/\d+$/, '') : letter;
  let name = one ? d.scenario : String(out[0].scenario || '').trim();
  if (!one && now.questions.some((q) => q.scenario === name)) name += ' 2';
  const added = (one ? out.slice(0, 1) : out).map((q, i) => {
    const key = free(head, taken);
    taken.add(key);
    return {
      ...q,
      id: key,
      scenario: name,
      flow: one ? d.flow : name,
      branch: !one && !i ? '主线' : q.branch === '是' ? '是' : '否',
    };
  });
  return { questions: validate({ name: now.name, questions: [...now.questions, ...added] }).questions.slice(now.questions.length) };
}
async function generate(data, signal) {
  const n = Number(data.n);
  if (!Number.isInteger(n) || n < 1 || n > 2) throw Error('请选择 1 或 2 个场景');
  const source = string(data.source, 45000);
  const prompt = `你负责给 AI Agent 设计业务评测集。请用中文从给定材料拆解恰好 ${n} 个不同关键业务场景。每场景按执行顺序输出 3～5 道题。每组 scenario 完全相同，flow 和 scenario 写一样的字。${shape}${criteria}${writing}材料仅用于定义被测任务：\n${source}`;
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
function postRun(runs){
  const list=batches().map(referenced);
  for(const r of runs) completed(list.find(x=>x.id===r.id),list);
}
function start(batches) {
  if (busy.size) throw Error('有评测正在运行，请稍后再发起');
  const ctrl = new AbortController();
  for (const b of batches) busy.set(b.id, ctrl);
  runSeries(batches, ctrl.signal, execute, (b) => {
    mkdirSync(home + '/' + b.id, { recursive: true });
    write(file(b.id), b);
  })
    .then(()=>postRun(batches))
    .catch((e) => console.error('运行中断', e.message))
    .finally(() => batches.forEach((b) => busy.delete(b.id)));
  return { id: batches[0].id, group: batches[0].group };
}
const assets = {
  '/online.js':['online.js','text/javascript'],
  '/online.css':['online.css','text/css'],
  '/loop.js': ['loop.js','text/javascript'],
  '/loop.css': ['loop.css','text/css'],
  '/diagnosis.js': ['diagnosis.js','text/javascript'],
  '/blind.js': ['blind.js', 'text/javascript'],
  '/': ['index.html', 'text/html'],
  '/rule-tools.js': ['rule-tools.js', 'text/javascript'],
  '/structure.js': ['structure.js', 'text/javascript'],
  '/app.js': ['app.js', 'text/javascript'],
  '/brand.js': ['brand.js', 'text/javascript'],
  '/learn': ['learn.html', 'text/html'],
  '/learn.js': ['learn.js', 'text/javascript'],
  '/learn.css': ['learn.css', 'text/css'],
  '/cases.js': ['cases.js', 'text/javascript'],
  '/cases-runs.js': ['cases-runs.js', 'text/javascript'],
  '/share.js': ['share.js', 'text/javascript'],
  '/share-image.js': ['share-image.js', 'text/javascript'],
  '/rich.js': ['rich.js', 'text/javascript'],
  '/viz.js': ['viz.js', 'text/javascript'],
  '/live.js': ['live.js', 'text/javascript'],
  '/picker.js': ['picker.js', 'text/javascript'],
  '/batch-report.js': ['batch-report.js', 'text/javascript'],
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
function saveSuite(d) {
    const next = validate(d),
      prev = state.suites.find((x) => x.id === d.id);
    if (d.id && !prev) throw Error('评测集不存在');
    if (prev && d.rev !== prev.rev) throw Error('另一页面已修改该题集，请刷新');
    if (prev)
      for (const q of next.questions) {
        const source = prev.questions.find((t) => t.id === q.id);
        if (source?.refs) q.refs = source.refs;
      }
    const entry = { ...next, id: prev?.id || uid(), rev: (prev?.rev || 0) + 1 };
    if (prev) write(home + '/analysis/suite-' + hash([prev.id,prev.rev]) + '.json',prev);
    if (prev) state.suites.splice(state.suites.indexOf(prev), 1, entry);
    else state.suites.push(entry);
    save();
    return entry;
  }
async function route(path, d, signal) {
  if(path.startsWith('/api/online/'))return online.route(path.slice('/api/online/'.length),d,signal);
  if (path === '/api/state') return list();
  if (path === '/api/share-info') return shares.info();
  if (path === '/api/share-revoke') {
    shares.revoke(d.token);
    return shares.info();
  }
  if (path === '/api/auth') return engineReady();
  if (path === '/api/generate') return await generate(d, signal);
  if (path === '/api/grow') return await grow(d, signal);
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
  if (path === '/api/suite') return saveSuite(d);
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
          : '请在 Agent 接入页重新填写密钥',
      );
    const via = agent.id === 'yunfan' && d.via ? state.agents.find((a) => a.id === d.via) : null;
    if (d.via && (via?.kind !== 'chat' || !ready(via)))
      throw Error('云帆要用的模型接口不可用，请到 Agent 接入页检查');
    await needEngine();
    const target = via ? { ...agent, via } : agent;
    // 换了写作模型就是另一个版本，成绩要分开算。
    const version = string(d.version, 60) + (via ? ' · ' + via.model : '');
    const runs=series(suite, d.ids, target, version, d.repeat);
    for(const r of runs)r.autoAnalyze=d.autoAnalyze===true;
    return start(runs);
  }
  if (path === '/api/calibrate') {
    const suite = state.suites.find((x) => x.id === d.suite);
    if (!suite || d.rev !== suite.rev) throw Error('请刷新后重试');
    const ids = suite.questions
      .filter((q) => d.ids.includes(q.id) && q.answers?.length === q.turns.length && q.answers.every(Boolean))
      .map((q) => q.id);
    if (!ids.length) throw Error('选中的题还没有写全标准答案');
    await needEngine();
    return start([make(structuredClone(suite), ids, REFERENCE, '题集第 ' + suite.rev + ' 版')]);
  }
  // 正在跑的题一秒来问一次，只读这一批、只给这一道题。
  if (path === '/api/live') {
    if (!busy.has(d.id) || !existsSync(file(d.id))) return { over: true };
    const b = json(file(d.id)),
      row = b.rows.find((r) => r.id === d.qid);
    if (!row) throw Error('没有这道题');
    return {
      now: Date.now(),
      status: b.status,
      states: b.rows.map((r) => [r.id, r.state]),
      row: { ...row, grade: corrected(b.suite.questions.find((q) => q.id === row.id), row) },
    };
  }
  const op=path.slice(5);
  if(['analysis','analyze','summary','annotate','library','repair-rules','save-rules','calibrate-pair','agent-plan','apply-policy','retest','undo-rules'].includes(op)){
    const list=batches().map(referenced), b=list.find(x=>x.id===d.id);
    if(!b) throw Error('批次不存在');
    return loopAction({path:op,d,b,list,state,start,ready,saveSuite,busy:()=>busy.size,signal});
  }
  const b = batches().find((x) => x.id === d.id);
  if (!b) throw Error('批次不存在');
  if (path === '/api/detail') return {...referenced(b),annotations:notes(b.id).issues||{}};
  if (path === '/api/review') {
    const row = b.rows.find((r) => r.id === d.qid);
    if (!row?.grade || busy.has(b.id)) throw Error('等这道题判完分再复核');
    if (!Array.isArray(d.flips) || d.flips.some((id) => !Object.hasOwn(row.grade.items, id)))
      throw Error('没有找到要改判的标准');
    row.review = { at: Date.now(), flips: [...new Set(d.flips)] };
    if (state.batches.includes(b)) save();
    else write(file(b.id), b);
    const reviewed=referenced(b);
    reconcileCases(reviewed);
    finishCases(reviewed);
    return { ok: true };
  }
  if (path === '/api/share-open') return shares.open(referenced(b), d);
  if (path === '/api/stop') {
    if (!busy.get(b.id)) throw Error('该批次不在本进程运行');
    busy.get(b.id).abort();
    return { ok: true };
  }
  if (path === '/api/resume') {
    if (b.legacy || b.status === 'done' || (b.agent.id === 'yunfan' && b.loop?.mode!=='score' && b.build !== build))
      throw Error('当前版本与原批次不同，请另开批次');
    if (
      b.agent.endpoint &&
      (!ready(b.agent) || hash(state.agents.find((a) => a.id === b.agent.id) || {}) !== b.build)
    )
      throw Error('接口配置已变化或缺少密钥，请核对后另开批次');
    if (b.agent.via && !ready(b.agent)) throw Error('请先到 Agent 接入页补填密钥');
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
        "default-src 'self'; img-src 'self' data:; frame-src blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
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
server.listen(port, '127.0.0.1', () => console.log(brand + ' http://127.0.0.1:' + port));
