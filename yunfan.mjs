// 可选：直接评测云帆 AI PM（https://github.com/chusimin/yunfan-ai-pm）的源码。
// 在 .env 里填 YUNFAN_DIR 才会启用。只用内存里的临时项目，不读取真实项目。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { yunfanDir } from './config.mjs';
import { ask, chat } from './model.mjs';

const files = ['src/writer.mjs', 'ui/prddoc.js'].map((f) => join(yunfanDir, f));
const [writer, doc] = await Promise.all(files.map((f) => import(pathToFileURL(f))));
const { scout, draft, revise, parts } = writer,
  D = doc.default;
export const source = files.map((f) => readFileSync(f, 'utf8'));
const show = (name, sections) => D.join(name, sections).replaceAll(D.MARK, '【待确认】');

export async function yunfan(q, signal, trace, record, agent) {
  const m = {
    sections: [],
    chat: [],
    history: [],
    scout: { scenes: [], round: 0, questions: [], focus: '', done: false },
  };
  const p = {
    name: '新项目',
    memory: [],
    outputs: [],
    threads: {},
    fs: [],
    ok: [],
    ev: [],
    pages: {},
    docs: [],
    mainPrd: m,
  };
  if (q.context) {
    m.sections = [{ name: '项目背景', body: q.context }];
    p.name = q.project || '现有项目';
  }
  const say = (who, text) => m.chat.push({ who, text });
  let phase = '',
    writing = false,
    queue = Promise.resolve();
  const reply = (messages, limit, title) =>
    agent.via
      ? chat(messages, limit, trace, title, agent.via)
      : ask(
          '请模拟以下消息所指定的助手，直接返回符合格式的助手输出。保留规定的标签和 Markdown，禁止额外包裹整个答案的代码块。\n' +
            messages.map((x) => '【' + x.role + '】\n' + x.content).join('\n\n'),
          limit,
          trace,
          title,
        );
  const ctx = {
    project: p,
    signal,
    config: {},
    request: (_, messages, tools, inner) => {
      const title = phase;
      const job = queue.then(async () => {
        if (signal.aborted || inner.aborted) throw Error('请求已停止或超时');
        return { content: await reply(messages, AbortSignal.any([signal, inner]), title) };
      });
      queue = job.catch(() => {});
      return job;
    },
    progress: (e) => {
      if (e.type === 'start' && writing) phase = '写作 · ' + (parts[e.index]?.title || '全稿一致性自查');
      if (e.type === 'part')
        trace('合并章节 · ' + parts[e.index].title, { output: show('本步内容', e.sections) });
      if (e.type === 'retry') trace('工作台自动重试', { output: e.why });
    },
  };
  trace('载入云帆工作台', {
    output: '隔离项目，不读取真实项目。' + (q.context ? '\n已提供背景\n' + q.context : '\n空项目'),
  });
  for (const [i, message] of q.turns.entries()) {
    let text;
    say('u', message);
    trace('用户输入 · 第 ' + (i + 1) + ' 轮', { output: message });
    if (q.mode === 'scout' || (q.mode === 'draft' && i < q.turns.length - 1)) {
      phase = '需求澄清 · 第 ' + (i + 1) + ' 轮';
      const r = await scout({ ...ctx, message }),
        x = m.scout;
      x.scenes = D.mergeScenes(x.scenes, r.scenes);
      Object.assign(x, { questions: r.questions, focus: r.focus, done: r.done });
      if (r.questions.length) x.round++;
      if (r.name && p.name === '新项目') p.name = r.name;
      text = [
        r.reply,
        ...x.scenes.map((s) => '场景 · ' + s.name),
        ...r.questions.map((o) => [o.q, ...(o.options || [])].join(' / ')),
      ].join('\n');
      say('a', r.reply);
    } else if (q.mode === 'draft') {
      writing = true;
      Object.assign(m.scout, { done: true, skipped: true });
      let target = m;
      if (q.context) {
        target = { id: 'extra', title: q.name, kind: 'prd', sections: [], history: [], ask: message };
        p.docs = [target];
      }
      const r = await draft({ ...ctx, doc: target, ask: target.ask });
      target.sections = D.merge(r.sections, r.check?.sections || []);
      text = show(target.title || p.name, target.sections);
      if (r.check?.failed) trace('自查未完成', { status: 'error', output: r.check.why });
    } else {
      phase = '答疑与修订 · 第 ' + (i + 1) + ' 轮';
      const r = await revise({ ...ctx, message });
      m.sections = D.merge(m.sections, r.sections);
      say('a', r.reply);
      text = [
        r.reply,
        r.sections.length ? '修订后正文\n' + show(p.name, m.sections) : '',
        r.create ? '拟新建文档 ' + r.create.title : '',
      ]
        .filter(Boolean)
        .join('\n\n');
    }
    record(text);
    trace('工作台输出 · 第 ' + (i + 1) + ' 轮', { output: text });
  }
}
