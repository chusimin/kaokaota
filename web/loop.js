import { issuesOf, kinds, causes, families } from './diagnosis.js';
import { indexedRules } from './rule-tools.js';
import { safeText } from './share.js';
export function makeLoop({
  api,
  e,
  btn,
  modal,
  field,
  head,
  tag,
  toast,
  sync,
  $,
  dlg,
  openDetail,
  fail,
  sure,
  download,
  time,
  live,
  get,
  show,
  editQ,
}) {
  let record,
    from = '',
    selected = '',
    timer,
    patch,
    plan,
    manual,
    active = [],
    markers = [],
    filter = '',
    cause = '',
    tab = '',
    serial = 0;
  const label = { M: '该做没做', V: '不该做却做了', Q: '小毛病', E: '没跑完' };
  // 存的是左边的词，页面上显示右边的大白话。
  const blame = { 评测体系: '题目或标准', Agent: 'Agent', 混合: '两边都有', 证据不足: '还说不准' };
  const plain = (s, words) => Object.entries(words).reduce((t, [k, v]) => t.replace(k, v), s);
  const results = { 规则修订: '标准改过', 新增退化: '变差了', 转为通过: '变好了', 保持通过: '一直及格', 仍未通过: '还是不及格', 未双评: '有一次没考' };
  const states = { 该项已通过: '改好了', 仍有问题: '还没改好', 待复测: '还没重考', 口径已变: '标准改过' };
  // 还没分析过的，原因和类型只是占位，不拿出来说。
  const guessed = (f) => f.confidence === '待复核';
  const type = (f) => f.id[0],
    cls = (f) => 'lpc lp' + type(f);
  const action = (a, title, id = '', style = 'slim') => btn('lp' + a, title, '', style, id);
  const refName = (r) => '步骤 ' + r.step + (r.line ? ' · 第 ' + r.line + ' 行' : '');
  const chip = (f) => `<span class="${cls(f)}">${e(f.key)} · ${label[type(f)]}</span>`;
  const names = {
    lpBatch: '当前批次',
    lpType: '标注类型',
    lpFilter: '问题类型',
    lpCause: '问题归因',
    lpKind: '错误类型',
    lpGroup: '问题分组',
    lpPriority: '优先级',
    lpRepeat: '运行次数',
    lpFrom: '对比基线',
    lpTarget: '校准目标',
  };
  const pick = (id, opts, cur) =>
    `<select aria-label="${e(names[id] || '证据所在步骤')}" id="${id}">${opts
      .map((v) => {
        const [k, t] = Array.isArray(v) ? v : [v, v];
        return `<option value="${e(k)}" ${String(k) === String(cur) ? 'selected' : ''}>${e(t)}</option>`;
      })
      .join('')}</select>`;
  const find = (s, id) => s?.questions.find((q) => q.id === id);
  const suite = () => get().state.suites.find((s) => s.id === get().b.suite.id);
  function traceMenu({ r, b, q }) {
    active = issuesOf(q, r, b.annotations);
    if (!active.length) return '';
    return `<section class="lp lpMenu" id="lpMenu"><div class="lpRow"><strong>问题定位 · ${active.length}</strong>${pick('lpType', [['', '全部类型'], ...Object.entries(label)], '')}<label><input type="checkbox" id="lpOnly"> 只看问题步骤</label>${action('Open', '批次分析', b.id)}</div>${active
      .map(
        (f, i) =>
          `<div class="lpNote" id="lpNote${i}" data-kind="${type(f)}"><div class="lpRow">${chip(f)}${guessed(f) ? '' : tag(f.kind)} ${f.refs.map((r, j) => action('Jump', refName(r), i + '@' + j, 'text slim')).join('')}${action('Edit', '标注 / 纠正', String(i))}</div><b>${e(f.rule)}</b><div>${e(f.reason)}</div>${f.refs
            .filter((r) => r.line)
            .map((r) => `<small>「${e(r.quote)}」</small>`)
            .join(
              '',
            )}${f.kind === '内容遗漏' && !guessed(f) ? '<small>这里少写了内容，只能指到是哪一步。</small>' : ''}</div>`,
      )
      .join('')}</section>`;
  }
  function reveal(node) {
    if (!node) return toast('这份记录没有对应的原文');
    for (let p = node; p && p !== dlg; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
    node.scrollIntoView({ block: 'center' });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (node.isConnected) node.scrollIntoView({ block: 'center', behavior: 'instant' });
      }),
    );
    node.animate([{ outline: '3px solid #444' }, { outline: '3px solid transparent' }], 1500);
  }
  function mark({ r }) {
    const box = $('traceBox');
    markers = [];
    if (!box || !$('lpMenu')) return;
    const all = (sel) => [...box.querySelectorAll(sel)];
    const rows = all('details.vz-s');
    active.forEach((f, i) => {
      markers[i] = f.refs.map((ref) => {
        const n = String(ref.step).padStart(2, '0'),
          out = r.trace[ref.step - 1]?.output;
        const raw = box.querySelector(`.vz-rec[data-num="${n}"]`);
        const turn = Number(r.trace[ref.step - 1]?.title.match(/第\s*(\d+)\s*轮/)?.[1]);
        const ans = r.answers[turn - 1] === out ? turn - 1 : r.answers.indexOf(out);
        const row =
          raw?.closest('details.vz-s') ||
          (ans >= 0 && box.querySelector(`[data-key="a${ans + 1}"]`)) ||
          rows.find((x) => x.dataset.steps?.split(' ').includes(n));
        const target = row || raw?.closest('details') || box.querySelector('#trace-' + n)?.closest('details');
        if (!target) return null;
        const badge = () => action('Back', f.id + ' · ' + (guessed(f) ? label[type(f)] : f.kind), i, 'slim lpPin ' + cls(f));
        const head = target.querySelector(':scope>summary .vz-t') || target.querySelector('summary');
        if (head && !head.querySelector(`.lpPin[data-id="${i}"]`))
          head.insertAdjacentHTML('beforeend', badge());
        let line;
        if (ref.line) {
          const pre = [...(raw?.querySelectorAll('.vz-io') || [])]
            .find((t) => t.querySelector('small')?.textContent === '输出')
            ?.querySelector('pre');
          if (pre) {
            if (!pre.querySelector('[data-trace-line]'))
              pre.innerHTML = pre.textContent
                .split('\n')
                .map((t, j) => `<span data-trace-line="${j + 1}">${e(t)}</span>`)
                .join('\n');
            line = pre.querySelector(`[data-trace-line="${ref.line}"]`);
            if (!line?.textContent.includes(ref.quote)) line = null;
          } else if (ans >= 0) line = target.querySelector(`[data-trace-line="${ref.line}"]`);
          if (line) {
            const cell = line.tagName === 'TR' ? line.querySelector('td,th') : line;
            line.classList.add('lpMarked', 'lp' + type(f));
            cell?.insertAdjacentHTML('beforeend', badge());
          }
        }
        return line || raw || target;
      });
    });
    const apply = () => {
      const k = $('lpType').value;
      active.forEach((f, i) => {
        $('lpNote' + i).hidden = !!k && type(f) !== k;
      });
      for (const b of all('.lpPin')) b.hidden = !!k && !b.classList.contains('lp' + k);
      for (const m of all('.lpMarked')) m.classList.toggle('lpDim', !!k && !m.classList.contains('lp' + k));
      for (const s of rows) s.hidden = $('lpOnly').checked && !s.querySelector('.lpPin:not([hidden])');
      for (const s of all('.vz-g'))
        s.hidden = $('lpOnly').checked && !s.querySelector('.lpPin:not([hidden])');
    };
    $('lpType').onchange = $('lpOnly').onchange = apply;
  }
  function editNote(f, b, r, back) {
    manual = { f, b, r, back };
    const steps = [['', '未选步骤'], ...r.trace.map((t, i) => [i + 1, '#' + (i + 1) + ' ' + t.title])];
    modal(
      '复核标注 · ' + f.key,
      `<div class="lp"><p>${e(f.rule)}</p><p class="sub">裁判依据　${e(f.why)}</p><div class="lpRow">${pick('lpCause', causes.map((c) => [c, blame[c]]), f.cause)}${pick('lpKind', kinds, f.kind)}${pick('lpGroup', families, f.family)}${pick('lpPriority', ['P0', 'P1', 'P2'], f.priority)}</div>${field('判断依据', 'lpReason', f.reason, 3)}${field('修复建议', 'lpFix', f.fix, 2)}<p>选择原始输出，复制能唯一定位到某一行的片段。遗漏只选步骤，矛盾需两处证据。</p>${Array.from({ length: Math.max(2, f.refs.length) }, (_, i) => `<div class="lpRef">${pick('lpStep' + i, steps, f.refs[i]?.step || '')}<pre></pre>${field('证据 ' + (i + 1), 'lpQuote' + i, f.refs[i]?.quote || '')}</div>`).join('')}<p class="sub">怪 Agent 的，和两边都有问题的，会放进失败案例库。这里不会改分。</p></div>`,
      action('Abort', '取消') + action('SaveNote', '确认归因并保存', '', 'primary'),
    );
    for (const node of dlg.querySelectorAll('.lpRef')) {
      const sel = node.querySelector('select');
      sel.onchange = () => {
        node.querySelector('pre').textContent = r.trace[+sel.value - 1]?.output || '';
      };
      sel.onchange();
    }
  }
  const formatBatch = (b) => b.version + ' · R' + b.suite.rev + ' · ' + time(b.start);
  const choose = (b, list) =>
    `<div class="lpRow lpSwitch"><b>看哪一次</b>${pick(
      'lpBatch',
      list.map((x) => [x.id, formatBatch(x)]),
      b.id,
    )}${action('Report', '看成绩单', b.id)}${b.loop ? action('Open', '回到第一次', b.loop.root) : ''}</div>`;
  function chooseSuite(b, list) {
    const latest = new Map([[b.suite.id, b]]);
    for (const x of list) if (!latest.has(x.suite.id)) latest.set(x.suite.id, x);
    if (latest.size < 2) return '';
    return `<div class="lpRow lpSwitch"><b>题集</b>${pick('lpBatch', [...latest.values()].map((x) => [x.id, x.suite.name]), b.id)}</div>`;
  }
  // 复盘三步，一次只看一步。
  const steps = [
    ['why', '错在哪'],
    ['fix', '怎么改'],
    ['diff', '变好没有'],
  ];
  const stepBar = (now) =>
    `<div class="tabs lpTabs">${steps.map(([k, t]) => action('Tab', t, k, k === now ? 'active' : '')).join('')}</div>`;
  function timeline(b, list) {
    const trail = [b];
    const visited = new Set([b.id]);
    // 沿已保存的比较关系找回基线，避免把不同修复分支拼在一起。
    while (trail[0].loop && trail.length < 6) {
      const prior = list.find((t) => t.id === trail[0].loop.compare);
      if (!prior || visited.has(prior.id)) break;
      trail.unshift(prior);
      visited.add(prior.id);
    }
    while (trail.length < 6) {
      const child = list.find((t) => t.loop?.compare === trail.at(-1).id && !visited.has(t.id));
      if (!child) break;
      trail.push(child);
      visited.add(child.id);
    }
    if (trail.length < 2) return '';
    const ids = trail.map((t) => t.id);
    const phase = (t, n, title) => {
      if (!t)
        return (
          '<div class="lpStage lpEmpty"><small>' +
          n +
          '</small><strong>' +
          title +
          '</strong><small>暂无批次</small></div>'
        );
      const rows = t.rows.filter((r) => r.grade),
        passed = rows.filter((r) => r.grade.pass).length,
        quality = rows.reduce((n, r) => n + r.grade.quality.length, 0);
      const note = live(t)
        ? '运行中 · ' + rows.length + ' / ' + t.rows.length + ' 题'
        : passed +
          ' / ' +
          rows.length +
          ' 题及格 · ' +
          quality +
          ' 个小毛病' +
          (rows.length < t.rows.length ? ' · ' + (t.rows.length - rows.length) + ' 题未判' : '');
      return (
        '<button type="button" data-act="lpOpen" data-id="' +
        e(t.id) +
        '" class="lpStage ' +
        (t.id === b.id ? 'isNow' : '') +
        '"><small>' +
        n +
        '　R' +
        t.suite.rev +
        '　·　' +
        e(time(t.start)) +
        '</small><strong>' +
        title +
        '</strong><span>' +
        e(note) +
        '</span></button>'
      );
    };
    const cards = trail
      .map((t, i) =>
        phase(
          t,
          String.fromCharCode(65 + i),
          i === 0
            ? '第一次考'
            : { score: '旧回答重新判分', all: '全部重考', issues: '只考有问题的', cases: '考失败案例' }[t.loop?.mode] ||
                '又考一次',
        ),
      )
      .join('');
    return (
      '<div class="lpTrail">' +
      cards +
      '</div><div class="lpRow lpNoteBar"><small>每一格是一次评测，点开看那一次。</small>' +
      action('AllCols', '横向对照', ids.join('@')) +
      '</div>'
    );
  }
  function deltaPanel(x, b, list) {
    const d = x.delta,
      others = list.filter((t) => t.id !== b.id && t.suite.id === b.suite.id && !live(t));
    if (!others.length)
      return section('<h3>和上一次比</h3><p class="sub">这套题只考过这一次，还没有别的成绩可以比。改完再考一次，这里就会列出哪些题变好了。</p>');
    const column = `<div class="lpRow"><h3>和这次比</h3>${pick('lpFrom', [['', '选择基线'], ...others.map((t) => [t.id, formatBatch(t)])], d?.left || '')}${d ? action('Pair', '逐题对照', d.left) + action('Summary', x.summarizing ? '正在总结…' : 'AI 总结', '', 'slim') : ''}</div>`;
    if (!d) return section(column);
    const m = d.metrics,
      stat = (title, k, fmt = (x) => x) =>
        `<div><small>${title}</small><strong>${m.map((t) => (t[k] == null || !d.total ? '—' : fmt(t[k]))).join(' → ')}</strong></div>`;
    const names = (ids) => (ids.length ? ids.join('、') : '—');
    const details = d.rows
      .map(
        (t) =>
          `<tr><td>${e(t.id + ' ' + t.name)}</td><td>${e(names(t.old))}</td><td>${e(names(t.now))}</td><td class="${t.reason ? 'sub' : t.result === '新增退化' ? 'lpBad' : t.result === '转为通过' ? 'lpGood' : ''}">${e(plain(t.result, results))}</td><td class="lpGood">${t.reason ? '—' : e(names(t.minus))}</td><td class="lpBad">${t.reason ? '—' : e(names(t.plus))}</td><td>${action('Diff', '查看', t.id)}</td></tr>`,
      )
      .join('');
    return section(
      column +
        `<p class="sub">${d.grading ? '同一份回答重新判分，变的只是分数，不是 Agent。' : '题目、标准、模型和裁判都一样的才能比。'}能比的有 ${d.total} 道。${d.grading ? '' : '用时和 Token 是平均每道题的，不算判分。'}${d.stability ? '连考 ' + d.stability[2] + ' 遍都及格的有 ' + d.stability[0] + ' / ' + d.stability[1] + ' 道。' : ''}</p><div class="lpStats">${stat('及格', 'pass')}${stat('碰了不该做的', 'veto')}${stat('有小毛病', 'quality')}${d.grading ? '' : stat('平均用时', 'ms', (x) => (x / 1000).toFixed(1) + ' 秒') + stat('平均 Token', 'tokens', (n) => n.toLocaleString())}</div>${x.summary ? `<p class="lpSummary">${e(x.summary.text || x.summary.error)}</p>` : ''}<div class="lpScroll"><table><thead><tr>${['题目', '那次的问题', '这次的问题', '结果', '改好的', '新出的', ''].map((n) => '<th>' + n + '</th>').join('')}</tr></thead><tbody>${details}</tbody></table></div>`,
    );
  }
  function reportText(b, x) {
    const rows = b.rows.filter((r) => r.grade),
      stats = rows.filter((r) => r.grade.pass).length;
    const out = [
      '# ' + b.suite.name + ' · ' + b.version,
      '',
      b.agent.name + ' · ' + b.build + ' · R' + b.suite.rev + ' · ' + time(b.start),
      '批次 ' + b.id,
      '',
      stats +
        ' / ' +
        rows.length +
        ' 道通过，' +
        rows.filter((r) => r.grade.veto).length +
        ' 道触发否决，' +
        rows.filter((r) => r.grade.quality.length).length +
        ' 道有质量问题。',
    ];
    if (x.delta) {
      const d = x.delta;
      out.push(
        '',
        '## ' + (d.grading ? '原答回评' : '版本对比'),
        '',
        '基线 ' + d.left + '，共 ' + d.total + ' 道可比。',
        x.summary?.text || '',
        '',
        '|题号|原问题|本次问题|统计口径与结果|',
        '|---|---|---|---|',
        ...d.rows.map((t) =>
          [
            '',
            t.id,
            t.before == null ? '未判分' : t.old.join('、') || '无',
            t.after == null ? '未判分' : t.now.join('、') || '无',
            t.result,
            '',
          ].join('|'),
        ),
      );
    }
    out.push('', '## 归因与修复建议', '', x.stale ? '评分已变化，请重新分析。' : x.status || '待分析');
    for (const c of causes) {
      const group = x.issues.filter((f) => f.cause === c);
      if (!group.length) continue;
      out.push('', '### ' + c + ' · ' + group.length + ' 项');
      for (const f of group) {
        out.push(
          '',
          '#### ' + f.key + ' · ' + f.family + ' · ' + f.priority + ' · ' + f.confidence,
          '',
          f.rule,
          '',
          '判分依据　' + f.why,
          '',
          '复核　' + f.reason,
        );
        if (f.fix) out.push('', '建议　' + f.fix);
        for (const ref of f.refs) out.push('', '- ' + refName(ref) + (ref.quote ? '　' + ref.quote : ''));
      }
    }
    if (!x.issues.length) out.push('', '已判分题目中没有发现问题。');
    if (x.rules)
      out.push(
        '',
        '## 评测修订 R' + x.rules.rev,
        '',
        ...x.rules.changes.map((r) => '- ' + r.key + '　' + r.old + ' → ' + r.text),
      );
    if (x.repair) out.push('', '## 云帆修订 ' + x.repair.build, '', x.repair.after);
    return safeText(out.join('\n')).replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('](', '] (');
  }
  const section = (html, klass = '') => `<section class="box pad lpSection ${klass}">${html}</section>`;

  function problems(x, b) {
    const items = x.issues,
      counts = items.filter((f) => !cause || f.cause === cause),
      shown = counts.filter((f) => !filter || type(f) === filter);
    const row = (f) =>
      `<article class="lpIssue"><div class="lpRow">${chip(f)}${guessed(f) ? '' : tag(blame[f.cause]) + tag(f.kind) + tag(f.manual ? f.confidence : '把握' + f.confidence)}</div><b>${e(f.rule)}</b><div>${e(f.reason)}</div>${f.fix ? `<div class="lpFix">建议　${e(f.fix)}</div>` : ''}<div class="lpRow">${f.refs.map((r, i) => action('Evidence', refName(r), b.id + '@' + f.key + '@' + i, 'text slim')).join('')}<span class="lpMore">${action('Judge', '复核标注', f.key, 'text slim')}${action('Grade', '核对评分', f.qid, 'text slim')}${action('Question', '编辑题目', f.qid, 'text slim')}${action('Cal', '正反例校准', f.qid, 'text slim')}</span></div></article>`;
    const issueCount = new Set(items.map((f) => f.qid)).size;
    const reviewed = items.filter((f) => f.confirmed).length;
    // 分析过的按问题分组，没分析过的按题分组。
    const group = (f) => (guessed(f) ? f.qid + '　' + (find(suite(), f.qid)?.name || '') : f.family);
    const groups = [...new Set(shown.sort((a, b) => a.priority.localeCompare(b.priority)).map(group))];
    if (!items.length) return section('<h3>没有要复盘的问题</h3><p class="sub">判完的题都及格，也没有小毛病。</p>');
    return section(
      `<div class="lpRow"><h3>${issueCount} 道题，${items.length} 个问题</h3>${reviewed ? tag('已确认 ' + reviewed + ' 个') : ''}${x.stale || x.status ? tag(x.stale ? '改过分，要重新分析' : x.status) : ''}${action('Analyze', x.at ? '重新分析' : 'AI 分析原因', '', 'primary')}</div><p class="sub">${e(x.error || (x.at ? time(x.at) + ' 分析过。点步骤能看原话。' : '还没分析。点一下，AI 会看完整个过程，说清是 Agent 没做好，还是题目和标准有问题。会用一点额度。'))}</p><div class="lpRow">${x.at ? ['', ...causes.filter((c) => items.some((f) => f.cause === c))].map((c) => action('Cause', (c ? blame[c] : '全部') + ' ' + items.filter((f) => !c || f.cause === c).length, c, 'slim ' + (cause === c ? 'primary' : ''))).join('') : ''}${pick('lpFilter', [['', '全部类型'], ...Object.entries(label)], filter)}</div>${
        groups
          .map(
            (g) =>
              `<details class="lpGroup" open><summary>${e(g)} · ${shown.filter((f) => group(f) === g).length}</summary>${shown
                .filter((f) => group(f) === g)
                .map(row)
                .join('')}</details>`,
          )
          .join('') || '<p class="sub">当前范围没有问题。</p>'
      }`,
    );
  }
  function controls(x, b, list, s) {
    if (!s) return section('<h3>怎么改</h3><p class="sub">这套题已经删掉了，没法接着改。</p>');
    const rule = x.rules;
    const hist = list.filter((t) => x.history.includes(t.id));
    return section(`<div class="lpRow"><h3>按这三步来</h3>${b.suite.rev === s.rev ? '' : tag('题目从 R' + b.suite.rev + ' 改到了 R' + s.rev)}</div><div class="lpGrid">
  <div><h4>1　先看标准有没有冤枉它</h4><p>标准写得不清楚，就先改标准，再拿旧回答重新判一次分。</p>${action('Rules', 'AI 改标准')}${action('Run', '旧回答重新判分', 'score')}${rule?.rev === s.rev ? action('Undo', '撤回这次修改') : ''}${rule ? `<details><summary>R${rule.rev} 修改记录</summary>${rule.changes.map((c) => `<p>${e(c.key + '　' + c.old + ' → ' + c.text)}</p>`).join('')}</details>` : ''}${Object.entries(
    x.calibration || {},
  )
    .map(([id, t]) => action('Cal', id + ' R' + t.rev + (t.pass ? ' 校准通过' : ' 需核对'), id))
    .join('')}</div>
  <div><h4>2　再改 Agent</h4><p>${x.policy != null ? '先看建议，你点了确认才会写进本机的云帆。' : 'AI 写好修改建议，你拿去改自己的 Agent。'}</p>${action('Plan', 'AI 给建议')}${x.repair ? `<details><summary>已应用 · ${e(x.repair.build)}</summary><pre>${e(x.repair.after)}</pre>${x.policy === x.repair.after ? action('Rollback', '预览回退') : ''}</details>` : ''}</div>
  <div><h4>3　改完重考 ${pick(
    'lpRepeat',
    [
      ['1', '每题 1 次'],
      ['2', '每题 2 次'],
      ['3', '每题 3 次'],
    ],
    1,
  )}</h4><p>考完会自动分析和总结，会用额度。</p>${action('Run', '只考有问题的', 'issues', 'primary slim')}${action('Run', '全部重考', 'all')}${action('Run', '考失败案例', 'cases')}</div></div>${hist.length ? `<div class="lpRow"><b>后来重考的</b>${hist.map((t) => action('Open', formatBatch(t), t.id)).join('')}</div>` : ''}`);
  }
  function library(x, b, top) {
    const items = x.cases.filter((c) => c.suite === b.suite.id);
    return (
      head(
        '失败案例库',
        b.agent.name + '　/　' + b.suite.name,
        items.length ? action('Run', '重考这些题', 'cases', 'primary') : '',
      ) +
      top +
      section(
        `<div class="lpRow">${items.length ? tag(new Set(items.map((t) => t.issue.qid)).size + ' 道题') + tag(items.length + ' 个问题') : ''}</div>${items.map((c) => `<article class="lpIssue"><div class="lpRow">${chip(c.issue)}<b>${e(c.name)}</b>${tag(c.issue.family)}${tag(plain(c.status, states))}</div><p>${e(c.issue.reason)}</p><div class="lpRow"><small>${e(c.version)} · R${c.rev} · ${time(c.at)}</small>${action('Evidence', '看原话', c.batch + '@' + c.issue.key + '@0')}${action('Open', '哪次考的', c.batch)}${c.last ? action('Open', '最近重考', c.last) : ''}</div></article>`).join('') || '<h3>还没有失败案例</h3><p class="sub">在「问题分析」里点「复核标注」，确认是 Agent 的问题，就会存到这里。改完 Agent 可以只重考这些题。</p>'}`,
      )
    );
  }
  async function mount() {
    clearTimeout(timer);
    const root = $('lpRoot'),
      { b, page, list } = get(),
      seq = ++serial;
    if (!root) return;
    if (selected !== b.id) {
      cause = filter = tab = '';
      selected = b.id;
      from = '';
    }
    const dest = new URL(location.href);
    if (from) dest.searchParams.set('from', from);
    else dest.searchParams.delete('from');
    history.replaceState(null, '', dest);
    const xs = list.some((t) => t.id === b.id) ? list : [b, ...list.filter((t) => t.agent.id === b.agent.id)];
    const x = await api('analysis', { id: b.id, from });
    if (seq !== serial || !root.isConnected) return;
    record = x;
    const top = choose(b, xs),
      s = suite(),
      now = tab || (from || b.loop ? 'diff' : 'why');
    root.innerHTML =
      page === 'library'
        ? library(x, b, chooseSuite(b, xs))
        : head(
            '问题分析',
            b.agent.name + '　/　' + b.suite.name + '　/　' + time(b.start),
            action('Refresh', '刷新') + (!live(b) ? action('Download', '下载分析报告') : ''),
          ) +
          top +
          (live(b)
            ? section(
                '正在评测，已完成 ' +
                  b.rows.filter((t) => t.grade).length +
                  ' / ' +
                  b.rows.length +
                  ' 道。' +
                  action('Report', '查看实时 Trace', b.id),
              )
            : stepBar(now) +
              { why: () => problems(x, b), fix: () => controls(x, b, xs, s), diff: () => timeline(b, xs) + deltaPanel(x, b, xs) }[now]());
    if ($('lpBatch')) $('lpBatch').onchange = (ev) => go(ev.target.value, '', page);
    if ($('lpFrom'))
      $('lpFrom').onchange = (ev) => {
        from = ev.target.value;
        mount().catch(fail);
      };
    if ($('lpFilter'))
      $('lpFilter').onchange = (ev) => {
        filter = ev.target.value;
        mount().catch(fail);
      };
    if (live(b) || xs.some((t) => live(t) && t.loop?.root === b.id) || x.status === '分析中' || x.summarizing)
      timer = setTimeout(async () => {
        if (!root.isConnected || seq !== serial) return;
        try {
          await sync();
          await mount();
        } catch (err) {
          fail(err);
        }
      }, 4000);
  }
  function go(id, left = '', p = 'analysis') {
    if (dlg.open) dlg.close();
    selected = id;
    from = left;
    cause = filter = tab = '';
    show(id, p);
  }
  async function compareQ(id) {
    const batches = await Promise.all(
      [record.delta.left, record.delta.right].map((id) => api('detail', { id })),
    );
    const panel = (b) => {
      const r = b.rows.find((x) => x.id === id),
        q = find(b.suite, id);
      if (!r) return '<div>本批未运行</div>';
      return `<div><strong>${e(formatBatch(b))}</strong>${action('Inspect', '原始 Trace', b.id + '@' + id)}<p>${e(b.model + ' · ' + b.build)}</p>${indexedRules(
        q,
      )
        .map(
          (t) =>
            `<details class="${issuesOf(q, r).some((x) => x.id === t.id) ? 'lpBad' : ''}"><summary>${e(t.id + ' ' + t.text)}</summary>${e(r.grade?.items[t.id]?.[1] || '未判分')}</details>`,
        )
        .join('')}${q.turns.map((t, i) => `<b>${e(t)}</b><pre>${e(r.answers[i])}</pre>`).join('')}</div>`;
    };
    modal('逐项对照 · ' + id, '<div class="lp lpPair">' + batches.map(panel).join('') + '</div>', '', true);
    dlg.classList.add('detailPanel');
  }
  function preview(target) {
    plan = target;
    modal(
      'Agent 修复预览',
      `<div class="lp"><p>${e(plan.reason)}</p><h4>当前补充指令</h4><pre>${e(plan.before || '暂无')}</pre>${field('修改后', 'lpAfter', plan.after, 8)}<p class="sub">${plan.local ? '只修改云帆 src/review-policy.json，后续评测立即使用。已打包的桌面端需重新构建。' : '外部 Agent 仅导出建议，请由接入方实施。'}</p></div>`,
      action('Export', '下载建议') +
        action('Abort', '取消') +
        (plan.local ? action('Apply', '确认应用到云帆', '', 'primary') : ''),
    );
  }

  async function act(a, id, el) {
    const { b, detail } = get(),
      s = suite(),
      [one, two, three] = id.split('@');
    const call = (name, body = {}) => api(name, { id: b.id, rev: s?.rev, ...body });
    if (a === 'lpJump') return reveal(markers[one]?.[two]);
    if (a === 'lpBack') return reveal($('lpNote' + id));
    if (a === 'lpOpen') return go(one, two);
    if (a === 'lpLibrary') return go(b.id, '', 'library');
    if (a === 'lpReport') return show(id, 'report');
    if (a === 'lpDownload')
      return download('问题分析-' + b.id + '.md', reportText(b, record), 'text/markdown');
    if (a === 'lpAllCols') {
      const ids = id.split('@');
      return show(ids.pop(), 'report', ids);
    }
    if (a === 'lpPair') return show(b.id, 'report', [id]);
    if (a === 'lpDiff') return compareQ(id);
    if (a === 'lpInspect') return openDetail(two, 2, one);
    if (a === 'lpGrade') return openDetail(id, 0, b.id);
    if (a === 'lpTab') {
      tab = id;
      return mount();
    }
    if (a === 'lpCause') {
      cause = id;
      return mount();
    }
    if (a === 'lpQuestion') {
      const q = find(s, id);
      if (!q) throw Error('当前题集中已没有该题');
      return editQ(s, q);
    }
    if (a === 'lpEvidence') {
      const key = two;
      await openDetail(key.split('.')[0], 2, one);
      const i = active.findIndex((f) => f.key === key);
      return reveal(markers[i]?.[+three] || $('lpNote' + i));
    }
    if (a === 'lpEdit') return editNote(active[id], detail.b, detail.r, true);
    if (a === 'lpJudge') {
      const f = record.issues.find((x) => x.key === id),
        snap = await call('detail');
      return editNote(
        f,
        snap,
        snap.rows.find((r) => r.id === f.qid),
        false,
      );
    }
    if (a === 'lpAbort') return dlg.close();
    const prev = el.innerHTML;
    el.disabled = true;
    el.textContent = '处理中…';
    try {
      if (a === 'lpSaveNote') {
        const { f, b: snap, r, back } = manual;
        const refs = [...dlg.querySelectorAll('.lpRef')]
          .map((node) => ({
            step: +node.querySelector('select').value,
            quote: node.querySelector('input').value,
          }))
          .filter((t) => t.step);
        await api('annotate', {
          id: snap.id,
          key: f.key,
          kind: $('lpKind').value,
          cause: $('lpCause').value,
          family: $('lpGroup').value,
          priority: $('lpPriority').value,
          reason: $('lpReason').value,
          fix: $('lpFix').value,
          refs,
        });
        dlg.close();
        toast('已保存复核结果');
        if (back) await openDetail(r.id, 2, snap.id);
      }
      if (a === 'lpAnalyze' || a === 'lpSummary') {
        const task = a === 'lpAnalyze' ? 'analyze' : 'summary';
        toast(task === 'analyze' ? '正在逐条核对 Trace…' : '正在总结差异…');
        try {
          await call(task, { from });
        } finally {
          if (get().b?.id === b.id) await mount();
        }
        return;
      }
      if (a === 'lpRules') {
        patch = await call('repair-rules');
        if (!patch.length) return toast('未发现需要改写的规则，可手动编辑题目');
        return modal(
          '校准建议 · R' + s.rev,
          `<div class="lp"><p>勾选采纳项，可逐条修改。未勾选的内容保持原样。</p>${patch.map((c, i) => `<article class="lpIssue"><label><input class="lpCheck" type="checkbox" value="${i}" checked> ${e(c.key)}</label><p>原规则　${e(c.old)}</p>${field('新规则', 'lpNew' + i, c.text, 3)}<small>${e(c.reason)}</small></article>`).join('')}</div>`,
          action('Abort', '全部拒绝') + action('Save', '采纳勾选项并保存新版本', '', 'primary'),
        );
      }
      if (a === 'lpSave') {
        const changes = [...dlg.querySelectorAll('.lpCheck:checked')].map((n) => ({
          ...patch[n.value],
          text: $('lpNew' + n.value).value,
        }));
        await call('save-rules', { changes });
        dlg.close();
        toast('标准改好了，再点「旧回答重新判分」');
      }
      if (a === 'lpUndo') {
        if (!(await sure('将上版评测集恢复为新版本，历史报告仍保留。', '恢复'))) return;
        await call('undo-rules');
      }
      if (a === 'lpCal') {
        const q = find(s, id),
          c = record.calibration?.[id];
        if (!q) throw Error('当前题集已没有该题');
        return modal(
          '正反例校准 · ' + id,
          `<div class="lp"><p>用标准答案作正例。选择反例必须触发的具体问题，核对二元判定。</p>${pick('lpTarget', [['', '整题不通过'], ...indexedRules(q).map((t) => [t.id, t.id + ' ' + t.text])], c?.target || record.issues.find((f) => f.qid === id && f.id !== 'ERR')?.id || '')}${q.turns.map((t, i) => `<details><summary>${e(t)}</summary><pre>${e(q.answers?.[i] || '请先补全标准答案')}</pre></details>${field('反例 · 第 ' + (i + 1) + ' 轮', 'lpNeg' + i, c?.negative?.[i] || '', 3)}`).join('')}<div id="lpCalibration">${c ? calibration(c) : ''}</div></div>`,
          action('Abort', '关闭') + action('Test', '测试正反例', id, 'primary'),
        );
      }
      if (a === 'lpTest') {
        const negative = find(s, id).turns.map((_, i) => $('lpNeg' + i).value);
        const result = await call('calibrate-pair', { qid: id, negative, target: $('lpTarget').value });
        if ($('lpCalibration')) $('lpCalibration').innerHTML = calibration(result);
      }
      if (a === 'lpPlan') return preview(await call('agent-plan'));
      if (a === 'lpExport')
        return download(
          '修复建议.txt',
          plan.reason + '\n\n原指令\n' + plan.before + '\n\n建议\n' + $('lpAfter').value,
        );
      if (a === 'lpRollback')
        return preview({
          before: record.policy,
          build: record.build,
          after: record.repair.before,
          reason: '将本机云帆的补充指令恢复至上个版本。',
          local: true,
        });
      if (a === 'lpApply') {
        await call('apply-policy', {
          before: plan.before,
          after: $('lpAfter').value,
          build: plan.build,
          confirm: true,
        });
        dlg.close();
        toast('已应用，历史报告不变');
      }
      if (a === 'lpRun') {
        const { id: next } = await call('retest', { mode: id, repeat: Number($('lpRepeat')?.value || 1) });
        await sync();
        const group = get().state.batches.filter((x) => x.group === next);
        return go(group.sort((a, b) => b.iteration - a.iteration)[0]?.id || next);
      }
      await sync();
      await mount();
    } finally {
      el.disabled = false;
      el.innerHTML = prev;
    }
  }
  function calibration(c) {
    const desc = (g) => (g.pass ? '通过' : '不通过') + '　' + [...g.failed, ...g.quality].join('、');
    return `<h4>R${c.rev} · ${e(c.target || '整题')} · ${c.pass ? '正反例已区分' : '需核对'}</h4><p>正例 ${e(desc(c.good))}　反例 ${e(desc(c.bad))}</p>${Object.keys(
      c.good.items,
    )
      .map(
        (id) =>
          `<details><summary>${e(id)}　${c.good.items[id][0]} / ${c.bad.items[id][0]}</summary>正例　${e(c.good.items[id][1])}<br>反例　${e(c.bad.items[id][1])}</details>`,
      )
      .join('')}`;
  }
  return {
    act,
    mount,
    mark,
    traceMenu,
    setFrom: (id, v) => {
      selected = id;
      from = v;
    },
  };
}
