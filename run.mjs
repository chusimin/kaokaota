import { build, policy, hash, uid, adapterOf, judge, write, json } from './engine.mjs';
import { home, here, promptfooDir as pf } from './config.mjs';
import { engine } from './model.mjs';
import { brand } from './web/brand.js';
import { mkdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
export const file = (id) => home + '/' + id + '/run.json';
export function make(suite, ids, agent, version) {
  const rows = suite.questions
    .filter((q) => ids.includes(q.id))
    .map((q) => ({ id: q.id, trace: [], answers: [], state: 'queued' }));
  if (!rows.length) throw Error('至少选择一道题');
  return {
    id: uid(),
    suite,
    agent,
    version,
    model: agent.endpoint
      ? agent.model || 'HTTP JSON'
      : agent.via
        ? agent.via.model
        : agent.id === 'reference'
          ? '标准答案'
          : engine,
    judge: engine,
    build: agent.id === 'yunfan' ? build : hash(agent),
    ...(agent.id === 'yunfan' ? { policy: policy() } : {}),
    start: Date.now(),
    status: 'running',
    rows,
  };
}
export async function execute(b, signal, onUpdate = () => {}) {
  const root = home + '/' + b.id;
  mkdirSync(root, { recursive: true });
  const sync = () => {
    write(file(b.id), b);
    onUpdate(b);
  };
  sync();
  try {
    // 复测时每题仍在独立项目中运行。限制并发，外部接口沿用串行调用。
    const remaining = b.rows.filter((r) => r.state !== 'done');
    let stopped = false;
    async function worker() {
      while (!signal.aborted && !stopped && remaining.length) {
        const r = remaining.shift();
        const question = b.suite.questions.find((q) => q.id === r.id);
        const trace = (title, info = {}, token) => {
          const event = token || { title, at: Date.now(), status: 'ok' };
          if (!token) r.trace.push(event);
          Object.assign(event, info);
          sync();
          return event;
        };
        r.start = Date.now();
        r.state = 'running';
        delete r.error;
        sync();
        try {
          if (!r.generated) {
            r.answers = [];
            await adapterOf(b.agent)(
              question,
              signal,
              trace,
              (t) => {
                r.answers.push(t);
                sync();
              },
              b.agent,
            );
            if (!r.answers.length || r.answers.length !== question.turns.length)
              throw Error('回答轮数不匹配');
            r.generated = true;
          }
          r.state = 'judging';
          sync();
          r.grade = await judge(question, r.answers, signal, trace);
          r.state = 'done';
          r.method = engine;
          trace('判定结果', {
            output: JSON.stringify(
              {
                任务成功: r.grade.pass,
                触发否决: r.grade.veto,
                未满足: r.grade.failed,
                质量问题: r.grade.quality,
              },
              null,
              2,
            ),
          });
        } catch (e) {
          r.state = signal.aborted ? 'stopped' : 'error';
          r.error = e.message.slice(0, 400);
          trace('执行中断', { status: 'error', output: r.error });
        }
        r.duration = Date.now() - r.start;
        sync();
        if (/登录|额度/.test(r.error || '')) stopped = true;
      }
    }
    const workers = b.loop && b.agent.id === 'yunfan' && !b.agent.via && engine === 'Codex CLI' ? 3 : 1;
    await Promise.all(Array.from({ length: workers }, worker));
    for (const r of b.rows) if (r.state === 'queued') r.state = 'stopped';
    if (pf && b.rows.some((r) => r.state === 'done')) {
      b.status = 'syncing';
      sync();
      try {
        b.pf = await publish(b);
        delete b.pfError;
      } catch (e) {
        b.pfError = e.message;
      }
    }
  } finally {
    b.end = Date.now();
    b.status = b.rows.every((r) => r.state === 'done') ? 'done' : signal.aborted ? 'stopped' : 'partial';
    sync();
  }
}
export async function publish(b) {
  const root = home + '/' + b.id;
  const ready = b.rows.filter((r) => r.state === 'done');
  const config = {
    description: brand + ' · ' + b.suite.name + ' · ' + b.version + ' · ' + b.id,
    sharing: false,
    prompts: [{ raw: '{{question}}', label: brand + ' · 逐条判分' }],
    providers: [{ id: 'file://' + here + 'replay.cjs', label: b.agent.name + ' · ' + b.model }],
    tests: ready.map((r) => {
      const q = b.suite.questions.find((q) => q.id === r.id);
      return {
        description: q.id + ' ' + q.name,
        vars: { id: q.id, question: q.turns.join('\n\n') },
        metadata: { scenario: q.scenario, version: b.version },
        assert: [{ type: 'javascript', value: 'file://' + here + 'check.cjs', metric: 'Task' }],
      };
    }),
  };
  write(root + '/promptfooconfig.json', config);
  const sub = spawn(
    process.execPath,
    [
      'node_modules/promptfoo/dist/src/entrypoint.js',
      'eval',
      '-c',
      root + '/promptfooconfig.json',
      '--no-cache',
      '--no-share',
      '--no-progress-bar',
      '--no-table',
      '-o',
      root + '/results.json',
    ],
    {
      cwd: pf,
      env: {
        ...process.env,
        YF_RECORD: file(b.id),
        PROMPTFOO_CONFIG_DIR: pf + '/.runtime',
        PROMPTFOO_DISABLE_TELEMETRY: '1',
        PROMPTFOO_DISABLE_UPDATE: '1',
        PROMPTFOO_DISABLE_SHARING: '1',
        PROMPTFOO_DISABLE_REMOTE_GENERATION: '1',
      },
      stdio: 'ignore',
      timeout: 60000,
    },
  );
  await once(sub, 'close');
  const data = json(root + '/results.json');
  if (
    !data.evalId ||
    data.results.results.length !== ready.length ||
    data.results.results.some(
      (x) =>
        (x.error && x.failureReason === 2) || x.success !== ready.find((y) => y.id === x.vars.id)?.grade.pass,
    )
  )
    throw Error('Promptfoo 回放校验未通过');
  return data.evalId;
}
