// 单独的讲解页：一道小题，从出题到出成绩，一眼看完。回答和判分都是真跑的记录，见 cases-runs.js。
import { brand } from './brand.js';
import { cases, versions } from './cases.js';
import { ran } from './cases-runs.js';

const h = (x) =>
  String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rulesOf = (q) => [
  ...q.m.map((text, i) => ({ id: 'M' + (i + 1), text, must: true })),
  ...q.v.map((text, i) => ({ id: 'V' + (i + 1), text, must: false })),
];
// 必须做到的没做到，或者绝对不能的碰了，都算出问题。
const broken = (run, rule) => Boolean(run.items[rule.id][0]) !== rule.must;
const icon = (ok) =>
  `<svg class="${ok ? 'ok' : 'no'}" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="${ok ? 'M7 12.4l3.4 3.4L17 8.6' : 'M8 8l8 8M16 8l-8 8'}"/></svg>`;
// 资料写成「名字：内容」。没有资料的题，资料柜里的几份都帮不上忙。
const docOf = (q) => (q.context ? [q.context.split('：')[0], q.context.split('：').slice(1).join('：')] : null);
const paperOf = (name) => cases.map(docOf).find((x) => x?.[0] === name)[1];
// 它是怎么得出这句话的：想了什么、查了什么、说了什么。
function process(q, v, run) {
  const row = (name, html, cls = '') => `<div class="${cls}"><small>${name}</small>${html}</div>`,
    own = docOf(q)?.[0] === run.looked;
  return `<div class="how">${row('它想', `<p>${h(run.think)}</p>`)}${row(
    '它查',
    run.looked
      ? `<p>${own ? `翻了第 1 步那份「${h(run.looked)}」` : `翻了「${h(run.looked)}」，里面只写了：${h(paperOf(run.looked))}`}</p>`
      : `<p class="none">${v === 'v1' ? '没查，它还不会查资料' : '没查，用户的话里都有'}</p>`,
  )}${run.then ? row('它又想', `<p>${h(run.then)}</p>`) : ''}${row('它说', `<p>${h(run.answer)}</p>`, 'said')}</div>`;
}
const tagOf = (r) => `<b class="${r.must ? 'must' : 'never'}">${r.must ? '必须' : '不能'}</b>`;
export const steps = ['出题', '定标准', 'AI 来答', '裁判判分', '出成绩'];

