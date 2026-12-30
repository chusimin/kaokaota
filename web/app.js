import {
  singleReport,
  shareHTML,
  rich,
  guideHTML,
  evalSteps,
  suiteFile,
  suiteCSV,
  suiteHTML,
  csvText,
} from './share.js';
import { reportImages } from './share-image.js';
import {
  ruleTypes,
  titles,
  ruleHints,
  verdictWords,
  isBad,
  explainGrade,
  extraContext,
  indexedRules,
  matchingRules,
  checkRuleSet,
  applyRuleChanges,
} from './rule-tools.js';
import { sameFlow, validateFlows, versionGrid, withFlows } from './structure.js';
const $ = (x) => document.getElementById(x),
  dlg = $('dialog'),
  e = (x) =>
    String(x ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
let state,
  page = 'report',
  bid = '',
  sid = '',
  qid = '',
  filter = 0,
  auth = false,
  compare = null,
  focusKey = '',
  detail,
  editor,
  scratch,
  timer,
  scope = null;
const paths = {
  chart: 'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  flow: 'M5 4h14v5H5zM3 16h7v5H3zM14 16h7v5h-7zM12 9v4M6 16v-3h12v3',
  play: 'M8 5v14l12-7z',
  run: 'M3 12h4l3-8 4 16 3-8h4',
  agent: 'M4 6h16v14H4zM12 6V2M9 12h.1M15 12h.1M9 16h6M2 10v6m20-6v6',
  search: 'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  rules: 'M3 6l2 2 4-5m3 3h9M3 14l2 2 4-5m3 3h9M3 21h18',
  open: 'M14 3h7v7m0-7L11 13m0-8H4v15h15v-7',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20l1-5L17 3l4 4L9 19zM14 6l4 4',
  check: 'M20 6L9 17l-5-5',
  stop: 'M5 5h14v14H5z',
  flag: 'M5 21V4q4-2 8 0t7 0v11q-3 2-7 0t-8 0',
  cross: 'M12 3l9 4v6q-1 6-9 9-8-3-9-9V7zM12 8v5m0 3v.1',
  list: 'M5 4h14v17H5zM9 9h6m-6 4h6m-6 4h3',
  back: 'M20 12H4m6-6-6 6 6 6',
  down: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  arrow: 'M8 5l7 7-7 7',
  gen: 'M10 3l2.5 7L20 12l-7.5 2L10 21l-2.5-7L1 12l6.5-2zM19 2v5m-2.5-2.5h5',
};
const ico = (k, n = 17) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k] || paths.list}"/></svg>`;
const btn = (act, label, icon = '', cls = '', id = '') =>
  `<button type="button" class="${cls}" data-act="${act}" data-id="${e(id)}" aria-label="${e(label || { close: '关闭', edit: '编辑', plus: '添加', copy: '复制' }[icon] || act)}">${icon ? ico(icon) : ''}${e(label)}</button>`;
const opt = (x, label, v) => `<option value="${e(x)}" ${v === x ? 'selected' : ''}>${e(label)}</option>`;
const tag = (s, c = '') => `<span class="badge ${c}">${e(s)}</span>`,
  sub = (s) => `<div class="sub">${e(s)}</div>`;
const select = (id, opts, cur) =>
  `<select id="${id}">${opts.map(([k, v]) => opt(k, v, cur)).join('')}</select>`;
const tabs = (a, arr, idx) =>
  `<div class="tabs">${arr.map((s, i) => btn(a, s, '', i === idx ? 'active' : '', i)).join('')}</div>`;
const field = (name, id, s = '', multi = false, place = '') =>
  `<label class="field">${e(name)}${multi ? `<textarea rows="${multi}" placeholder="${e(place)}" id="${id}">${e(s)}</textarea>` : `<input id="${id}" value="${e(s)}" placeholder="${e(place)}">`}</label>`;
const head = (title, desc, buttons = '') =>
  `<div class="split head"><div><h1>${e(title)}</h1><p class="sub">${e(desc)}</p></div><div class="tools">${buttons}</div></div>`;
const time = (t) =>
    new Date(t).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
  ms = (n) => (n == null ? '—' : (n / 1000).toFixed(1) + ' 秒');
const suite = () =>
    (page !== 'answers' && scratch) || state.suites.find((s) => s.id === sid) || state.suites[0],
  question = () => suite().questions.find((q) => q.id === qid) || suite().questions[0];
const batch = () => state.batches.find((b) => b.id === bid) || state.batches[0];
// 考裁判的批次不算 AI 的成绩。
const isExam = (b) => b.agent.id === 'reference';
const live = (b) => ['running', 'syncing', 'waiting'].includes(b.status),
  unique = (a) => [...new Set(a)];
