// 评分和过程的图形。评测台页面、分享网页和评测报告共用这一份。
import { indexedRules, isBad, titles, verdictWords } from './rule-tools.js';
import { escaped as h, rich } from './rich.js';

export const human = (n) => {
  if (!Number.isFinite(n)) return '—';
  if (n < 1000) return n + ' 毫秒';
  if (n < 60000) return (n / 1000).toFixed(1) + ' 秒';
  const s = Math.round(n / 1000);
  return Math.floor(s / 60) + ' 分 ' + (s % 60) + ' 秒';
};
export const count = (n) =>
  n >= 10000 ? Number((n / 10000).toFixed(1)) + ' 万' : Number(n || 0).toLocaleString('zh-CN');
// 考裁判的批次：交上去的是标准答案，没有让任何 AI 答题。
export const isExam = (b) => b.agent.id === 'reference';
export const examTold = '这是在考裁判，没有让 AI 答题。下面的回答是提前写好的标准答案，只有裁判打分是现跑的。';
const pad = (n) => String(n).padStart(2, '0');
const clock = (t) => (t ? new Date(t).toLocaleTimeString('zh-CN', { hour12: false }) : '');
const share = (a, n) => (n ? (a / n) * 100 : 0);

const sign = { ok: '✓', bad: '✕', soso: '!', none: '–' };
export const cell = ({ id, state, tip, dot, href, attrs = '' }) => {
  const el = href ? 'a' : attrs ? 'button' : 'span';
  return `<${el} class="vz-c ${state}${dot ? ' mild' : ''}" title="${h(tip || '')}" ${href ? `href="${h(href)}"` : ''} ${attrs}><i>${sign[state]}</i>${h(id)}</${el}>`;
};
// 一道题每条标准的结果。
export const ruleStates = (q, g) =>
  indexedRules(q).map(({ id, text }) => {
    const item = g?.items?.[id],
      bad = item && isBad(id, item[0]);
    return {
      id,
      text,
      state: !item ? 'none' : !bad ? 'ok' : id[0] === 'Q' ? 'soso' : 'bad',
      word: item ? verdictWords[id[0]][item[0]] : '未判分',
      why: item?.[1] || '',
    };
  });
export const ruleStrip = (rules, extra = () => ({})) =>
  `<div class="vz-rules">${['M', 'V', 'Q']
    .map((p) => [titles[p], rules.filter((x) => x.id[0] === p)])
    .filter(([, list]) => list.length)
    .map(
      ([name, list]) =>
        `<div><small>${name}</small>${list.map((x) => cell({ ...x, tip: x.id + ' ' + x.word + '：' + x.text, ...extra(x) })).join('')}</div>`,
    )
    .join('')}</div>`;
export const tiles = (list) =>
  `<div class="vz-tiles">${list
    .filter(Boolean)
    .map(
      ([name, value, note = '', tone = '', rate = null]) =>
        `<div class="vz-tile"><small>${h(name)}</small><strong class="${tone}">${h(value)}</strong>${rate === null ? '' : `<div class="vz-meter ${tone}"><i style="width:${rate * 100}%"></i></div>`}<span>${h(note)}</span></div>`,
    )
    .join('')}</div>`;
// 一道题的得分概况，四个数字。
export function scoreTiles(rules, duration) {
  const of = (p) => rules.filter((x) => x.id[0] === p),
    ok = (p) => of(p).filter((x) => x.state === 'ok').length;
  if (rules.every((x) => x.state === 'none')) return tiles([['用时', human(duration)]]);
  const hit = of('V').length - ok('V'),
    small = of('Q').length - ok('Q');
  return tiles([
    [
      titles.M,
      ok('M') + ' / ' + of('M').length,
      ok('M') === of('M').length ? '全做到了' : '少一条就不及格',
      ok('M') === of('M').length ? 'good' : 'bad',
      of('M').length ? ok('M') / of('M').length : null,
    ],
    [titles.V, hit ? '碰了 ' + hit + ' 条' : '没碰', '一共 ' + of('V').length + ' 条', hit ? 'bad' : 'good'],
    [titles.Q, small + ' 个', '只记录，不影响及格', small ? 'soso' : 'good'],
    ['用时', human(duration)],
  ]);
}

/* ---------- Trace：把一条条事件整理成「谁说了什么、AI 做了什么、花了多久」 ---------- */
const kinds = { ask: '问清需求', write: '回答和写作', check: '自查', judge: '判分' };
const kindOf = (title) =>
  /判分/.test(title) ? 'judge' : /自查/.test(title) ? 'check' : /澄清/.test(title) ? 'ask' : 'write';
