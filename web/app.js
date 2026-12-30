import {
  singleReport,
  shareHTML,
  rich,
  guideHTML,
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
import { sameFlow, validateFlows, withFlows } from './structure.js';
import { isExam, live, levels, historyOf, fair, passes, levelOf, missesOf, columnsOf } from './scores.js';
import {
  $,
  dlg,
  e,
  ico,
  btn,
  iconBtn,
  menu,
  tag,
  opt,
  select,
  tabs,
  field,
  time,
  ms,
  unique,
  api,
  toast,
  modal,
  download,
} from './ui.js';

let state,
  page = 'scores',
  sid = '',
  qid = '',
  tab = 0,
  who = '',
  each = false,
  allRecords = false,
  reasons = false,
  auth = false,
  detail,
  editor,
  scratch;
// 记住哪些行是展开的，刷新后不收起来。
const opened = new Set();
const types = { draft: '写成稿', scout: '问清需求', revise: '答疑和修改' };
const doing = {
  queued: '还没轮到',
  running: 'AI 正在回答',
  judging: '正在判分',
  stopped: '已停止',
  error: '中断了',
};

// AI 刚出好、还没保存的题集放在 scratch 里，页面先显示它。
const suite = () => scratch || state.suites.find((s) => s.id === sid) || state.suites[0],
  question = () => suite().questions.find((q) => q.id === qid) || suite().questions[0];
const batchesOf = (s) => state.batches.filter((b) => b.suite.id === s.id);
const whoKey = (b) => JSON.stringify([b.agent.id, b.version]),
  whoName = (b) => b.agent.name + ' · ' + b.version;
// 现在看的是谁的成绩。默认看最近一次跑过大半题的那个版本，混着看旧版本会看不出现在行不行。
function current(s) {
  const list = batchesOf(s).filter((b) => !isExam(b));
  return (
    list.find((b) => whoKey(b) === who) ||
    list.find((b) => b.rows.filter((r) => r.grade).length * 2 >= s.questions.length) ||
    list[0]
  );
}
function mine(s) {
  const now = current(s);
  return now ? batchesOf(s).filter((b) => whoKey(b) === whoKey(now)) : [];
}
const runsOf = (q, batches = mine(suite())) =>
  historyOf(batches, q.id, state.signatures?.[suite().id]?.[q.id]);
const levelFor = (q) => levels[levelOf(fair(runsOf(q)))];

function sidebar() {
  const s = suite(),
    now = question(),
    running = state.batches.some(live);
  const list = unique(s.questions.map((q) => q.scenario))
    .map((scene, i, all) => {
      const rows = s.questions
        .filter((q) => q.scenario === scene)
        .map((q) => {
          const x = levelFor(q),
            on = page === 'question' && q.id === now.id;
          return `<button type="button" data-act="choose" data-id="${e(q.id)}" title="${e(q.name)}" ${on ? 'aria-current="page"' : ''}><span class="tagid">${e(q.id)}</span><span class="cut">${e(q.name)}</span>${x.tone ? `<i class="dot ${x.tone}" role="img" aria-label="${x.name}" title="${x.name}"></i>` : ''}</button>`;
        })
        .join('');
      return (all.length > 1 ? `<div class="scene cut" title="${e(scene)}">${e(scene)}</div>` : '') + rows;
    })
    .join('');
  const link = (key, name, icon, extra = '') =>
    `<button type="button" data-act="nav" data-id="${key}" ${page === key ? 'aria-current="page"' : ''}>${ico(icon)}<span class="grow">${name}</span>${extra}</button>`;
  return `<div class="brand"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="7" fill="#c9f31d"/><circle cx="10.8" cy="10.8" r="5" fill="none" stroke="#111" stroke-width="2.2"/><path d="M14.8 14.8l3.6 3.6" stroke="#111" stroke-width="2.4" stroke-linecap="round"/></svg><b class="grow">评镜</b>${iconBtn('fold', '收起侧栏', 'panel')}</div>
 ${
   scratch
     ? `<input id="draftname" aria-label="新题集的名字" value="${e(s.name)}">`
     : select(
         'suite',
         state.suites.map((x) => [x.id, x.name]),
         s.id,
         '选题集',
       )
 }
 <nav>${link('scores', '成绩', 'chart', running ? tag('在跑', 'live') : '')}${link('agents', '接入 AI', 'plug')}</nav>
 <div class="label"><span class="grow">题目 · ${s.questions.length}</span>${iconBtn('findRules', '搜题目和标准', 'search')}${menu(
   '加题目',
   [
     btn('add', '在这条流程里加一道', 'plus'),
     btn('addFlow', '加一条新流程', 'plus'),
     btn('addScene', '加一个新场景', 'plus'),
     scratch ? '' : btn('new', '让 AI 出一套新题', 'spark'),
   ],
   'plus',
 )}</div>
 <div class="qlist" id="qlist">${list}</div>
 <div class="engine"><i class="dot ${auth ? 'good' : 'warn'}"></i>${auth ? '裁判：' + e(state.engine) : '没连上模型，只能看不能跑'}</div>`;
}
const bar = (crumbs, buttons = '') =>
  `<header class="bar"><div class="crumbs">${iconBtn('fold', '展开侧栏', 'panel')}${crumbs.map((x, i) => (i === crumbs.length - 1 ? `<b>${e(x)}</b>` : `<span>${e(x)}</span><i>/</i>`)).join('')}</div><div class="tools">${buttons}</div></header>`;

function render() {
  const params = new URLSearchParams({ page });
  if (suite().id) params.set('suite', suite().id);
  if (page === 'question') {
    params.set('q', question().id);
    params.set('tab', tab);
  }
  history.replaceState(null, '', '?' + params);
  const down = $('qlist')?.scrollTop || 0,
    at = document.activeElement?.closest?.('#nav, #view') && document.activeElement;
  $('nav').innerHTML = sidebar();
  $('view').innerHTML = { scores: scoresPage, question: questionPage, agents: agentsPage }[page]();
  $('qlist').scrollTop = down;
  // 重画以后，键盘焦点还回到原来的按钮上。
  if (at?.dataset.act)
    [...document.querySelectorAll(`[data-act="${at.dataset.act}"]`)]
      .find((x) => x.dataset.id === at.dataset.id)
      ?.focus({ preventScroll: true });
}
async function sync() {
  state = await api('state');
  for (const s of state.suites) s.questions = withFlows(s.questions);
}
function goto(p) {
  page = p;
  if (innerWidth <= 880) document.body.classList.add('folded');
  render();
  $('main').scrollTo(0, 0);
}

// —— 成绩 ——
function progress(b) {
  const done = b.rows.filter((r) => r.grade).length,
    now = b.rows.find((r) => ['running', 'judging'].includes(r.state));
  return `<div class="card progress"><div class="split"><div><b>${isExam(b) ? '正在考裁判' : '正在评测 ' + e(whoName(b))}</b><p class="sub">${b.repeats ? `第 ${b.iteration} 次，共 ${b.repeats} 次。` : ''}判完 ${done} / ${b.rows.length} 道${now ? `，${now.id} ${now.last ? e(now.last) : doing[now.state]}` : ''}</p></div>${btn('stop', '停下来', 'stop', '', b.id)}</div><div class="track"><i style="width:${(done / b.rows.length) * 100}%"></i></div></div>`;
}
function scoreCell(c, q) {
  const all = runsOf(q, c.batches),
    runs = fair(all),
    last = runs[0] || all[0];
  if (!last) return '<td class="none">没跑</td>';
  const open = (html) =>
    `<td><button type="button" class="cell" data-act="evidence" data-id="${last.b.id}@${e(q.id)}">${html}</button></td>`;
  if (!runs.length)
    return open(last.r.grade ? '<small>标准改过，没重跑</small>' : tag(doing[last.r.state] || '没判完'));
  const n = passes(runs),
    bad = Object.keys(missesOf(runs)).filter((id) => id[0] !== 'Q');
  return open(
    tag(
      each ? (n ? '及格' : '不及格') : `及格 ${n}/${runs.length} 次`,
      n === runs.length ? 'good' : n ? 'warn' : 'bad',
    ) + (bad.length ? `<small>卡在 ${bad.sort().join('、')}</small>` : ''),
  );
}
function compareRow(q, cols) {
  const open = opened.has('row:' + q.id);
  const main = `<tr><th scope="row"><button type="button" class="cell name" data-act="expand" data-id="${e(q.id)}" aria-expanded="${open}">${ico('arrow', 14)}<span class="tagid">${e(q.id)}</span><span>${e(q.name)}</span></button></th>${cols.map((c) => scoreCell(c, q)).join('')}</tr>`;
  if (!open) return main;
  return (
    main +
    indexedRules(q)
      .map(({ id, text }) => {
        const cells = cols.map((c) => {
          const runs = fair(runsOf(q, c.batches)),
            n = missesOf(runs)[id];
          if (!runs.length) return '<td class="none">—</td>';
          if (!n) return `<td><small class="ok">${verdictWords[id[0]][+(id[0] === 'M')]}</small></td>`;
          const word = verdictWords[id[0]][+(id[0] !== 'M')];
          return `<td>${tag(each ? word : `${n} 次${word}`, id[0] === 'Q' ? 'warn' : 'bad')}${each ? `<small>${e(runs[0].r.grade.items[id][1])}</small>` : ''}</td>`;
        });
        return `<tr class="ruleline"><th scope="row"><span class="tagid">${id}</span>${e(text)}</th>${cells.join('')}</tr>`;
      })
      .join('')
  );
}
function record(b) {
  const done = b.rows.filter((r) => r.grade),
    ok = done.filter((r) => r.grade.pass).length,
    key = 'record:' + b.id;
  const status = live(b)
    ? tag(b.status === 'waiting' ? '排队中' : '在跑', 'live')
    : b.status === 'done'
      ? ''
      : tag('没跑完', 'warn');
  const chips = b.rows
    .map(
      (r) =>
        `<button type="button" class="chip" data-act="evidence" data-id="${b.id}@${e(r.id)}"><i class="dot ${r.grade ? (r.grade.pass ? 'good' : 'bad') : ''}"></i>${e(r.id)}　${r.grade ? (r.grade.pass ? '及格' : '不及格') : doing[r.state] || '没判完'}</button>`,
    )
    .join('');
  return `<details class="row record" data-keep="${key}" ${opened.has(key) ? 'open' : ''}><summary><span class="when">${time(b.start)}</span><span class="grow">${e(isExam(b) ? '考裁判' : whoName(b))}${b.repeats ? `<small>　第 ${b.iteration} 次</small>` : ''}</span>${status}<small>${done.length} 道判完，${ok} 道及格</small>${ico('arrow', 14)}</summary>
 <div class="chips">${chips}</div>
 <div class="flex">${!live(b) && !b.legacy && done.length < b.rows.length ? btn('resume', '接着跑没跑完的', 'play', '', b.id) : ''}${btn('report', '下载这次的报告', 'down', '', b.id)}${b.pf && state.promptfoo ? `<a class="btn" href="http://127.0.0.1:15500/eval/${encodeURIComponent(b.pf)}" target="_blank" rel="noreferrer">${ico('open')}在 Promptfoo 里看</a>` : ''}${b.pfError ? btn('retryPF', '重新同步到 Promptfoo', '', '', b.id) : ''}</div></details>`;
}
// 在跑的那次不算进「跑过几次」。
function ranOf(batches) {
  const n = batches.filter((b) => !live(b)).length;
  return [n && `跑过 ${n} 次`, n < batches.length && '在跑'].filter(Boolean).join('，');
}
function scoresPage() {
  const s = suite(),
    list = batchesOf(s),
    now = current(s),
    running = list.find((b) => live(b) && b.status !== 'waiting') || list.find(live);
  const intro = (buttons) =>
    bar(['成绩'], buttons + btn('run', '发起评测', 'play', 'primary')) +
    `<div class="title"><h1>${e(s.name)}</h1>${tag(s.questions.length + ' 道题')}</div><p class="lead">每道题至少跑 3 次，次次及格才算稳。</p>${running ? progress(running) : ''}`;
  const shown = allRecords ? list : list.slice(0, 5);
  const records = list.length
    ? `<h2>每次评测</h2><div class="card">${shown.map(record).join('')}${list.length > shown.length ? `<div class="row foot">${btn('allRecords', `看全部 ${list.length} 次`, '', 'text')}</div>` : ''}</div>`
    : '';
  if (!now)
    return (
      intro('') +
      `<div class="hero"><div class="pill"><span>还没有成绩。先看看题目和标准答案，再发起评测。</span></div></div>` +
      records
    );
  const groups = Object.values(levels)
    .map((x) => ({ ...x, qs: s.questions.filter((q) => levelFor(q) === x) }))
    .filter((x) => x.qs.length);
  const steady = s.questions.filter((q) => levelFor(q) === levels.steady).length,
    short = s.questions.filter((q) => [levels.few, levels.none].includes(levelFor(q))),
    enough = s.questions.length - short.length;
  const options = [
    ...new Map(list.filter((b) => !isExam(b)).map((b) => [whoKey(b), whoName(b)])).entries(),
  ];
  const cols = columnsOf(
    list.filter((b) => b.agent.id === now.agent.id),
    each,
  );
  return (
    intro(menu('更多', [btn('csv', '下载对比表', 'down'), btn('exportSuite', '分享整套题和答案', 'share')])) +
    `<div class="hero"><div class="pill">${select('who', options, whoKey(now), '看谁的成绩')}<span>${s.questions.length} 道题里，<b>${steady}</b> 道稳定及格</span></div></div>
 <h2>够不够用</h2><div class="card">${groups
   .map(
     (x) =>
       `<div class="row pairrow"><div class="key" title="${x.hint}"><i class="dot ${x.tone}"></i>${x.name}<span class="sub">${x.qs.length}</span></div><div class="chips">${x.qs.map((q) => `<button type="button" class="chip" data-act="choose" data-id="${e(q.id)}" title="${e(q.name)}">${e(q.id)}　${e(q.name)}</button>`).join('')}</div></div>`,
   )
   .join('')}
 <div class="row foot"><b>跑够 3 次</b><span class="sub grow">${enough} / ${s.questions.length} 道${short.length ? '。没跑够的先别下结论' : ''}</span>${short.length && !running ? btn('runShort', `补跑这 ${short.length} 道`, 'play') : ''}<span class="blocks" aria-hidden="true">${s.questions.map((_, i) => `<i class="${i < enough ? 'on' : ''}"></i>`).join('')}</span></div></div>
 <div class="split section"><h2>前后对比</h2>${tabs('each', ['按版本', '按每次'], +each)}</div>
 <div class="card scroll"><table class="compare"><thead><tr><th scope="col">题目</th>${cols.map((c) => `<th scope="col">${e(each ? time(c.start) : c.version)}<small>${each ? e(c.version) : ranOf(c.batches)}</small></th>`).join('')}</tr></thead><tbody>${s.questions.map((q) => compareRow(q, cols)).join('')}</tbody></table></div>
 <p class="hint">点题目，看每条标准的结果。点成绩，看当时的回答和判分依据。</p>
 ${records}`
  );
}
// 每次评测一列，方便用 Excel 自己比。
function saveComparison() {
  const s = suite(),
    cols = columnsOf(
      batchesOf(s).filter((b) => b.agent.id === current(s).agent.id),
      true,
    );
  const rows = [
    ['题号', '题目', '编号', '标准', ...cols.flatMap((c) => [`${c.version} ${time(c.start)}`, '裁判的依据'])],
  ];
  for (const q of s.questions) {
    const runs = cols.map((c) => runsOf(q, c.batches)[0]);
    rows.push([
      ...[q.id, q.name, '', q.success],
      ...runs.flatMap((x) => [
        !x ? '没跑' : !x.r.grade ? '没判完' : x.r.grade.pass ? '及格' : '不及格',
        x && !x.same ? '当时用的是旧标准' : '',
      ]),
    ]);
    for (const { id, text } of indexedRules(q))
      rows.push([
        ...[q.id, q.name, id, text],
        ...runs.flatMap((x) => {
          const item = x?.same && x.r.grade?.items[id];
          return item ? [verdictWords[id[0]][item[0]], item[1]] : ['', ''];
        }),
      ]);
  }
  download(`评镜-对比表-${s.name}.csv`, csvText(rows), 'text/csv');
}

// —— 一道题 ——
function answersTab(q) {
  const context = extraContext(q);
  return (
    (context
      ? `<details class="context"><summary>前面已经定下的</summary><p class="pre">${e(q.context)}</p></details>`
      : '') +
    q.turns
      .map(
        (x, i) =>
          `<div class="turn"><div class="label"><span class="grow">用户说${q.turns.length > 1 ? ' · 第 ' + (i + 1) + ' 轮' : ''}</span>${iconBtn('copy', '复制', 'copy', i)}</div><div class="said pre">${e(x)}</div>${q.answers?.[i] ? `<div class="label">标准答案</div><div class="card md">${rich(q.answers[i])}</div>` : ''}</div>`,
      )
      .join('') +
    (q.answers?.some(Boolean)
      ? '<p class="hint">AI 不用答得一字不差，意思到了就行。</p>'
      : `<div class="notice">这道题还没有标准答案。${btn('edit', '去写', 'edit')}</div>`)
  );
}
function judgeRow(q) {
  if (scratch || !q.answers?.some(Boolean)) return '';
  const x = examOf(q),
    g = x?.r.grade;
  const text = !x
    ? '还没考过。先拿标准答案让裁判判一遍，判及格了，AI 的分数才可信。'
    : g.pass
      ? `${time(x.b.start)} 拿标准答案考过，判了及格。${g.quality.length ? '但挑出了小毛病 ' + g.quality.join('、') + '。' : ''}`
      : `${time(x.b.start)} 拿标准答案考，却判了不及格（${g.failed.join('、')}）。先改标准或答案，AI 的分数先别信。`;
  return `<div class="row foot"><b>裁判准不准</b><span class="sub grow">${text}</span>${x ? btn('evidence', '看判分', '', 'text', x.b.id + '@' + q.id) : ''}${g?.pass ? '' : btn('calibrate', '考一考裁判', 'check')}</div>`;
}
function scoringTab(q) {
  const runs = fair(runsOf(q)),
    misses = missesOf(runs);
  const line = ({ id, text }) => {
    const { why, from } = q.basis?.[text] || {},
      n = misses[id];
    return `<div class="row rule"><span class="tagid">${id}</span><div class="grow"><p>${e(text)}</p>${reasons && why ? `<p class="sub">为什么：${e(why)}</p>` : ''}${reasons && from ? `<p class="sub">出自：${e(from)}</p>` : ''}</div>${n ? tag(`${runs.length} 次里 ${n} 次${verdictWords[id[0]][+(id[0] !== 'M')]}`, id[0] === 'Q' ? 'warn' : 'bad') : ''}</div>`;
  };
  const refs = (q.refs || []).filter(([, url]) => /^https:\/\//.test(url));
  return (
    `<div class="split"><p class="lead">「必须做到」全做到，「绝对不能」一条没碰，就及格。</p><div class="flex">${q.basis ? btn('reasons', reasons ? '收起理由' : '看每条的理由', '', 'text') : ''}${btn('guide', '标准怎么来的', '', 'text')}</div></div>
 <div class="card">${Object.keys(ruleTypes)
   .map(
     (p) =>
       `<div class="row group"><b>${titles[p]}</b><span class="sub">${ruleHints[p]}</span></div>` +
       indexedRules(q)
         .filter((x) => x.id[0] === p)
         .map(line)
         .join(''),
   )
   .join('')}
 ${q.note ? `<div class="row foot"><b>判分时注意</b><span class="sub grow">${e(q.note)}</span></div>` : ''}${judgeRow(q)}</div>` +
    (runs.length ? `<p class="hint">右边的次数，是「${e(whoName(current(suite())))}」跑 ${runs.length} 次的情况。</p>` : '') +
    (refs.length
      ? `<p class="hint">业务原文：${refs.map(([name, url]) => `<a href="${e(url)}" target="_blank" rel="noreferrer">${e(name)}</a>`).join('　')}</p>`
      : '')
  );
}
function recordsTab(q, all) {
  if (!all.length)
    return `<div class="notice">这道题还没评测过。${btn('runOne', '现在评测', 'play')}</div>`;
  return `<div class="card">${all
    .map(({ b, r, same }) => {
      const g = r.grade,
        bad = g ? [...g.failed, ...g.quality] : [];
      return `<button type="button" class="row line" data-act="evidence" data-id="${b.id}@${e(q.id)}"><span class="when">${time(b.start)}</span><span class="grow">${e(whoName(b))}</span>${same ? '' : tag('旧标准')}${r.review?.flips.length ? tag('人改判过') : ''}${bad.length ? `<small>${bad.join('、')}</small>` : ''}${g ? tag(g.pass ? '及格' : '不及格', g.pass ? 'good' : 'bad') : tag(doing[r.state] || '没判完', live(b) ? 'live' : '')}${ico('arrow', 14)}</button>`;
    })
    .join('')}</div><p class="hint">点一行，看 AI 当时怎么答的、裁判为什么这么判。</p>`;
}
function questionPage() {
  const s = suite(),
    q = question(),
    x = levelFor(q),
    all = runsOf(
      q,
      batchesOf(s).filter((b) => !isExam(b)),
    ),
    at = scratch ? Math.min(tab, 1) : tab;
  const more = menu('更多', [btn('flow', '看流程图', 'list'), btn('remove', '删掉这道题', 'close', 'danger')]);
  const tools = scratch
    ? btn('edit', '编辑', 'edit') + more
    : btn('exportOne', '分享', 'share') +
      btn('edit', '编辑', 'edit') +
      more +
      btn('runOne', '评测这道题', 'play', 'primary');
  return (
    bar([s.name, q.id], tools) +
    (scratch
      ? `<div class="notice split"><span>这是 AI 刚出的题，还没保存。标准答案要你来补。</span><span class="flex">${btn('discard', '不要了')}${btn('commit', '保存这套题', 'check', 'primary')}</span></div>`
      : '') +
    `<div class="tile">${e(q.id)}</div><div class="title"><h1>${e(q.name)}</h1>${scratch ? '' : `<span title="${x.hint}">${tag(x.name, x.tone)}</span>`}</div><p class="lead">${e(q.success)}</p>
 ${tabs('tab', ['题目和答案', '怎么打分', ...(scratch ? [] : ['评测记录 · ' + all.length])], at)}
 <div class="panel">${[() => answersTab(q), () => scoringTab(q), () => recordsTab(q, all)][at]()}</div>`
  );
}
function map(qs, q) {
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const t = (x, y, s, c = '') => `<text x="${x}" y="${y}" text-anchor="middle" class="${c}">${e(s)}</text>`;
  const line = (x, y, X, Y) =>
    `<path d="M${x} ${y} L${X} ${Y}" stroke="#b5b5b5" stroke-width="1.5" marker-end="url(#arrow)"/>`;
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
  return `<svg class="map" viewBox="0 0 330 ${y + 71}"><defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#b5b5b5"/></marker></defs>${s}</svg>`;
}
function showFlow() {
  const s = suite(),
    q = question(),
    flows = unique(s.questions.map((t) => JSON.stringify([t.scenario, t.flow]))),
    list = s.questions.filter((t) => sameFlow(t, q));
  modal(
    '流程图',
    `${flows.length > 1 ? select('flowPick', flows.map((f) => [f, unique(JSON.parse(f)).join(' / ')]), JSON.stringify([q.scenario, q.flow]), '选流程') : ''}<p class="hint">往下是主线，往右是分支。点一格，看那道题。</p>${map(list, q)}`,
    btn('svg', '下载图片', 'down') + (scratch ? '' : btn('runFlow', `评测这条流程 · ${list.length} 道`, 'play', 'primary')),
  );
}
function showGuide() {
  modal('评分标准怎么看、怎么来的', `<div class="md guide">${guideHTML(question())}</div>`);
}
// 拿标准答案考裁判，最近一次还算数的结果。题目、标准或标准答案改过，就要重考。
function examOf(q) {
  return fair(runsOf(q, batchesOf(suite()).filter(isExam))).find((x) => !x.r.outdated);
}
function showCalibrate() {
  const all = suite().questions.filter((q) => q.answers?.some(Boolean)),
    left = all.filter((q) => !examOf(q)).length;
  modal(
    '考一考裁判',
    `<p>把标准答案当成 AI 的回答，交给裁判判一遍。应该判及格。不及格，说明题目、标准或答案有问题，要先改。</p>
 <label class="field">考哪些题${select(
   'examScope',
   [
     ['one', '只考这道：' + question().id],
     ...(left ? [['left', `还没考过的 ${left} 道`]] : []),
     ['all', `整套 ${all.length} 道`],
   ],
   'one',
 )}</label><p class="hint">每道题调用一次 ${e(state.engine)}，会用掉一点额度。</p>`,
    btn('close', '取消') + btn('startExam', '开始', 'play', 'primary'),
  );
}
// 分享时附上的真实判分：每道题取最近一次、标准和现在一样的那次。
async function latestRuns(s) {
  const picks = s.questions.flatMap((q) => {
    const hit = fair(runsOf(q))[0];
    return hit ? [[q.id, hit.b.id]] : [];
  });
  const details = await Promise.all(unique(picks.map(([, id]) => id)).map((id) => api('detail', { id })));
  return Object.fromEntries(
    picks.map(([key, id]) => {
      const b = details.find((x) => x.id === id),
        r = b.rows.find((x) => x.id === key);
      return [key, { label: whoName(b), at: b.start, answers: r.answers, grade: r.grade }];
    }),
  );
}
function showExport(one = false) {
  const s = suite(),
    q = question(),
    qs = one ? [q] : s.questions,
    ran = qs.filter((t) => fair(runsOf(t)).length).length,
    scenes = unique(s.questions.map((t) => t.scenario));
  modal(
    one ? '分享这道题' : '分享整套题',
    `<label class="field">做成什么${select(
      'exportType',
      [
        ['html', '网页 · 双击就能看，适合发给别人'],
        ['csv', '表格 · 用 Excel 打开，适合逐条打分'],
      ],
      'html',
    )}</label>
 <label class="field">放什么${select(
   'exportFull',
   [
     ['1', '题目、标准答案、怎么打分'],
     ['', '只放题目 · 发给别人答题时用'],
   ],
   '1',
 )}</label>
 ${
   one || scenes.length < 2
     ? `<input type="hidden" id="exportScene" value="${one ? 'q:' + e(q.id) : ''}">`
     : `<label class="field">哪些题${select('exportScene', [['', `整套 ${qs.length} 道`], ...scenes.map((x) => ['s:' + x, x])], '')}</label>`
 }
 ${ran ? `<label class="check"><input id="exportRuns" type="checkbox" checked>带上最近一次真实判分当例子${one ? '' : `（${ran} 道题有）`}</label>` : ''}
 ${qs.some((t) => t.refs?.length) ? '<label class="check"><input id="exportLinks" type="checkbox">带上业务原文链接（可能是内部文档）</label>' : ''}
 <p class="hint">「出自哪里」可能提到业务文档，发给外人前先看一眼。文件里没有密钥和内部调用记录。</p>`,
    btn('close', '取消') + btn('saveExport', '下载文件', 'down', 'primary'),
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
  toast('已下载，可以直接发给别人');
}

// —— 接入 AI ——
function agentsPage() {
  const kinds = { chat: 'OpenAI 兼容接口', json: 'HTTP 接口' };
  const rows = state.agents.map((a) => {
    const chips = a.endpoint
      ? [kinds[a.kind], a.model, new URL(a.endpoint).host]
      : a.id === 'yunfan'
        ? ['直接跑云帆的源码']
        : ['一段指令'];
    return `<div class="row agent"><span class="tile small">${ico('bot', 18)}</span><div class="grow"><div class="flex"><b>${e(a.name)}</b>${a.ready === false ? tag('要补密钥', 'warn') : tag('可用', 'good')}</div><div class="chips">${chips
      .filter(Boolean)
      .map((x) => `<span class="chip">${e(x)}</span>`)
      .join('')}</div></div>${a.endpoint ? btn('editConnection', '编辑', '', '', a.id) : ''}${btn('runAgent', '评测它', 'play', '', a.id)}</div>`;
  });
  return (
    bar(['接入 AI'], btn('connect', '接入一个 AI', 'plus', 'primary')) +
    `<div class="title"><h1>接入 AI</h1></div><p class="lead">把要评测的 AI 接进来，发起评测时就能选它。</p>
 <h2>已经接入</h2><div class="card">${rows.join('')}<div class="row foot"><b>裁判</b><span class="sub grow">${e(state.engine)}，负责出题和判分</span>${tag(auth ? '可用' : '没连上', auth ? 'good' : 'warn')}</div></div>`
  );
}
function connection(a = {}) {
  modal(
    a.id ? '编辑接入' : '接入一个 AI',
    `<label class="field">怎么接${select(
      'protocol',
      [
        ['chat', 'OpenAI 兼容接口 · 有接口地址和模型名'],
        ['json', 'HTTP 接口 · 你自己的服务'],
        ...(a.id ? [] : [['prompt', '只有一段指令 · 让模型照着演']]),
      ],
      a.kind || 'chat',
    )}</label>` +
      field('名字', 'remoteName', a.name, 0, '例如 产品助理') +
      `<div id="promptField">${field('指令', 'agentPrompt', '', 8, '写清它的任务、规矩和输出要求')}</div>
 <div id="linkFields">${field('接口地址', 'endpoint', a.endpoint)}
 <div id="modelField">${field('模型名', 'remoteModel', a.model)}</div>
 <div id="pathField">${field('回答在哪个字段', 'answerPath', a.kind === 'json' ? a.path : 'answer', 0, 'data.answer')}<p class="hint">每轮会发 input（这一轮说的话）、messages（全部对话）和 sessionId。返回例子 <code>{"answer":"回答内容"}</code></p></div>
 <label class="field">密钥，没有就不填<input id="remoteToken" type="password" autocomplete="off" placeholder="${a.requiresToken && a.ready ? '不填就用原来的' : ''}"></label>
 ${a.requiresToken ? '<label class="check"><input type="checkbox" id="clearSecret">不再需要密钥</label>' : ''}
 <p class="hint">密钥只留在内存里，重启后要重新填。</p></div><p class="pre" id="probeResult"></p>`,
    btn('probe', '试一下能不能连', '', '', a.id) + btn('saveConnection', '保存', 'check', 'primary', a.id),
  );
  protocolFields();
}
function protocolFields() {
  const kind = $('protocol').value;
  $('promptField').hidden = kind !== 'prompt';
  $('linkFields').hidden = dlg.querySelector('[data-act=probe]').hidden = kind === 'prompt';
  $('modelField').hidden = kind !== 'chat';
  $('pathField').hidden = kind !== 'json';
  $('endpoint').placeholder =
    kind === 'chat' ? 'https://example.com/v1/chat/completions' : 'http://127.0.0.1:8000/chat';
}

// —— 搜索 ——
function searchRules() {
  modal(
    '搜题目和标准',
    '<input type="search" id="ruleSearch" aria-label="搜题目和标准" placeholder="输入题号或关键词，如 A2、85%"><div id="ruleHits"></div>',
  );
  showRuleHits();
  $('ruleSearch').focus();
}
function showRuleHits() {
  const hits = matchingRules(suite().questions, $('ruleSearch').value);
  $('ruleHits').innerHTML =
    `<p class="hint">${$('ruleSearch').value.trim() ? `找到 ${hits.length} 条` : `一共 ${hits.length} 条标准`}</p>` +
    hits
      .map(
        ({ q, id, text }) =>
          `<button type="button" data-act="ruleHit" data-id="${e(q.id)}" class="row line"><span class="tagid">${id}</span><span class="grow"><small>${e(q.id + ' ' + q.name)}</small>${e(text)}</span></button>`,
      )
      .join('');
}

// —— 编辑题目 ——
let proposal,
  ruleUndo,
  originalEdit,
  savingRules = false;
function rulePanel(q) {
  return `<section id="rulePanel"><div class="split section"><h2>怎么打分</h2><div class="flex">${btn('undoRule', '撤销', 'back', 'text')}${btn('toggleAI', '让 AI 帮忙改标准', 'spark')}</div></div>
 ${Object.entries(ruleTypes)
   .map(
     ([p, k]) =>
       `<section class="ruleblock"><div class="split"><div class="flex"><b>${titles[p]}</b><small>${ruleHints[p]}</small></div>${btn('newRule', '加一条', 'plus', 'text', k)}</div><div id="group-${k}"></div></section>`,
   )
   .join('')}
 ${field('判分时注意，可不填', 'enote', q.note, 2)}</section>`;
}
function aiPanel(q) {
  return `<section id="rail"><h2>让 AI 帮忙改标准</h2><p class="hint">它会找出漏的、重复的、说不清的。你逐条挑，再采纳。</p>
 <label class="field">改哪些<select id="ruleScope"></select></label>
 ${field('你的要求，可不填', 'ruleRequest', '', 3, '例如，把一条里的几件事拆开')}
 <div class="flex gap prompts">${['检查有没有漏', '拆开复合的', '整题重写'].map((x, i) => btn('preset', x, '', 'chip', i)).join('')}</div>
 ${!scratch && !q.fresh ? '<label class="check"><input type="checkbox" id="useEvidence">参考最近 3 次的判分依据</label>' : ''}
 <div class="flex gap">${btn('reviewRules', '看看建议', 'spark', 'primary')}${btn('stopReview', '停止')}</div>
 <p class="hint">会用掉一点 ${e(state.engine)} 的额度。</p>
 <div id="advice" aria-live="polite"></div></section>`;
}
function renderRuleLines(q) {
  for (const [p, k] of Object.entries(ruleTypes)) {
    const list = q[k].length ? q[k] : [''];
    $('group-' + k).innerHTML = list
      .map((t, i) => {
        const id = p + (i + 1);
        return `<div class="editline"><label for="rule-${id}" class="tagid">${id}</label><textarea rows="2" id="rule-${id}" aria-label="${id} ${titles[p]}" placeholder="能用有或没有来回答的一句话">${e(t)}</textarea><input class="why" aria-label="${id} 为什么有这条" placeholder="为什么有这条，可不填" value="${e(q.basis?.[t]?.why)}"><input class="from" aria-label="${id} 出自哪里" placeholder="出自哪里，可不填" value="${e(q.basis?.[t]?.from)}"><button type="button" class="text danger" data-act="removeRule" data-id="${id}" aria-label="删除 ${id}" ${list.length === 1 ? 'disabled title="每类至少保留一条"' : ''}>删除</button></div>`;
      })
      .join('');
    document.querySelector('#rulePanel [data-id="' + k + '"]').disabled = list.length >= 16;
  }
  $('esuccess').value = q.success || '';
  $('enote').value = q.note || '';
  $('ruleScope').innerHTML =
    opt('', '全部标准', '') +
    indexedRules(q)
      .map(({ id }) => opt(id, '只改 ' + id + ' · ' + titles[id[0]], ''))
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
    `<div class="border"><b>${changes.length} 条建议</b><p class="pre">${e(summary)}</p>
 ${$('useEvidence')?.checked ? `<p class="hint">参考了 ${evidenceCount} 次判分</p>` : ''}</div>` +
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
      ? `<div class="split applyRow">${btn('chooseAdvice', '全选', '', 'text')}${btn('applyAdvice', '采纳所选', 'check', 'primary')}</div>`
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
  if (!q.turns.some(Boolean)) throw Error('请先写用户说的话');
  const focus = $('ruleScope').value;
  if (focus && !indexedRules(q).some((x) => x.id === focus)) throw Error('请先写这条标准，或选全部标准');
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
    throw Error('草稿改过了，请重新看建议');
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
    `<div class="notice">采纳了 ${selected.length} 条。看一眼左边的草稿，再点保存。</div>`;
}
function edit(q, target = '') {
  editor = structuredClone(q);
  ruleUndo = null;
  proposal = null;
  const turns = q.turns
    .map(
      (text, i) =>
        `<div class="editline"><small>${i + 1}</small><div class="grow"><textarea rows="3" class="ask" aria-label="用户说的话" placeholder="用户说的话">${e(text)}</textarea><textarea rows="3" class="key" aria-label="标准答案" placeholder="标准答案，可以晚点再写。只给人对照，裁判看不到">${e(q.answers?.[i])}</textarea></div>${iconBtn('minus', '删掉这一轮', 'close')}</div>`,
    )
    .join('');
  const branch =
    q.branch === '主线'
      ? '<input readonly id="ebranch" value="主线">'
      : select(
          'ebranch',
          [
            ['是', '是'],
            ['否', '否'],
          ],
          q.branch,
        );
  modal(
    q.fresh ? '加一道题' : '编辑 ' + q.id,
    `<div class="ruleLayout"><div id="draftArea">
 ${field('题目名字', 'ename', q.name)}${field('这道题要做到什么', 'esuccess', q.success, 2)}
 <div class="split section"><h2>题目和标准答案</h2>${btn('addline', '加一轮', 'plus', 'text', 'turns')}</div><div id="group-turns">${turns}</div>
 ${field('前面已经定下的，可不填', 'ectx', q.context, 3)}
 ${rulePanel(q)}
 <details class="more" ${q.fresh ? 'open' : ''}><summary>题号、场景和流程位置</summary>
 <div class="pair"><label class="field">题号<input id="eid" value="${e(q.id)}" ${q.fresh ? '' : 'readonly'}></label><label class="field">AI 要做的事${select('emode', Object.entries(types), q.mode)}</label>
 ${field('场景，同场景的题会一起改', 'escene', q.scenario)}${field('流程，同流程的题会一起改', 'eflow', q.flow)}
 ${field('走到哪一步', 'enode', q.node)}<label class="field">分支方向${branch}</label>
 ${field('这时怎么做', 'eaction', q.action)}${field('做完去哪', 'ejoin', q.rejoin)}</div></details>
 </div>${aiPanel(q)}</div>`,
    btn('close', '取消') + btn('saveQ', scratch ? '改好了' : '保存', 'check', 'primary'),
    'ruleEditor',
  );
  $('rail').querySelector('[data-act=stopReview]').hidden = true;
  renderRuleLines(q);
  originalEdit = JSON.stringify(readQuestion());
  if (target) focusRule(target);
}
function discardEdit() {
  return (
    !dlg.classList.contains('ruleEditor') ||
    JSON.stringify(readQuestion()) === originalEdit ||
    confirm('改动还没保存，确定不要了吗？')
  );
}
dlg.addEventListener('cancel', (evt) => {
  if (savingRules || !discardEdit()) evt.preventDefault();
});
async function persist(s) {
  if (scratch) {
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
  if (q.turns.some((t) => !t) || q.turns.length > 16) throw Error('用户说的话要写 1～16 轮，不能空着');
  if (!/^[A-Z][A-Z0-9_-]{0,11}$/.test(q.id)) throw Error('题号需以大写字母开头，最长 12 位');
  if (!q.name || !q.flow || !q.scenario || !q.node || !q.success || !q.action || !q.rejoin)
    throw Error('题目名字、要做到什么、场景和流程位置都要填');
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

// —— 发起评测 ——
// 默认接着现在看的版本跑，成绩才会算在一起。换了 AI，就沿用它上次的版本名。
const lastVersion = (id) => {
  const now = current(suite()),
    b = now?.agent.id === id ? now : state.batches.find((t) => t.agent.id === id);
  return b ? b.version.replace(' · ' + b.model, '') : 'v1';
};
function viaField() {
  const list = $('agent').value === 'yunfan' ? state.agents.filter((a) => a.kind === 'chat') : [];
  $('viaField').innerHTML = list.length
    ? `<label class="field">云帆用哪个模型写${select('via', [['', state.engine], ...list.map((a) => [a.id, a.name + ' · ' + a.model])], '')}</label><p class="hint">选你平时真正用的那个，测出来的才是用户看到的效果。</p>`
    : '';
}
function showRun({ ids, agent = state.agents[0].id, repeat = '1' } = {}) {
  if (scratch) throw Error('请先保存这套新题');
  const s = suite(),
    scenes = unique(s.questions.map((q) => q.scenario));
  modal(
    '发起评测',
    `<div class="pair"><label class="field">评测谁${select(
      'agent',
      state.agents.map((a) => [a.id, a.name]),
      agent,
    )}</label>${field('版本名，改过提示词或模型就换一个', 'version', lastVersion(agent))}</div><div id="viaField"></div>
 <label class="field">每道题跑几次${select(
   'repeat',
   [
     ['1', '1 次 · 先看看'],
     ['2', '2 次'],
     ['3', '3 次 · 才能下结论'],
   ],
   repeat,
 )}</label>
 <details class="more" id="chooseBox"><summary id="chosen"></summary><div class="flex gap">${btn('pick', '全选', '', 'text', 1)}${btn('pick', '全不选', '', 'text', 0)}</div><div id="choose">${scenes
   .map(
     (scene) =>
       (scenes.length > 1 ? `<div class="label">${e(scene)}</div>` : '') +
       s.questions
         .filter((q) => q.scenario === scene)
         .map(
           (q) =>
             `<label class="check"><input type="checkbox" value="${e(q.id)}" ${!ids || ids.includes(q.id) ? 'checked' : ''}><span class="tagid">${e(q.id)}</span>${e(q.name)}</label>`,
         )
         .join(''),
   )
   .join('')}</div></details><p class="hint" id="runNotice"></p>`,
    `<small id="tally"></small>` + btn('close', '取消') + btn('start', '开始', 'play', 'primary'),
  );
  viaField();
  runNotice();
  tally();
}
const chosen = () => [...dlg.querySelectorAll('#choose input:checked')].map((t) => t.value);
function tally() {
  const ids = chosen(),
    all = suite().questions.length;
  $('chosen').textContent =
    '评测哪些题：' +
    (ids.length === all ? `全部 ${all} 道` : ids.length < 5 ? ids.join('、') || '还没选' : ids.length + ' 道');
  $('tally').textContent = `一共作答 ${ids.length * Number($('repeat').value)} 次`;
}
function runNotice() {
  const a = state.agents.find((t) => t.id === $('agent').value),
    out = a.endpoint || $('via')?.value;
  $('runNotice').textContent =
    (a.ready === false ? '请先到「接入 AI」补上密钥。' : '') +
    (out
      ? `题目和背景会发给${a.endpoint ? ' ' + new URL(a.endpoint).host : '你选的接口'}，可能收费。判分用 ${state.engine}。`
      : `作答和判分都用 ${state.engine}，会用掉它的额度。`);
}

// —— 分享某一次评测 ——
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
  const control = !['done', 'stopped', 'error'].includes(detail.r.state)
    ? '<p class="hint">等这道题跑完再生成链接。</p>'
    : addresses.length
      ? `<div class="flex gap">${select(
          'shareHost',
          addresses.map((ip) => [ip, ip]),
          addresses[0],
          '本机地址',
        )}${btn('openLink', '生成 1 小时链接', 'open')}</div>`
      : '<p class="hint">没找到局域网地址，请直接下载网页。</p>';
  target.innerHTML = `<details class="more" ${active.length ? 'open' : ''}><summary>同一个网络里的人，可以用链接看${active.length ? ' · ' + active.length + ' 条有效' : ''}</summary>
 <p class="hint">只在信得过的网络里用。拿到链接的人都能看这一题，1 小时后失效，也可以马上撤销。</p>${control}
 ${active.map((l) => `<div class="linkbox"><input aria-label="分享链接" readonly value="${e(l.url)}"><small>${new Date(l.expires).toLocaleTimeString()} 失效${l.raw ? '，含原始记录' : ''}</small>${btn('copyLink', '复制', 'copy', '', l.token)}${btn('revokeLink', '撤销', '', 'text danger', l.token)}</div>`).join('')}</details>`;
}
async function sharePanel(i) {
  shareTab = i;
  linksInfo = null;
  modal(
    '分享这次评测 · ' + detail.q.id,
    `<p>里面有题目、AI 的回答、标准答案和每条判分依据。</p>
 <label class="check"><input id="shareRaw" type="checkbox">带上每一步的原始输入和输出（可能有内部提示词）</label>
 <div id="linkArea"></div><iframe id="shareFrame" sandbox="" title="预览"></iframe>`,
    btn('backToLog', '返回', 'back') +
      '<small id="shareMsg" role="status"></small>' +
      btn('exportPng', '下载图片', 'down') +
      btn('downloadPage', '下载网页', 'down', 'primary'),
    'drawer sharePanel',
  );
  refreshPreview();
  const box = $('linkArea');
  try {
    const result = await api('share-info');
    if (box.isConnected) {
      linksInfo = result;
      renderLinks();
    }
  } catch {
    if (box.isConnected) box.textContent = '链接分享暂时不能用，可以下载网页。';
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
          '同一个网络里拿到链接的人，1 小时内都能看这一题。' +
            (raw ? '里面有原始输入和输出。' : '') +
            '确定生成吗？',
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

// —— 看某一次评测 ——
// 跳到 AI 回答里的那一行，或者报错的那一步。
function locate(anchor) {
  const [kind, n, line] = anchor.split('-');
  inspect(kind === 'trace' ? 2 : 1);
  let target = kind === 'trace' ? dlg.querySelectorAll('.trace details')[Number(n) - 1] : $('log-answer-' + n);
  if (!target) return;
  if (kind === 'trace') target.open = true;
  else if (line) {
    target.className = 'pre card md';
    target.innerHTML = detail.r.answers[n - 1]
      .split('\n')
      .map((text, i) => (i + 1 === Number(line) ? '<mark>' + e(text) + '</mark>' : e(text)))
      .join('\n');
    target = target.querySelector('mark');
  }
  target.scrollIntoView({ block: line || kind === 'trace' ? 'center' : 'start' });
}
async function saveReview(flips) {
  const { b, r } = detail;
  await api('review', { id: b.id, qid: r.id, flips });
  await sync();
  render();
  await openDetail(r.id, 0, b.id);
}
function verdictTab() {
  const { b, r, q } = detail,
    g = r.grade,
    { rules, issues } = singleReport(detail),
    flips = r.review?.flips || [],
    tones = { red: 'bad', amber: 'warn', green: 'good', muted: '' };
  const errors = issues
    .filter((x) => !x.rule)
    .map(
      (x) =>
        `<div class="notice split"><span><b>这里出错了　</b>${e(x.reason)}</span>${x.anchor.startsWith('trace-') ? btn('locate', '看那一步', '', 'text', x.anchor) : ''}</div>`,
    )
    .join('');
  if (!g) return errors || `<div class="notice">${doing[r.state] || '还没判完'}。</div>`;
  const line = (x) =>
    `<div class="row rule"><span class="tagid">${x.id}</span><div class="grow"><p>${e(x.rule)}</p><p class="sub">依据：${e(x.evidence)}</p><div class="links">${x.location?.anchor.startsWith('answer-') ? btn('locate', x.location.line ? '看原文' : '看回答', '', 'text', x.location.anchor) : ''}${isExam(b) ? '' : btn('flip', flips.includes(x.id) ? '撤回改判' : '判错了', '', 'text', x.id)}</div></div>${tag(x.verdict, tones[x.tone])}</div>`;
  const bad = rules.filter((x) => x.bad),
    good = rules.filter((x) => !x.bad);
  const review = !r.review
    ? '还没人核对过。哪条判错了，点那条的「判错了」，成绩会马上重算。'
    : flips.length
      ? `人核对过，改判了 ${flips.join('、')}。成绩按改判后算。`
      : '人核对过，都判对了。';
  return `${errors}<p class="lead">${e(explainGrade(g))}</p>
 ${bad.length ? `<h2>有问题的 ${bad.length} 条</h2><div class="card">${bad.map(line).join('')}</div>` : ''}
 <details class="more" ${bad.length ? '' : 'open'}><summary>没问题的 ${good.length} 条</summary><div class="card quiet">${good.map(line).join('')}</div></details>
 ${isExam(b) ? '' : `<div class="notice split"><span>${review}</span>${r.review ? '' : btn('agree', '都判对了', 'check')}</div>`}
 ${q.note ? `<p class="hint">判分时注意：${e(q.note)}</p>` : ''}`;
}
function versusTab() {
  const { r, q } = detail,
    paired = q.answers?.some(Boolean);
  return `${q.context ? `<details class="context"><summary>前面已经定下的</summary><p class="pre">${e(q.context)}</p></details>` : ''}${q.turns
    .map((t, j) => {
      const reply = `<div><div class="label">AI 的回答</div><div class="card md" id="log-answer-${j + 1}">${rich(r.answers[j] || '还没回答')}</div></div>`;
      return `<div class="turn"><div class="label">用户说${q.turns.length > 1 ? ' · 第 ' + (j + 1) + ' 轮' : ''}</div><div class="said pre">${e(t)}</div>${paired ? `<div class="versus">${reply}<div><div class="label">标准答案</div><div class="card md">${rich(q.answers[j] || '这一轮没写')}</div></div></div>` : reply}</div>`;
    })
    .join('')}<p class="hint">意思到了就算对。标准答案只给人看，裁判只看评分标准。</p>`;
}
function traceTab() {
  const { b, r } = detail;
  const steps = r.trace
    .map(
      (t, j) =>
        `<details class="${t.status === 'error' ? 'err' : ''}"><summary><span class="grow">${j + 1}　${e(t.title)}</span><small>${t.status === 'running' ? '进行中' : t.ms ? ms(t.ms) : ''}</small></summary>${t.usage ? `<small>输入 ${t.usage.input} tokens，输出 ${t.usage.output}</small>` : ''}${t.input ? `<div class="label">输入</div><pre>${e(t.input)}</pre>` : ''}${t.output ? `<div class="label">输出</div><pre>${e(t.output)}</pre>` : ''}</details>`,
    )
    .join('');
  return `${b.legacy ? '<div class="notice">这是早期记录，只留下了对话。</div>' : ''}<div class="trace">${steps || '<p class="hint">还没有记录。</p>'}</div>`;
}
function inspect(i) {
  const { b, r, q } = detail,
    g = r.grade;
  modal(
    q.id + '　' + q.name,
    `<div class="flex meta">${g ? tag(g.pass ? '及格' : '不及格', g.pass ? 'good' : 'bad') : tag(doing[r.state] || '没判完', live(b) ? 'live' : 'warn')}<span class="sub">${e(isExam(b) ? '拿标准答案考裁判' : whoName(b))} · ${time(b.start)}${r.duration ? ' · 用时 ' + ms(r.duration) : ''}</span></div>
 ${tabs('detail', ['为什么这么判', '对照标准答案', '每一步 · ' + r.trace.length], i)}
 <div class="panel">${[verdictTab, versusTab, traceTab][i]()}</div>`,
    menu(
      '下载',
      [
        r.answers.length && btn('answer', 'AI 的回答', 'down'),
        r.generated && q.mode === 'draft' && btn('prd', '写好的 PRD', 'down'),
        btn('traceJSON', '每一步的记录', 'down'),
      ],
      'down',
      'up',
    ) +
      (live(b) ? btn('refreshDetail', '刷新', '', '', i) : '') +
      btn('share', '分享这次评测', 'share', 'primary', i),
    'drawer' + (i === 1 && q.answers?.some(Boolean) ? ' wide' : ''),
  );
}
async function openDetail(id, i, batchId) {
  const b = await api('detail', { id: batchId });
  detail = { b, q: b.suite.questions.find((q) => q.id === id), r: b.rows.find((r) => r.id === id) };
  inspect(i);
}
async function reportFile(id) {
  const b = await api('detail', { id }),
    done = b.rows.filter((r) => r.grade);
  const out = [
    '# ' + b.suite.name + ' · ' + whoName(b),
    `${new Date(b.start).toLocaleString()}　模型 ${b.model}　题集第 ${b.suite.rev} 版`,
    `判完 ${done.length} / ${b.rows.length} 道，及格 ${done.filter((r) => r.grade.pass).length} 道。`,
  ];
  for (const r of b.rows) {
    const q = b.suite.questions.find((t) => t.id === r.id);
    out.push(`## ${r.id} ${q.name}`, r.grade ? explainGrade(r.grade) : r.error || '没判完', q.success);
    out.push(
      indexedRules(q)
        .map((x) => {
          const v = r.grade?.items[x.id];
          return `- ${x.id} ${x.text}${v ? `　**${verdictWords[x.id[0]][v[0]]}**　${v[1]}` : ''}`;
        })
        .join('\n'),
    );
    q.turns.forEach((t, n) => out.push(`### 第 ${n + 1} 轮`, t, r.answers[n] || '没有回答'));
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
  if (dlg.open && $('err') && !$('err').hidden) $('err').textContent = err.message;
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
  if (a === 'fold') return document.body.classList.toggle('folded');
  if (a === 'tab') {
    tab = +id;
    return render();
  }
  if (a === 'reasons') {
    reasons = !reasons;
    return render();
  }
  if (a === 'each') {
    each = !!+id;
    return render();
  }
  if (a === 'expand') {
    const key = 'row:' + id;
    if (!opened.delete(key)) opened.add(key);
    return render();
  }
  if (a === 'allRecords') {
    allRecords = true;
    return render();
  }
  if (a === 'report') return reportFile(id);
  if (['trace', 'evidence', 'output'].includes(a)) {
    const [b, r] = id.split('@');
    return openDetail(r, a === 'trace' ? 2 : a === 'output' ? 1 : 0, b);
  }
  if (a === 'csv') return saveComparison();
  if (a === 'locate') return locate(id);
  if (a === 'detail') return inspect(+id);
  if (a === 'agree') return saveReview([]);
  if (a === 'flip') {
    const flips = detail.r.review?.flips || [];
    return saveReview(flips.includes(id) ? flips.filter((k) => k !== id) : [...flips, id]);
  }
  if (a === 'share') return sharePanel(+id);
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
  if (a === 'run') return showRun();
  if (a === 'runOne') return showRun({ ids: [question().id] });
  if (a === 'runAgent') return showRun({ agent: id });
  if (a === 'runFlow')
    return showRun({ ids: suite().questions.filter((t) => sameFlow(t, question())).map((t) => t.id) });
  if (a === 'runShort')
    return showRun({
      ids: suite()
        .questions.filter((q) => [levels.few, levels.none].includes(levelFor(q)))
        .map((q) => q.id),
      agent: current(suite()).agent.id,
      repeat: '3',
    });
  if (a === 'pick') {
    dlg.querySelectorAll('#choose input').forEach((x) => (x.checked = !!+id));
    return tally();
  }
  if (a === 'start') {
    const s = suite(),
      ids = chosen();
    if (!ids.length) throw Error('至少选一道题');
    el.disabled = true;
    try {
      await api('run', {
        repeat: Number($('repeat').value),
        agent: $('agent').value,
        via: $('via')?.value || undefined,
        endpoint: state.agents.find((t) => t.id === $('agent').value)?.endpoint,
        version: $('version').value,
        ids,
        suite: s.id,
        rev: s.rev,
      });
      dlg.close();
      await sync();
      goto('scores');
    } finally {
      el.disabled = false;
    }
    return;
  }
  if (['resume', 'stop', 'retryPF'].includes(a)) {
    if (a === 'stop' && !confirm('停下这次评测？已经判完的会留着。')) return;
    await api(a, { id });
    await sync();
    return render();
  }
  if (a === 'connect') return connection();
  if (a === 'editConnection') return connection(state.agents.find((t) => t.id === id));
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
    if (!data.name.trim()) throw Error('请给它起个名字');
    if (data.kind === 'prompt') {
      await api('profile', { name: data.name, prompt: $('agentPrompt').value });
      dlg.close();
      await sync();
      return render();
    }
    if (data.clearToken && data.token) throw Error('填密钥，或者选不再需要密钥，只能选一个');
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
        result.textContent = '连上了。它回答：' + res.reply;
        return;
      }
      $('remoteToken').value = '';
      dlg.close();
      await sync();
      render();
      toast('接好了，发起评测时可以选它');
    } catch (err) {
      result.textContent = '';
      if (result.isConnected && dlg.open) throw err;
    } finally {
      fields.forEach((x) => (x.disabled = false));
    }
    return;
  }
  if (a === 'flow') return showFlow();
  if (a === 'svg') return flowSVG();
  if (a === 'choose') {
    qid = id;
    if (dlg.open) dlg.close();
    return goto('question');
  }
  if (a === 'copy') {
    await navigator.clipboard.writeText(question().turns[+id]);
    return toast('已复制');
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
        .filter((q) => (pick === 'one' ? q.id === question().id : pick === 'all' || !examOf(q)))
        .map((q) => q.id);
    await api('calibrate', { suite: s.id, rev: s.rev, ids });
    dlg.close();
    await sync();
    return goto('scores');
  }
  if (a === 'saveExport') return saveExport();
  if (a === 'findRules') return searchRules();
  if (a === 'ruleHit') {
    qid = id;
    tab = 1;
    dlg.close();
    return goto('question');
  }
  if (a === 'toggleAI') {
    dlg.classList.toggle('withAI');
    if (dlg.classList.contains('withAI')) $('ruleRequest').focus();
    return;
  }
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
      throw Error('勾选的建议还没采纳。先采纳，或取消勾选');
    if (!editor.fresh && JSON.stringify(readQuestion()) === originalEdit) return dlg.close();
    savingRules = true;
    const panel = dlg.querySelector('.ruleLayout');
    panel.inert = true;
    el.disabled = true;
    try {
      await editSave();
      toast(scratch ? '改好了，记得保存这套题' : '已保存');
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
    if ($('group-turns').children.length >= 16) throw Error('最多 16 轮');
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
          ? '这是主线题。删掉它，「' + q.flow + '」这条流程的题会一起删掉。以前的成绩会留着。确定吗？'
          : '删掉这道题？以前的成绩会留着。',
      )
    )
      return;
    s.questions = s.questions.filter((t) => (q.branch === '主线' ? !sameFlow(t, q) : t.id !== q.id));
    if (!s.questions.length) throw Error('至少要留一道题');
    qid = (
      s.questions.find((t) => sameFlow(t, q)) ||
      s.questions.find((t) => t.scenario === q.scenario) ||
      s.questions[0]
    ).id;
    return persist(s);
  }
  if (a === 'new')
    return modal(
      '让 AI 出一套新题',
      field('粘贴产品资料、业务场景或 PRD', 'source', '', 10, 'AI 要帮用户做什么、能做到什么程度、有哪些规矩') +
        `<div class="gap"><input id="file" type="file" aria-label="从文件读取" accept=".md,.txt,.csv,.json"></div><label class="field">出几个场景${select(
          'count',
          [
            ['2', '2 个场景'],
            ['1', '1 个场景'],
          ],
          '2',
        )}</label><p class="hint">每个场景出 3～5 道题，带评分标准。先看再存，不会动原来的题。资料会发给 ${e(state.engine)}，最多 45,000 字。</p>`,
      btn('close', '取消') + btn('generate', '出题', 'spark', 'primary'),
    );
  if (a === 'generate')
    return loading(el, async (signal) => {
      const s = await api('generate', { source: $('source').value, n: $('count').value }, signal);
      scratch = s;
      qid = s.questions[0].id;
      dlg.close();
      goto('question');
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
    return toast('新题集已保存');
  }
}
document.addEventListener('click', (evt) => {
  const el = evt.target.closest('[data-act]');
  // 点了菜单里的一项，或者点了菜单外面，就收起菜单。
  for (const m of document.querySelectorAll('details.menu[open]'))
    if (!m.contains(evt.target) || el) m.open = false;
  if (el && !el.disabled)
    action(el).catch((err) => {
      if (err.name !== 'AbortError') fail(err);
    });
});
document.addEventListener('keydown', (evt) => {
  if (evt.key === 'Enter' && evt.target.matches('.map [data-act]')) action(evt.target).catch(fail);
  if (evt.key === 'Escape') document.querySelectorAll('details.menu[open]').forEach((m) => (m.open = false));
});
document.addEventListener(
  'toggle',
  ({ target }) => {
    if (target.dataset?.keep) opened[target.open ? 'add' : 'delete'](target.dataset.keep);
  },
  true,
);
document.addEventListener('input', (evt) => {
  if (evt.target.id === 'ruleSearch') showRuleHits();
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
document.addEventListener('change', async ({ target }) => {
  const { id, value } = target;
  if (id === 'shareRaw') refreshPreview();
  if (id === 'repeat' || target.closest('#choose')) tally();
  if (id === 'suite') {
    sid = value;
    qid = who = '';
    opened.clear();
    render();
    $('main').scrollTo(0, 0);
  }
  if (id === 'who') {
    who = value;
    render();
  }
  if (id === 'agent') {
    $('version').value = lastVersion(value);
    viaField();
    runNotice();
  }
  if (id === 'via') runNotice();
  if (id === 'protocol') protocolFields();
  if (id === 'flowPick') {
    const [scenario, flow] = JSON.parse(value);
    qid = suite().questions.find((t) => sameFlow(t, { scenario, flow })).id;
    render();
    showFlow();
  }
  if (id === 'file' && target.files[0]) $('source').value = await target.files[0].text();
});
async function init() {
  await sync();
  const url = new URL(location.href).searchParams,
    old = { report: 'scores', runs: 'scores', answers: 'question', suite: 'question', rules: 'question' };
  const asked = old[url.get('page')] || url.get('page'),
    from = state.batches.find((b) => b.id === url.get('batch'));
  sid = from?.suite.id || url.get('suite') || state.suites[0].id;
  qid = url.get('q') || '';
  tab = Math.min(2, Math.max(0, Number(url.get('tab')) || 0));
  // 还没有成绩时，先看题目和标准答案。
  page = ['scores', 'question', 'agents'].includes(asked) ? asked : current(suite()) ? 'scores' : 'question';
  document.body.classList.toggle('folded', innerWidth <= 880);
  render();
  if (from?.rows.some((r) => r.id === url.get('log'))) await openDetail(url.get('log'), 2, from.id);
  api('auth')
    .then((r) => {
      auth = r.ok;
      if (!dlg.open) render();
    })
    .catch(() => {});
  setInterval(async () => {
    if (!state.batches.some(live) || dlg.open || document.activeElement?.tagName === 'SELECT') return;
    if (document.querySelector('details.menu[open]')) return;
    try {
      await sync();
      if (!dlg.open) render();
    } catch {}
  }, 3500);
}
init().catch((err) => ($('view').textContent = err.message));
