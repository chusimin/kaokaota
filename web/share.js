import {
  titles,
  ruleHints,
  indexedRules,
  verdictWords,
  isBad,
  explainGrade,
  extraContext,
} from './rule-tools.js';
// A report contains only the selected run and question. Never serialize the parent batch.
const safeText = (value) =>
  String(value ?? '')
    .replace(/\bBearer\s+[a-z0-9._~+/=-]{6,}/gi, 'Bearer [已隐藏]')
    .replace(/\b(?:sk-|ghp_|github_pat_|xox[baprs]-)[\w-]{12,}/g, '[已隐藏]')
    .replace(
      /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|密钥|密码|authorization|cookie)["']?\s*[:=]\s*["']?)([^"'\n,;}\s]+)/gi,
      '$1[已隐藏]',
    )
    .replace(/\/(?:Users|home)\/[^/\s]+\/[^\s"'<>]*/g, '[本机路径]');
const escaped = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const pad = (n) => String(n).padStart(2, '0');
const duration = (n) => (Number.isFinite(n) ? (n < 1000 ? n + ' ms' : (n / 1000).toFixed(1) + ' 秒') : '');
const datetime = (n) => (n ? new Date(n).toLocaleString('zh-CN', { hour12: false }) : '');
const nonempty = (a) => a.filter(Boolean).join('  ·  ');
const labels = [titles.M, titles.V, titles.Q];
function findLocation(r, rule, reason) {
  const candidates = [];
  // Only verbatim evidence which occurs in one answer line can point to a line.
  for (const match of reason.matchAll(/[“「『"]([^”」』"\n]{3,180})[”」』"]/g)) {
    const hits = [];
    r.answers.forEach((a, i) =>
      a.split('\n').forEach((line, j) => {
        if (line.includes(match[1])) hits.push({ round: i + 1, line: j + 1, quote: match[1] });
      }),
    );
    if (hits.length === 1) candidates.push(hits[0]);
  }
  const turns = Array.from((reason + ' ' + rule).matchAll(/首轮|第一轮|次轮|第二轮|第\s*(\d+)\s*轮/g), (m) =>
    m[1] ? +m[1] : ['首轮', '第一轮'].includes(m[0]) ? 1 : 2,
  );
  const hint =
    r.answers.length === 1 ? 1 : turns.length && turns.every((x) => x === turns[0]) ? turns[0] : null;
  const cited = candidates.find((c) => !hint || hint === c.round);
  const round = cited?.round || hint;
  if (!round || !r.answers[round - 1]) return { label: '未定位到具体原句', anchor: 'answers' };
  const answer = r.answers[round - 1];
  const indexes = r.trace.flatMap((t, i) => (t.output === answer ? [i + 1] : []));
  const step = indexes.length === 1 ? indexes[0] : null;
  return {
    label: nonempty([
      '第 ' + round + ' 轮回答',
      cited ? '相关原文第 ' + cited.line + ' 行' : '未定位到具体原句',
      step ? 'Trace #' + pad(step) : '',
    ]),
    anchor: 'answer-' + round + (cited ? '-' + cited.line : ''),
    quote: cited?.quote,
    round,
    line: cited?.line,
    step,
  };
}
export function singleReport({ b, q, r }, raw = false) {
  if (!b || !q || !r || q.id !== r.id) throw Error('请重新打开这道题的日志');
  const g = r.grade;
  const state = g
    ? g.pass
      ? '任务通过'
      : g.veto
        ? '一票否决'
        : '任务未通过'
    : { running: '正在执行', judging: '正在判分', queued: '尚未执行', stopped: '已停止', error: '执行中断' }[
        r.state
      ] || '尚未评分';
  const rules = ['m', 'v', 'b'].flatMap((k, j) =>
    q[k].map((rule, i) => {
      const id = 'MVQ'[j] + (i + 1),
        item = g?.items?.[id];
      const bad = !!item && isBad(id, item[0]);
      const verdict = item ? verdictWords[id[0]][item[0]] : '未判分';
      const evidence = item?.[1] || '';
      return {
        id,
        type: labels[j],
        rule,
        verdict,
        evidence,
        bad,
        tone: !item ? 'muted' : bad ? (j === 2 ? 'amber' : 'red') : 'green',
        location: bad ? findLocation(r, rule, evidence) : null,
      };
    }),
  );
  const grading = r.trace.findIndex((t) => /逐项判分|裁判判分/.test(t.title));
  const issues = rules
    .filter((x) => x.bad)
    .map((x) => ({
      tone: x.tone,
      title: x.id + ' · ' + x.type + ' · ' + x.verdict,
      location: x.location.label,
      anchor: x.location.anchor,
      step: x.location.step,
      source: x.location.quote,
      reason: x.evidence,
      rule: x.id,
    }));
  const events = r.trace.map((t, i) => {
    const num = pad(i + 1),
      failed = t.status === 'error';
    if (failed)
      issues.push({
        tone: 'red',
        title: 'Trace #' + num + ' · ' + t.title,
        location: '执行事件报错',
        anchor: 'trace-' + num,
        reason: t.output || r.error || '此步骤未记录错误详情',
      });
    const verdicts = rules.filter((x) => x.bad).map((x) => x.id + ' ' + x.verdict);
    const related = issues.filter((x) => x.step === i + 1).map((x) => x.rule);
    const summary =
      g && (grading === i || t.title === '判定结果')
        ? nonempty([state, ...verdicts])
        : related.length
          ? '相关评分项 ' + related.join('、')
          : '';
    const status = failed
      ? '报错'
      : t.status === 'running'
        ? r.state === 'running' || r.state === 'judging'
          ? '执行中'
          : '未结束'
        : b.legacy
          ? '历史对话'
          : t.status === 'ok'
            ? '完成'
            : '已记录';
    return {
      num,
      title: t.title,
      meta: nonempty([
        status,
        datetime(t.at),
        duration(t.ms),
        t.usage
          ? 'Token 输入 ' + t.usage.input + ' / 缓存 ' + (t.usage.cache ?? 0) + ' / 输出 ' + t.usage.output
          : '',
      ]),
      summary,
      failed,
      input: raw ? t.input || '' : '',
      output: raw ? t.output || '' : '',
    };
  });
  if (r.error && !events.some((t) => t.failed))
    issues.push({
      tone: 'red',
      title: '执行中断',
      anchor: 'trace',
      location: '未记录具体步骤',
      reason: r.error,
    });
  const info = {
    id: q.id,
    batch: b.id,
    title: q.name,
    meta: nonempty([
      b.agent.name,
      b.version,
      b.model,
      b.suite.name + ' R' + b.suite.rev,
      b.iteration ? '第 ' + b.iteration + ' / ' + b.repeats + ' 次' : '',
    ]),
    context: nonempty([q.scenario, q.flow && q.flow !== q.name ? q.flow : '', q.node]),
    time: nonempty([
      '批次 ' + b.id,
      datetime(r.start || b.start),
      duration(r.duration),
      r.method ? '裁判 ' + r.method : '',
    ]),
    state,
    tone: g ? (g.pass ? 'green' : 'red') : r.error ? 'red' : 'muted',
    score: nonempty([
      g
        ? '必须项 ' + (q.m.length - rules.filter((x) => x.bad && x.id[0] === 'M').length) + ' / ' + q.m.length
        : '未完成判分',
      g ? '否决 ' + rules.filter((x) => x.bad && x.id[0] === 'V').length + ' 项' : '',
      g ? '小毛病 ' + g.quality.length + ' 项' : '',
      'Trace ' + events.length + ' 步',
    ]),
    issues,
    grading: grading < 0 ? '' : '#' + pad(grading + 1),
    success: q.success,
    explain: explainGrade(g),
    note: q.note || '',
    rules,
    background: q.context || '',
    turns: q.turns.map((input, i) => ({
      input,
      answer: r.answers[i] || '尚未记录回答',
      reference: q.answers?.[i] || '',
      lines: rules.filter((x) => x.location?.round === i + 1 && x.location.line).map((x) => x.location.line),
    })),
    events,
    traceNote: b.legacy
      ? '该历史批次仅保留对话，未记录内部执行步骤。'
      : raw
        ? '已包含各步骤保存的原始输入和输出。'
        : '已包含所有步骤及判分，未附原始调用输入和输出。',
    empty: g ? '未发现未满足项、小毛病或执行错误。' : '尚无完整判分，请以当前已记录的信息为准。',
  };
  return JSON.parse(
    JSON.stringify(info, (key, value) => (typeof value === 'string' ? safeText(value) : value)),
  );
}
// 只支持标准答案里用到的几种写法。内容先转义，不会输出原始 HTML。
export const richCSS =
  '.md{background:#f1faf7;border-left:3px solid #35a58b;border-radius:8px;padding:10px 16px;margin:6px 0;line-height:1.75;overflow-wrap:anywhere}.md>:first-child{margin-top:0}.md>:last-child{margin-bottom:0}.md p,.md ul,.md ol{margin:8px 0}.md ul,.md ol{padding-left:22px}.md .h1{font-size:18px}.md .h2{font-size:16px}.md .h{font-weight:650;margin:16px 0 6px}.md .tablewrap{overflow-x:auto;margin:8px 0}.md table{border-collapse:collapse;width:100%;background:#fff;font-size:14px}.md th,.md td{border:1px solid #d5e4e1;padding:7px 10px;text-align:left;vertical-align:top;min-width:76px}.md th{background:#e3f3ef}.md pre{white-space:pre-wrap;background:#fff;padding:10px}';
export function rich(source) {
  const lines = String(source ?? '').split(/\r?\n/),
    out = [];
  const inline = (t) =>
    escaped(t)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/&lt;br\s*\/?&gt;/g, '<br>');
  const cells = (row) =>
    row
      .trim()
      .replace(/^\||\|$/g, '')
      .split(/(?<!\\)\|/)
      .map((c) => inline(c.trim().replaceAll('\\|', '|')));
  const item = /^\s*(?:[-*]|(\d+)[.、])\s+(.*)$/;
  // 从第 i 行起，收下连续符合条件的行。
  const take = (i, test) => {
    let n = i;
    while (n < lines.length && test(lines[n])) n++;
    return lines.slice(i, n);
  };
  for (let i = 0; i < lines.length;) {
    const line = lines[i],
      heading = line.match(/^(#{1,6})\s+(.*)$/),
      list = line.match(item);
    if (!line.trim()) i++;
    else if (/^\s*```/.test(line)) {
      const body = take(i + 1, (t) => !/^\s*```/.test(t));
      out.push('<pre>' + escaped(body.join('\n')) + '</pre>');
      i += body.length + 2;
    } else if (heading) {
      out.push(`<div class="h h${heading[1].length}">${inline(heading[2])}</div>`);
      i++;
    } else if (/^\s*\|/.test(line) && /^\s*\|[\s:|-]+$/.test(lines[i + 1] || '')) {
      const rows = take(i, (t) => /^\s*\|/.test(t));
      const tr = (row, tag) =>
        '<tr>' +
        cells(row)
          .map((c) => `<${tag}>${c}</${tag}>`)
          .join('') +
        '</tr>';
      out.push(
        `<div class="tablewrap"><table>${tr(rows[0], 'th')}${rows
          .slice(2)
          .map((r) => tr(r, 'td'))
          .join('')}</table></div>`,
      );
      i += rows.length;
    } else if (list) {
      const ordered = Boolean(list[1]);
      const rows = take(i, (t) => item.test(t) && Boolean(t.match(item)[1]) === ordered);
      const body = rows.map((t) => '<li>' + inline(t.match(item)[2]) + '</li>').join('');
      out.push(ordered ? `<ol start="${+list[1]}">${body}</ol>` : `<ul>${body}</ul>`);
      i += rows.length;
    } else {
      out.push('<p>' + inline(line.replace(/^>\s?/, '')) + '</p>');
      i++;
    }
  }
  return out.join('');
}
export function shareHTML(s) {
  const h = escaped;
  const badge = (text, tone) => `<span class="badge ${tone}">${h(text)}</span>`;
  const block = (label, value) => (value ? `<h4>${label}</h4><pre>${h(value)}</pre>` : '');
  const issueList = s.issues
    .map(
      (
        x,
      ) => `<article class="problem ${x.tone}"><b>${h(x.title)}</b> <a href="#${x.anchor}">${h(x.location)} ↗</a>
 <p>${h(x.reason)}</p>${x.source ? `<blockquote>相关原文「${h(x.source)}」</blockquote>` : ''}
 ${x.rule ? `<a href="#score-${x.rule}">查看 ${x.rule} 标准</a>` : ''}</article>`,
    )
    .join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
 <meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow">
 <title>评镜 · ${h(s.id)} · ${h(s.title)}</title><style>
 *{box-sizing:border-box}html{scroll-padding-top:18px}body{margin:0;background:#f2f5f8;color:#1b3044;font:15px/1.7 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
 main{max-width:920px;margin:auto;padding:24px 18px}header,section{border-radius:16px;padding:24px 30px;background:white;margin-bottom:16px;border:1px solid #dfe7ec}header{background:#102e3c;color:white;border:none}
 h1,h2,h3,h4,p,pre{margin:6px 0}h1{font-size:25px;line-height:1.45;margin:14px 0}h2{font-size:18px;margin-top:0}h3{font-size:15px}h4,small,footer{font-size:13px;color:#536c7c}header p{font-size:13px;color:#c9dce2}header strong{color:#8be3c6}
 a{color:#006e62;text-decoration:underline;text-underline-offset:3px;font-size:13px}nav{display:flex;gap:18px;flex-wrap:wrap;margin:12px 6px 20px}
 .badge{display:inline-block;font-size:13px;border-radius:7px;padding:3px 9px;font-weight:650;margin-right:8px}.green{background:#e1f7ef;color:#006853}.red{background:#fff0ee;color:#ae3432}.amber{background:#fff4de;color:#97560d}.muted{background:#edf1f4;color:#536c7c}
 .problem{border-left:3px solid;padding:12px 16px;margin:10px 0;border-radius:6px}.problem p{color:#283c50}.problem a{display:inline-block;margin:0 6px}blockquote{margin:5px 0;font-size:14px;color:#495f70}
 pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;background:#f6f8fa;border-radius:8px;padding:12px 16px}pre span{display:block;min-height:1.7em}pre span.hot,:target{background:#fff3d6;outline:2px solid #e6b34b}article,details{border-top:1px solid #e0e8ec;padding:13px 0}details pre{font-size:13px}summary{cursor:pointer}summary small,article small{display:block;margin-top:4px}.seq{font-weight:700;color:#00776a;margin-right:10px}footer{text-align:center;margin:20px 0}${richCSS}
 @media(max-width:600px){main{padding:10px}header,section{padding:16px}h1{font-size:20px}nav{gap:12px}}@media print{body{background:#fff}section{padding:10px}nav{display:none}article{break-inside:avoid}pre{white-space:pre-wrap}}
 </style></head><body><main><header><strong>评镜　/　单题评测记录</strong><h1>${h(s.id)}　${h(s.title)}</h1><div>${badge(s.state, s.tone)}${h(s.score)}</div>
 <p>${h(s.meta)}</p><p>${h(s.context)}</p><p>${h(s.time)}</p></header>
 <nav><a href="#issues">问题定位</a><a href="#scores">逐项评分</a><a href="#answers">题面与回答</a><a href="#trace">Trace 过程</a></nav>
 <section id="issues"><h2>问题定位 · ${s.issues.length}</h2>${issueList || h(s.empty)}</section>
 <section id="scores"><h2>逐项评分 ${s.grading ? `<a href="#trace-${s.grading.slice(1)}">判分步骤 ${s.grading} ↗</a>` : ''}</h2><p>${h(s.success)}</p>${s.explain ? `<p><b>怎么算的：</b>${h(s.explain)}</p>` : ''}
 ${s.rules.map((x) => `<article id="score-${x.id}">${badge(x.verdict, x.tone)}<b>${x.id}　${x.type}</b><p>${h(x.rule)}</p><small>${h(x.evidence || '暂无判分证据')}</small></article>`).join('')}${block('判分备注', s.note)}</section>
 <section id="answers"><h2>题面与回答</h2>${block('已有背景', s.background)}
 ${s.turns
   .map(
     (t, i) =>
       `${block('第 ' + (i + 1) + ' 轮 · 用户输入', t.input)}<h4 id="answer-${i + 1}">第 ${i + 1} 轮 · Agent 回答</h4><pre>${t.answer
         .split('\n')
         .map(
           (l, j) =>
             `<span id="answer-${i + 1}-${j + 1}" class="${t.lines.includes(j + 1) ? 'hot' : ''}">${h(l)}</span>`,
         )
         .join('')}</pre>${t.reference ? `<h4>标准答案</h4><div class="md">${rich(t.reference)}</div>` : ''}`,
   )
   .join('')}</section>
 <section id="trace"><h2>Trace · ${s.events.length} 步</h2><p>${h(s.traceNote)}</p>
 ${
   s.events
     .map((t) => {
       const title = `<b class="seq">#${t.num}</b>${h(t.title)}<small>${h(t.meta)}</small>${t.summary ? `<p>${h(t.summary)}</p>` : ''}`;
       return t.input || t.output
         ? `<details id="trace-${t.num}"><summary>${title}</summary>${block('输入', t.input)}${block('输出', t.output)}</details>`
         : `<article id="trace-${t.num}">${title}</article>`;
     })
     .join('') || '未记录 Trace'
 }</section>
 <footer>评镜 · 单题只读快照　/　${h(s.batch)}　/　${h(s.id)}</footer></main></body></html>`;
}

export const evalSteps = [
  ['先考裁判', '拿标准答案让裁判判一遍，应该及格。不及格，说明题目或标准有问题，先改题。'],
  ['发题', '把题目发给 AI。有几轮就聊几轮，每轮回答都存下来。'],
  ['逐条判', '另一个 AI 当裁判，照着评分标准一条一条看，有还是没有，每条都写下依据。它看不到标准答案。'],
  ['算及格', '程序按规则算。「必须做到」全做到，「绝对不能」一条没碰，就及格。'],
  ['人来复核', '人拿标准答案再对一遍。哪条判错了就改判，常常判错就去改评分标准。'],
];
// 评测集导出。只含题目、标准答案和评分标准。选了附上真实判分时，才带上 runs 里的那一次。
// runs 的格式：{ 题号: { label, at, answers, grade } }
const safeLinks = (q) => (q.refs || []).filter(([, url]) => /^https:\/\//.test(url));
export function guideHTML(q) {
  const link = (url, text) => `<a href="${url}" target="_blank" rel="noreferrer">${text}</a>`;
  const row = (p, mean) =>
    `<tr><td><b>${titles[p]}</b>（编号 ${p}）</td><td>${mean}</td><td>${ruleHints[p]}</td></tr>`;
  return `<h3>一道题是怎么评出来的</h3>
 <ol>${evalSteps.map(([name, text]) => `<li><b>${name}。</b>${text}</li>`).join('')}</ol>
 <h3>怎么算及格</h3>
 <div class="tablewrap"><table><tr><th>类别</th><th>意思</th><th>怎么算</th></tr>
 ${row('M', '少了它，这个答案就没法用')}${row('V', '做了它，会把人带偏或者闯祸')}${row('Q', '不完美，但还能用')}</table></div>
 <p>「必须做到」全做到了，「绝对不能」一条没碰，就算及格。AI 的回答不用和标准答案一字不差，意思到了就行。</p>
 <h3>这些标准是怎么写出来的</h3>
 <ol><li><b>先写标准答案。</b>先说清好答案长什么样，再谈怎么打分。</li>
 <li><b>挑出缺了就不能用的。</b>一句一句看标准答案，删掉这句还能用吗？不能用，就写进「必须做到」。</li>
 <li><b>想想最坏会错成什么样。</b>编数据、替用户拍板、碰了用户的底线，写进「绝对不能」。</li>
 <li><b>剩下的小问题，归「小毛病」。</b></li>
 <li><b>每条都能用「有」或「没有」来回答。</b>不打 1～5 分，因为 3 分和 4 分差在哪，每个人想的不一样。</li>
 <li><b>拿真实的回答试一遍。</b>两个人判得不一样，或者判得太冤，就改标准。比如旧标准一定要测 2.99 分才算对，AI 测了 2.9 也被判不及格，后来的新题集改成两个都算对。</li></ol>
 ${
   q?.basis
     ? `<h3>「出自哪里」怎么看</h3>
 <div class="tablewrap"><table><tr><th>写着</th><th>指的是</th></tr>
 <tr><td>业务原文</td><td>出题参考的一份真实 PRD。业务上的数字和规则从这里来</td></tr>
 <tr><td>云帆的规则</td><td>云帆 AI PM 问需求、写稿子时要守的规矩。自己定的规矩，自己得做到</td></tr>
 <tr><td>上一版、标准复查</td><td>题目跑完后的判分记录，以及回头检查标准时的结论。写着「偏严」的，建议以后放宽</td></tr>
 <tr><td>题目里的要求、底线</td><td>用户在题目里直接说了</td></tr>
 <tr><td>补上的、出题时加的</td><td>上面几处都没写，出题时觉得需要，加上的。认不认，由你们定</td></tr></table></div>`
     : ''
 }
 <h3>参考了哪些公开的做法</h3>
 <ul><li>${link('https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents', 'Anthropic 讲怎么评测 AI Agent')}：每道题先备一份能及格的标准答案。好题目要让两个懂行的人判出一样的结果。要去看真实记录，才知道判得准不准。</li>
 <li>${link('https://hamel.dev/blog/posts/evals-faq/why-do-you-recommend-binary-passfail-evaluations-instead-of-1-5-ratings-likert-scales.html', 'Hamel Husain 的评测问答')}：只判「过」或「不过」，比打 1～5 分更清楚，不同的人判出来也更一致。</li>
 <li>${link('https://openai.com/index/healthbench/', 'OpenAI HealthBench')}：每道题单独写标准，好的表现和坏的表现分开，一条一条判。它用加分扣分，这里只判及不及格。</li></ul>`;
}
const slug = (t) => t.replace(/[\\/:*?"<>|\s]+/g, '-');
export const suiteFile = (s, full, type) =>
  `评镜-评测集-${slug(s.name)}${s.rev ? '-R' + s.rev : ''}${full ? '' : '-只含题目'}.${type}`;
export function csvText(rows) {
  const cell = (t) =>
    '"' +
    String(t ?? '')
      .replace(/^(\s*[=+@-])/, "'$1")
      .replaceAll('"', '""') +
    '"';
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n');
}
export function suiteCSV(s, { full = true, links = false, runs = {} } = {}) {
  const real = full && Object.keys(runs).length > 0;
  const rows = [
    [
      ...['题号', '题目', '内容', '编号', '题面或标准', '标准答案', '为什么有这条', '出自哪里'],
      ...(real ? ['最近一次 AI 的表现', '裁判写的依据'] : []),
      '判定（自己填）',
    ],
  ];
  for (const q of s.questions) {
    const run = real && runs[q.id];
    const add = (kind, id, text, answer = '', why = '', from = '', did = '', proof = '') =>
      rows.push([
        ...[q.id, q.name, kind, id, text, answer, why, from],
        ...(real ? [safeText(did), safeText(proof)] : []),
        '',
      ]);
    if (full) add('这道题要做到什么', '', q.success);
    if (extraContext(q)) add('前面已经定下的', '', q.context);
    q.turns.forEach((t, i) =>
      add(`第 ${i + 1} 轮 · 用户说`, '', t, q.answers?.[i], '', '', run?.answers?.[i]),
    );
    if (!full) continue;
    for (const { id, text } of indexedRules(q)) {
      const { why, from } = q.basis?.[text] || {};
      const [hit, proof] = run?.grade?.items[id] || [];
      add(
        `${titles[id[0]]}（${ruleHints[id[0]]}）`,
        id,
        text,
        '',
        why,
        from,
        verdictWords[id[0]][hit],
        proof,
      );
    }
    if (run)
      add(
        '最近一次真实评测',
        '',
        nonempty([datetime(run.at), run.label]),
        '',
        '',
        '',
        explainGrade(run.grade),
      );
    if (q.note) add('判分时注意', '', q.note);
    if (links) for (const [name, url] of safeLinks(q)) add('业务原文链接', '', name + ' ' + url);
  }
  return csvText(full ? rows : rows.map((r) => r.slice(0, 5)));
}
function exampleHTML(q, run) {
  if (!run) return '';
  const h = (t) => escaped(safeText(t));
  const lines = indexedRules(q)
    .filter(({ id }) => run.grade.items[id])
    .map(({ id }) => {
      const [hit, proof] = run.grade.items[id],
        tone = !isBad(id, hit) ? 'ok' : id[0] === 'Q' ? 'soso' : 'no';
      return `<tr><td><b>${id}</b></td><td><span class="pill ${tone}">${verdictWords[id[0]][hit]}</span></td><td>${h(proof)}</td></tr>`;
    });
  return `<div class="example"><h3>拿一次真实评测来看</h3>
 <p class="sub">${h(nonempty([datetime(run.at), run.label]))}</p>
 <p><span class="pill ${run.grade.pass ? 'ok' : 'no'}">${run.grade.pass ? '及格' : '不及格'}</span> ${explainGrade(run.grade)}</p>
 <div class="tablewrap"><table><tr><th>编号</th><th>判定</th><th>裁判写的依据</th></tr>${lines.join('')}</table></div>
 <details><summary>AI 当时是怎么回答的（点开看全文）</summary>${q.turns.map((_, i) => `${q.turns.length > 1 ? `<h4>第 ${i + 1} 轮</h4>` : ''}<div class="md plain">${rich(safeText(run.answers[i] || '没有记录到回答'))}</div>`).join('')}</details></div>`;
}
export function suiteHTML(s, { full = true, links = false, runs = {}, at = Date.now() } = {}) {
  const h = escaped,
    real = full && Object.keys(runs).length > 0;
  const steps = s.questions
    .map(
      (q) =>
        `<tr><td><a href="#${h(q.id)}">${h(q.id)}</a></td><td>${h(q.name)}</td>${full ? `<td>${h(q.success)}</td>` : ''}</tr>`,
    )
    .join('');
  const rules = (q) =>
    ['M', 'V', 'Q']
      .map(
        (p) =>
          `<h3 class="${p}">${titles[p]}<small>${ruleHints[p]}</small></h3>` +
          indexedRules(q)
            .filter((r) => r.id[0] === p)
            .map(({ id, text }) => {
              const { why, from } = q.basis?.[text] || {};
              return `<article><b class="num">${id}</b><div>${h(text)}${why ? `<small>为什么：${h(why)}</small>` : ''}${from ? `<small>出自：${h(from)}</small>` : ''}</div></article>`;
            })
            .join(''),
      )
      .join('');
  const answer = (text) =>
    !full || !text
      ? ''
      : text.length > 900
        ? `<details><summary>标准答案（比较长，点开看全文）</summary><div class="md">${rich(text)}</div></details>`
        : `<h4>标准答案</h4><div class="md">${rich(text)}</div>`;
  const cards = s.questions
    .map(
      (q) => `<section id="${h(q.id)}"><h2><span class="num">${h(q.id)}</span>${h(q.name)}</h2>
 ${full ? `<p class="goal"><b>要做到什么：</b>${h(q.success)}</p>` : ''}
 ${extraContext(q) ? `<h4>前面已经定下的</h4><pre>${h(q.context)}</pre>` : ''}
 ${q.turns.map((t, i) => `<h4>${q.turns.length > 1 ? `第 ${i + 1} 轮 · ` : ''}用户说</h4><pre class="ask">${h(t)}</pre>${answer(q.answers?.[i])}`).join('')}
 ${full ? rules(q) + (q.note ? `<p class="note"><b>判分时注意：</b>${h(q.note)}</p>` : '') + exampleHTML(q, runs[q.id]) : ''}
 ${
   full && links && safeLinks(q).length
     ? `<p class="refs">业务原文：${safeLinks(q)
         .map(([name, url]) => `<a href="${h(url)}" target="_blank" rel="noreferrer">${h(name)}</a>`)
         .join('　')}</p>`
     : ''
 }</section>`,
    )
    .join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
 <meta name="referrer" content="no-referrer"><title>${h(s.name)} · 评测集</title><style>
 *{box-sizing:border-box}body{margin:0;background:#f2f5f8;color:#1b3044;font:16px/1.75 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
 main{max-width:880px;margin:auto;padding:24px 18px}header,section{border-radius:16px;padding:24px 30px;background:#fff;margin-bottom:16px;border:1px solid #dfe7ec;scroll-margin-top:12px}header{background:#102e3c;color:#fff;border:0}header p{color:#c9dce2;margin:4px 0}
 h1{font-size:26px;line-height:1.4;margin:0 0 8px}h2{font-size:20px;line-height:1.45;margin:0 0 12px}h3{font-size:16px;margin:24px 0 6px}h4{font-size:14px;color:#536c7c;margin:18px 0 4px}p{margin:8px 0}a{color:#006e62}
 table{border-collapse:collapse;width:100%;font-size:15px}th,td{border:1px solid #dbe5ea;padding:8px 11px;text-align:left;vertical-align:top}th{background:#eff4f7}.tablewrap{overflow-x:auto;margin:8px 0}th:first-child,td:first-child{white-space:nowrap}.md th:first-child,.md td:first-child{white-space:normal}
 pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;background:#f5f7f9;border-radius:8px;padding:10px 16px;margin:6px 0}pre.ask{background:#eaf2fc;border-left:3px solid #5b93d6}
 .num{color:#00776a;font-weight:700;margin-right:10px}.goal{background:#f5f7f9;border-radius:8px;padding:10px 16px}article{display:flex;border-top:1px solid #e4ebef;padding:11px 0}article small{display:block;color:#5a7181;font-size:14px;margin-top:3px}
 h3 small{font-weight:400;font-size:13px;border-radius:6px;padding:2px 8px;margin-left:10px}h3.M small{background:#e1f7ef;color:#006853}h3.V small{background:#fff0ee;color:#ae3432}h3.Q small{background:#fff4de;color:#97560d}
 .example{margin-top:26px;border-top:2px solid #dfe7ec;padding-top:4px}.sub{color:#5a7181;font-size:14px}.pill{display:inline-block;border-radius:6px;padding:1px 9px;font-size:14px;font-weight:600;white-space:nowrap}.pill.ok{background:#e1f7ef;color:#006853}.pill.no{background:#fff0ee;color:#ae3432}.pill.soso{background:#fff4de;color:#97560d}
 .note{background:#fff9ec;border-radius:8px;padding:10px 16px}.refs{font-size:14px}summary{cursor:pointer;color:#006e62;font-weight:600;margin:14px 0 6px}footer{text-align:center;color:#536c7c;font-size:13px;margin:20px 0}${richCSS}.md.plain{background:#f7f9fc;border-color:#a9b9c9}
 @media(max-width:600px){main{padding:10px}header,section{padding:16px}h1{font-size:21px}}@media print{body{background:#fff}article{break-inside:avoid}}
 </style></head><body><main><header><h1>${h(s.name)}</h1><p>${s.questions.length} 道题${s.rev ? '　·　第 ' + s.rev + ' 版' : ''}　·　${h(datetime(at))} 导出</p>
 <p>${full ? '每道题都写了用户怎么说、AI 该怎么答、怎么判对错。拿 AI 的回答和标准答案对照着看就行。' : '只含题目，不含标准答案和评分标准。'}</p></header>
 <section><h2>一共考哪几题</h2><div class="tablewrap"><table><tr><th>题号</th><th>题目</th>${full ? '<th>要做到什么</th>' : ''}</tr>${steps}</table></div></section>
 ${full ? `<section><h2>先看懂评分标准</h2>${guideHTML(s.questions.find((q) => q.basis))}</section>` : ''}
 ${cards}<footer>由评镜评测台导出。${real ? '附了每道题最近一次真实评测的回答和判分。' : '不含评测记录。'}</footer></main></body></html>`;
}