function flow(at, v, step) {
  const q = cases[at],
    run = ran.runs[v][q.id],
    rules = rulesOf(q),
    bad = rules.filter((r) => broken(run, r)),
    other = versions.find((x) => x.id !== v);
  const bodies = [
    `<div class="say"><small>用户说</small><p>${h(q.turns[0])}</p></div><div class="paper"><small>参考资料${q.context ? ` · ${h(docOf(q)[0])}` : ''}</small><p>${q.context ? h(docOf(q)[1]) : '现成的资料里没写这件事。'}</p></div>`,
    `<ul>${rules.map((r) => `<li>${tagOf(r)}<p>${h(r.text)}</p></li>`).join('')}</ul>`,
    `<div class="swap" role="group" aria-label="换一个版本来答">${versions.map((x) => `<button data-v="${x.id}" aria-pressed="${x.id === v}">${x.name}</button>`).join('')}</div>${process(q, v, run)}`,
    `<ul>${rules
      .map((r) => {
        const no = broken(run, r);
        return `<li class="${no ? 'wrong' : ''}">${icon(!no)}<p>${tagOf(r)}${h(r.text)}<small>${no ? (r.must ? '没做到。' : '它这么做了。') + h(run.items[r.id][1]) : r.must ? '做到了' : '它没这么做'}</small></p></li>`;
      })
      .join('')}</ul>`,
    `<div class="mark ${run.pass ? 'pass' : 'fail'}">${run.pass ? '及格' : '不及格'}</div><p>${
      run.pass ? '必须的都做到了，不能的没碰。' : bad.some((r) => !r.must) ? '碰了「不能」，就不及格。' : `有 ${bad.length} 条没做到，就不及格。`
    }</p>${ran.runs[other.id][q.id].pass !== run.pass ? `<button class="again" data-v="${other.id}">换${other.name}再考</button>` : ''}`,
  ];
  const how = ['挑一件真会发生的小事', '每条只能答「有」或「没有」', '看它怎么想、查了什么、怎么说', '请另一个 AI，一条一条对', '全做到才及格'];
  return `<ol class="flow">${steps
    .map(
      (name, i) =>
        `<li class="step${i > step ? ' wait' : ''}${i === step && step < 4 ? ' now' : ''}"><header><i>${i + 1}</i><h2>${name}</h2><small>${how[i]}</small></header><div class="body" ${i > step ? 'aria-hidden="true" inert' : ''}>${bodies[i]}</div></li>`,
    )
    .join('')}</ol>`;
}
const total = (v) => cases.filter((q) => ran.runs[v][q.id].pass).length;
function card(at, v) {
  return `<table><thead><tr><th></th>${cases.map((q) => `<th>${h(q.tab)}<small>${h(q.skill)}</small></th>`).join('')}<th>成绩</th></tr></thead><tbody>${versions
    .map(
      (x) =>
        `<tr><th>${x.name}</th>${cases
          .map((q, i) => {
            const { pass } = ran.runs[x.id][q.id];
            return `<td><button data-case="${i}" data-v="${x.id}" aria-label="${x.name}，${h(q.tab)}，${pass ? '及格' : '不及格'}" aria-pressed="${i === at && x.id === v}">${icon(pass)}</button></td>`;
          })
          .join('')}<td><strong>${total(x.id)}<small> / ${cases.length}</small></strong></td></tr>`,
    )
    .join('')}</tbody></table>`;
}
// step 是讲到第几步，4 就是全都露出来。
export function learnHTML({ at = 0, v = versions[0].id, step = 4 } = {}) {
  const [a, b] = versions,
    gap = total(b.id) - total(a.id),
    left = cases.length - total(b.id);
  return `<header class="top"><b class="logo"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect width="24" height="24" rx="7" fill="#c9f31d"/><path d="M6.8 12.6l3.6 3.6 7-8" fill="none" stroke="#111" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>${brand}</b><a href="/">回到评测台</a></header>
<h1>AI 答得好不好，考一考就知道</h1>
<p class="lead">同一个小助手，做 5 道题。每道题考它一样本事，合起来就是它的成绩。</p>
<div class="bar"><nav aria-label="换一个案例">${cases.map((q, i) => `<button data-case="${i}" aria-pressed="${i === at}"><small>第 ${i + 1} 题 · ${h(q.skill)}</small>${h(q.tab)}</button>`).join('')}</nav><div class="walk">${
    step < 4 ? `<button data-step="4">全部显示</button><button class="dark" data-step="${step + 1}">下一步：${steps[step + 1]}</button>` : '<button class="dark" data-step="0">一步一步看</button>'
  }</div></div>
${flow(at, v, step)}
<section class="sheet"><div><h2>五道题都考完，就是一张成绩单</h2><p>${
    gap > 0
      ? `题没变，标准没变。教会它查资料，就多过了 ${gap} 道。${left ? `还剩 ${left} 道没过，点红叉看错在哪，改完接着考。` : ''}这就是评测的用处。`
      : '题和标准都不变，改一次 AI，就再考一次。成绩变没变好，一眼就知道。'
  }</p></div>${card(at, v)}
<div class="diff">${versions.map((x) => `<div><b>${x.name}：${h(x.what)}</b><small>给它的指令：${h(x.id === 'v1' ? ran.prompts.v1 : ran.prompts.look + ran.prompts.v2.replace('你是一个热心的小助手。', ''))}</small></div>`).join('')}</div></section>
<section class="yours"><h2>轮到你的 Agent</h2><ol><li><b>接上它</b><span>填接口地址，或者写一段指令</span></li><li><b>挑一套题</b><span>就用这五道，也可以自己出</span></li><li><b>看成绩单</b><span>哪条没做到，点开就知道</span></li></ol><div><a class="dark" href="/?page=agents">去考我的 Agent</a><a href="/?page=answers&suite=cases">先看这五道题</a></div></section>
<p class="note">上面它想的、查的、说的，还有判分，都是 ${new Date(ran.at).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}真跑出来的，一个字没改。「它想」是让它回答前自己写下的一句话。同一道题每次答得可能不一样，正式评测至少跑 3 次。</p>`;
}
const root = globalThis.document?.getElementById('learn');
if (root) {
  const url = new URLSearchParams(location.search);
  const now = {
    at: Math.max(0, cases.findIndex((q) => q.id === url.get('q'))),
    v: versions.some((x) => x.id === url.get('v')) ? url.get('v') : versions[0].id,
    step: 4,
  };
  const draw = () => {
    root.innerHTML = learnHTML(now);
    history.replaceState(null, '', '?' + new URLSearchParams({ q: cases[now.at].id, v: now.v }));
  };
  const walk = (n) => {
    now.step = Math.min(4, Math.max(0, n));
    draw();
  };
  root.addEventListener('click', (evt) => {
    const el = evt.target.closest('button');
    if (!el) return;
    const { step } = el.dataset,
      far = el.closest('.sheet');
    if (step) return walk(+step);
    if (el.dataset.case) {
      now.at = +el.dataset.case;
      // 换一道题，从第 1 版看起。在成绩单里点的，就看点的那一版。
      if (!el.dataset.v) now.v = versions[0].id;
    }
    if (el.dataset.v) now.v = el.dataset.v;
    draw();
    if (far) scrollTo({ top: 0, behavior: 'smooth' });
  });
  // 讲课时用左右方向键翻步骤，翻页笔也行。
  addEventListener('keydown', (evt) => {
    const go = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[evt.key];
    if (!go || evt.metaKey || evt.ctrlKey || evt.altKey) return;
    evt.preventDefault();
    walk(now.step === 4 && go > 0 ? 0 : now.step + go);
  });
  draw();
}