const types = { draft: '成稿', scout: '澄清', revise: '答疑与修订' };
const stats = (b) => {
  const d = b.rows.filter((r) => r.grade);
  return {
    d: d.length,
    p: d.filter((r) => r.grade.pass).length,
    v: d.filter((r) => r.grade.veto).length,
    q: d.filter((r) => !r.grade.clean).length,
    n: b.rows.length,
  };
};
const pct = (a, n) => (n ? Number(((a / n) * 100).toFixed(1)) + '%' : '—');
const api = async (name, data = {}, signal) => {
  const res = await fetch('/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Studio': '1' },
    body: JSON.stringify(data),
    signal,
  });
  const x = await res.json();
  if (!res.ok) throw Error(x.error);
  return x;
};
function toast(s) {
  clearTimeout(timer);
  $('toast').textContent = s;
  timer = setTimeout(() => ($('toast').textContent = ''), 3600);
}
function modal(title, html, foot = '', drawer = false) {
  dlg.className = drawer ? 'drawer' : '';
  dlg.innerHTML = `<div class="modalhead split"><h2>${e(title)}</h2>${btn('close', '', 'close', 'smallbtn')}</div><div class="modalbody">${html}</div><div class="modalfoot"><span class="dialogerror" id="err"></span>${foot || btn('close', '关闭')}</div>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const navs = [
  ['report', '版本报告', 'chart'],
  ['runs', '评测批次', 'run'],
  ['suite', '评测集', 'flow'],
  ['agents', 'Agent 接入', 'agent'],
];
// 「答案与打分」是评测集里的第二个视图，不单独占一个入口。
const navOf = () => navs.find(([k]) => k === (page === 'answers' ? 'suite' : page));
const suiteViews = () =>
  `<div class="tabs viewtabs">${[['suite', '场景与流程'], ['answers', '答案与打分']].map(([k, t]) => btn('nav', t, '', k === page ? 'active' : '', k)).join('')}</div>`;
function nav() {
  $('nav').innerHTML =
    `<div class="logo"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="7" fill="#c9f31d"/><circle cx="10.8" cy="10.8" r="5" fill="none" stroke="#111" stroke-width="2.2"/><path d="M14.8 14.8l3.6 3.6" stroke="#111" stroke-width="2.4" stroke-linecap="round"/></svg>评镜<span>评测台</span></div>${navs.map(([k, t, i]) => (k === 'report' ? '<div class="navlabel">评测分析</div>' : k === 'suite' ? '<div class="navlabel">设计与接入</div>' : '') + btn('nav', t, i, k === navOf()[0] ? 'on' : '', k)).join('')}<div class="foot"><div><i class="dot ${auth ? '' : 'off'}"></i>${e(state.engine)}</div><small>${auth ? '可以出题和判分' : '还没连上模型，只能看题和答案'}</small></div>${state.promptfoo ? `<a href="http://127.0.0.1:15500/evals" target="_blank" rel="noreferrer">Promptfoo ${ico('open', 14)}</a>` : ''}`;
  $('bar').innerHTML =
    `<div class="flex"><span class="sub">工作空间</span>${ico('arrow', 12)}<b>${navOf()[1]}</b></div><div class="tools">${state.batches.some(live) ? btn('active', '评测进行中', 'run', 'text') : tag('本机运行', 'good')}${btn('run', '发起评测', 'play', 'primary')}</div>`;
}
function noRuns() {
  return (
    head(navOf()[1], '还没有评测记录。') +
    `<div class="box pad"><p>先看看题目和标准答案，再发起第一次评测。</p><div class="flex gap">${btn('nav', '看题目和标准答案', 'check', '', 'answers')}${btn('run', '发起评测', 'play', 'primary')}</div></div>`
  );
}
function render() {
  const params = new URLSearchParams({ page });
  if (page === 'report' && batch()) {
    params.set('batch', batch().id);
    if (focusKey) params.set('focus', focusKey);
    if (compare !== null) params.set('cols', compare.join(','));
  }
  const old = $('matrixscroll'),
    left = old?.scrollLeft || 0,
    top = old?.scrollTop || 0;
  if (['suite', 'answers'].includes(page)) {
    params.set('q', question().id);
    if (suite().id) params.set('suite', suite().id);
  }
  history.replaceState(null, '', '?' + params);
  nav();
  const blank = page === 'runs' ? state.batches.every(isExam) : page === 'report' && !state.batches.length;
  $('view').innerHTML = blank
    ? noRuns()
    : { report, runs, answers: answersPage, suite: design, agents }[page]();
  if ($('matrixscroll')) {
    $('matrixscroll').scrollLeft = left;
    $('matrixscroll').scrollTop = top;
  }
  hydrate();
}
async function sync() {
  state = await api('state');
  for (const s of state.suites) s.questions = withFlows(s.questions);
}
function goto(p) {
  page = p;
  filter = 0;
  render();
  window.scrollTo(0, 0);
  document.querySelector('main').scrollTop = 0;
}
const fmtBatch = (b) => b.agent.name + ' · ' + b.version + '　' + time(b.start) + ' · ' + b.id.slice(0, 5);
const pfLink = (b) =>
  b.pf && state.promptfoo
    ? `<a class="btn slim" href="http://127.0.0.1:15500/eval/${encodeURIComponent(b.pf)}" target="_blank" rel="noreferrer">Promptfoo ${ico('open', 14)}</a>`
    : '';
const status = (b) =>
  live(b)
    ? tag(b.status === 'syncing' ? '同步中' : b.status === 'waiting' ? '排队中' : '运行中', 'live')
    : b.status === 'done'
      ? tag('已完成', 'good')
      : tag(b.status === 'stopped' ? '已停止' : '部分完成', 'warn');
const snapshots = new Map(),
  unfold = new Set(),
  promptsOpen = new Set();
const candidates = (b) => state.batches.filter((c) => c.suite.id === b.suite.id && c.agent.id === b.agent.id);
function columns() {
  const base = batch(),
    list = candidates(base);
  const others =
    compare === null
      ? base.group
        ? list.filter((b) => b.group === base.group)
        : list.filter((b) => b.id !== base.id).slice(0, 2)
      : list.filter((b) => compare.includes(b.id));
  return [base, ...others.filter((b) => b.id !== base.id)].sort((a, b) =>
    a.group && a.group === b.group ? a.iteration - b.iteration : a.start - b.start,
  );
}
async function snapshot(b) {
  if (snapshots.has(b.id)) return;
  const { suite } = await api('detail', { id: b.id });
  snapshots.set(b.id, new Map(suite.questions.map((q) => [q.id, q])));
}
async function hydrate() {
  if (page !== 'report' || !batch()) return;
  const batches = columns();
  if (batches.every((b) => snapshots.has(b.id))) return;
  try {
    await Promise.all(batches.map(snapshot));
    if (page === 'report' && columns().every((b) => snapshots.has(b.id))) render();
  } catch (err) {
    fail(err);
  }
}
function lineItems(q) {
  return ['m', 'v', 'b'].flatMap((k, j) =>
    q[k].map((text, i) => ({ id: 'MVQ'[j] + (i + 1), name: ruleNames[j], text, j })),
  );
}
function matrix(cols) {
  const rows = new Map(),
    counts = new Map();
  for (const b of cols)
    for (const r of b.rows) {
      const key = r.id + '-' + r.signature;
      if (!rows.has(key)) {
        const q = snapshots.get(b.id)?.get(r.id);
        rows.set(key, { key, id: r.id, name: r.name, scenario: r.scenario, q, cells: new Map() });
        counts.set(r.id, (counts.get(r.id) || 0) + 1);
      }
      rows.get(key).cells.set(b.id, r);
    }
  return [...rows.values()]
    .filter((t) => !focusKey || t.key === focusKey)
    .map((row) => {
      const cells = [...row.cells.values()],
        graded = cells.filter((c) => c.grade);
      const variants = unique(graded.map((r) => JSON.stringify([r.grade.failed, r.grade.quality])));
      const diff = variants.length > 1;
      return {
        ...row,
        changed: counts.get(row.id) > 1,
        diff,
        total: graded.length,
        passed: graded.filter((c) => c.grade.pass).length,
        flags: [
          true,
          diff,
          graded.some((r) => !r.grade.pass),
          graded.some((r) => !r.grade.clean),
          cells.some((r) => !r.grade),
        ],
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id, 'zh-CN', { numeric: true }));
}
function colHead(b, i) {
  const s = stats(b);
  return `<th scope="col" class="trial ${b.id === bid ? 'current' : ''}"><div class="split"><b>第 ${i + 1} 次</b><span class="small">${time(b.start)}</span></div>
 <div class="trialversion" title="${e(fmtBatch(b))}">${e(b.version)} · R${b.suite.rev}</div>
 <div class="split small"><span>${s.d ? '批次通过 ' + s.p + ' / ' + s.d : '暂无判分'}</span>${live(b) ? status(b) : s.d < s.n ? tag('未完成 ' + (s.n - s.d), 'warn') : tag(pct(s.p, s.d), s.p === s.d ? 'good' : '')}</div></th>`;
}
function resultCell(b, t) {
  const r = t.cells.get(b.id);
  if (!r) return '<td class="missing">未选此题</td>';
  const g = r.grade,
    token = b.id + '@' + r.id;
  const label =
    { running: '生成中', judging: '判分中', error: '中断', queued: '待执行', stopped: '已停止' }[r.state] ||
    '未完成';
  const desc = g
    ? [...g.failed.map((k) => tag(k, 'bad')), ...g.quality.map((k) => tag(k, 'warn'))].join(' ') ||
      '<small>全部符合</small>'
    : `<small class="cut" title="${e(r.error || r.last)}">${e(r.error || r.last || '暂无记录')}</small>`;
  return `<td class="trial ${b.id === bid ? 'target' : ''}"><div class="split"><button class="plain" data-act="evidence" data-id="${token}">${g ? (g.pass ? tag('✓ 成功', 'good') : tag(g.veto ? '一票否决' : '未通过', 'bad')) : tag(label, r.error ? 'warn' : 'live')}</button><span class="delay">${ms(r.duration)}</span></div>
 <button class="plain marks" data-act="evidence" data-id="${token}">${desc}</button>
 <div class="flex celllinks">${btn('output', '回答', '', 'text slim', token)}${btn('trace', b.legacy ? '历史对话 ' + r.steps : 'Trace ' + r.steps, 'run', 'text slim', token)}</div></td>`;
}
function evidenceCell(r, rule) {
  const value = r?.grade?.items[rule.id];
  if (!value) return '<td class="missing">—</td>';
  const bad = isBad(rule.id, value[0]);
  return `<td class="criterion">${tag(
    verdictWords[rule.id[0]][value[0]],
    bad ? (rule.j === 2 ? 'warn' : 'bad') : 'good',
  )}<small>${e(value[1])}</small></td>`;
}
function matrixRow(t, cols) {
  const { q, key } = t,
    exp = unfold.has(key),
    full = promptsOpen.has(key);
  const title = `<div class="flex"><span class="tagid">${t.id}</span>${t.changed ? tag('标准或题面有变', 'warn') : ''}${t.diff ? tag('结果有差异', 'warn') : ''}</div><b>${e(t.name)}</b>`;
  if (!q) return `<tr><td>${title}</td><td>读取题面…</td>${cols.map((b) => resultCell(b, t)).join('')}</tr>`;
  const input = full
    ? `<div class="pre">${e([q.context ? '背景 · ' + q.context : '', ...q.turns.map((x, i) => '第 ' + (i + 1) + ' 轮　' + x)].filter(Boolean).join('\n\n'))}</div>`
    : `<div class="clamp">${e(q.turns[0])}</div>`;
  const main = `<tr class="taskrow"><td>${title}${input}<div class="flex">${btn('turns', full ? '收起题面' : '题面 · ' + q.turns.length + ' 轮', '', 'text slim', key)}${focusKey ? '' : btn('focus', '历次对照', '', 'text slim', key)}</div></td>
 <td><p class="${exp ? '' : 'clamp'}" title="${e(q.success)}">${e(q.success)}</p>
 <div class="rulecounts">必须 ${q.m.length}　不能 ${q.v.length}　小毛病 ${q.b.length}</div>${btn('criteria', exp ? '收起规则' : '展开 ' + lineItems(q).length + ' 项', 'rules', 'text slim', key)}</td>${cols.map((b) => resultCell(b, t)).join('')}</tr>`;
  if (!exp) return main;
  return (
    main +
    lineItems(q)
      .map(
        (rule) =>
          `<tr class="ruleline"><td><b class="tagid">${rule.id}</b>　${rule.name}</td><td>${e(rule.text)}</td>${cols.map((b) => evidenceCell(t.cells.get(b.id), rule)).join('')}</tr>`,
      )
      .join('')
  );
}
function report() {
  const b = batch(),
    cols = columns(),
    all = matrix(cols),
    rows = all.filter((r) => r.flags[filter]),
    x = stats(b);
  const list = state.batches.map((t) => [t.id, fmtBatch(t)]);
  const active = cols.find((c) => live(c) && c.status !== 'waiting') || cols.find(live);
  const groupTitle = b.group && cols.every((t) => t.group === b.group) ? '同组重复评测' : '批次对照';
  const table = `<div class="matrixscroll" id="matrixscroll"><table class="matrix" style="--n:${cols.length}"><colgroup><col class="qcol"><col class="rcol">${cols.map(() => '<col>').join('')}</colgroup>
 <thead><tr><th>测试题目<small>${rows.length} 道 · 按题号排列</small></th><th>评分标准<small>${btn('expandAll', rows.length && rows.every((r) => unfold.has(r.key)) ? '收起全部' : '展开全部规则', '', 'text slim')}</small></th>${cols.map(colHead).join('')}</tr></thead>
 <tbody>${rows.map((t) => matrixRow(t, cols)).join('') || `<tr><td colspan="${cols.length + 2}" class="empty">没有匹配的题目</td></tr>`}</tbody></table></div>`;
  return (
    head(
      '版本报告',
      b.suite.name + '　/　' + b.agent.name + '　/　' + groupTitle,
      btn('csv', '导出对照表', 'down') + btn('export', '本次报告', 'list') + pfLink(b),
    ) +
    `<div class="box comparebar"><div class="split"><div class="flex grow"><b>当前批次</b>${select('batch', list, b.id)}${status(b)}</div><div class="tools">${btn('solo', cols.length === 1 ? '最近三次' : '只看当前', '', 'slim')}${btn('chooseBatches', '对比批次 · ' + cols.length, 'chart', 'slim')}</div></div>
 ${active ? `<div class="track"><i style="width:${(stats(active).d / stats(active).n) * 100}%"></i></div><div class="split">${sub(active.rows.find((r) => ['running', 'judging'].includes(r.state))?.last || '正在处理…')}${btn('stop', '停止评测', 'stop', 'slim danger', active.id)}</div>` : ''}
 ${!live(b) && !b.legacy && x.d < x.n ? btn('resume', '续跑未完成题', 'play', 'gap') : ''}${b.pfError ? btn('retryPF', '重新同步到 Promptfoo', 'run', 'gap') : ''}
 </div>
 <div class="box space reporttable"><div class="split matrixbar">${
   focusKey
     ? '<div class="flex">' +
       btn('allRows', '返回全表', 'back', 'slim') +
       '<b>' +
       e(all[0]?.id) +
       ' 历次对照</b>' +
       tag('本题通过 ' + (all[0]?.passed || 0) + ' / ' + (all[0]?.total || 0)) +
       '</div>'
     : tabs(
         'filter',
         ['全部', '有差异', '未通过', '小毛病', '未完成'].map(
           (k, i) => k + ' ' + all.filter((t) => t.flags[i]).length,
         ),
         filter,
       )
 }<span class="legend">${cols.length} 次运行 · ${all.filter((t) => t.total > 1).length} 道可比题</span></div>${table}</div>
 <p class="sub gap">绿色表头对应当前批次。展开评分标准可逐项比较证据。未选题和中断题不计入成功率，题面或规则有变时分行展示。${cols.some((c) => c.legacy) ? '历史批次仅保存对话。' : ''}</p>`
  );
}
function chooseBatches() {
  const b = batch(),
    ids = columns().map((t) => t.id);
  modal(
    '选择对比批次',
    `<p class="sub gap">同一 Agent 和评测集的运行按时间从左到右排列，最多选择 6 次。</p><div id="historyList">${candidates(
      b,
    )
      .map(
        (t) =>
          `<label class="check"><input type="checkbox" value="${t.id}" ${ids.includes(t.id) ? 'checked' : ''} ${t.id === b.id ? 'disabled' : ''}><div class="grow"><b>${e(t.version)}　·　R${t.suite.rev}</b>${sub(time(t.start) + '　' + t.id + '　' + t.rows.length + ' 道题')}</div>${t.id === b.id ? tag('当前', 'good') : status(t)}</label>`,
      )
      .join('')}</div>`,
    btn('close', '取消') + btn('applyBatches', '应用对比', 'check', 'primary'),
  );
}
async function saveComparison() {
  const cols = columns();
  await Promise.all(cols.map(snapshot));
  const rows = matrix(cols).filter((r) => r.flags[filter]);
  const csv = [
    [
      '题号',
      '题目',
      '完整题面',
      '评分项',
      '评分标准',
      ...cols.flatMap((b, i) =>
        ['判定', '依据', 'Trace 事件'].map((k) => [i + 1, b.version, b.id, k].join(' ')),
      ),
    ],
  ];
  const details = await Promise.all(cols.map((b) => api('detail', { id: b.id })));
  for (const t of rows) {
    const q = t.q;
    for (const rule of [{ id: '', text: q.success }, ...lineItems(q)]) {
      csv.push([
        q.id,
        q.name,
        [q.context, ...q.turns].filter(Boolean).join('\n'),
        rule.id || '任务',
        rule.text,
        ...cols.flatMap((b, i) => {
          const r = t.cells.get(b.id);
          if (!r) return ['未选此题', '', ''];
          const item = r.grade?.items[rule.id],
            lr = details[i].rows.find((v) => v.id === r.id);
          if (rule.id)
            return item
              ? [
                  [
                    ['未满足', '满足'],
                    ['未触发', '触发'],
                    ['无问题', '有问题'],
                  ][rule.j][item[0]],
                  item[1],
                  '',
                ]
              : ['未计分', '', ''];
          return [
            r.grade ? (r.grade.pass ? '成功' : '未通过') : '未完成',
            r.error || [...(r.grade?.failed || []), ...(r.grade?.quality || [])].join(' '),
            lr.trace.map((e) => e.title + ' ' + ms(e.ms)).join('\n'),
          ];
        }),
      ]);
    }
  }
  download('评镜-对照表-' + bid + '.csv', csvText(csv), 'text/csv');
}

// 在旧服务完成正在运行的任务前，页面可按已选次数串行发起独立批次。
const queueKey = 'pingjing:remaining';
let checking = false;
function pending() {
  try {
    return JSON.parse(sessionStorage.getItem(queueKey) || 'null');
  } catch {
    return null;
  }
}
function rememberQueue(q) {
  if (q) sessionStorage.setItem(queueKey, JSON.stringify(q));
  else sessionStorage.removeItem(queueKey);
}
async function advance() {
  const job = pending();
  if (!job || checking) return;
  const tail = state.batches.find((b) => b.id === job.ids.at(-1));
  if (!tail || live(tail)) return;
  if (tail.status !== 'done' || job.ids.length >= job.request.repeat) {
    rememberQueue(null);
    return;
  }
  checking = true;
  // 提交前清除队列，避免连接丢失或刷新后重复消耗额度。
  try {
    rememberQueue(null);
    const next = await api('run', { ...job.request, repeat: 1 });
    const tracking = job.ids.includes(bid);
    job.ids.push(next.id);
    if (job.ids.length < job.request.repeat) rememberQueue(job);
    if (tracking) {
      bid = next.id;
      compare = job.ids.slice(0, -1);
    }
    await sync();
  } catch (error) {
    toast('后续评测未发起。' + error.message);
  } finally {
    checking = false;
  }
}
function tally() {
  if (!$('repeat') || !$('tally')) return;
  const n = document.querySelectorAll('#choose input:checked').length;
  $('tally').textContent =
    n + ' 道题 × ' + $('repeat').value + ' 次，共 ' + n * Number($('repeat').value) + ' 次作答';
}
function resetColumns() {
  focusKey = '';
  compare = null;
  filter = 0;
  unfold.clear();
  promptsOpen.clear();
}

let runAgentId = '',
  runSuiteId = '',
  runChoices = new Map(),
  diffOnly = false;
function versionSelection() {
  const agents = unique(state.batches.filter((b) => !isExam(b)).map((b) => b.agent.id));
  if (!agents.includes(runAgentId)) runAgentId = agents[0];
  const byAgent = state.batches.filter((b) => b.agent.id === runAgentId);
  const suites = unique(byAgent.map((b) => b.suite.id));
  if (!suites.includes(runSuiteId)) runSuiteId = suites[0];
  const batches = byAgent.filter((b) => b.suite.id === runSuiteId);
  const versions = unique([...batches].reverse().map((b) => b.version));
  const groups = versions.map((v) => batches.filter((b) => b.version === v));
  const cols = groups.map((group) => group.find((b) => b.id === runChoices.get(bKey(group[0]))) || group[0]);
  return { agents, suites, byAgent, groups, cols };
}
function bKey(b) {
  return JSON.stringify([b.agent.id, b.suite.id, b.version]);
}
function runs() {
  const { agents, suites, byAgent, groups, cols } = versionSelection();
  const { all, common, scores } = versionGrid(cols);
  const metric = (name, fn) =>
    `<tr><td>${name}</td>${cols.map((b, i) => `<td>${fn(b, i, stats(b))}</td>`).join('')}</tr>`;
  function changes(b, i) {
    if (!i || !common.length) return '';
    return [true, false]
      .map((pass) => {
        const ids = common
          .filter((t) => t.cells.get(cols[0].id).grade.pass !== pass && t.cells.get(b.id).grade.pass === pass)
          .map((t) => t.id);
        return ids.length
          ? tag((pass ? '转为通过 ' : '转为未通过 ') + ids.join('、'), pass ? 'good' : 'bad')
          : '';
      })
      .join(' ');
  }
  const headers = cols
    .map(
      (b, i) => `<th scope="col"><div class="split"><strong>${e(b.version)}</strong>${status(b)}</div>
 <small>${e(b.model)}　·　题集 R${b.suite.rev}</small>
 ${select(
   'vBatch' + i,
   groups[i].map((t) => [t.id, time(t.start) + ' · ' + t.rows.length + ' 题 · ' + t.id.slice(0, 5)]),
   b.id,
 )}</th>`,
    )
    .join('');
  const grid = all
    .map((t) => {
      const grades = cols.map((b) => t.cells.get(b.id)?.grade);
      const diff =
        unique(grades.filter(Boolean).map((g) => JSON.stringify([g.failed, g.quality]))).length > 1;
      if (diffOnly && !diff) return '';
      const changed = all.some((o) => o.id === t.id && o.key !== t.key);
      return `<tr class="vquestion"><td><div class="flex"><b class="tagid">${t.id}</b>${changed ? tag('题面或规则有变', 'warn') : diff ? tag('差异', 'warn') : ''}</div>${e(t.name)}</td>${cols
        .map((b, i) => {
          const r = t.cells.get(b.id),
            g = grades[i];
          if (!r) return '<td class="sub">未选此题</td>';
          const token = b.id + '@' + r.id;
          return `<td><div class="split"><button class="plainMark" data-act="evidence" data-id="${token}">${g ? tag(g.pass ? '✓ 通过' : g.veto ? '一票否决' : '未通过', g.pass ? 'good' : 'bad') : tag({ error: '中断', stopped: '已停止', queued: '待执行', running: '生成中', judging: '判分中' }[r.state] || '未完成')}${g ? [...g.failed.map((k) => tag(k, 'bad')), ...g.quality.map((k) => tag(k, 'warn'))].join('') : ''}</button>${btn('trace', b.legacy ? '对话' : 'Trace', '', 'text slim', token)}</div></td>`;
        })
        .join('')}</tr>`;
    })
    .join('');
  return (
    head(
      '评测批次',
      '每列默认展示该版本最近的批次，可在列头切换。通过率变化与转为通过、未通过的题目均以最左列为基准。',
      cols.length <= 6 ? btn('crossReport', '逐条对照评分标准', 'chart') : '',
    ) +
    `<div class="box reporttable"><div class="split matrixbar"><div class="flex grow"><b>版本对比</b>${select(
      'vAgent',
      agents.map((id) => [id, state.batches.find((b) => b.agent.id === id).agent.name]),
      runAgentId,
    )}
 ${select(
   'vSuite',
   suites.map((id) => [id, byAgent.find((b) => b.suite.id === id).suite.name]),
   runSuiteId,
 )}</div>${tag(cols.length + ' 个版本 · ' + groups.flat().length + ' 个批次')}</div>
 <div id="matrixscroll" class="vscroll"><table class="vgrid" style="--vn:${cols.length}"><colgroup><col class="vname">${cols.map(() => '<col>').join('')}</colgroup>
 <thead><tr><th>版本 / 批次<small>按版本首次运行时间排序</small></th>${headers}</tr></thead>
 <tbody>
 ${metric('<b>共同题通过率</b><small>各列均已评分 · ' + common.length + ' 题</small>', (b, i) => {
   const n = common.length,
     p = scores[i],
     delta = n ? Number((((p - scores[0]) * 100) / n).toFixed(1)) : 0;
   return `<div class="flex"><strong class="vscore">${pct(p, n)}</strong>${n ? tag(p + ' / ' + n) : ''}${n && i ? tag(delta === 0 ? '持平' : (delta > 0 ? '+' : '') + delta + ' 个百分点', delta > 0 ? 'good' : delta < 0 ? 'bad' : '') : ''}</div><div class="track"><i style="width:${n ? (p / n) * 100 : 0}%"></i></div>${changes(b, i)}`;
 })}
 ${metric('已评分 / 本批题数', (b, i, x) => x.d + ' / ' + x.n)}
 ${metric('本批通过率', (b, i, x) => pct(x.p, x.d) + '　' + x.p + ' 题通过')}
 ${metric('一票否决 / 有小毛病', (b, i, x) => (x.d ? x.v + ' 题 / ' + x.q + ' 题' : '—'))}
 ${metric(tabs('vFilter', ['全部题目', '仅看差异'], +diffOnly), (b) => btn('singleReport', '本批报告', 'open', 'text slim', b.id))}
 ${grid || `<tr><td colspan="${cols.length + 1}" class="sub">暂无判分差异</td></tr>`}
 </tbody></table></div></div>
 <p class="sub gap">共同题按题号、题面、背景与评分标准匹配，变化相对最左列计算。点击判定查看证据，Q 表示不影响及格的小毛病。</p>`
  );
}

const ruleNames = [titles.M, titles.V, titles.Q],
  polarity = [ruleHints.M, ruleHints.V, ruleHints.Q];
// misses 是 { total: 跑过几次, 编号: 出问题几次 }，只在「答案与打分」页用。flips 是人工改判过的编号，只在评测日志里用。
function rubric(q, g, { editable = false, misses = null, flips = null } = {}) {
  const source = ({ why, from } = {}) =>
    (why ? '<small>为什么：' + e(why) + '</small>' : '') +
    (from ? '<small>出自：' + e(from) + '</small>' : '');
  return ['m', 'v', 'b']
    .map(
      (k, j) =>
        `<div class="border"><div class="flex"><h3>${ruleNames[j]}</h3>${tag(polarity[j], ['good', 'bad', 'warn'][j])}</div>${q[
          k
        ]
          .map((text, i) => {
            const key = 'MVQ'[j] + (i + 1),
              item = g?.items[key],
              hit = item?.[0],
              bad = isBad(key, hit);
            return `<div class="rule"><span class="tagid">${key}</span><p>${e(text)}${item ? '<small>' + e(item[1]) + '</small>' : ''}${editable || misses ? source(q.basis?.[text]) : ''}</p>${editable ? btn('manageRules', '编辑', 'edit', 'text slim', key) : ''}${
              item
                ? tag(verdictWords[key[0]][hit], bad ? (j === 2 ? 'warn' : 'bad') : 'good')
                : misses?.[key]
                  ? tag(
                      `${misses.total} 次里 ${misses[key]} 次${['没做到', '碰了', '有'][j]}`,
                      j === 2 ? 'warn' : 'bad',
                    )
                  : ''
            }${item && flips ? btn('flip', flips.includes(key) ? '撤回改判' : '判错了', '', 'text slim', key) : ''}</div>`;
          })
          .join('')}</div>`,
    )
    .join('');
}
function map(qs, q) {
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const t = (x, y, s, c = '') => `<text x="${x}" y="${y}" text-anchor="middle" class="${c}">${e(s)}</text>`;
  const line = (x, y, X, Y) =>
    `<path d="M${x} ${y} L${X} ${Y}" stroke="#b4b4b3" stroke-width="1.5" marker-end="url(#arrow)"/>`;
  const box = (a, x, y, w) =>
    `<g tabindex="0" role="button" aria-label="${a.id}" data-act="choose" data-id="${a.id}" class="click ${a.id === q.id ? 'active' : ''}"><title>${e(a.name)}</title><rect x="${x}" y="${y}" rx="8" width="${w}" height="51" class="node"/>${t(x + w / 2, y + 21, a.id + '  ' + clip(a.branch === '主线' ? a.node : a.action, 7))}${t(x + w / 2, y + 40, a.branch === '主线' ? '全流程' : clip(a.rejoin, 9), 'tip')}</g>`;
  let s = box(qs[0], 2, 2, 164),
    y = 53,
    next = '';
  for (const a of qs.slice(1)) {
    s += line(84, y, 84, y + 28) + t(100, y + 19, next, 'tip');
    y += 29;
    s +=
      `<path class="node" d="M84 ${y} l82 34 -82 34 -82 -34Z"><title>${e(a.node)}</title></path>` +
      t(84, y + 39, clip(a.node, 9)) +
      line(166, y + 34, 201, y + 34) +
      t(183, y + 27, a.branch, 'tip') +
      box(a, 203, y + 9, 124);
    next = a.branch === '是' ? '否' : '是';
    y += 68;
  }
  s +=
    line(84, y, 84, y + 29) +
    t(100, y + 19, next, 'tip') +
    `<rect x="2" y="${y + 30}" width="164" height="37" rx="8" class="end"/>` +
    t(84, y + 53, clip(qs[0].rejoin, 11));
  return `<svg class="map" viewBox="0 0 330 ${y + 71}"><defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#b4b4b3"/></marker></defs>${s}</svg>`;
}
function prompt(q, open = false) {
  return (
    ((open ? extraContext(q) : q.context)
      ? `<details class="prompt" ${q.context.length < 300 ? 'open' : ''}><summary>已有项目背景</summary><p class="pre">${e(q.context)}</p></details>`
      : '') +
    q.turns
      .map(
        (x, i) =>
          `<div class="prompt"><div class="split"><small>第 ${i + 1} 轮 · 用户输入</small>${btn('copy', '复制', 'copy', 'text small', i)}</div><div class="pre">${e(x)}</div></div>${q.answers?.[i] ? `<details class="ideal" ${open || q.answers[i].length < 900 ? 'open' : ''}><summary>标准答案</summary><div class="md">${rich(q.answers[i])}</div></details>` : ''}`,
      )
      .join('')
  );
}
function refLinks(q) {
  const list = (q.refs || []).filter(([, url]) => /^https:\/\//.test(url));
  return list.length
    ? `<p class="sub gap">出题参考的业务原文　${list.map(([name, url]) => `<a href="${e(url)}" target="_blank" rel="noreferrer">${e(name)}</a>`).join('　')}</p>`
    : '';
}
function showGuide() {
  modal('评分标准怎么看、怎么来的', `<div class="md guide">${guideHTML(question())}</div>`);
}
// 这道题的历次评测，最近的在前。same 表示当时的题目和标准跟现在一样。
// 不传 want 时看当前选中的被测对象和版本。
function historyOf(s, q, want = scopeOf(s)) {
  return state.batches
    .filter((b) => b.suite.id === s.id && want(b))
    .flatMap((b) =>
      b.rows
        .filter((r) => r.id === q.id)
        .map((r) => ({ b, r, same: r.signature === state.signatures?.[s.id]?.[q.id] })),
    );
}
const scopeKey = (b, all) => JSON.stringify([b.agent.id, all ? '' : b.version]);
function scopes(s) {
  const list = state.batches.filter((b) => b.suite.id === s.id && !isExam(b)),
    out = new Map();
  for (const b of list) {
    out.set(scopeKey(b), b.agent.name + ' · ' + b.version);
    const versions = unique(list.filter((t) => t.agent.id === b.agent.id).map((t) => t.version));
    if (versions.length > 1) out.set(scopeKey(b, true), b.agent.name + ' · 全部版本');
  }
  return [...out];
}
// 默认看最近一次跑过大半题的那个版本。混着看旧版本，会看不出现在到底行不行。
function currentScope(s) {
  if (scopes(s).some(([k]) => k === scope)) return scope;
  const list = state.batches.filter((b) => b.suite.id === s.id && !isExam(b)),
    main = list.find((b) => b.rows.filter((r) => r.grade).length * 2 >= s.questions.length) || list[0];
  return main ? scopeKey(main) : '';
}
function scopeOf(s) {
  const key = currentScope(s);
  return (b) => !isExam(b) && [scopeKey(b), scopeKey(b, true)].includes(key);
}
// 这道题最近一次考裁判的结果。题目、标准或标准答案改过，就要重考。
function examOf(s, q) {
  return historyOf(s, q, isExam).find((x) => x.same && x.r.grade && !x.r.outdated);
}
const runLabel = (b) =>
  b.agent.name + ' · ' + b.version + (b.model && !b.version.endsWith(b.model) ? ' · ' + b.model : '');
// 把每道题归到一类，直接回答「够不够用」。只跑一两次可能是碰巧，单独列出来，不下结论。
function standing(s) {
  const groups = [
    ['稳定及格', 'good', '至少跑过 3 次，次次及格'],
    ['时好时坏', 'warn', '有时及格，有时不及格'],
    ['一次都没及格', 'bad', '最该先改的'],
    ['跑得太少', '', '不到 3 次，说不准'],
    ['还没跑过', '', '包括改了标准后没重跑的'],
  ].map(([name, tone, hint]) => ({ name, tone, hint, ids: [] }));
  for (const q of s.questions) {
    const runs = historyOf(s, q).filter((x) => x.same && x.r.grade),
      n = runs.filter((x) => x.r.grade.pass).length;
    groups[!runs.length ? 4 : runs.length < 3 ? 3 : !n ? 2 : n < runs.length ? 1 : 0].ids.push(q.id);
  }
  return groups.filter((x) => x.ids.length);
}
function examNote(s, q) {
  const exam = examOf(s, q);
  if (!q.answers?.some(Boolean)) return '';
  if (!exam)
    return `<div class="notice amber split"><span><b>这把尺子还没验过　</b>先拿标准答案让裁判判一遍。标准答案都不及格的话，AI 的分数也不能信。</span>${btn('calibrate', '考一考裁判', 'check', 'slim')}</div>`;
  const { b, r } = exam,
    look = btn('evidence', '看判分', '', 'text slim', b.id + '@' + r.id);
  return r.grade.pass
    ? `<div class="notice split"><span><b>这把尺子验过了　</b>${time(b.start)} 拿标准答案让裁判判过，及格。${r.grade.quality.length ? '但裁判认为标准答案有小毛病：' + r.grade.quality.join('、') + '。' : ''}</span>${look}</div>`
    : `<div class="notice amber split"><span><b>这把尺子有问题　</b>${time(b.start)} 拿标准答案让裁判判，也不及格（${r.grade.failed.join('、')}）。先改这道题的标准或标准答案，AI 的分数先别信。</span>${look}</div>`;
}
function showCalibrate() {
  const s = suite(),
    ready = s.questions.filter((q) => q.answers?.some(Boolean)).length,
    left = s.questions.filter((q) => q.answers?.some(Boolean) && !examOf(s, q)).length;
  modal(
    '考一考裁判',
    `<p>把标准答案当成 AI 的回答交给裁判。标准答案应该判及格。不及格，说明题目、标准或标准答案有问题，要先改。</p>
 <label class="field">考哪些题${select(
   'examScope',
   [
     ['one', '只考这道题：' + question().id],
     ...(left ? [['left', '还没考过的 ' + left + ' 道']] : []),
     ['all', '整套 ' + ready + ' 道'],
   ],
   'one',
 )}</label><div class="notice">每道题调用一次裁判（${e(state.engine)}），会用掉一点额度。</div>`,
    btn('close', '取消') + btn('startExam', '开始', 'play', 'primary'),
  );
}
function runLine({ b, r, same }, q, open) {
  const g = r.grade,
    token = b.id + '@' + r.id,
    rules = same ? Object.fromEntries(indexedRules(q).map((x) => [x.id, x.text])) : {};
  const bad = g ? [...g.failed, ...g.quality] : [];
  const waiting = { queued: '还没轮到', running: 'AI 正在回答', judging: '正在判分', stopped: '已停止' };
  return `<details class="runline" ${open ? 'open' : ''}><summary>${g ? tag(g.pass ? '及格' : '不及格', g.pass ? 'good' : 'bad') : tag(waiting[r.state] || '中断', 'warn')}<b>${time(b.start)}</b><span class="sub grow">${e(runLabel(b))}</span>${same ? '' : tag('当时用的是旧标准')}${r.review ? tag(r.review.flips.length ? '人工改判过' : '人核对过') : ''}${bad.map((k) => tag(k, k[0] === 'Q' ? 'warn' : 'bad')).join('')}</summary>
 <p>${g ? e(explainGrade(g)) : e(r.error || '这一次没有判分。')}</p>
 ${bad.map((k) => `<div class="gapline">${tag(k + ' ' + (k[0] === 'Q' ? '有这个毛病' : verdictWords[k[0]][g.items[k][0]]), k[0] === 'Q' ? 'warn' : 'bad')}<div>${rules[k] ? '<p>标准：' + e(rules[k]) + '</p>' : ''}<p class="sub">裁判的依据：${e(g.items[k][1])}</p></div></div>`).join('')}
 <div class="flex">${btn('output', '对照标准答案', 'list', 'slim', token)}${btn('evidence', '逐条判分', 'rules', 'slim', token)}${btn('trace', b.legacy ? '当时的对话' : '每一步记录 · ' + r.steps + ' 步', 'run', 'slim', token)}</div></details>`;
}
function answersPage() {
  const s = suite(),
    q = question(),
    runs = historyOf(s, q),
    options = scopes(s),
    checked = runs.filter((x) => x.same && x.r.grade && x.r.review),
    graded = runs.filter((x) => x.same && x.r.grade),
    passed = graded.filter((x) => x.r.grade.pass).length;
  const misses = { total: graded.length };
  for (const { r } of graded)
    for (const k of [...r.grade.failed, ...r.grade.quality]) misses[k] = (misses[k] || 0) + 1;
  const brief = (t) => {
    const all = historyOf(s, t).filter((x) => x.r.grade),
      now = all.filter((x) => x.same);
    if (now.length) return `跑过 ${now.length} 次，及格 ${now.filter((x) => x.r.grade.pass).length} 次`;
    return all.length ? '改了标准后还没跑过' : '还没跑过';
  };
  const list = s.questions
    .map(
      (t) =>
        `<button data-act="choose" data-id="${e(t.id)}" aria-pressed="${t.id === q.id}"><span class="tagid">${e(t.id)}</span><span><b>${e(t.name)}</b><small>${brief(t)}${examOf(s, t)?.r.grade.pass === false ? '　' + tag('尺子有问题', 'bad') : ''}</small></span></button>`,
    )
    .join('');
  const rulings = checked.flatMap((x) => Object.keys(x.r.grade.items)).length,
    wrong = checked.flatMap((x) => x.r.review.flips).length;
  const summary = graded.length
    ? `按现在的标准跑过 <b>${graded.length}</b> 次，及格 <b>${passed}</b> 次。${checked.length ? `人核对过 ${checked.length} 次，裁判的 ${rulings} 条判断里判对了 ${rulings - wrong} 条。` : '还没有人核对过裁判判得对不对。'}`
    : runs.length
      ? '标准改过以后，还没有重新跑过。下面是旧标准的记录，只能参考。'
      : '这道题还没跑过，所以没有 AI 的回答可以对照。';
  return (
    head(
      '评测集',
      '每道题的标准答案、打分规则和历次评测，都在这一页。',
      btn('exportOne', '分享这道题', 'down') + btn('exportSuite', '分享整套题', 'down', 'primary'),
    ) +
    suiteViews() +
    `<div class="box pad howto"><b>一道题是怎么评出来的</b><ol>${evalSteps.map(([name, text]) => `<li><b>${name}</b><span>${text}</span></li>`).join('')}</ol></div>
 ${
   options.length
     ? `<div class="box pad space standing"><div class="split"><b>够不够用，看这里</b><label>看谁的成绩　${select('scope', options, currentScope(s))}</label></div>${standing(
         s,
       )
         .map(
           (x) =>
             `<div class="flex">${tag(x.name + ' ' + x.ids.length, x.tone)}<b>${x.ids.map((id) => btn('choose', id, '', 'text slim', id)).join('')}</b><small>${x.hint}</small></div>`,
         )
         .join('')}</div>`
     : ''
 }
 <div class="suite answers"><div class="box qlist"><label>题集${select(
   'suite',
   state.suites.map((x) => [x.id, x.name + ' · ' + x.questions.length + ' 题']),
   s.id,
 )}</label>${list}</div>
 <div><div class="box pad"><div class="flex">${tag(q.id, 'good')}<h2>${e(q.name)}</h2></div><div class="successbox"><b>这道题要做到什么　</b>${e(q.success)}</div>
 <h3 class="part">题目和标准答案</h3>${prompt(q, true)}${q.answers?.some(Boolean) ? '<p class="sub gap">AI 的回答不用和标准答案一字不差，意思到了就行。</p>' : `<div class="notice amber">这道题还没写标准答案。</div>${btn('edit', '去写标准答案', 'edit', 'slim')}`}</div>
 <div class="box pad space"><div class="split"><h3 class="part">怎么打分</h3>${btn('guide', '标准怎么看、怎么来的', '', 'text slim')}</div><p>「必须做到」全做到了，「绝对不能」一条没碰，就及格。「小毛病」只记录。</p>${examNote(s, q)}${rubric(q, null, { misses })}${q.note ? `<p class="notice"><b>判分时注意　</b>${e(q.note)}</p>` : ''}${refLinks(q)}</div>
 <div class="box pad space"><div class="split"><h3 class="part">评测过程</h3>${btn('runOne', '评测这道题', 'play', 'slim')}</div><p>${summary}</p>${runs.map((x, i) => runLine(x, q, i === 0)).join('')}</div></div></div>`
  );
}
// 导出时附上的真实判分：每道题取最近一次、标准和现在一样的那次。
async function latestRuns(s) {
  const picks = s.questions.flatMap((q) => {
    const hit = historyOf(s, q).find((x) => x.same && x.r.grade);
    return hit ? [[q.id, hit.b.id]] : [];
  });
  const details = await Promise.all(unique(picks.map(([, id]) => id)).map((id) => api('detail', { id })));
  return Object.fromEntries(
    picks.map(([key, id]) => {
      const b = details.find((x) => x.id === id),
        r = b.rows.find((x) => x.id === key);
      return [key, { label: runLabel(b), at: b.start, answers: r.answers, grade: r.grade }];
    }),
  );
}
function showExport(one = false) {
  const s = suite(),
    q = question(),
    ran = s.id ? s.questions.filter((t) => historyOf(s, t).some((x) => x.same && x.r.grade)).length : 0,
    scenes = unique(s.questions.map((q) => q.scenario));
  modal(
    one ? '分享这道题' : page === 'answers' ? '分享整套题' : '导出评测集',
    `<p class="sub gap">${e(s.name)} · ${s.questions.length} 道题 · ${s.questions.filter((q) => q.answers?.some(Boolean)).length} 道有标准答案</p>
 <label class="field">格式${select(
   'exportType',
   [
     ['html', 'HTML 网页 · 双击就能看，适合发给别人'],
     ['csv', 'CSV 表格 · 用 Excel 打开，适合逐条打分'],
   ],
   'html',
 )}</label>
 <label class="field">内容${select(
   'exportFull',
   [
     ['1', '完整版 · 题目、标准答案、评分标准'],
     ['', '只要题目 · 发给别人答题时用'],
   ],
   '1',
 )}</label>
 <label class="field">范围${select(
   'exportScene',
   [
     ['', '整套题'],
     ...(scenes.length > 1 ? scenes.map((x) => ['s:' + x, '只导出场景：' + x]) : []),
     ['q:' + q.id, '只导出这道题：' + q.id + ' ' + q.name],
   ],
   one ? 'q:' + q.id : '',
 )}</label>
 ${ran ? `<label class="check"><input id="exportRuns" type="checkbox" ${page === 'answers' ? 'checked' : ''}>附上最近一次真实判分（只对完整版有效。整套里有 ${ran} 道题跑过，会带上 AI 当时的回答和裁判写的依据）</label>` : ''}
 ${s.questions.some((q) => q.refs?.length) ? '<label class="check"><input id="exportLinks" type="checkbox">附上业务原文链接（只对完整版有效。链接可能是内部文档，发给外人前先确认）</label>' : ''}
 <div class="notice">不会带上内部调用记录和接口密钥。完整版的「出自哪里」可能提到业务文档和以往判分情况，发给外人前先看一眼。</div>`,
    btn('close', '取消') + btn('saveExport', '导出', 'down', 'primary'),
  );
}
async function saveExport() {
  const s = suite(),
    scene = $('exportScene').value,
    type = $('exportType').value,
    full = Boolean($('exportFull').value);
  const pick = scene.slice(2),
    part = scene
      ? {
          ...s,
          name: s.name + ' · ' + pick,
          questions: s.questions.filter((q) => (scene[0] === 's' ? q.scenario : q.id) === pick),
        }
      : s;
  const runs = full && $('exportRuns')?.checked ? await latestRuns(part) : {};
  const text = (type === 'csv' ? suiteCSV : suiteHTML)(part, {
    full,
    links: Boolean($('exportLinks')?.checked),
    runs,
  });
  download(suiteFile(part, full, type), text, 'text/' + type);
  dlg.close();
  toast('已导出，可以直接把文件发给别人');
}
function design() {
  const s = suite(),
    q = question(),
    sc = unique(s.questions.map((t) => t.scenario)),
    group = s.questions.filter((t) => t.scenario === q.scenario),
    flows = unique(group.map((t) => t.flow)),
    list = group.filter((t) => sameFlow(t, q));
  const sceneCards = sc
    .map((name, i) => {
      const items = s.questions.filter((t) => t.scenario === name);
      return `<button data-act="scene" data-id="${i}" aria-pressed="${name === q.scenario}"><span class="sceneidx">${String(i + 1).padStart(2, '0')}</span><span><b>${e(name)}</b><small>${unique(items.map((t) => t.flow)).length} 条流程　·　${items.length} 道题</small></span></button>`;
    })
    .join('');
  return (
    head(
      scratch ? '新题集预览' : '评测集',
      '选择场景和流程，点击图中节点查看题目与评分标准。',
      scratch
        ? btn('discard', '放弃预览') + btn('commit', '保存为新题集', 'check', 'primary')
        : btn('exportSuite', '导出评测集', 'down') + btn('new', 'AI 生成题集', 'gen', 'primary'),
    ) +
    (scratch ? '' : suiteViews()) +
    `<div class="box scenehead"><div class="split"><div class="flex grow"><b>场景</b>${
      scratch
        ? `<input id="draftname" value="${e(s.name)}">`
        : select(
            'suite',
            state.suites.map((s) => [s.id, s.name + ' · R' + s.rev]),
            s.id,
          )
    }<small>共 ${sc.length} 个场景</small></div><div class="tools">${btn('findRules', '查找标准', 'search', 'slim')}${btn('addScene', '添加场景', 'plus', 'slim')}</div></div>
    <div class="scenes">${sceneCards}</div>
    <div class="split"><div class="flex grow"><b>流程</b>${select(
      'flowPick',
      flows.map((f) => [f, f]),
      q.flow,
    )}${btn('addFlow', '添加流程', 'plus', 'text slim')}</div>${scratch ? '' : btn('runFlow', '评测本流程 · ' + list.length + ' 题', 'play', 'slim')}</div></div>
    <div class="suite space">
    <div class="box flow"><div class="split"><b>流程图</b>${tag('主线 1 · 分支 ' + (list.length - 1))}${btn('svg', '导出', 'down', 'text')}</div>${map(list, q)}<div class="legend gap">向下为主线，向右为分支。点击节点切换题目。</div><div class="border flex">${btn('add', '添加分支题', 'plus', 'slim')}</div></div>
    <div class="box pad"><div class="split"><div class="flex grow"><b>题目</b>${select(
      'questionPick',
      list.map((t) => [t.id, t.id + ' · ' + t.name]),
      q.id,
    )}</div><div class="tools">${btn('edit', '编辑题目', 'edit', 'slim')}${btn('manageRules', '管理标准', 'rules', 'slim')}${btn('generateRules', 'AI 梳理', 'gen', 'primary slim')}</div></div>
    <div class="flex space">${tag(q.id, 'good')}<h2>${e(q.name)}</h2>${tag(types[q.mode])}</div><div class="successbox"><b>成功标准　</b>${e(q.success)}</div>
    ${prompt(q)}
    <div class="split space"><div class="flex"><h3>评分标准</h3>${tag(lineItems(q).length + ' 条')}${btn('guide', '标准怎么看、怎么来的', '', 'text slim')}</div><div class="tools">${btn('manageRules', '管理评分标准', 'edit', 'slim')}${btn('generateRules', 'AI 梳理标准', 'gen', 'text slim')}</div></div>${rubric(q, null, { editable: true })}${q.note ? `<p class="notice">${e(q.note)}</p>` : ''}${refLinks(q)}
    <div class="split border">${q.branch !== '主线' || s.questions.length > list.length ? btn('remove', q.branch === '主线' ? (flows.length === 1 ? '删除场景' : '删除流程') : '删除此题', '', 'text danger') : ''}${scratch ? '' : btn('runOne', '单题评测', 'play', 'primary')}</div></div></div>`
  );
}
function agents() {
  return (
    head(
      'Agent 接入',
      '连接已有 Agent 服务，或用一段指令让模型来扮演。',
      btn('addAgent', '添加指令助手', 'plus') + btn('connect', '接入 Agent', 'plus', 'primary'),
    ) +
    `<div class="box pad"><div class="split"><div><h2>连接你的 Agent</h2><p class="sub gap">支持多轮对话。接入后可直接在「发起评测」中选择。</p></div></div>
  <div class="connections">${['chat', 'json'].map((kind, i) => `<button data-act="connect" data-id="${kind}">${ico('agent', 24)}<span><b>${i ? 'HTTP JSON 接口' : 'OpenAI 兼容接口'}</b><small>${i ? '提交 input、messages 和 sessionId，自定义回答字段' : '填写对话接口地址、模型名和可选密钥'}</small></span>${ico('arrow')}</button>`).join('')}</div></div>
  <div class="split space"><h3>已接入 · ${state.agents.length}</h3>${tag(state.engine + (auth ? ' 可用' : ' 没连上'), auth ? 'good' : 'warn')}</div>` +
    state.agents
      .map(
        (a) =>
          `<div class="box pad gap"><div class="split"><div class="flex"><span class="round">${ico('agent')}</span><h3>${e(a.name)}</h3>${tag(a.endpoint ? (a.kind === 'chat' ? 'OpenAI 兼容' : 'HTTP JSON') : a.id === 'yunfan' ? '工作台源码' : '指令助手')}${a.ready === false ? tag('请补填密钥', 'warn') : ''}</div><div class="tools">${a.endpoint ? btn('editConnection', '编辑接入', 'edit', 'slim', a.id) : ''}${btn('runAgent', '发起评测', 'play', 'slim', a.id)}</div></div><p class="sub gap pre">${e(a.endpoint ? a.endpoint + '　·　' + (a.model || a.path) : a.prompt || '调用云帆的需求澄清、PRD 分步写作、修订与自查。使用独立的内存项目。代码标识 ' + state.build)}</p></div>`,
      )
      .join('') +
    sub('出题和判分使用 ' + state.engine + '。外部 Agent 的作答由你填写的服务执行，用量按该服务计算。')
  );
}
function connection(a = {}) {
  modal(
    a.id ? '编辑接入' : '接入 Agent',
    field('Agent 名称', 'remoteName', a.name, false, '例如 产品助理') +
      `<label class="field">接口协议${select(
        'protocol',
        [
          ['chat', 'OpenAI 兼容 · Chat Completions'],
          ['json', 'HTTP POST · JSON'],
        ],
        a.kind || 'chat',
      )}</label>` +
      field('接口地址 · 完整 URL', 'endpoint', a.endpoint, false, 'https://example.com/v1/chat/completions') +
      `<div id="modelField">${field('模型名称', 'remoteModel', a.model, false, '与接口要求的 model 一致')}</div><div id="pathField">${field('回答字段', 'answerPath', a.kind === 'json' ? a.path : 'answer', false, 'data.answer')}<p class="sub">每轮发送 input（本轮输入）、messages（含背景与对话）和 sessionId（同题复用）。返回示例 <code>{"answer":"回答内容"}</code></p></div>
    <label class="field">API 密钥 · Bearer，可选<input id="remoteToken" type="password" autocomplete="off" placeholder="${a.requiresToken && a.ready ? '留空保留原密钥' : '无需鉴权时留空'}"></label>
    ${a.requiresToken ? '<label class="check"><input type="checkbox" id="clearSecret">改为无需密钥</label>' : ''}
    <div class="notice">密钥仅保存在本机服务内存中，服务重启后需重新填写。连接测试只发送“连接测试，请只回复 OK。”，可能产生接口费用。保存不会发送请求。</div><p class="green pre" id="probeResult"></p>`,
    btn('probe', '测试连接', 'run', '', a.id) + btn('saveConnection', '保存接入', 'check', 'primary', a.id),
  );
  protocolFields();
}
function protocolFields() {
  const chat = $('protocol').value === 'chat';
  $('modelField').hidden = !chat;
  $('pathField').hidden = chat;
  $('endpoint').placeholder = chat ? 'https://example.com/v1/chat/completions' : 'http://127.0.0.1:8000/chat';
}
function runNotice() {
  const a = state.agents.find((a) => a.id === $('agent').value);
  $('runNotice').textContent =
    (a.endpoint
      ? (a.ready === false ? '请先在接入页补填密钥。' : '') +
        '开始后会将所选题面、背景与对话发送到 ' +
        a.endpoint +
        '，并使用 ' +
        state.engine +
        ' 对回答判分。请确认数据可发送，接口可能收费。'
      : $('via')?.value
        ? '写稿的内容会发送到你选的接口，判分使用 ' + state.engine + '。请确认数据可发送，接口可能收费。'
        : '作答和判分都使用 ' + state.engine + '，会用掉它的额度。') +
    ' 每次作答使用独立会话，保留题内多轮上下文。重复次数会增加用量。';
}

function searchRules() {
  modal(
    '查找评分标准',
    `<div class="flex gap"><input type="search" id="ruleSearch" class="grow" aria-label="搜索评分标准" placeholder="搜索题号、规则编号、场景或关键词，如 A2 85%">${select('ruleType', [['', '全部类型'], ...Object.keys(ruleTypes).map((p) => [p, titles[p]])], '')}</div><div id="ruleHits"></div>`,
  );
  showRuleHits();
  $('ruleSearch').focus();
}
function showRuleHits() {
  const hits = matchingRules(suite().questions, $('ruleSearch').value, $('ruleType').value);
  $('ruleHits').innerHTML =
    `<p class="sub gap">${e(suite().name)} · 找到 ${hits.length} 条标准</p>` +
      hits
        .map(
          ({ q, id, text }) =>
            `<button data-act="ruleHit" data-id="${e(q.id)}@${id}" class="ruleHit"><span class="tagid">${id}</span><span><small>${e(q.id + ' · ' + q.name + '　/　' + titles[id[0]])}</small>${e(text)}</span>${ico('arrow')}</button>`,
        )
        .join('') || '';
}
let proposal,
  ruleUndo,
  originalEdit,
  savingRules = false;
function rulePanel(q) {
  return `<section id="rulePanel">
 <div class="split"><h3>评分标准</h3>${btn('undoRule', '撤销上次操作', 'back', 'text slim')}</div>
 ${field('成功标准', 'esuccess', q.success, 2, '完成这道题需要达到什么结果？')}
 ${Object.entries(ruleTypes)
   .map(
     ([p, k], j) => `<section class="ruleblock">
 <div class="split"><div class="flex"><b>${titles[p]}</b>${tag(polarity[j], ['good', 'bad', 'warn'][j])}</div>${btn('newRule', '新增', 'plus', 'slim', k)}</div>
 <div id="group-${k}"></div></section>`,
   )
   .join('')}
 ${field('判分备注', 'enote', q.note, 2, '可补充边界条件或例外情况')}
 </section>`;
}
function aiPanel(q) {
  return `<section id="rail"><div class="flex"><h3>${ico('gen', 19)} AI 梳理</h3>${tag(state.engine, 'good')}</div>
 <p class="sub gap">检查缺项、重复和歧义。每条建议都可单独选择，采纳后仍可编辑。</p>
 <label class="field">梳理范围<select id="ruleScope"></select></label>
 ${field('你的要求 · 可选', 'ruleRequest', '', 3, '例如，拆开必须同时满足多个条件的规则，补上临界值的判定方法。')}
 <div class="flex gap prompts">${['检查遗漏', '拆分复合项', '整题重拟'].map((x, i) => btn('preset', x, '', 'slim', i)).join('')}</div>
 ${!scratch && !q.fresh ? '<label class="check"><input type="checkbox" id="useEvidence">参考最近 3 次同题同标准的判分证据</label>' : ''}
 <p class="sub gap">仅点击「生成建议」时提交本题材料和所选证据，使用当前订阅额度。</p>
 <div class="flex gap">${btn('reviewRules', '生成建议', 'gen', 'primary')}${btn('stopReview', '停止', '', 'slim')}</div>
 <div id="advice" aria-live="polite"></div></section>`;
}
function renderRuleLines(q) {
  for (const [p, k] of Object.entries(ruleTypes)) {
    const list = q[k].length ? q[k] : [''];
    $('group-' + k).innerHTML = list
      .map((t, i) => {
        const id = p + (i + 1);
        return `<div class="editline"><label for="rule-${id}" class="tagid">${id}</label><textarea rows="2" id="rule-${id}" aria-label="${id} ${titles[p]}" placeholder="填写可用是或否判定的条件">${e(t)}</textarea><input class="why" aria-label="${id} 为什么有这条" placeholder="为什么有这条，可不填" value="${e(q.basis?.[t]?.why)}"><input class="from" aria-label="${id} 出自哪里" placeholder="出自哪里，可不填" value="${e(q.basis?.[t]?.from)}"><button type="button" class="text slim danger" data-act="removeRule" data-id="${id}" aria-label="删除 ${id}" ${list.length === 1 ? 'disabled title="每类至少保留一条"' : ''}>删除</button></div>`;
      })
      .join('');
    document.querySelector('#rulePanel [data-id="' + k + '"]').disabled = list.length >= 16;
  }
  $('esuccess').value = q.success || '';
  $('enote').value = q.note || '';
  $('ruleScope').innerHTML =
    opt('', '全部规则', '') +
    indexedRules(q)
      .map(({ id }) => opt(id, '仅改写 ' + id + ' · ' + titles[id[0]], ''))
      .join('');
  dlg.querySelector('[data-act=undoRule]').disabled = !ruleUndo;
}
function hideAdvice() {
  proposal = null;
  if ($('advice')) $('advice').innerHTML = '';
}
function updateDraft(q, undo, focus) {
  ruleUndo = undo;
  hideAdvice();
  renderRuleLines(q);
  $('err').textContent = '';
  if (focus) focusRule(focus);
}
function focusRule(id) {
  const t = $(id === 'success' ? 'esuccess' : id === 'note' ? 'enote' : 'rule-' + id);
  if (t) {
    t.focus({ preventScroll: true });
    t.scrollIntoView({ block: 'center' });
  }
}
function readQuestion() {
  const q = { ...editor };
  for (const [id, k] of Object.entries({
    eid: 'id',
    ename: 'name',
    escene: 'scenario',
    eflow: 'flow',
    enode: 'node',
    eaction: 'action',
    ejoin: 'rejoin',
    ectx: 'context',
    esuccess: 'success',
    enote: 'note',
    emode: 'mode',
    ebranch: 'branch',
  }))
    q[k] = $(id).value.trim();
  const read = (k, sel) => [...$('group-' + k).querySelectorAll(sel)].map((t) => t.value.trim());
  q.turns = read('turns', '.ask');
  q.answers = read('turns', '.key');
  if (!q.answers.some(Boolean)) delete q.answers;
  // 出处按标准原文对应。改写标准后需要重新确认出处。
  q.basis = {};
  for (const k of ['m', 'v', 'b']) {
    q[k] = read(k, 'textarea');
    const why = read(k, '.why'),
      from = read(k, '.from');
    q[k].forEach((t, i) => {
      if (t && (why[i] || from[i])) q.basis[t] = { why: why[i], from: from[i] };
    });
  }
  if (!Object.keys(q.basis).length) delete q.basis;
  return q;
}
function reviewInput() {
  const q = readQuestion();
  for (const k of Object.values(ruleTypes)) if (q[k].length === 1 && !q[k][0]) q[k] = [];
  return q;
}
function renderAdvice(result, base) {
  proposal = { ...result, base };
  const { summary, changes, evidenceCount } = result;
  $('advice').innerHTML =
    `<div class="border"><h3>梳理结果 · ${changes.length} 项建议</h3><p class="pre">${e(summary)}</p>
 ${$('useEvidence')?.checked ? sub('已参考 ' + evidenceCount + ' 次判分' + (evidenceCount ? '' : '，没有找到匹配的记录')) : ''}</div>` +
    changes
      .map(
        (c, i) => `<label class="patch">
 <span class="flex"><input type="checkbox" class="patchChoice" value="${i}"><b>${{ add: '新增', edit: '改写', remove: '删除' }[c.action]} · ${e(titles[c.target] || c.target)}</b></span>
 ${c.before ? `<span class="before">原文　${e(c.before)}</span>` : ''}
 ${c.text ? `<span class="after">建议　${e(c.text)}</span>` : ''}
 <small>理由　${e(c.reason)}</small></label>`,
      )
      .join('') +
    (changes.length
      ? `<div class="split applyRow">${btn('chooseAdvice', '全选', '', 'text slim')}${btn('applyAdvice', '采纳所选', 'check', 'primary slim')}</div>`
      : '');
  if (changes.length) countChoices();
  $('advice').scrollIntoView({ block: 'start' });
}
function countChoices() {
  const n = dlg.querySelectorAll('.patchChoice:checked').length;
  const b = dlg.querySelector('[data-act="applyAdvice"]');
  b.disabled = !n;
  b.textContent = '采纳所选 · ' + n;
  dlg.querySelector('[data-act="chooseAdvice"]').textContent =
    n === proposal.changes.length ? '取消全选' : '全选';
}
async function requestAdvice(el) {
  const q = reviewInput();
  if (!q.turns.some(Boolean)) throw Error('请在题目信息中填写题面');
  const focus = $('ruleScope').value;
  if (focus && !indexedRules(q).some((x) => x.id === focus)) throw Error('请先填写这条规则，或选择全部规则');
  const data = {
    q,
    focus,
    suite: suite().id,
    evidence: !!$('useEvidence')?.checked,
    instruction: $('ruleRequest').value.trim(),
  };
  const rail = $('rail'),
    left = $('draftArea'),
    stop = rail.querySelector('[data-act=stopReview]');
  const controls = [...rail.querySelectorAll('input,select,textarea,button')].filter((t) => t !== stop);
  hideAdvice();
  $('err').textContent = '';
  left.inert = true;
  stop.hidden = false;
  controls.forEach((t) => (t.disabled = true));
  const save = dlg.querySelector('[data-act=saveQ]');
  save.disabled = true;
  try {
    await loading(el, async (signal) => {
      const result = await api('rule-advice', data, signal);
      if (!signal.aborted && rail.isConnected && dlg.open) renderAdvice(result, q);
    });
  } finally {
    left.inert = false;
    stop.hidden = true;
    controls.forEach((t) => (t.disabled = false));
    save.disabled = false;
  }
}
function applyAdvice() {
  if (!proposal || JSON.stringify(reviewInput()) !== JSON.stringify(proposal.base))
    throw Error('草稿已变化，请重新梳理');
  const selected = [...dlg.querySelectorAll('.patchChoice:checked')].map(
    (t) => proposal.changes[Number(t.value)],
  );
  if (!selected.length) return;
  const next = applyRuleChanges(proposal.base, selected);
  for (const [p, k] of Object.entries(ruleTypes)) {
    if (next[k].length > 16 || (!next[k].length && proposal.base[k].length))
      throw Error(titles[p] + '需保留 1～16 条，请调整选择');
  }
  const first = selected[0];
  const focus =
    first.action === 'add'
      ? first.target + (proposal.base[ruleTypes[first.target]].length + 1)
      : first.action === 'edit'
        ? first.target
        : null;
  updateDraft(next, readQuestion(), focus);
  $('advice').innerHTML =
    `<div class="notice">已采纳 ${selected.length} 项。检查左侧草稿后点击保存，或撤销本次操作。</div>`;
}
function edit(q, mode = 'question', target = '') {
  editor = structuredClone(q);
  ruleUndo = null;
  proposal = null;
  const turns = q.turns
    .map(
      (text, i) =>
        `<div class="editline"><small>${i + 1}</small><div class="grow"><textarea rows="3" class="ask" aria-label="用户说的话">${e(text)}</textarea><textarea rows="3" class="key" aria-label="标准答案" placeholder="这一轮的标准答案，可不填。只给人对照，不参与自动判分">${e(q.answers?.[i])}</textarea></div>${btn('minus', '', 'close', 'smallbtn')}</div>`,
    )
    .join('');
  const questionFields =
    field('题目名称', 'ename', q.name) +
    `<div class="pair"><label class="field">题号<input id="eid" value="${q.id}" ${q.fresh ? '' : 'readonly'}></label><label class="field">执行方式${select('emode', Object.entries(types), q.mode)}</label></div>` +
    field('场景名称 · 同步修改此场景所有流程', 'escene', q.scenario) +
    field('流程名称 · 同步修改此流程所有题目', 'eflow', q.flow) +
    `<div class="pair">${field('流程节点', 'enode', q.node)}<label class="field">分支方向${
      q.branch === '主线'
        ? '<input readonly id="ebranch" value="主线">'
        : select(
            'ebranch',
            [
              ['是', '是'],
              ['否', '否'],
            ],
            q.branch,
          )
    }</label>${field('处理动作', 'eaction', q.action)}${field('后续去向', 'ejoin', q.rejoin)}</div>` +
    field('项目背景 / 旧稿 · 可选', 'ectx', q.context, 3) +
    `<div class="split border"><b>逐轮题面与标准答案</b>${btn('addline', '新增', 'plus', 'slim', 'turns')}</div><div id="group-turns">${turns}</div>`;
  modal(
    (mode === 'question' ? '编辑题目与标准' : '管理评分标准') + '　' + (q.id || ''),
    `<div class="ruleLayout"><div id="draftArea">
  <details class="questionInfo" ${mode === 'question' ? 'open' : ''}><summary>题目信息　${e(q.name || '填写题目与输入')}</summary>${questionFields}</details>
  ${rulePanel(q)}</div>${aiPanel(q)}</div>`,
    `<small>${scratch ? '修改只应用于预览' : '保存将更新题集版本，历史报告保留原标准。'}</small>` +
      btn('close', '取消') +
      btn('saveQ', scratch ? '应用到预览' : '保存修改', 'check', 'primary'),
  );
  dlg.classList.add('ruleEditor');
  $('rail').querySelector('[data-act=stopReview]').hidden = true;
  renderRuleLines(q);
  originalEdit = JSON.stringify(readQuestion());
  if (target) {
    $('ruleScope').value = target;
    focusRule(target);
  }
  if (mode === 'ai') $('ruleRequest').focus();
}
function discardEdit() {
  return (
    !dlg.classList.contains('ruleEditor') ||
    JSON.stringify(readQuestion()) === originalEdit ||
    confirm('有尚未保存的修改，确定放弃吗？')
  );
}
dlg.addEventListener('cancel', (evt) => {
  if (savingRules || !discardEdit()) evt.preventDefault();
});

async function persist(s) {
  if (scratch && page !== 'answers') {
    if (unique(s.questions.map((x) => x.id)).length !== s.questions.length) throw Error('题号重复');
    scratch = s;
  } else {
    const saved = await api('suite', s);
    await sync();
    sid = saved.id;
  }
  dlg.close();
  render();
}
function editSave() {
  const q = readQuestion(),
    s = structuredClone(suite()),
    old = editor.scenario;
  checkRuleSet(q);
  if (q.turns.some((t) => !t) || q.turns.length > 16) throw Error('请填写 1～16 轮非空题面');
  if (!/^[A-Z][A-Z0-9_-]{0,11}$/.test(q.id)) throw Error('题号需以大写字母开头，最长 12 位');
  if (!q.name || !q.flow || !q.scenario || !q.node || !q.success || !q.action || !q.rejoin)
    throw Error('请填全流程信息和成功标准');
  if ((q.fresh === 'scene' || q.scenario !== old) && s.questions.some((t) => t.scenario === q.scenario))
    throw Error('场景名称重复');
  if (q.fresh !== 'scene') {
    if (
      (q.fresh === 'flow' || editor.flow !== q.flow) &&
      s.questions.some((t) => t.scenario === old && t.flow === q.flow)
    )
      throw Error('当前场景已有同名流程');
    for (const t of s.questions.filter((t) => t.scenario === old)) {
      if (q.fresh !== 'flow' && t.flow === editor.flow) t.flow = q.flow;
      t.scenario = q.scenario;
    }
  }
  if (q.fresh) s.questions.push(q);
  else s.questions[s.questions.findIndex((t) => t.id === q.id)] = q;
  delete q.fresh;
  validateFlows(s.questions);
  qid = q.id;
  return persist(s);
}
// 沿用这个 Agent 上次的版本名。改过提示词、代码或模型，就换一个。
const lastVersion = (id) => {
  const b = state.batches.find((t) => t.agent.id === id);
  return b ? b.version.replace(' · ' + b.model, '') : 'v1';
};
function viaField() {
  const list = $('agent').value === 'yunfan' ? state.agents.filter((a) => a.kind === 'chat') : [];
  $('viaField').innerHTML = list.length
    ? `<label class="field">云帆用哪个模型写${select('via', [['', state.engine], ...list.map((a) => [a.id, a.name + ' · ' + a.model])], '')}</label><p class="sub">选你平时真正用的那个，测出来的才是用户看到的效果。</p>`
    : '';
}
function showRun(one = false, agent = state.agents[0].id) {
  if (scratch) throw Error('请先保存题集预览');
  modal(
    '发起自动评测',
    `<div class="pair"><label class="field">被测 Agent${select(
      'agent',
      state.agents.map((a) => [a.id, a.name]),
      agent,
    )}</label>${field('版本标识', 'version', lastVersion(agent))}</div><div id="viaField"></div><label class="field">评测集与标准${select(
      'runSuite',
      state.suites.map((s) => [s.id, s.name + ' · R' + s.rev]),
      suite().id,
    )}</label><div class="repeatbox"><label>每题运行　${select(
      'repeat',
      [
        ['1', '1 次'],
        ['2', '2 次'],
        ['3', '3 次'],
      ],
      '1',
    )}</label><b class="green" id="tally"></b></div><div class="notice" id="runNotice"></div><div id="choose"></div>`,
    btn('close', '取消') + btn('start', '开始评测', 'play', 'primary'),
  );
  viaField();
  runNotice();
  pick(one);
}
function pick(one = false) {
  queueMicrotask(tally);
  const s = state.suites.find((x) => x.id === $('runSuite').value);
  $('choose').innerHTML =
    `<div class="split"><b>测试范围</b>${tabs('pick', ['全部', '仅主线', '清空'], -1)}</div>` +
    unique(s.questions.map((q) => q.scenario))
      .map((scene, i) => {
        const items = s.questions.filter((q) => q.scenario === scene);
        const flows = unique(items.map((q) => q.flow));
        return (
          `<div class="split gap"><b>${e(scene)}</b>${btn('sceneCheck', '只选此场景', '', 'text small', i)}</div>` +
          flows
            .map((flow, j) => {
              const key = i + '-' + j;
              return (
                (flows.length > 1
                  ? `<div class="split">${sub(flow)}${btn('flowCheck', '只选此流程', '', 'text small', key)}</div>`
                  : '') +
                items
                  .filter((q) => q.flow === flow)
                  .map(
                    (q) =>
                      `<label class="check"><input type="checkbox" data-scene="${i}" data-flow="${key}" data-main="${q.branch === '主线'}" value="${q.id}" ${!one || q.id === question().id ? 'checked' : ''}><span class="tagid">${q.id}</span>${e(q.name)}</label>`,
                  )
                  .join('')
              );
            })
            .join('')
        );
      })
      .join('');
}
let sharePreview, linksInfo, shareTab;
function clearPreview() {
  if (sharePreview) URL.revokeObjectURL(sharePreview);
  sharePreview = null;
}
dlg.addEventListener('close', clearPreview);
function shareName() {
  const { b, q } = detail;
  return '评镜-' + q.id + '-' + b.id + ($('shareRaw').checked ? '-含原始记录' : '');
}
function shareData() {
  return singleReport(detail, $('shareRaw').checked);
}
function refreshPreview() {
  clearPreview();
  sharePreview = URL.createObjectURL(new Blob([shareHTML(shareData())], { type: 'text/html;charset=utf-8' }));
  $('shareFrame').src = sharePreview;
  $('shareMsg').textContent = '';
  $('err').textContent = '';
  if (linksInfo) renderLinks();
}
function renderLinks() {
  const target = $('linkArea');
  if (!target || !linksInfo) return;
  const { addresses, links } = linksInfo;
  const active = links.filter(
    (l) => l.batch === detail.b.id && l.qid === detail.q.id && l.expires > Date.now(),
  );
  const control = addresses.length
    ? `<div class="flex gap"><label>本机地址　${select(
        'shareHost',
        addresses.map((ip) => [ip, ip]),
        addresses[0],
      )}</label>${btn('openLink', '生成 1 小时链接', 'open', 'slim')}</div>`
    : sub('未找到可用的局域网地址，请下载单题网页。');
  target.innerHTML = `<details ${active.length ? 'open' : ''}><summary>局域网只读链接${active.length ? ' · ' + active.length + ' 条生效中' : ''}</summary>
 <p class="sub">仅在可信局域网使用。创建后，同网段持链接者可通过 HTTP 查看这一题。请保持本机服务运行，到期或撤销后无法再访问。已下载的副本不会被收回。</p>
 ${['done', 'stopped', 'error'].includes(detail.r.state) ? control : sub('请等待本题执行结束后再生成链接。')}
 ${active
   .map(
     (
       l,
     ) => `<div class="linkbox"><div class="split"><small>${l.raw ? '含原始输入输出' : '不含原始输入输出'} · ${e(new Date(l.expires).toLocaleTimeString())} 到期</small>
 <div class="tools">${btn('copyLink', '复制链接', 'copy', 'slim', l.token)}${btn('revokeLink', '撤销', '', 'text slim danger', l.token)}</div></div>
 <input aria-label="分享链接" readonly value="${e(l.url)}"></div>`,
   )
   .join('')}</details>`;
}
async function sharePanel(i, kind) {
  shareTab = i;
  linksInfo = null;
  const { b, q, r } = detail;
  const web = kind === 'web';
  modal(
    (web ? '分享单题网页' : '导出单题图片') + '　' + q.id,
    `<div class="shareInfo"><div class="split"><b>${e(q.name)}</b>${tag(b.version + ' · ' + b.id)}</div>
 <p class="sub">含题面、全部回答、问题定位、逐项评分和 ${r.trace.length} 步 Trace。${web ? '下载的 HTML 文件可转发，浏览器打开即可查看。' : '导出为 PNG，超长记录分页后自动打包为 ZIP。'}</p>
 <label class="check"><input id="shareRaw" type="checkbox">附上 Trace 每步的原始输入与输出</label>
 <p class="shareWarning">题面和回答可能涉及业务资料，原始记录还可能含内部提示词。请先检查下方预览再转发。</p>
 ${web ? '<div id="linkArea"></div>' : ''}
 </div><iframe id="shareFrame" sandbox="" title="单题内容预览"></iframe>`,
    btn('backToLog', '返回日志', 'back', 'slim') +
      '<small id="shareMsg" role="status"></small>' +
      (web
        ? btn('downloadPage', '下载单题网页', 'down', 'primary')
        : btn('exportPng', '导出 PNG', 'down', 'primary')),
    true,
  );
  dlg.classList.add('sharePanel');
  refreshPreview();
  if (web && location.protocol !== 'file:') {
    const box = $('linkArea');
    try {
      const result = await api('share-info');
      if (box.isConnected) {
        linksInfo = result;
        renderLinks();
      }
    } catch {
      if (box.isConnected) box.textContent = '局域网分享暂不可用，可下载单题网页。';
    }
  }
}
async function linkAction(action, token, el) {
  const box = $('linkArea');
  el.disabled = true;
  try {
    if (action === 'copyLink') {
      const link = linksInfo.links.find((l) => l.token === token);
      if (!link || link.expires <= Date.now()) throw Error('链接已过期，请重新生成');
      try {
        await navigator.clipboard.writeText(link.url);
        $('shareMsg').textContent = '已复制链接';
      } catch {
        el.closest('.linkbox').querySelector('input').select();
        $('shareMsg').textContent = '请手动复制链接';
      }
      return;
    }
    const raw = $('shareRaw').checked;
    if (action === 'openLink') {
      if (
        !confirm(
          '将通过局域网 HTTP 开放这一题的只读快照 1 小时。' +
            (raw ? '包含原始输入与输出。' : '') +
            '确认创建链接？',
        )
      )
        return;
      const link = await api('share-open', {
        id: detail.b.id,
        qid: detail.q.id,
        address: $('shareHost').value,
        raw,
      });
      if (!box.isConnected) return;
      linksInfo.links = linksInfo.links.filter((t) => t.token !== link.token).concat(link);
      $('shareMsg').textContent = '链接已就绪';
    } else {
      const result = await api('share-revoke', { token });
      if (!box.isConnected) return;
      linksInfo = result;
      $('shareMsg').textContent = '已撤销';
    }
    renderLinks();
  } finally {
    el.disabled = false;
  }
}
async function exportReportPNG(el) {
  const message = $('shareMsg'),
    raw = $('shareRaw'),
    s = shareData(),
    name = shareName();
  raw.disabled = el.disabled = true;
  try {
    const blob = await reportImages(s, (i, n) => (message.textContent = '生成图片 ' + i + ' / ' + n));
    if (!message.isConnected || !dlg.open) return;
    const multi = blob.type === 'application/zip';
    download(name + (multi ? '.zip' : '.png'), blob, blob.type);
    message.textContent = multi ? '已生成分页图片包' : '已生成图片';
  } finally {
    raw.disabled = el.disabled = false;
  }
}

function jumpIssue(token) {
  const [anchor, key] = token.split('@');
  const [, round, line] = anchor.split('-');
  let target;
  if (anchor.startsWith('trace-')) {
    inspect(2);
    target = dlg.querySelectorAll('.trace details')[Number(round) - 1];
    if (target) target.open = true;
  } else if (anchor.startsWith('answer-')) {
    inspect(1);
    target = $('log-answer-' + round);
    if (target && line) {
      const lines = (detail.r.answers[round - 1] || target.textContent).split('\n');
      if (target.classList.contains('md')) target.className = 'pre';
      target.innerHTML = lines
        .map((text, i) => (i + 1 === Number(line) ? '<mark>' + e(text) + '</mark>' : e(text)))
        .join('\n');
      target = target.querySelector('mark') || target;
    }
  } else {
    inspect(0);
    target = [...dlg.querySelectorAll('.rule')].find(
      (node) => node.querySelector('.tagid').textContent === key,
    );
  }
  if (target) {
    target.classList.add('located');
    target.scrollIntoView({ block: 'center' });
  }
}
function reviewBar({ review }) {
  const text = !review
    ? '还没有人核对过。看到哪条判错了，点它右边的「判错了」，及不及格会马上重算。'
    : review.flips.length
      ? '已核对，人工改判了 ' + review.flips.join('、') + '。上面的结果按改判后算。'
      : '已核对，裁判都判对了。';
  return `<div class="notice split"><span><b>人工复核　</b>${text}</span>${review ? '' : btn('agree', '都判对了', 'check', 'slim')}</div>`;
}
async function saveReview(flips) {
  const { b, r } = detail;
  await api('review', { id: b.id, qid: r.id, flips });
  await sync();
  render();
  await openDetail(r.id, 0, b.id);
}
function inspect(i) {
  const { b, r, q } = detail;
  const report = singleReport(detail);
  const issues = report.issues.length
    ? `<details class="logIssues" open><summary>问题定位 · ${report.issues.length}</summary>${report.issues.map((x) => `<div class="issueLine"><div class="flex">${tag(x.title, x.tone === 'amber' ? 'warn' : 'bad')}<small>${e(x.location)}</small>${btn('jumpIssue', x.anchor.startsWith('trace-') ? '报错步骤' : x.anchor.startsWith('answer-') ? '查看原文' : '查看判分', 'arrow', 'text slim', x.anchor + '@' + (x.rule || ''))}</div><p>${e(x.reason)}</p></div>`).join('')}</details>`
    : '';
  const trace = r.trace
    .map(
      (
        t,
        j,
      ) => `<details class="${t.status === 'error' ? 'err' : ''}"><summary><span>${t.status === 'running' ? tag('执行中', 'live') : tag(t.ms ? ms(t.ms) : '查看')}</span>${String(j + 1).padStart(2, '0')}　${e(t.title)}</summary>
 <small>${t.at ? new Date(t.at).toLocaleTimeString() : ''}${t.usage ? '　输入 ' + t.usage.input + ' tokens　缓存 ' + t.usage.cache + '　输出 ' + t.usage.output : ''}</small>
 ${t.input ? '<h4 class="gap">输入</h4><pre>' + e(t.input) + '</pre>' : ''}${t.output ? '<h4 class="gap">输出</h4><pre>' + e(t.output) + '</pre>' : ''}</details>`,
    )
    .join('');
  const g = r.grade,
    paired = q.answers?.some(Boolean);
  const reply = (j) => {
    const text = r.answers[j] || '尚未返回';
    return q.answers?.[j]
      ? `<div class="versus"><div><h4>AI 的回答</h4><div class="md plain" id="log-answer-${j + 1}">${rich(text)}</div></div><div><h4>标准答案</h4><div class="md">${rich(q.answers[j])}</div></div></div>`
      : `<h4 class="space">Agent 回答</h4><pre id="log-answer-${j + 1}">${e(text)}</pre>`;
  };
  modal(
    q.id + '　' + q.name,
    `<div class="split gap"><div class="flex">${tag('单题评测日志')}</div><div class="tools">${btn('webShare', '分享网页', 'open', 'slim', i)}${btn('imgShare', '导出图片', 'down', 'primary slim', i)}</div></div>
    <p class="sub gap">${e(b.agent.name + ' / ' + b.version + ' · ' + b.suite.name + ' R' + b.suite.rev + ' · ' + time(b.start) + ' · ' + b.id)}</p><div class="flex gap">${g ? (g.pass ? tag('任务成功', 'good') : tag(g.veto ? '一票否决' : '任务未通过', 'bad')) + (g.clean ? tag('没有小毛病', 'good') : tag('小毛病 ' + g.quality.length + ' 项', 'warn')) + tag(r.method || '') : tag('未计分')}${tag('耗时 ' + ms(r.duration))}</div>
 ${issues}<div class="space">${tabs('detail', ['判分依据', paired ? '对照标准答案' : '题面与回答', 'Trace · ' + r.trace.length], i)}</div>
 ${paired && i === 1 ? '<p class="sub gap">意思到了就算对，不用一字不差。标准答案只给人看，自动判分只看评分标准。</p>' : ''}${i === 0 ? '<div class="successbox">' + e(q.success) + '</div>' + (g ? '<p><b>怎么算的：</b>' + e(explainGrade(g)) + '</p>' + reviewBar(r) : '') + rubric(q, g, { flips: r.review?.flips || [] }) + (q.note ? '<p class="notice">' + e(q.note) + '</p>' : '') : i === 1 ? (q.context ? '<details class="prompt"><summary>已有项目背景</summary><pre>' + e(q.context) + '</pre></details>' : '') + q.turns.map((t, j) => `<div class="prompt"><small>用户 · 第 ${j + 1} 轮</small><pre>${e(t)}</pre></div>${reply(j)}`).join('') : (b.legacy ? '<div class="notice amber">旧版本只有对话记录。没有留存模型调用、工具参数与用量。</div>' : `<div class="notice">记录实际发生的执行事件。展开可查看输入、模型输出和 Token 用量。${live(b) ? '当前为打开时的快照，点击刷新可查看进度。' : ''}</div>`) + '<div class="trace">' + (trace || sub('暂无可用记录')) + '</div>'}`,
    btn('refreshDetail', '刷新', '', '', i) +
      (r.generated && q.mode === 'draft' ? btn('prd', '下载 PRD', 'down') : '') +
      (r.answers.length ? btn('answer', '下载回答', 'down') : '') +
      btn('traceJSON', '导出 Trace', 'down'),
    true,
  );
  dlg.classList.toggle('versusPanel', Boolean(paired) && i === 1);
}
async function openDetail(id, i, batchId = batch().id) {
  const b = await api('detail', { id: batchId });
  detail = { b, q: b.suite.questions.find((q) => q.id === id), r: b.rows.find((r) => r.id === id) };
  inspect(i);
}
async function reportFile() {
  const b = await api('detail', { id: batch().id }),
    x = stats(b);
  const out = [
    '# ' + b.suite.name + ' · ' + b.version,
    b.agent.name +
      ' / ' +
      b.model +
      ' / R' +
      b.suite.rev +
      ' / ' +
      b.id +
      ' / ' +
      new Date(b.start).toLocaleString(),
    '已完成 ' +
      x.d +
      '/' +
      x.n +
      '，成功 ' +
      x.p +
      '，任务成功率 ' +
      pct(x.p, x.d) +
      '，否决 ' +
      x.v +
      '，有小毛病 ' +
      x.q +
      ' 题。',
  ];
  for (const r of b.rows) {
    const q = b.suite.questions.find((t) => t.id === r.id);
    out.push(
      '## ' + r.id + ' ' + q.name,
      q.scenario + ' · ' + (r.grade ? (r.grade.pass ? '任务成功' : '任务未通过') : '未计分'),
      q.success,
    );
    if (r.error) out.push(r.error);
    for (const [j, k] of ['m', 'v', 'b'].entries()) {
      out.push('### ' + ruleNames[j]);
      q[k].forEach((s, n) => {
        const key = 'MVQ'[j] + (n + 1),
          v = r.grade?.items[key];
        out.push('- ' + key + ' ' + s + (v ? '　' + v[0] + ' · ' + v[1] : '　未评'));
      });
    }
    q.turns.forEach((t, n) => out.push('### 第 ' + (n + 1) + ' 轮', t, r.answers[n] || '未返回'));
    out.push('### Trace', r.trace.map((t) => '- ' + t.title + '　' + ms(t.ms)).join('\n'));
  }
  download('评测报告-' + b.id + '.md', out.join('\n\n'));
}
function flowSVG() {
  const node = document.querySelector('.map').cloneNode(true);
  node.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  node.setAttribute('width', '660');
  node.setAttribute('height', 2 * node.viewBox.baseVal.height);
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent =
    'svg{background:white;font-family:sans-serif}' +
    [...document.styleSheets[0].cssRules]
      .map((r) => r.cssText)
      .filter((s) => s.startsWith('.map '))
      .join('\n');
  node.prepend(style);
  download(
    question().scenario + '-' + question().flow + '.svg',
    new XMLSerializer().serializeToString(node),
    'image/svg+xml',
  );
}
let aiController;
function fail(err) {
  if (dlg.open && $('err')) $('err').textContent = err.message;
  else toast(err.message);
}
async function loading(el, work) {
  el.disabled = true;
  const label = el.innerHTML;
  el.textContent = '正在调用模型…';
  const ct = new AbortController();
  aiController = ct;
  try {
    await work(ct.signal);
  } finally {
    el.disabled = false;
    el.innerHTML = label;
    if (aiController === ct) aiController = null;
  }
}
dlg.addEventListener('close', () => {
  aiController?.abort();
  if ($('remoteToken')) $('remoteToken').value = '';
});
async function action(el) {
  const id = el.dataset.id,
    a = el.dataset.act;
  if (a === 'close') {
    if (!savingRules && discardEdit()) dlg.close();
    return;
  }
  if (a === 'nav') return goto(id);
  if (a === 'active') {
    resetColumns();
    bid = state.batches.find(live)?.id;
    return goto('report');
  }
  if (a === 'issue') {
    const [b, r] = id.split('@');
    bid = b;
    resetColumns();
    goto('report');
    return openDetail(r, 0);
  }
  if (a === 'report') {
    bid = id;
    resetColumns();
    return goto('report');
  }
  if (a === 'export') return reportFile();
  if (a === 'filter') {
    filter = +id;
    return render();
  }
  if (['trace', 'evidence', 'output'].includes(a)) {
    const [b, r] = id.split('@');
    return openDetail(r, a === 'trace' ? 2 : a === 'output' ? 1 : 0, b);
  }
  if (a === 'criteria' || a === 'turns') {
    const set = a === 'criteria' ? unfold : promptsOpen;
    if (set.has(id)) set.delete(id);
    else set.add(id);
    return render();
  }
  if (a === 'expandAll') {
    const rows = matrix(columns()).filter((t) => t.flags[filter]),
      close = rows.every((t) => unfold.has(t.key));
    for (const row of rows)
      if (close) unfold.delete(row.key);
      else unfold.add(row.key);
    return render();
  }
  if (a === 'focus') {
    const matches = candidates(batch())
      .filter((b) => b.rows.some((r) => r.id + '-' + r.signature === id))
      .slice(0, 6);
    if (!matches.length) return;
    bid = matches[0].id;
    compare = matches.slice(1).map((b) => b.id);
    focusKey = id;
    filter = 0;
    unfold.add(id);
    render();
    $('matrixscroll').scrollTo(0, 0);
    return;
  }
  if (a === 'allRows') {
    focusKey = '';
    unfold.clear();
    render();
    $('matrixscroll').scrollTo(0, 0);
    return;
  }
  if (a === 'solo') {
    focusKey = '';
    compare = columns().length === 1 ? null : [];
    filter = 0;
    return render();
  }
  if (a === 'chooseBatches') return chooseBatches();
  if (a === 'applyBatches') {
    const ids = [...document.querySelectorAll('#historyList input:checked')].map((t) => t.value);
    if (ids.length > 6) throw Error('最多比较 6 个批次');
    focusKey = '';
    compare = ids.filter((x) => x !== bid);
    filter = 0;
    dlg.close();
    return render();
  }
  if (a === 'csv') return saveComparison();
  if (a === 'jumpIssue') return jumpIssue(id);
  if (a === 'detail') return inspect(+id);
  if (a === 'agree') return saveReview([]);
  if (a === 'flip') {
    const flips = detail.r.review?.flips || [];
    return saveReview(flips.includes(id) ? flips.filter((k) => k !== id) : [...flips, id]);
  }
  if (a === 'webShare' || a === 'imgShare') return sharePanel(+id, a === 'webShare' ? 'web' : 'image');
  if (a === 'backToLog') {
    clearPreview();
    return inspect(shareTab);
  }
  if (a === 'downloadPage') return download(shareName() + '.html', shareHTML(shareData()), 'text/html');
  if (a === 'exportPng') return exportReportPNG(el);
  if (['copyLink', 'openLink', 'revokeLink'].includes(a)) return linkAction(a, id, el);
  if (a === 'traceJSON')
    return download(
      detail.b.id + '-' + detail.r.id + '-trace.json',
      JSON.stringify(detail.r.trace, null, 2),
      'application/json',
    );
  if (a === 'prd') return download(detail.r.id + '-PRD.md', detail.r.answers.at(-1));
  if (a === 'answer')
    return download(detail.b.id + '-' + detail.r.id + '-回答.md', detail.r.answers.join('\n\n----\n\n'));
  if (a === 'refreshDetail') return openDetail(detail.r.id, +id, detail.b.id);
  if (a === 'run' || a === 'runOne' || a === 'runAgent') return showRun(a === 'runOne', id || undefined);
  if (a === 'flowCheck') {
    document.querySelectorAll('#choose input').forEach((x) => (x.checked = x.dataset.flow === id));
    return tally();
  }
  if (a === 'pick' || a === 'sceneCheck') queueMicrotask(tally);
  if (a === 'pick' || a === 'sceneCheck')
    return document
      .querySelectorAll('#choose input')
      .forEach(
        (x) =>
          (x.checked =
            a === 'sceneCheck'
              ? x.dataset.scene === id
              : +id === 0 || (+id === 1 && x.dataset.main === 'true')),
      );
  if (a === 'start') {
    const s = state.suites.find((s) => s.id === $('runSuite').value);
    const ids = [...document.querySelectorAll('#choose input:checked')].map((t) => t.value);
    if (!ids.length) throw Error('至少选择一道题');
    el.disabled = true;
    try {
      const request = {
        repeat: Number($('repeat').value),
        agent: $('agent').value,
        via: $('via')?.value || undefined,
        endpoint: state.agents.find((a) => a.id === $('agent').value)?.endpoint,
        version: $('version').value,
        ids,
        suite: s.id,
        rev: s.rev,
      };
      if (pending()) throw Error('上一组重复评测尚未结束');
      const r = await api('run', request);
      bid = r.id;
      resetColumns();
      if (request.repeat > 1 && !r.group) {
        rememberQueue({ request, ids: [r.id] });
        compare = [];
      }
      dlg.close();
      await sync();
      goto('report');
    } finally {
      el.disabled = false;
    }
    return;
  }
  if (['resume', 'stop', 'retryPF'].includes(a)) {
    if (a === 'stop' && !confirm('停止当前批次？已产生的结果会保留。')) return;
    await api(a, { id: id || batch().id });
    if (a === 'stop') rememberQueue(null);
    await sync();
    render();
    return;
  }
  if (a === 'connect' || a === 'editConnection')
    return connection(a === 'connect' ? { kind: id || 'chat' } : state.agents.find((t) => t.id === id));
  if (a === 'probe' || a === 'saveConnection') {
    const data = {
      id,
      name: $('remoteName').value,
      kind: $('protocol').value,
      endpoint: $('endpoint').value,
      model: $('remoteModel').value,
      path: $('answerPath').value,
      token: $('remoteToken').value,
      clearToken: $('clearSecret')?.checked,
    };
    if (!data.name.trim()) throw Error('请填写 Agent 名称');
    if (data.clearToken && data.token) throw Error('请选择填写密钥或无需密钥');
    const result = $('probeResult');
    const fields = [
      ...dlg.querySelectorAll('input,select,button[data-act=probe],button[data-act=saveConnection]'),
    ];
    fields.forEach((x) => (x.disabled = true));
    $('err').textContent = '';
    result.textContent = a === 'probe' ? '正在测试连接…' : '';
    el.disabled = true;
    try {
      const res = await api(a === 'probe' ? 'probe' : 'connection', data);
      if (!result.isConnected || !dlg.open) return;
      if (a === 'probe') {
        result.textContent = '连接成功 · ' + res.reply;
        return;
      }
      $('remoteToken').value = '';
      dlg.close();
      await sync();
      render();
      toast('接入已保存，可在发起评测时选择');
    } catch (err) {
      result.textContent = '';
      if (result.isConnected && dlg.open) throw err;
    } finally {
      fields.forEach((x) => (x.disabled = false));
    }
    return;
  }
  if (a === 'runFlow') {
    showRun();
    const ids = suite()
      .questions.filter((t) => sameFlow(t, question()))
      .map((t) => t.id);
    document.querySelectorAll('#choose input').forEach((x) => (x.checked = ids.includes(x.value)));
    return tally();
  }
  if (a === 'vFilter') {
    diffOnly = !!+id;
    return render();
  }
  if (a === 'crossReport' || a === 'singleReport') {
    const { cols } = versionSelection();
    bid = a === 'singleReport' ? id : cols.at(-1).id;
    resetColumns();
    compare = a === 'singleReport' ? [] : cols.filter((b) => b.id !== bid).map((b) => b.id);
    return goto('report');
  }
  if (a === 'addAgent')
    return modal(
      '添加指令助手',
      field('助手名称', 'agentName') +
        field('助手指令', 'agentPrompt', '', 8, '输入这位助手的任务、约束和输出要求') +
        '<div class="notice">这段指令会交给 ' +
        e(state.engine) +
        ' 执行。</div>',
      btn('saveAgent', '添加助手', 'plus', 'primary'),
    );
  if (a === 'saveAgent') {
    await api('profile', { name: $('agentName').value, prompt: $('agentPrompt').value });
    dlg.close();
    await sync();
    return render();
  }
  if (a === 'svg') return flowSVG();
  if (a === 'scene') {
    const name = unique(suite().questions.map((q) => q.scenario))[+id];
    if (name === question().scenario) return;
    qid = suite().questions.find((t) => t.scenario === name).id;
    render();
    return;
  }
  if (a === 'choose') {
    qid = id;
    render();
    document.querySelector('.suite .pad').scrollIntoView({ block: 'start' });
    return;
  }
  if (a === 'copy') {
    await navigator.clipboard.writeText(question().turns[+id]);
    return toast('已复制题面');
  }
  if (a === 'edit') return edit(question());
  if (['add', 'addScene', 'addFlow'].includes(a)) {
    const main = a !== 'add',
      q = question();
    const prefix = main
      ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((c) => !suite().questions.some((t) => t.id[0] === c))
      : q.id[0];
    if (!prefix) throw Error('已使用全部题号前缀');
    let n = main ? 0 : 1;
    while (suite().questions.some((t) => t.id === prefix + n)) n++;
    return edit({
      id: prefix + n,
      scenario: a === 'addScene' ? '' : q.scenario,
      flow: main ? '' : q.flow,
      mode: main ? 'draft' : 'revise',
      branch: main ? '主线' : '否',
      action: main ? '执行主线' : '处理分支',
      rejoin: main ? '交付结果' : '重判本步',
      turns: [''],
      m: [''],
      v: [''],
      b: [''],
      fresh: main ? (a === 'addScene' ? 'scene' : 'flow') : 'branch',
    });
  }
  if (a === 'guide') return showGuide();
  if (a === 'exportSuite') return showExport();
  if (a === 'exportOne') return showExport(true);
  if (a === 'calibrate') return showCalibrate();
  if (a === 'startExam') {
    const s = suite(),
      pick = $('examScope').value,
      ids = s.questions
        .filter((q) => (pick === 'one' ? q.id === question().id : pick === 'all' || !examOf(s, q)))
        .map((q) => q.id);
    const r = await api('calibrate', { suite: s.id, rev: s.rev, ids });
    dlg.close();
    bid = r.id;
    resetColumns();
    await sync();
    return goto('report');
  }
  if (a === 'saveExport') return saveExport();
  if (a === 'findRules') return searchRules();
  if (a === 'ruleHit') {
    const [qidNext, key] = id.split('@');
    qid = qidNext;
    render();
    return edit(question(), 'rules', key);
  }
  if (a === 'manageRules') return edit(question(), 'rules', id);
  if (a === 'generateRules') return edit(question(), 'ai');
  if (a === 'newRule' || a === 'removeRule') {
    const base = readQuestion(),
      next = structuredClone(base);
    if (a === 'newRule') {
      const prefix = Object.keys(ruleTypes).find((p) => ruleTypes[p] === id);
      if (next[id].length >= 16) throw Error('每类最多 16 条');
      next[id].push('');
      return updateDraft(next, base, prefix + next[id].length);
    }
    const list = next[ruleTypes[id[0]]];
    if (list.length <= 1) throw Error('每类至少保留一条');
    list.splice(Number(id.slice(1)) - 1, 1);
    return updateDraft(next, base);
  }
  if (a === 'undoRule' && ruleUndo) return updateDraft(ruleUndo, null);
  if (a === 'preset') {
    $('ruleRequest').value = [
      '检查成功条件是否完整，指出重复、矛盾和漏掉的异常路径。',
      '把包含多个独立判断的规则拆成可分别验证的二元条件，保留原意。',
      '依照题面重新拟定三类标准，保留业务边界，按条列出相对现有规则的修改。',
    ][Number(id)];
    $('ruleScope').value = '';
    hideAdvice();
    $('ruleRequest').focus();
    return;
  }
  if (a === 'reviewRules') return requestAdvice(el);
  if (a === 'stopReview') return aiController?.abort();
  if (a === 'chooseAdvice') {
    const checked = !!dlg.querySelector('.patchChoice:not(:checked)');
    dlg.querySelectorAll('.patchChoice').forEach((t) => (t.checked = checked));
    return countChoices();
  }
  if (a === 'applyAdvice') return applyAdvice();
  if (a === 'saveQ') {
    if (savingRules) return;
    $('err').textContent = '';
    if (proposal && dlg.querySelector('.patchChoice:checked'))
      throw Error('请先采纳所选建议，或取消勾选后只保存草稿');
    if (!editor.fresh && JSON.stringify(readQuestion()) === originalEdit) return dlg.close();
    savingRules = true;
    const panel = dlg.querySelector('.ruleLayout');
    panel.inert = true;
    el.disabled = true;
    try {
      await editSave();
      toast(scratch ? '已更新预览' : '已保存到题集 R' + suite().rev);
    } finally {
      savingRules = false;
      panel.inert = false;
      el.disabled = false;
    }
    return;
  }

  if (a === 'minus') {
    if (el.parentNode.parentNode.children.length === 1) throw Error('每类至少保留一项');
    const group = el.parentNode.parentNode;
    el.parentNode.remove();
    [...group.children].forEach((row, i) => (row.querySelector('small').textContent = i + 1));
    hideAdvice();
    return;
  }
  if (a === 'addline') {
    if ($('group-turns').children.length >= 16) throw Error('题面最多 16 轮');
    const g = $('group-' + id),
      node = g.lastElementChild.cloneNode(true);
    node.querySelectorAll('textarea').forEach((t) => (t.value = ''));
    g.append(node);
    hideAdvice();
    node.querySelector('small').textContent = g.children.length;
    node.querySelector('textarea').focus();
    return;
  }
  if (a === 'remove') {
    const q = question(),
      s = structuredClone(suite());
    if (
      !confirm(
        q.branch === '主线'
          ? '删除流程「' + q.flow + '」及其全部题目？若为最后一条流程，所属场景也会删除。历史报告保留。'
          : '确认移除这道题？历史报告保留。',
      )
    )
      return;
    s.questions = s.questions.filter((t) => (q.branch === '主线' ? !sameFlow(t, q) : t.id !== q.id));
    if (!s.questions.length) throw Error('请至少保留一个场景');
    qid = (
      s.questions.find((t) => sameFlow(t, q)) ||
      s.questions.find((t) => t.scenario === q.scenario) ||
      s.questions[0]
    ).id;
    return persist(s);
  }
  if (a === 'new')
    return modal(
      '用 AI 生成评测集',
      field(
        '产品资料、业务场景或 PRD',
        'source',
        '',
        10,
        '粘贴产品资料，说明 Agent 的任务、已有能力和业务限制。',
      ) +
        '<div class="split gap"><input id="file" type="file" accept=".md,.txt,.csv,.json"><small>支持 Markdown、TXT、CSV、JSON</small></div><label class="field">场景数量' +
        select(
          'count',
          [
            ['2', '2 个场景'],
            ['1', '1 个场景'],
          ],
          '2',
        ) +
        '</label><div class="notice">每个场景生成 3～5 道题，包含主线、逆向与异常分支、流程图及二元标准。只提交你愿意交给模型的文字，最多 45,000 字。生成后先预览，不会覆盖原题。</div>',
      btn('close', '取消') + btn('generate', '生成并预览', 'gen', 'primary'),
    );
  if (a === 'generate')
    return loading(el, async (signal) => {
      const s = await api('generate', { source: $('source').value, n: $('count').value }, signal);
      scratch = s;
      qid = s.questions[0].id;
      dlg.close();
      goto('suite');
    });
  if (a === 'discard') {
    scratch = null;
    qid = '';
    return render();
  }
  if (a === 'commit') {
    const s = await api('suite', scratch);
    scratch = null;
    sid = s.id;
    await sync();
    render();
    return toast('新评测集已保存');
  }
}
document.addEventListener('click', (evt) => {
  const el = evt.target.closest('[data-act]');
  if (el && !el.disabled)
    action(el).catch((err) => {
      if (err.name !== 'AbortError') fail(err);
    });
});
document.addEventListener('keydown', (evt) => {
  if (evt.key === 'Enter' && evt.target.matches('.map [data-act]')) action(evt.target).catch(fail);
});
document.addEventListener('input', (evt) => {
  if (evt.target.id === 'ruleSearch' || evt.target.id === 'ruleType') showRuleHits();
  if (evt.target.matches('.patchChoice')) {
    countChoices();
    $('err').textContent = '';
  } else if (evt.target.closest('.ruleLayout')) {
    hideAdvice();
    $('err').textContent = '';
    if (evt.target.closest('#rulePanel')) {
      ruleUndo = null;
      dlg.querySelector('[data-act=undoRule]').disabled = true;
    }
  }
  if ($('probeResult') && evt.target.closest('dialog')) $('probeResult').textContent = '';
  if (evt.target.id === 'draftname' && scratch) scratch.name = evt.target.value;
});
document.addEventListener('change', async (ev) => {
  const { id, value } = ev.target;
  if (id === 'ruleType') showRuleHits();
  if (id === 'shareRaw') refreshPreview();
  if (id === 'batch') ev.target.blur();
  if (id === 'batch') {
    bid = value;
    resetColumns();
    filter = 0;
    render();
  }
  if (id === 'repeat' || ev.target.closest('#choose')) tally();
  if (id === 'suite') {
    sid = value;
    qid = '';
    render();
  }
  if (id === 'runSuite') pick();
  if (id === 'agent') {
    $('version').value = lastVersion(value);
    viaField();
    runNotice();
  }
  if (id === 'via') runNotice();
  if (id === 'scope') {
    scope = value;
    render();
  }
  if (id === 'protocol') protocolFields();
  if (id === 'flowPick' || id === 'questionPick') {
    qid =
      id === 'flowPick'
        ? suite().questions.find((t) => t.scenario === question().scenario && t.flow === value).id
        : value;
    render();
  }
  if (id === 'vAgent' || id === 'vSuite' || id.startsWith('vBatch')) {
    if (id === 'vAgent') runAgentId = value;
    else if (id === 'vSuite') runSuiteId = value;
    else runChoices.set(bKey(state.batches.find((t) => t.id === value)), value);
    render();
  }
  if (id === 'file' && ev.target.files[0]) $('source').value = await ev.target.files[0].text();
});
async function init() {
  await sync();
  const url = new URL(location.href).searchParams;
  const landing =
    state.batches.find((b) => b.id === url.get('batch')) ||
    state.batches.find((b) => !isExam(b)) ||
    state.batches[0];
  bid = landing?.id;
  // 还没有真实评测时，先看题目和标准答案。
  if (!landing || (isExam(landing) && !url.get('batch'))) page = 'answers';
  sid = state.suites[0].id;
  if (url.get('page') === 'rules') page = 'suite';
  if ([...navs.map(([k]) => k), 'answers'].includes(url.get('page'))) page = url.get('page');
  if (url.has('cols'))
    compare = unique(
      url
        .get('cols')
        .split(',')
        .filter((i) => i && i !== bid),
    ).slice(0, 5);
  await advance();
  const focus = url.get('focus');
  if (focus && page === 'report' && batch()) {
    const t = matrix(columns()).find((t) => t.id === focus || t.key === focus);
    if (t) {
      focusKey = t.key;
      unfold.add(t.key);
    }
  }
  if (url.get('q')) qid = url.get('q');
  if (url.get('suite')) sid = url.get('suite');
  render();
  if (
    page === 'report' &&
    batch()?.id === url.get('batch') &&
    batch().rows.some((r) => r.id === url.get('log'))
  )
    await openDetail(url.get('log'), 2);
  api('auth')
    .then((r) => {
      auth = r.ok;
      nav();
    })
    .catch(() => {});
  setInterval(async () => {
    if (
      (!pending() && (dlg.open || !['report', 'runs'].includes(page))) ||
      (!state.batches.some(live) && !pending()) ||
      (!pending() && document.activeElement?.tagName === 'SELECT')
    )
      return;
    try {
      await sync();
      await advance();
      if (!dlg.open && ['report', 'runs'].includes(page)) render();
    } catch {}
  }, 3500);
}
init().catch((err) => ($('view').textContent = err.message));