// 从模型的原始输出里数出这一步干了什么。数不出来就只说写了多少字。
function gist(kind, out) {
  const n = (re) => (out.match(re) || []).length;
  if (kind === 'judge') {
    const rows = n(/"(?:hit|evidence)"\s*:/g) ? n(/"id"\s*:/g) : 0;
    return rows ? `对着 ${rows} 条标准逐条看` : '对着标准逐条看';
  }
  if (kind === 'ask') {
    const scenes = n(/<场景 名="[^"]*"(?![^>]*去掉)/g),
      asks = n(/^问：/gm);
    const did = [scenes && `理出 ${scenes} 个场景`, asks && `问了 ${asks} 个问题`].filter(Boolean);
    if (did.length) return did.join('，');
  }
  const edits = n(/<改 行=/g);
  if (kind === 'check') return edits ? `改了 ${edits} 处` : '没有要改的';
  return [edits && `改了 ${edits} 处`, out && `写了 ${count(out.length)} 字`].filter(Boolean).join('，');
}
// 这一轮 AI 看到了什么：参考资料、之前聊过的话、给它定的规矩。都从当时发给模型的原文里拆，拆不开就只列题目里的背景。
const skip = /^(项目名|项目里的文档|正在看的文档|第几轮|用户说过的话|用户这次说|对话|最近的对话|背景|刚才问用户的|还没和用户当面捋过的)$/;
const called = { 当前正文: '文档现在的内容', 需求场景: '它前面记下的' };
export function sawOf(input, q, raw = true) {
  const given = q.context?.trim() ? [{ name: '题目给的资料', text: q.context.trim() }] : [];
  if (!raw || !input) return { docs: given, before: [], rules: '' };
  const parts = input.match(/【system】\n([\s\S]*?)\n+【user】\n/),
    rest = parts ? input.slice(parts.index + parts[0].length) : input,
    at = rest.search(/[{[]\s*["{]/);
  let data;
  try {
    data = JSON.parse(rest[at] === '[' ? rest.slice(at) : rest.slice(at).split('\n')[0]);
  } catch {}
  const rules = (parts ? parts[1] : at > 0 ? rest.slice(0, at) : '').trim(),
    said = (who, text) => ({ who, text: String(text) });
  if (Array.isArray(data))
    return {
      docs: given,
      before: data
        .slice(given.length, -1)
        .map((m) => said(m.role === 'user' ? '用户' : 'AI', m.content)),
      rules: '',
    };
  if (!data) return { docs: given, before: [], rules };
  const docs = Object.entries(data)
    .filter(([k, v]) => !skip.test(k) && !/^（(还没|没有)/.test(v))
    .map(([k, v]) => ({
      name: called[k] || k,
      text: (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n') : typeof v === 'string' ? v : JSON.stringify(v))
        .replace(/^\[\d+\] /gm, '')
        .trim(),
    }))
    .filter((x) => x.text);
  // 云帆把题目里的背景放进了文档里，只列一遍。
  const bare = (t) => t.replace(/^#.*$/gm, '').replace(/\s+/g, '');
  const same = given.length && docs.find((x) => bare(x.text) === bare(given[0].text));
  if (same) Object.assign(same, given[0]);
  else docs.unshift(...given);
  const before = (data.最近的对话 || []).map((t) => said(...(/^(用户|你)：/.test(t) ? [t[0] === '你' ? 'AI' : '用户', t.replace(/^(用户|你)：/, '')] : ['', t])));
  for (const t of (data.对话 || []).slice(0, -1)) before.push(...[t.user && said('用户', t.user), t.assistant && said('AI', t.assistant)].filter(Boolean));
  return { docs, before, rules };
}
// now 是当前时间：给了它，正在跑的那一步会算出已经用了多久。
export function traceStory({ b, q, r }, raw = true, now = 0) {
  const rounds = q.turns.map((user, i) => ({
    n: i + 1,
    user,
    answer: r.answers[i] || '',
    steps: [],
    refs: [],
  }));
  const intro = [],
    judge = [],
    verdict = [];
  let at = -1,
    judging = false,
    last = null;
  r.trace.forEach((t, i) => {
    const title = t.title || '',
      out = String(t.output || ''),
      turn = Number(title.match(/第\s*(\d+)\s*轮/)?.[1]) || 0;
    const record = {
      num: pad(i + 1),
      title,
      time: clock(t.at),
      usage: t.usage
        ? `输入 ${count(t.usage.input)}（缓存 ${count(t.usage.cache)}）　输出 ${count(t.usage.output)} tokens`
        : '',
      input: raw ? t.input || '' : '',
      output: raw ? out : '',
    };
    if (turn && rounds[turn - 1]) [at, judging] = [turn - 1, false];
    if (/判分/.test(title)) judging = true;
    // 一轮里可能调用好几次模型，看到的资料以第一次为准。
    if (at >= 0 && !judging && t.input) rounds[at].saw ||= sawOf(t.input, q, raw);
    const home = judging ? judge : at < 0 ? intro : rounds[at].steps;
    if (title === '判定结果') return verdict.push(record);
    if (/自动重试/.test(title) && last) {
      last.state = 'retry';
      last.note = '这次没写完整，自动重来' + (raw && out ? `（${out.slice(0, 60)}）` : '');
      last.records.push(record);
      return;
    }
    // 一步报错后整道题就停了，「执行中断」说的是同一件事。
    if (title === '执行中断' && last?.state === 'error') return last.records.push(record);
    const part = title.match(/^合并章节 · (.+)$/)?.[1];
    const written = part && home.findLast((s) => s.title.endsWith(part));
    if (written) return written.records.push(record);
    if (at >= 0 && !t.ms && t.status !== 'error' && t.status !== 'running') {
      if (/^用户输入/.test(title) || out === rounds[at].user) return rounds[at].refs.push(record);
      if (/^(工作台输出|标准答案|历史记录)/.test(title) || (out && out === rounds[at].answer))
        return rounds[at].refs.push(record);
    }
    const going = t.status === 'running' && ['running', 'judging'].includes(r.state),
      timed = Number.isFinite(t.ms),
      kind = timed || t.status === 'running' ? kindOf(title) : 'none';
    const step = {
      title: title.replace(/\s*·\s*第\s*\d+\s*轮/, ''),
      kind,
      ms: timed ? t.ms : going && now ? Math.max(0, now - t.at) : null,
      read: t.usage?.input || 0,
      wrote: t.usage?.output || 0,
      state:
        t.status === 'error'
          ? 'error'
          : t.status !== 'running'
            ? 'ok'
            : going
              ? 'running'
              : 'open',
      note: t.status === 'error' ? out.slice(0, 200) || '没有记录原因' : timed ? gist(kind, out) : raw ? out.split('\n').find((x) => !/\.m?js · /.test(x))?.slice(0, 80) || '' : '',
      records: [record],
    };
    home.push(step);
    last = timed ? step : last;
  });
  const steps = [...intro, ...rounds.flatMap((x) => x.steps), ...judge],
    timed = steps.filter((s) => s.ms !== null);
  let sum = 0,
    size = 0;
  for (const s of timed) {
    s.from = sum;
    s.at = size;
    sum += s.ms;
    size += s.read + s.wrote;
  }
  const used = r.trace.map((t) => t.usage).filter(Boolean),
    add = (k) => used.reduce((n, u) => n + (u[k] || 0), 0);
  const lost = timed.filter((s) => s.state === 'retry');
  return {
    legacy: Boolean(b.legacy),
    exam: isExam(b),
    // 自己接进来的服务在它内部用了什么工具，这里看不到，就不说。
    noTools: !b.legacy && !isExam(b) && !b.agent.endpoint,
    agent: b.agent.name,
    events: r.trace.length,
    total: Math.max(r.duration || 0, sum) || null,
    sum,
    calls: timed.length,
    tokens: used.length ? [add('input'), add('output')] : null,
    retries: steps.filter((s) => s.state === 'retry').length,
    lost: lost.reduce((n, s) => n + s.ms, 0),
    errors: steps.filter((s) => s.state === 'error').length,
    stages: Object.keys(kinds)
      .map((k) => ({ k, ms: timed.filter((s) => s.kind === k).reduce((n, s) => n + s.ms, 0) }))
      .filter((x) => x.ms),
    intro,
    rounds,
    judge,
    verdict,
  };
}
export function stageBar(s) {
  if (s.stages.length < 2) return '';
  const label = (x) => `${kinds[x.k]} ${human(x.ms)}，占 ${Math.round(share(x.ms, s.sum))}%`;
  return `<div class="vz-stage"><div class="vz-bar" role="img" aria-label="${s.stages.map(label).join('；')}">${s.stages
    .map((x) => {
      const n = share(x.ms, s.sum);
      return `<i class="k-${x.k}" style="flex:${x.ms}" title="${label(x)}">${n >= 9 ? Math.round(n) + '%' : ''}</i>`;
    })
    .join('')}</div><div class="vz-legend">${s.stages
    .map((x) => `<span><i class="k-${x.k}"></i>${kinds[x.k]}<b>${human(x.ms)}</b></span>`)
    .join('')}</div></div>`;
}
/* ---------- 把上面整理好的过程画成一张瀑布表：每行一步，条子的位置和长短就是它什么时候开始、花了多少 ---------- */
const shapes = {
  ask: 'M4 5h16v11H9l-5 4zM10 9.2q.3-1.7 2-1.7 2 0 2 1.6 0 1.2-2 1.9m0 2.2v.1',
  write: 'M4 20l1-5L16 4l4 4L9 19z',
  check: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5L20 20M8 10.6l1.8 1.8 3.2-3.6',
  judge: 'M12 4v16M7 20h10M5 7h14M5 7l-2.6 6h5.2zM19 7l-2.6 6h5.2z',
  none: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20q1-5 7.5-5t7.5 5',
  answer: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6m-6 4h6',
  warn: 'M12 4l9 16H3zM12 10v4.5m0 2.6v.1',
  open: 'M9 6l6 6-6 6',
};
const icon = (k, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${shapes[k]}"/></svg>`;
// 刻度取整数：3 到 5 格，读起来不用换算。
const steady = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].map((x) => x * 1000);
function scale(max, time) {
  if (!max) return { max: 0, marks: [] };
  const unit = 10 ** Math.floor(Math.log10(max)),
    step =
      (time ? steady : [unit / 10, unit / 5, unit / 2, unit, unit * 2]).find((x) => max / x <= 4.6) ||
      Math.ceil(max / 4 / 3.6e6) * 3.6e6;
  return {
    max,
    marks: Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step).filter((x) => x < max * 0.94),
  };
}
const tickTime = (n) => (!n ? '0' : n < 60000 ? n / 1000 + ' 秒' : n % 60000 ? Math.floor(n / 60000) + ' 分半' : n / 60000 + ' 分');
const tickSize = (n) => (n ? count(n) : '0');
const pct = (a, n) => Number(share(a, n).toFixed(3)) + '%';
const num = (text, cls = '') => `<span class="vz-n ${cls}" data-num>${h(text)}</span>`;
const oneLine = (text, n = 90) => text.replace(/[#*>`|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const sumOf = (steps, k) => steps.reduce((n, s) => n + (s[k] || 0), 0);
const words = { error: '报错', retry: '重来', running: '', open: '没有结束' };
// 一段连续步骤占的位置。分组行和单步行都用它。
function span(steps, axis) {
  const t = steps.filter((s) => s.ms !== null),
    k = steps.filter((s) => s.read + s.wrote > 0);
  const [kin, kout] = [sumOf(steps, 'read'), sumOf(steps, 'wrote')];
  return {
    bar: t.length
      ? `--tl:${pct(t[0].from, axis.time.max)};--tw:${pct(sumOf(t, 'ms'), axis.time.max)};--kl:${pct(k[0]?.at || 0, axis.size.max)};--kw:${pct(kin + kout, axis.size.max)};--ko:${pct(kout, kin + kout)}`
      : '',
    read: kin,
    wrote: kout,
    ms: t.length ? sumOf(t, 'ms') : null,
  };
}
// 看用时的时候只摆用时，看 tokens 的时候只摆读入和写出。
const cols = (x, bar) =>
  `<span class="vz-w">${x.bar ? `<i class="${bar}" style="${x.bar}"></i>` : ''}</span>${num(x.ms === null ? '' : human(x.ms), 'on-ms')}${num(x.read ? count(x.read) : '', 'on-size')}${num(x.wrote ? count(x.wrote) : '', 'on-size')}`;
const pane = (name, text) => (text ? `<div class="vz-io"><small>${name}</small><pre>${h(text)}</pre></div>` : '');
// light 为真时只画表格，不带每一步的原文。实时刷新数字时用，省得反复搬几十万字。
const inside = (html, light) => (light ? '<div class="vz-in" data-skip></div>' : `<div class="vz-in">${html}</div>`);
// 展开后能看到的一条原始记录。编号和原来的名字都留着，方便和导出的 Trace 对上。
function recordHTML(x, first, running) {
  // 并进来的零碎记录往往就一句话，写在同一行里。
  const brief = !first && !x.input && x.output.length < 160 ? oneLine(x.output, 160) : '',
    io = brief
      ? ''
      : pane('输入', x.input) +
        (running ? '<div class="vz-io wait"><small>输出</small><i></i><i></i><i></i></div>' : pane('输出', x.output));
  return `<div class="vz-rec" data-num="${x.num}"${first ? '' : ` id="trace-${x.num}"`}><small>${h(['#' + x.num, x.title, x.time, x.usage, brief].filter(Boolean).join('　·　'))}</small>${io ? `<div class="vz-ios">${io}</div>` : ''}</div>`;
}
// 表格里用大白话叫每一步。
const plainName = (title) =>
  /自查/.test(title)
    ? '通读自查'
    : /判分/.test(title)
      ? '裁判打分'
      : title.replace('需求澄清', '问清需求').replace('答疑与修订', '答疑和改稿').replace('指令助手', '写回答').replace(/^写作 · /, '写 · ');
const doing = { ask: '正在理需求…', check: '正在检查…', judge: '正在对着标准看…' };
function stepRow(s, axis, tops, light) {
  const nums = s.records.map((t) => t.num),
    bad = s.state === 'error',
    mark =
      s.state === 'running'
        ? '<i class="vz-spin" role="img" aria-label="进行中"></i>'
        : (words[s.state] ? `<em class="${bad ? 'bad' : 'amber'}">${words[s.state]}</em>` : '') +
          (tops.ms === s ? '<em class="top on-ms">最慢</em>' : '') +
          (tops.size === s ? '<em class="top on-size">最费</em>' : '');
  return `<details class="vz-s ${s.state}" id="trace-${nums[0]}" data-key="s${nums[0]}" data-steps="${nums.join(' ')}"><summary class="vz-tr"><span class="vz-t">${icon('open', 'vz-open')}<i class="vz-ico k-${s.kind}">${icon(bad ? 'warn' : s.kind)}</i><b>${h(plainName(s.title))}</b><small>${h(s.state === 'running' ? doing[s.kind] || '正在写…' : s.note)}</small>${mark}</span>${cols(span([s], axis), 'b-' + (bad ? 'bad' : s.kind))}</summary>${inside(
    (s.note && ['error', 'retry'].includes(s.state)
      ? `<p class="vz-alert ${bad ? 'bad' : 'amber'}">${icon('warn')}<span>${h(s.note)}</span></p>`
      : '') + s.records.map((t, i) => recordHTML(t, !i, !i && s.state === 'running')).join(''),
    light,
  )}</details>`;
}
// 不是模型调用的行：用户说的话、AI 的回答。extra 是并进来的零碎记录。
const plainRow = ({ key, nums = [], extra = [], kind, title, note = '', tags = '', body, light, open = false }) =>
  `<details class="vz-s vz-say" ${open ? 'open' : ''} data-key="${key}" data-steps="${[...nums, ...extra.map((x) => x.num)].join(' ')}"><summary class="vz-tr"><span class="vz-t">${icon('open', 'vz-open')}<i class="vz-ico k-${kind}">${icon(kind)}</i><b>${h(title)}</b><small>${h(note)}</small>${tags}</span></summary>${nums.map((n) => `<a id="trace-${n}"></a>`).join('')}${inside(body + extra.map((x) => recordHTML(x)).join(''), light)}</details>`;
function digest(text) {
  const heads = [...text.matchAll(/^##\s+(.+)$/gm)].map((x) => x[1].replace(/^[一二三四五六七八九十]+、/, ''));
  return text.length > 2500 && heads.length > 2
    ? { note: `写了 ${heads.length} 节，${count(text.length)} 字`, toc: `<p class="vz-toc">${heads.map((x) => `<span>${h(x)}</span>`).join('')}</p>` }
    : { note: oneLine(text), toc: '' };
}
// answers 为假时只给跳转链接，用在已经单独列出回答全文的分享页里。flags 是每一轮被扣分的标准。
// state 是判分结果。live 是「正在跑」或「重放」时的状态，tools 是标题右边额外的按钮。
export function traceHTML(s, { answers = true, flags = {}, state = '', live = '', tools = '', light = false } = {}) {
  // 判定结果并进裁判那一步，准备工作并进第一轮：它们不花时间，单独占一行只会让人分心。
  const judge = s.judge.map((x, i) =>
      i === s.judge.length - 1 && s.verdict.length
        ? { ...x, note: state ? `${x.note}，判${state}` : x.note, records: [...x.records, ...s.verdict] }
        : x,
    ),
    begun = s.rounds[0].refs.length || s.rounds[0].steps.length || s.rounds[0].answer,
    quiet = begun ? s.intro.filter((x) => x.ms === null && x.state === 'ok') : [],
    intro = s.intro.filter((x) => !quiet.includes(x));
  const steps = [...intro, ...s.rounds.flatMap((x) => x.steps), ...judge],
    timed = steps.filter((x) => x.ms),
    size = (x) => x.read + x.wrote,
    top = (f) => timed.reduce((a, x) => (f(x) > (a ? f(a) : 0) ? x : a), null),
    tops = timed.length > 2 ? { ms: top((x) => x.ms), size: top(size) } : {},
    room = live ? 1.12 : 1.02,
    used = s.tokens || [0, 0],
    axis = { time: scale(Math.max(s.sum * room, live ? 20000 : 0), true), size: scale((used[0] + used[1]) * room, false) },
    many = s.rounds.length > 1;
  const row = (x) => stepRow(x, axis, tops, light);
  const paper = (name, html) => `<div class="vz-paper">${name ? `<small>${name}</small>` : ''}${html}</div>`;
  const rounds = s.rounds
    .filter((x) => !live || x.steps.length || x.refs.length || x.answer)
    .map((x) => {
      if (s.calls && !x.steps.length && !x.refs.length && !x.answer)
        return `<div class="vz-tr vz-blank" data-key="r${x.n}"><span class="vz-t"><small>${many ? `第 ${x.n} 轮` : ''}没跑到：${h(oneLine(x.user))}</small></span></div>`;
      const issues = flags[x.n] || [],
        marks = [...new Set(issues.map((m) => m.word))].map((word) => {
          const list = issues.filter((m) => m.word === word);
          return `<span class="vz-c ${list[0].state}" title="${h(list.map((m) => m.id + ' ' + m.why).join('\n'))}"><i>${sign[list[0].state]}</i>${h(word)}${list.length > 1 ? ` ${list.length} 条` : ''}</span>`;
        });
      const nums = x.refs.map((t) => t.num),
        extra = x.n === 1 ? quiet.flatMap((t) => t.records) : [],
        { note, toc } = digest(x.answer),
        ask = paper(many ? '用户说' : '', `<p>${h(x.user)}</p>`),
        saw = x.saw || { docs: [], before: [], rules: '' },
        full = answers
          ? `${toc}<div class="md plain">${rich(x.answer,n=>'data-trace-line="'+(n+1)+'"')}</div>`
          : `<a href="#answer-${x.n}">看${many ? `第 ${x.n} 轮的` : ''}回答（${count(x.answer.length)} 字） ↑</a>`;
      const reply = (more) =>
        x.answer
          ? plainRow({ open: answers && !live && x.answer.length < 700, key: 'a' + x.n, kind: 'answer', title: s.exam ? '标准答案' : '回答', note, tags: marks.join(''), light, ...more })
          : live || x.steps.some((t) => t.state === 'error')
            ? ''
            : `<div class="vz-tr vz-blank" data-key="a${x.n}"><span class="vz-t"><small>没有留下回答</small></span></div>`;
      // 左边是它看到的，右边是它说的，对着看就知道它说得有没有根据。前面几轮摆过的不再抄一遍。
      const past = s.rounds.filter((t) => t.n < x.n),
        bare = (t) => t.replace(/[\s#*>\-…]/g, ''),
        heard = bare(past.map((t) => t.user + t.answer).join('')),
        again = past.length && saw.before.every((t) => heard.includes(bare(t.text).slice(0, 30))),
        shown = (d) => past.some((t) => t.saw?.docs.some((o) => o.name === d.name && o.text === d.text)),
        fresh = saw.docs.filter((d) => !shown(d)),
        old = [
          ...saw.docs.filter(shown).map((d) => `「${h(d.name)}」`),
          ...(again && saw.before.length ? ['前面聊过的话'] : []),
        ];
      const seen = () => `<div class="vz-both"><div class="vz-saw">${
        s.exam
          ? ''
          : saw.docs.length
            ? fresh.map((d) => paper(d.name === called.需求场景 ? d.name : '参考资料 · ' + h(d.name), `<p>${h(d.text)}</p>`)).join('')
            : paper('参考资料', '<p class="vz-none">没给资料，只有用户说的话。</p>')
      }${old.length ? paper(fresh.length || !saw.docs.length ? '' : '参考资料', `<p class="vz-none">${old.join('、')}，和上面一样。</p>`) : ''}${saw.before.length && !again ? paper('之前聊过', saw.before.map((t) => `<p>${t.who ? `<b>${h(t.who)}：</b>` : ''}${h(oneLine(t.text, 400))}</p>`).join('')) : ''}${many ? paper('用户说', `<p>${h(x.user)}</p>`) : ''}</div>${paper(s.exam ? '标准答案' : 'AI 说', full)}</div>`,
        law =
          saw.rules || extra.length
            ? `<details class="vz-law"><summary>${saw.rules ? `给它定的规矩（${count(saw.rules.length)} 字）` : '开跑前的准备'}</summary>${saw.rules ? `<pre>${h(saw.rules)}</pre>` : ''}${extra.map((t) => recordHTML(t)).join('')}</details>`
            : '';
      const inner = x.steps.map(row).join('');
      // 只有一轮就平铺；好几轮才分组，用户的话写在组头上。
      if (!many)
        return (
          plainRow({ open: answers && !live && !s.exam && x.user.length < 700, key: 'u1', nums, extra: x.answer && answers && !s.exam ? [] : extra, kind: 'user', title: '用户说', note: oneLine(x.user), body: ask, light }) +
          inner +
          reply({ body: answers ? (s.exam ? paper('', full) : seen() + law) : paper('', full) })
        );
      const mine = x.answer ? { nums, extra: answers ? [] : extra } : {};
      return `<details class="vz-g" data-key="r${x.n}" data-steps="${x.answer ? '' : [...nums, ...extra.map((t) => t.num)].join(' ')}" open><summary class="vz-tr"><span class="vz-t">${icon('open', 'vz-open')}<i class="vz-ico k-user">${icon('user')}</i><b>第 ${x.n} 轮</b><small>${h(oneLine(x.user))}</small></span>${cols(span(x.steps, axis), 'b-group')}</summary>${x.answer ? '' : [...nums, ...extra.map((t) => t.num)].map((n) => `<a id="trace-${n}"></a>`).join('')}<div class="vz-kids">${inner}${reply({ ...mine, body: answers ? seen() + law : `<div class="vz-both">${ask}${paper(s.exam ? '标准答案' : 'AI 说', full)}</div>` })}</div></details>`;
    })
    .join('');
  const judged = judge.length
    ? judge.map(row).join('')
    : s.verdict.length
      ? plainRow({ key: 'verdict', kind: 'judge', title: '判分', note: state, extra: s.verdict, body: '', light })
      : '';
  const lines = (list, cls) =>
    list.marks.map((x) => `<i class="${cls}" style="left:${pct(x, list.max)}"></i>`).join('');
  const ticks = (list, cls, name) =>
    list.marks.filter((x) => x < list.max * 0.9).map((x) => `<span class="${cls}" style="left:${pct(x, list.max)}">${name(x)}</span>`).join('');
  const told = [
    s.exam ? '只调用了裁判' : `调用模型 ${s.calls} 次`,
    s.noTools && '没有调用工具',
    s.tokens && `用掉 ${count(used[0] + used[1])} tokens`,
    s.retries && `重来 ${s.retries} 次，多花了 ${human(s.lost)}`,
    s.errors && `报错 ${s.errors} 次`,
  ].filter(Boolean);
  const pill = live ? `<span class="vz-pill"><i></i>${h(live)}</span>` : '';
  const swap = s.tokens
    ? '<span class="vz-sw"><input type="radio" name="vz-mode" id="vz-by-ms" checked><label for="vz-by-ms">用时</label><input type="radio" name="vz-mode" id="vz-by-size"><label for="vz-by-size">tokens</label></span>'
    : '';
  return `<div class="vz-trace${s.calls ? '' : ' bare'}">${
    s.calls
      ? `<div class="vz-top"><b data-num>${human(s.total)}</b><small>${told.join(' · ')}</small><span class="vz-tools">${swap}${tools}${pill}</span></div>`
      : ''
  }<div class="vz-tb"><div class="vz-grid" aria-hidden="true"><span></span><span class="vz-ax">${lines(axis.time, 'on-ms')}${lines(axis.size, 'on-size')}</span></div>${
    s.calls
      ? `<div class="vz-tr vz-th"><span>步骤</span><span class="vz-ax">${ticks(axis.time, 'on-ms', tickTime)}${ticks(axis.size, 'on-size', tickSize)}</span><span class="on-ms">用时</span><span class="on-size">读入</span><span class="on-size">写出</span></div>`
      : ''
  }<div class="vz-rows">${intro.map(row).join('')}${rounds}${judged}</div></div>${
    s.stages.length > 1 && timed.length > 4
      ? `<div class="vz-legend">${s.stages.map((x) => `<span><i class="b-${x.k}"></i>${kinds[x.k]}<b data-num>${human(x.ms)}</b></span>`).join('')}</div>`
      : ''
  }</div>`;
}

export const vizCSS = `
.vz-c{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:44px;min-height:28px;padding:2px 9px;border:0;border-radius:8px;font:600 12.5px/1.4 -apple-system,"PingFang SC",sans-serif;text-decoration:none;white-space:nowrap;position:relative}
.vz-c i{font-style:normal;font-size:11px}.vz-c.ok{background:#d6f7dc;color:#14722f}.vz-c.bad{background:#d5392f;color:#fff}.vz-c.soso{background:#fdf0cf;color:#855300}.vz-c.none{background:#f4f4f3;color:#6b6b6b}
.vz-c.mild::after{content:"";position:absolute;top:-3px;right:-3px;width:9px;height:9px;border-radius:50%;background:#f0a81e;border:2px solid #fff;box-sizing:content-box}
button.vz-c:hover:not(:disabled),a.vz-c:hover{filter:brightness(.95)}button.vz-c.ok:hover{background:#d6f7dc}button.vz-c.bad:hover{background:#d5392f}button.vz-c.soso:hover{background:#fdf0cf}button.vz-c.none:hover{background:#f4f4f3}
.vz-cells{display:flex;flex-wrap:wrap;gap:6px}
.vz-rules{display:flex;flex-wrap:wrap;gap:10px 22px}.vz-rules>div{display:flex;flex-wrap:wrap;align-items:center;gap:5px}.vz-rules small{margin-right:4px;color:#6b6b6b;font-size:12.5px}
.vz-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:14px 0}.vz-tile{background:#fafafa;border:1px solid #ebebea;border-radius:12px;padding:12px 15px;min-width:0}.vz-tile small,.vz-tile span{display:block;font-size:12.5px;color:#6b6b6b;line-height:1.5}.vz-tile strong{display:block;font-size:20px;line-height:1.4;font-weight:650;margin:2px 0;color:#1b1b1b}.vz-tile strong.bad{color:#b3261e}.vz-tile strong.soso{color:#855300}
.vz-meter{height:6px;border-radius:4px;background:#e4e4e3;overflow:hidden;margin:4px 0 5px}.vz-meter i{display:block;height:100%;border-radius:4px;background:#2a9d4a}.vz-meter.bad{background:#fbdcd8}.vz-meter.bad i{background:#d5392f}.vz-meter.good{background:#d6f7dc}
.k-none{background:#c9c9c8}.k-ask{background:#257de0}.k-write{background:#00b894}.k-check{background:#6a4ce2}.k-judge{background:#a3a3a2}
.vz-stage{margin:16px 0 14px}.vz-bar{display:flex;gap:2px;height:28px}.vz-bar i{min-width:3px;border-radius:4px;font:600 12px/28px -apple-system,"PingFang SC",sans-serif;color:#fff;padding-left:8px;box-sizing:border-box;white-space:nowrap}.vz-bar .k-write,.vz-bar .k-judge{color:#0b0b0b}.vz-bar i:empty{padding:0}
.vz-legend{display:flex;flex-wrap:wrap;gap:6px 20px;margin-top:9px;font-size:12.5px;color:#6b6b6b}.vz-legend>span{display:inline-flex;align-items:center;gap:6px}.vz-legend i{width:10px;height:10px;border-radius:3px}.vz-legend b{color:#1b1b1b;font-weight:600}
.vz-trace{--cols:minmax(0,46%) minmax(90px,1fr) 88px;--gap:10px;--side:18px;interpolate-size:allow-keywords;margin:14px 0;border:1px solid #e9e9e8;border-radius:16px;background:#fff;overflow:clip;font-size:14px;line-height:1.5;color:#1b1b1b;box-shadow:0 1px 2px #0000000a}
.vz-trace:has(#vz-by-size:checked){--cols:minmax(0,46%) minmax(90px,1fr) 62px 62px}.vz-trace.bare{--cols:minmax(0,1fr)}.vz-trace.bare .vz-tr>:nth-child(n+2),.vz-trace.bare .vz-grid{display:none}
.vz-trace svg{flex:none}.vz-trace .on-size{display:none}.vz-trace:has(#vz-by-size:checked) .on-size{display:revert}.vz-trace:has(#vz-by-size:checked) .on-ms{display:none}
.vz-top{display:flex;align-items:center;gap:9px;padding:13px var(--side)}.vz-top>b{font-size:19px;font-weight:650;white-space:nowrap;font-variant-numeric:tabular-nums}.vz-top>small{font-size:13px;color:#6b6b6b;min-width:0}.vz-tools{margin-left:auto;display:flex;align-items:center;gap:9px;flex:none}
.vz-sw{position:relative;display:inline-grid;grid-template-columns:1fr 1fr;background:#f1f1f0;border-radius:9px;padding:2px;font-size:13px}.vz-sw::before{content:"";position:absolute;top:2px;bottom:2px;left:2px;width:calc(50% - 2px);border-radius:7px;background:#fff;box-shadow:0 0 0 1px #0000000f,0 1px 2px #0000001a;transition:transform .28s cubic-bezier(.3,.9,.3,1)}.vz-sw:has(input:last-of-type:checked)::before{transform:translateX(100%)}.vz-sw input{position:absolute;width:1px;height:1px;min-height:0;margin:0;padding:0;opacity:0}.vz-sw label{position:relative;margin:0;padding:4px 13px;text-align:center;color:#6b6b6b;cursor:pointer;font-weight:500;line-height:1.5}.vz-sw input:checked+label{color:#1b1b1b}.vz-sw input:focus-visible+label{outline:2px solid #0b6bf2;border-radius:7px}
.vz-pill{display:inline-flex;align-items:center;gap:6px;border-radius:8px;padding:3px 10px;font-size:13px;font-weight:600;white-space:nowrap}.vz-pill{background:#e2f1ff;color:#0a58b8;font-variant-numeric:tabular-nums}.vz-pill i{width:7px;height:7px;border-radius:50%;background:#2b8cf0;animation:vz-beat 1.4s infinite ease-in-out}
.vz-tb{position:relative;border-top:1px solid #f0f0ef;padding-bottom:6px}.vz-grid{position:absolute;inset:0;display:grid;grid-template-columns:var(--cols);gap:var(--gap);padding:0 var(--side);pointer-events:none}.vz-ax{position:relative}.vz-grid i{position:absolute;top:0;bottom:0;width:1px;background:#efefee;transition:left .3s ease-out}.vz-grid i:first-child{background:#e2e2e1}
.vz-tr{position:relative;display:grid;grid-template-columns:var(--cols);gap:var(--gap);align-items:center;padding:0 var(--side);min-height:36px;margin:0;font-size:14px;font-weight:400;color:#1b1b1b}.vz-trace summary{list-style:none;cursor:pointer}.vz-trace summary::-webkit-details-marker{display:none}.vz-trace summary::before{content:none}.vz-trace summary:hover{background:#0000000a}.vz-trace summary:focus-visible{outline:2px solid #0b6bf2;outline-offset:-2px;border-radius:6px}
.vz-th{min-height:32px;font-size:12.5px;color:#6b6b6b;border-bottom:1px solid #f0f0ef}.vz-th>span:nth-child(n+3){text-align:right}.vz-th .vz-ax{align-self:stretch}.vz-th .vz-ax span{position:absolute;top:50%;translate:5px -50%;white-space:nowrap;transition:left .3s ease-out}
.vz-t{display:flex;align-items:center;gap:8px;min-width:0}.vz-t b{font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:0 1 auto;min-width:0}.vz-g>summary b{font-weight:650;flex-shrink:0}.vz-t small{flex:1 1 0;min-width:0;margin:0;font-size:13px;color:#6b6b6b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vz-t em{flex:none;font-style:normal;font-size:12px;font-weight:600;line-height:1.5;border-radius:6px;padding:1px 7px}.vz-t em.bad{background:#fde6e3;color:#b3261e}.vz-t em.amber{background:#ececeb;color:#4a4a4a}.vz-t em.top{background:#f1f1f0;color:#6b6b6b}.vz-t .vz-c{flex:none;min-height:22px;min-width:0;padding:1px 4px;font-size:12.5px;background:none}.vz-t .vz-c.bad{color:#b3261e}.vz-t .vz-c.soso{color:#6b6b6b}
.vz-open{color:#9a9a99;margin:0 -3px 0 -5px;transition:rotate .22s ease}details[open]>summary .vz-open{rotate:90deg}.vz-s:not([open])>summary:not(:hover) .vz-open{color:#cfcfce}
.vz-ico{flex:none;display:inline-grid;place-items:center;width:23px;height:23px;border-radius:7px;background:#fff!important;box-shadow:0 0 0 1px #0000000f,0 1px 2px #0000001a;color:#6b6b6b}.vz-ico.k-user{color:#4a4a4a}.vz-ico.k-ask{color:#1f6fcb}.vz-ico.k-write,.vz-ico.k-answer{color:#00805f}.vz-ico.k-check{color:#6a4ce2}.vz-s.error .vz-ico{color:#c4291f}
.vz-n{text-align:right;font-size:13px;color:#4a4a4a;white-space:nowrap;font-variant-numeric:tabular-nums}.vz-g>summary .vz-n{font-weight:600;color:#1b1b1b}.vz-s.error .vz-n{color:#b3261e}.vz-d{animation:vz-fade .32s ease-out}
.vz-w{position:relative;height:17px}.vz-w i{position:absolute;top:0;bottom:0;left:var(--tl);width:max(3px,var(--tw));border-radius:4px;border-width:1px;border-style:solid;transition:left .3s ease-out,width .3s ease-out;overflow:hidden}.vz-trace:has(#vz-by-size:checked) .vz-w i{left:var(--kl);width:max(3px,var(--kw))}.vz-trace:has(#vz-by-size:checked) .vz-w i:not(.b-group)::after{content:"";position:absolute;top:0;bottom:0;right:0;width:var(--ko);background:currentColor;opacity:.55}
.b-ask{background:#e3effd;border-color:#a5caf6;color:#257de0}.b-write{background:#d8f5ec;border-color:#85dac2;color:#00a383}.b-check{background:#eae5fc;border-color:#c0b2f3;color:#6a4ce2}.b-judge{background:#ececeb;border-color:#c6c6c5;color:#8a8a89}.b-none,.b-group{background:#f4f4f3;border-color:#dededd;color:#b5b5b4}.b-bad{background:#f8c9c4;border-color:#d5392f;color:#d5392f}
.retry>summary .vz-w i{background-image:repeating-linear-gradient(135deg,#fff0 0 4px,#ffffffb8 4px 8px)}.running>summary .vz-w i{border-color:currentColor;background-image:linear-gradient(90deg,#fff0 0%,#ffffffa6 45%,#fff0 90%);background-size:220px 100%;animation:vz-flow 1.3s infinite linear}.running>summary{background:#f7faff}
.vz-spin{flex:none;width:13px;height:13px;border-radius:50%;border:2px solid #cfe3fb;border-top-color:#257de0;animation:vz-turn .8s infinite linear}
.vz-trace details{margin:0;padding:0;border:0;background:none}.vz-kids{position:relative}.vz-kids::before{content:"";position:absolute;left:calc(var(--side) + 2px);top:0;bottom:6px;width:1px;background:#e4e4e3}.vz-kids>*>summary .vz-t,.vz-blank .vz-t{padding-left:13px}.vz-kids>.vz-blank .vz-t{padding-left:40px}
.vz-say[open]>summary small,.vz-g[open]:has(>.vz-kids>.vz-say[open])>summary small{display:none}.vz-s{scroll-margin:80px 0 96px}.vz-s[open]{background:#f6f6f5}.vz-s[open]>summary{background:none}.vz-in{position:relative;padding:4px var(--side) 14px calc(var(--side) + 22px)}.vz-kids .vz-in{padding-left:calc(var(--side) + 49px)}.vz-in>*+*{margin-top:9px}
.vz-alert{display:flex;gap:8px;align-items:flex-start;margin:0;padding:8px 12px;border-radius:9px;font-size:13.5px;overflow-wrap:anywhere}.vz-alert svg{margin-top:3px}.vz-alert.bad{background:#f9dcd9;color:#8f1d16}.vz-alert.amber{background:#fdf0cf;color:#6e4500}
.vz-rec>small{display:block;font-size:12.5px;color:#6b6b6b;margin:0 0 6px}.vz-ios{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:9px}.vz-io,.vz-paper{min-width:0;background:#fff;border-radius:11px;box-shadow:0 0 0 1px #0000000d,0 1px 2px #0000000f;padding:10px 13px}.vz-io small{display:block;font-size:12.5px;color:#6b6b6b;margin-bottom:4px}.vz-io pre{margin:0;padding:0;border:0;border-radius:0;background:none;max-height:300px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.7 -apple-system,"PingFang SC",sans-serif}
.vz-io.wait i{display:block;height:9px;border-radius:5px;margin:9px 0;background:linear-gradient(90deg,#efefee 20%,#fafafa 45%,#efefee 70%) 0 0/220px 100%;animation:vz-flow 1.3s infinite linear}.vz-io.wait i:last-child{width:55%}
.vz-paper{max-height:460px;overflow:auto;overflow-wrap:anywhere;line-height:1.75}.vz-paper>p{margin:0;white-space:pre-wrap}.vz-paper .md{border:0;background:none;padding:0;margin:0}.vz-paper>small{display:block;font-size:12.5px;color:#6b6b6b;margin-bottom:4px}.vz-both{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);gap:9px}.vz-saw{display:grid;gap:9px;align-content:start;min-width:0}.vz-saw .vz-paper{max-height:240px;line-height:1.65;font-size:13.5px}.vz-paper p+p{margin-top:6px}.vz-none{color:#6b6b6b}
.vz-law summary{display:inline-block;padding:3px 0;font-size:13px;color:#4a4a4a;text-decoration:underline;text-decoration-color:#c9c9c8;text-underline-offset:3px}.vz-trace .vz-law summary:hover{background:none;text-decoration-color:currentColor}.vz-law pre{margin:6px 0 0;padding:11px 14px;max-height:300px;overflow:auto;border:0;border-radius:11px;background:#fff;box-shadow:0 0 0 1px #0000000d;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.7 -apple-system,"PingFang SC",sans-serif}
.vz-toc{display:flex;flex-wrap:wrap;gap:5px;margin:0 0 9px!important;font-size:12.5px}.vz-toc span{background:#f1f1f0;border-radius:6px;padding:1px 8px;color:#4a4a4a}
.vz-trace>.vz-legend{margin:0;padding:11px var(--side) 13px;border-top:1px solid #f0f0ef}.vz-trace>.vz-legend i{border-width:1px;border-style:solid}
.vz-new{animation:vz-in .34s cubic-bezier(.2,.8,.3,1)}@keyframes vz-in{from{opacity:0;height:0;transform:translateY(-8px)}}@keyframes vz-fade{from{opacity:.4}}@keyframes vz-turn{to{rotate:360deg}}@keyframes vz-flow{from{background-position:-110px 0}to{background-position:110px 0}}@keyframes vz-beat{50%{opacity:.35;scale:.8}}
@supports (interpolate-size:allow-keywords){.vz-trace details::details-content{height:0;overflow:clip;transition:height .26s cubic-bezier(.3,.8,.3,1),content-visibility .26s allow-discrete}.vz-trace details[open]::details-content{height:auto}}
@media(prefers-reduced-motion:reduce){.vz-trace *,.vz-trace *::before,.vz-trace *::details-content{animation:none!important;transition:none!important}}
@media(max-width:600px){.vz-trace{--cols:minmax(0,1fr) auto;--side:12px}.vz-trace:has(#vz-by-size:checked){--cols:minmax(0,1fr) auto auto}.vz-tr{min-height:40px;padding-top:7px;padding-bottom:7px;row-gap:5px}.vz-th,.vz-grid{display:none}.vz-tr>.vz-n{grid-row:1}.vz-tr>.vz-t{grid-row:1;grid-column:1}.vz-w{grid-row:2;grid-column:1/-1;height:7px}.vz-w:empty{display:none}.vz-top{flex-wrap:wrap}.vz-top>small{order:3;flex-basis:100%}.vz-kids .vz-in,.vz-in{padding-left:var(--side)}.vz-both{grid-template-columns:minmax(0,1fr)}.vz-kids>*>summary .vz-t{padding-left:14px}}
@media print{.vz-s,.vz-tr{break-inside:avoid}}
`;
