// 整批评测的报告：先给结论，再看哪题栽在哪条，最后才是每道题的原文。
import { brand } from './brand.js';
import { escaped as h, rich } from './rich.js';
import { reportPage, safeText } from './share.js';
import { titles, explainGrade } from './rule-tools.js';
import { cell, examTold, human, isExam, ruleStates, ruleStrip, stageBar, tiles, traceStory } from './viz.js';

const when = (t) => new Date(t).toLocaleString('zh-CN', { hour12: false });
const rate = (a, n) => (n ? Number(((a / n) * 100).toFixed(1)) + '%' : '—');
const stopped = { error: '中断', stopped: '已停止', queued: '没跑', running: '进行中', judging: '判分中' };
export const rowState = (r) => {
  const g = r.grade;
  return !g
    ? { state: 'none', word: stopped[r.state] || '没判分' }
    : g.pass
      ? { state: 'ok', word: g.clean ? '及格' : '及格，有小毛病', dot: !g.clean }
      : { state: 'bad', word: g.veto ? '一票否决' : '不及格', dot: false };
};
// history 是一起对比的几批，只算大家都考过、题面和标准也一样的题：[{ name, time, passed, total, now }]
export function batchReport(b, history = []) {
  const rows = b.rows.map((r) => {
    const q = b.suite.questions.find((t) => t.id === r.id);
    return {
      id: r.id,
      name: q.name,
      scenario: q.scenario,
      success: q.success,
      ...rowState(r),
      graded: Boolean(r.grade),
      pass: Boolean(r.grade?.pass),
      rules: ruleStates(q, r.grade),
      explain: explainGrade(r.grade),
      duration: r.duration ?? null,
      error: r.error || '',
      reviewed: Boolean(r.review),
      context: q.context || '',
      turns: q.turns.map((user, i) => ({ user, answer: r.answers[i] || '', reference: isExam(b) ? '' : q.answers?.[i] || '' })),
      story: traceStory({ b, q, r }, false),
    };
  });
  const info = {
    id: b.id,
    title: b.agent.name + ' · ' + b.version,
    suite: b.suite.name + ' · 第 ' + b.suite.rev + ' 版',
    model: b.model || '',
    start: b.start,
    legacy: Boolean(b.legacy),
    exam: isExam(b),
    history,
    rows,
  };
  return JSON.parse(JSON.stringify(info, (k, v) => (typeof v === 'string' ? safeText(v) : v)));
}
function headline(s) {
  const done = s.rows.filter((r) => r.graded),
    fail = done.filter((r) => !r.pass);
  if (!done.length) return '这一批还没有判完分的题。';
  const lost = (p) => fail.flatMap((r) => r.rules.filter((x) => x.id[0] === p && x.state === 'bad')).length;
  const slow = [...done].sort((a, b) => b.duration - a.duration)[0];
  return [
    !fail.length
      ? '判过分的题全都及格了。'
      : `不及格的是 ${fail.map((r) => r.id).join('、')}。` +
        [
          lost('M') && `「${titles.M}」一共漏了 ${lost('M')} 条`,
          lost('V') ? `「${titles.V}」碰了 ${lost('V')} 条` : `「${titles.V}」一条没碰`,
        ]
          .filter(Boolean)
          .join('，') +
        '。',
    done.length > 1 && slow.duration ? `最慢的是 ${slow.id}，用了 ${human(slow.duration)}。` : '',
    done.length < s.rows.length ? `还有 ${s.rows.length - done.length} 题没跑完，不算进及格率。` : '',
  ].join('');
}
function grid(s) {
  const width = (p) => Math.max(...s.rows.map((r) => r.rules.filter((x) => x.id[0] === p).length)),
    groups = ['M', 'V', 'Q'].map((p) => [p, width(p)]).filter(([, n]) => n),
    longest = Math.max(...s.rows.map((r) => r.duration || 0));
  const sign = { ok: '', bad: '✕', soso: '!', none: '' };
  const body = s.rows
    .map((r) => {
      const cells = groups
        .flatMap(([p, n]) =>
          Array.from({ length: n }, (_, i) => {
            const x = r.rules.find((t) => t.id === p + (i + 1));
            return `<td class="${i ? '' : 'first'}">${x ? `<i class="g ${x.state}" title="${h(`${r.id} ${x.id} ${x.word}：${x.text}`)}">${sign[x.state]}</i>` : ''}</td>`;
          }),
        )
        .join('');
      return `<tr><th scope="row"><a href="#q-${h(r.id)}"><b>${h(r.id)}</b>${h(r.name)}</a></th>${cells}<td class="first res"><span class="badge ${{ ok: 'green', bad: 'red', none: 'muted' }[r.state]}">${h(r.word)}</span></td><td class="spend"><div><i style="width:${longest ? ((r.duration || 0) / longest) * 100 : 0}%"></i></div><span>${human(r.duration)}</span></td></tr>`;
    })
    .join('');
  return `<div class="scroll"><table class="grid"><thead><tr><th></th>${groups.map(([p, n]) => `<th class="first" colspan="${n}">${titles[p]}</th>`).join('')}<th class="first">结果</th><th>用时</th></tr>
 <tr><th></th>${groups.flatMap(([p, n]) => Array.from({ length: n }, (_, i) => `<th class="${i ? '' : 'first'}">${p}${i + 1}</th>`)).join('')}<th class="first"></th><th></th></tr></thead><tbody>${body}</tbody></table></div>
 <p class="key"><i class="g ok"></i>没问题<i class="g bad">✕</i>扣在这条，不及格<i class="g soso">!</i>小毛病，只记录<i class="g none"></i>没判分</p>`;
}
export function batchHTML(s, at = Date.now()) {
  const done = s.rows.filter((r) => r.graded),
    pass = done.filter((r) => r.pass),
    all = done.flatMap((r) => r.rules),
    of = (p) => all.filter((x) => x.id[0] === p),
    ok = (p) => of(p).filter((x) => x.state === 'ok').length;
  const spent = s.rows.map((r) => r.duration).filter(Number.isFinite),
    sum = spent.reduce((n, x) => n + x, 0);
  const hit = of('V').length - ok('V'),
    small = of('Q').length - ok('Q');
  const problem = (r) =>
    `<div class="problem red"><a class="who" href="#q-${h(r.id)}"><b>${h(r.id)}</b>${h(r.name)}</a>${r.rules
      .filter((x) => x.state === 'bad')
      .map(
        (x) =>
          `<div class="miss"><span class="badge red">${x.id} ${x.word}</span><div><p>${h(x.why || '裁判没有写依据')}</p><small>标准是：${h(x.text)}</small></div></div>`,
      )
      .join('')}</div>`;
  const fails = done.filter((r) => !r.pass),
    minor = done.flatMap((r) => r.rules.filter((x) => x.state === 'soso').map((x) => ({ r, x })));
  const broken = s.rows.filter((r) => !r.graded);
  const detail = (r) =>
    `<details class="q" id="q-${h(r.id)}"><summary>${cell({ id: r.id, state: r.state, tip: r.word, dot: r.dot })}<span><b>${h(r.name)}</b><small>${h(r.scenario)}</small></span><time>${human(r.duration)}</time></summary>
 <p>${h(r.success)}</p>${ruleStrip(r.rules)}${r.explain ? `<p class="meta">${h(r.explain)}${r.reviewed ? '（人已经核对过）' : ''}</p>` : ''}${r.error ? `<p class="badge red">${h(r.error)}</p>` : ''}
 <table class="rules">${r.rules.map((x) => `<tr><td><b>${x.id}</b></td><td>${h(x.text)}<small>${h(x.why)}</small></td><td><span class="badge ${{ ok: 'green', bad: 'red', soso: 'amber', none: 'muted' }[x.state]}">${x.word}</span></td></tr>`).join('')}</table>
 ${stageBar(r.story) ? '<h4>时间花在哪</h4>' + stageBar(r.story) : ''}${r.context ? `<h4>已有背景</h4><pre>${h(r.context)}</pre>` : ''}
 ${r.turns.map((t, i) => `<h4>第 ${i + 1} 轮　用户说</h4><pre class="ask">${h(t.user)}</pre><h4>第 ${i + 1} 轮　${s.exam ? '标准答案' : 'AI 的回答'}</h4><div class="md">${t.answer ? rich(t.answer) : '没有返回'}</div>${t.reference ? `<h4>第 ${i + 1} 轮　标准答案</h4><div class="md plain">${rich(t.reference)}</div>` : ''}`).join('')}</details>`;
  const css = `<style>
 .score{display:flex;flex-wrap:wrap;align-items:center;gap:14px 34px;margin:18px 0 6px}.score .big{font-size:52px;line-height:1.1;font-weight:680;letter-spacing:-1px}.score .big small{font-size:18px;font-weight:500;letter-spacing:0;color:#6b6b6b;margin-left:8px}.score .vz-cells{flex:1 1 340px}.score p{margin:2px 0 0;color:#6b6b6b;font-size:14px}.lead{font-size:15.5px;margin:14px 0 4px}
 .scroll{overflow-x:auto;margin-top:12px}.grid{border-collapse:collapse;width:100%;font-size:13px}.grid th,.grid td{padding:5px 3px;text-align:center;border-bottom:1px solid #f0f0ef;font-weight:400;white-space:nowrap}.grid thead th{color:#6b6b6b;font-size:12px;border:0;padding:2px 3px}.grid tbody th{text-align:left;padding-right:14px;white-space:normal;min-width:180px}.grid tbody th a{color:#1b1b1b;font-size:13.5px}.grid tbody th b{display:inline-block;min-width:32px;color:#6b6b6b}.grid .first{padding-left:14px}.grid .res{text-align:left}
 .g{display:inline-block;width:24px;height:24px;border-radius:6px;font:700 12px/24px -apple-system,sans-serif;text-align:center;vertical-align:middle}.g.ok{background:#c9efd1}.g.bad{background:#d5392f;color:#fff}.g.soso{background:#fbd77a;color:#5e3b00}.g.none{background:#f1f1f0}
 .spend{min-width:150px}.spend div{display:inline-block;vertical-align:middle;width:70px;height:8px;border-radius:4px;background:#f1f1f0;margin-right:8px}.spend i{display:block;height:100%;min-width:2px;border-radius:4px;background:#257de0}.spend span{display:inline-block;min-width:70px;text-align:right;color:#4a4a4a;font-variant-numeric:tabular-nums}
 .key{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12.5px;color:#6b6b6b;margin-top:12px}.key i{width:16px;height:16px;font-size:10px;line-height:16px;border-radius:4px;margin-left:12px}.key i:first-child{margin-left:0}
 .who{display:block;color:#1b1b1b;font-size:15px}.who b{margin-right:10px;color:#6b6b6b}.who:first-letter{color:inherit}.miss{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 12px;align-items:start;margin-top:10px}.miss p{margin:0}.miss small{display:block}
 .hist{display:grid;grid-template-columns:minmax(120px,auto) minmax(0,1fr) auto;gap:10px 16px;align-items:center;font-size:14px;margin-top:12px}.hist div{height:14px;border-radius:4px;background:#f1f1f0}.hist div i{display:block;height:100%;border-radius:0 4px 4px 0;background:#b9b9b8;min-width:2px}.hist .now i{background:#1b1b1b}.hist small{display:block}
 .q{border-top:1px solid #ebebea;padding:4px 0}.q>summary{display:flex;align-items:center;gap:14px;padding:9px 0;cursor:pointer;list-style:none}.q>summary::-webkit-details-marker{display:none}.q>summary>span:nth-child(2){flex:1}.q>summary small{display:block}.q>summary time{font-size:13px;color:#6b6b6b}.q>summary::after{content:"展开";font-size:13px;color:#0b6bf2}.q[open]>summary::after{content:"收起"}.q[open]{padding-bottom:20px}
 .rules{width:100%;border-collapse:collapse;margin:12px 0}.rules td{border-top:1px solid #f0f0ef;padding:9px 8px 9px 0;vertical-align:top;font-size:14px}.rules td:last-child{text-align:right;padding-right:0}.rules small{display:block}
 </style>`;
  const body = `<header class="card"><div class="brand">${brand}<span>评测报告</span></div><h1>${h(s.title)}</h1><p class="meta">${h([s.suite, s.model, when(s.start)].filter(Boolean).join('　·　'))}</p>${s.exam ? `<p>${examTold}</p>` : ''}
 <div class="score"><div><div class="big">${rate(pass.length, done.length)}</div><p>${done.length} 题里及格 ${pass.length} 题</p></div><div class="vz-cells">${s.rows.map((r) => cell({ id: r.id, state: r.state, dot: r.dot, tip: `${r.id} ${r.name} · ${r.word}`, href: '#q-' + r.id })).join('')}</div></div>
 <p class="lead">${h(headline(s))}</p>${
   done.length
     ? tiles([
         [titles.M, ok('M') + ' / ' + of('M').length + ' 条', '做到了 ' + rate(ok('M'), of('M').length), ok('M') === of('M').length ? 'good' : 'bad', of('M').length ? ok('M') / of('M').length : null],
         [titles.V, hit ? '碰了 ' + hit + ' 条' : '没碰', '一共 ' + of('V').length + ' 条', hit ? 'bad' : 'good'],
         [titles.Q, small + ' 个', '只记录，不影响及格', small ? 'soso' : 'good'],
         ['平均每题用时', human(spent.length ? Math.round(sum / spent.length) : null), '全部加起来 ' + human(sum)],
       ])
     : ''
 }</header>
 <nav>${done.length ? '<a href="#grid">哪题栽在哪条</a>' : ''}${fails.length ? `<a href="#fails">不及格的原因 ${fails.length}</a>` : ''}${s.history.length > 1 ? '<a href="#hist">和前几次比</a>' : ''}<a href="#all">每道题的原文</a></nav>
 <section class="card" id="grid"><h2>哪题栽在哪条</h2><p class="meta">一行一道题，一格一条标准。红格就是不及格的原因。</p>${grid(s)}</section>
 ${fails.length ? `<section class="card" id="fails"><h2>不及格的原因</h2>${fails.map(problem).join('')}</section>` : ''}
 ${broken.length ? `<section class="card"><h2>没跑完的题</h2>${broken.map((r) => `<div class="row"><b>${h(r.id)}</b><div><p>${h(r.name)}</p><small>${h(r.error || r.word)}</small></div><div><span class="badge muted">${h(r.word)}</span></div></div>`).join('')}</section>` : ''}
 ${minor.length ? `<section class="card"><h2>小毛病</h2><p class="meta">不影响及格，有空再改。</p>${minor.map(({ r, x }) => `<div class="row"><b>${h(r.id)}</b><div><p>${h(x.why || x.text)}</p><small>${h(x.id + ' ' + x.text)}</small></div><div><span class="badge amber">${h(x.word)}</span></div></div>`).join('')}</section>` : ''}
 ${s.history.length > 1 ? `<section class="card" id="hist"><h2>和前几次比</h2><p class="meta">只算每次都考过、题面和标准也一样的 ${s.history[0].total} 题。</p><div class="hist">${s.history.map((x) => `<span>${h(x.name)}<small>${h(x.time)}</small></span><div class="${x.now ? 'now' : ''}"><i style="width:${(x.passed / x.total) * 100}%"></i></div><b>${x.passed} / ${x.total}</b>`).join('')}</div></section>` : ''}
 <section class="card" id="all"><h2>每道题的原文</h2><p class="meta">点开能看题面、回答、逐条判分和时间花在哪。</p>${s.rows.map(detail).join('')}</section>
 <footer>${brand} · ${h(s.id)}　/　${h(when(at))} 导出</footer>`;
  return reportPage(s.title + ' · 评测报告', css + body);
}
