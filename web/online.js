const stateNames = {
  done: '已完成',
  failed: '执行失败',
  interrupted: '执行中断',
  timeout: '超时',
  declined: '已拒绝',
  cancelled: '已取消',
  unknown: '未记录结果',
};
const verdicts = { suspect: '疑似问题', normal: '未命中', bad: '已确认问题', ok: '已排除' };
const num = (n) => (n == null ? '—' : n.toLocaleString('zh-CN'));
const ms = (n) => (n == null ? '—' : (n / 1000).toFixed(1) + ' 秒');
const unique = (values) => [...new Set(values)];
const count = (rows, key) => unique(rows.map((t) => t[key])).length;
const tokens = (rows) => {
  const t = rows.filter((r) => r.usage.total !== null);
  return t.length ? t.reduce((a, b) => a + b.usage.total, 0) : null;
};
const quality = (rows) => rows.filter((r) => r.bad === 'suspect' || r.bad === 'bad');
const at = (r) => (r.at ? new Date(r.at).toLocaleString('zh-CN', { hour12: false }) : '时间未记录');
const groups = (rows, key) => Map.groupBy(rows, (r) => r[key]);
export function makeOnline({ api, e, btn, modal, field, head, tag, toast, $, dlg, fail, sure, time }) {
  let data,
    tab = 'log',
    page = 0,
    query = '',
    actor = '',
    verdict = '',
    period = '',
    mode = '',
    auth = '',
    timer,
    selected,
    seq = 0;
  const call = (op, body = {}) => api('online/' + op, { ...body, auth });
  const button = (a, label, id = '', style = 'slim') => btn('obs' + a, label, '', style, id);
  const pick = (name, title, options, value) =>
    `<select id="obs${name}" aria-label="${e(title)}">${[['', title], ...options].map(([id, title]) => `<option value="${e(id)}" ${id === value ? 'selected' : ''}>${e(title)}</option>`).join('')}</select>`;
  const pill = (r) =>
    tag(
      verdicts[r.bad],
      r.bad === 'bad' ? 'bad' : r.bad === 'suspect' ? 'warn' : r.bad === 'ok' ? 'good' : '',
    );
  function subset() {
    return data.rows.filter(
      (r) =>
        (!actor || r.actor === actor || (actor === 'remote' && r.actor !== 'local')) &&
        (!period || (r.at && r.at >= Date.now() - Number(period) * 86400000)) &&
        (!verdict || r.bad === verdict) &&
        (!mode || r.mode === mode) &&
        (!query ||
          [r.name, r.project, r.model, r.preview, ...r.signals, r.sid.slice(0, 8)]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase())),
    );
  }
  function filters() {
    const people = Array.from(new Map(data.rows.map((t) => [t.actor, t.name])));
    return `<div class="obsTools">${pick(
      'Period',
      '全部时间',
      [
        ['1', '近 24 小时'],
        ['7', '近 7 天'],
        ['30', '近 30 天'],
      ],
      period,
    )}${pick('Actor', '全部来源', [['remote', '仅远端用户'], ...people], actor)}${pick(
      'Mode',
      '全部场景',
      unique(data.rows.map((x) => x.mode)).map((x) => [x, x]),
      mode,
    )}${pick('Verdict', '全部判定', Object.entries(verdicts), verdict)}<input id="obsQuery" type="search" aria-label="搜索日志" placeholder="搜索用户、项目、对话摘要" value="${e(query)}">${button('Reset', '重置', '', 'text slim')}</div>`;
  }
  const table = (titles, rows) =>
    `<div class="obsScroll"><table><thead><tr>${titles.map((t) => '<th>' + e(t) + '</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>${rows.length ? '' : '<p class="empty">当前范围没有记录</p>'}</div>`;
  const metric = (label, value, small, cls = '') =>
    `<section class="box ${cls}"><span>${e(label)}</span><strong>${num(value)}</strong><small>${e(small)}</small></section>`;
  function figures(rows) {
    const remote = rows.filter((t) => t.actor !== 'local'),
      calls = rows.reduce((n, t) => n + t.usage.calls, 0),
      known = rows.reduce((n, t) => n + t.usage.known, 0);
    const last = remote.filter((t) => t.at >= Date.now() - 86400000);
    const n = rows.filter((t) => t.bad === 'suspect').length;
    return `<div class="obsStats">${metric('远端用户', count(remote, 'actor'), '近 24 小时活跃 ' + count(last, 'actor') + ' 人 · 不含本机')}${metric('会话数', count(rows, 'sid'), rows.filter((t) => t.turn).length + ' 条含用户提问 · ' + rows.length + ' 条记录')}${metric('已知 Token', tokens(rows), known ? known + ' / ' + calls + ' 次调用有用量 · ' + rows.filter((r) => r.usage.known).length + ' 条记录' : calls ? '模型未返回用量，不计为 0' : '未记录用量，不计为 0')}${metric('可能有问题', n, '人工确认 ' + rows.filter((r) => r.bad === 'bad').length + ' 条 · 已排除 ' + rows.filter((r) => r.bad === 'ok').length + ' 条', n ? 'attention' : '')}</div>`;
  }
  function logTable(rows) {
    const size = 20;
    page = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
    const slice = rows.slice(page * size, (page + 1) * size);
    return (
      table(
        ['时间 / 会话', '用户 / 场景', '对话摘要', '耗时', 'Token', '运行状态', '问题判定', ''],
        slice.map(
          (r) =>
            `<tr><td>${r.at ? time(r.at) : '时间未知'}<small>${e(r.sid.slice(0, 7))} · ${r.pos}</small></td><td><b>${e(r.name)}</b><small>${e(r.mode)}</small></td><td class="obsPreview"><div>${e(r.preview || '无文本')}</div><small>${e([r.project, r.model].filter(Boolean).join(' · ') || '—')}</small></td><td>${ms(r.duration)}</td><td>${num(r.usage.total)}${r.usage.known && r.usage.known < r.usage.calls ? '<small>部分</small>' : ''}</td><td>${e(stateNames[r.status] || r.status)}<small>${r.steps ? (r.inferred ? '待核对 · ' : '') + r.steps + ' 步' : '无 Trace'}</small></td><td>${pill(r)}<small>${e(r.signals.join(' · '))}</small></td><td>${button('Detail', '查看', r.key)}</td></tr>`,
        ),
      ) +
      `<div class="obsFoot">共 ${rows.length} 条　${page ? button('Prev', '上一页') : ''} 第 ${page + 1} 页 ${(page + 1) * size < rows.length ? button('Next', '下一页') : ''}</div>`
    );
  }
  function users(rows) {
    const list = [...groups(rows, 'actor').values()].sort((a, b) => b.length - a.length);
    return table(
      ['用户', '最近使用', '会话', '提问', '主要场景', '已知 Token', '疑似 / 确认', ''],
      list.map((xs) => {
        const last = xs.reduce((max, t) => Math.max(max, t.at || 0), 0);
        return `<tr><td><b>${e(xs[0].name)}</b></td><td>${last ? time(last) : '未知'}</td><td>${count(xs, 'sid')}</td><td>${xs.filter((t) => t.turn).length}</td><td>${[
          ...groups(xs, 'mode'),
        ]
          .sort((a, b) => b[1].length - a[1].length)
          .map(([k, v]) => e(k) + ' × ' + v.length)
          .join(
            '<br>',
          )}</td><td>${num(tokens(xs))}<small>${xs.filter((r) => r.usage.known).length} / ${xs.length} 条有用量</small></td><td>${xs.filter((r) => r.bad === 'suspect').length} / ${xs.filter((r) => r.bad === 'bad').length}</td><td>${button('User', '看对话', xs[0].actor)}</td></tr>`;
      }),
    );
  }
  function issues(rows) {
    const bad = quality(rows),
      signals = new Map();
    for (const r of bad)
      for (const t of r.signals.length ? r.signals : [r.ai || '人工发现']) {
        if (!signals.has(t)) signals.set(t, []);
        signals.get(t).push(r);
      }
    return `<div class="obsNote">按线索归类，一条记录可命中多项。先查看证据，再确认是不是真的有问题。已排除的记录不在这里重复计数。</div>${
      [...signals]
        .sort((a, b) => b[1].length - a[1].length)
        .map(
          ([k, xs]) =>
            `<details class="obsGroup" open><summary>${e(k)}　${xs.length} 条 · ${count(xs, 'actor')} 个来源</summary><p>${e(data.advice?.[k] || '查看每条记录的分析结论和修复建议。')}</p>${xs.map((r) => `<div class="obsLine">${pill(r)}<b>${e(r.name)}</b><span>${e(r.preview.slice(0, 70))}</span>${button('Detail', '分析', r.key)}</div>`).join('')}</details>`,
        )
        .join('') || '<p class="empty">当前范围没有待处理的问题</p>'
    }`;
  }
  function output() {
    if (!$('obsBody')) return;
    // 一条都没有时，只说这一页是干什么的、怎么开始。
    if (!data.rows.length) {
      $('obs').querySelector('.obsTools').remove();
      $('obsBody').innerHTML = `<div class="box pad"><h3>还没有线上日志</h3><p class="sub gap">这里看真实用户和「云帆 AI PM」的对话，找出线上出的问题。目前只支持云帆。点右上角「接入用户」，把接入码填到云帆的设置里，对话就会出现在这里。</p></div>`;
      return;
    }
    const rows = subset();
    const trace = rows.filter((r) => r.steps && !r.inferred).length,
      unknown = rows.filter((r) => !r.at).length;
    $('obsBody').innerHTML =
      figures(rows) +
      `<div class="box obsList"><div class="obsTabs">${[
        ['log', '对话日志'],
        ['users', '用户使用情况'],
        ['issues', '有问题的对话'],
      ]
        .map(([k, t]) => button('Tab', t, k, tab === k ? 'slim primary' : 'slim text'))
        .join(
          '',
        )}<small>${trace} 条有明确 Trace · ${unknown} 条时间未知</small></div>${{ log: logTable, users, issues }[tab](rows)}</div><p class="sub">${e(data.message)} 个人接入码按一人一码统计，活跃指时间范围内产生记录。时间未知的记录只在「全部时间」展示。历史未记录的用量不做估算。</p>`;
  }
  async function mount() {
    const root = $('obs'),
      id = ++seq;
    clearTimeout(timer);
    if (!root) return;
    try {
      data = await call('list');
    } catch (err) {
      if (!root.isConnected) return;
      root.innerHTML = `<div class="box pad">${e(err.message)}${err.message.includes('口令') ? '<input type="password" id="obsPassword" aria-label="监测管理口令" autocomplete="off">' : ''}${button('Refresh', '重新加载')}</div>`;
      return;
    }
    if (!root.isConnected || id !== seq) return;
    root.innerHTML =
      head(
        '线上日志',
        '云帆 AI PM　/　每 30 秒刷新 · ' + time(data.at),
        button('Refresh', '刷新') + button('Setup', '接入用户', '', 'primary'),
      ) +
      (data.warning ? `<p class="notice">${e(data.warning)}</p>` : '') +
      filters() +
      '<div id="obsBody"></div>';
    for (const [k, fn] of Object.entries({
      Actor: (v) => (actor = v),
      Mode: (v) => (mode = v),
      Period: (v) => (period = v),
      Verdict: (v) => (verdict = v),
      Query: (v) => (query = v),
    })) {
      const t = $('obs' + k);
      t[k === 'Query' ? 'oninput' : 'onchange'] = () => {
        fn(t.value);
        page = 0;
        output();
      };
    }
    output();
    const tick = () => {
      if (!root.isConnected || id !== seq) return;
      if (dlg.open || document.hidden || ['INPUT', 'SELECT'].includes(document.activeElement?.tagName))
        timer = setTimeout(tick, 30000);
      else mount().catch(fail);
    };
    timer = setTimeout(tick, 30000);
  }

  function detail(x, raw = false) {
    const { row: r, session, diagnosis: d } = x,
      ai = r.ai;
    selected = { row: { key: r.key } };
    const steps = r.events
      .map(
        (t, i) =>
          `<li id="obsStep${i + 1}" class="${t.kind === 'blocked' || ai?.step === i + 1 || d.step === i + 1 ? 'obsAlert' : ''}"><strong>${i + 1}　${e(t.title)}</strong>　<small>${ms(t.ms)}</small><div>${e(t.detail)}</div></li>`,
      )
      .join('');
    const tokenRows = r.calls.map(
      (c, i) =>
        `<tr><td>${i + 1}</td><td>${c.ok ? '完成' : '异常'}</td><td>${ms(c.ms)}</td><td>${num(c.in)}</td><td>${num(c.out)}</td><td>${num(c.total)}</td></tr>`,
    );
    const roll = ai
      ? `<h3>AI 复核　${tag(ai.verdict)}</h3>${[
          ['判断依据', ai.reason],
          ['可能原因', ai.cause],
          ['建议修改', ai.fix],
          ['如何验证', ai.test],
        ]
          .map(([t, v]) => `<p><b>${t}</b>　${e(v)}</p>`)
          .join('')}`
      : '';
    const step = ai?.step || d.step;
    const sel = pick(
      'Turn',
      '切换同一会话的记录',
      session.map((t) => [t.key, '第 ' + t.pos + ' 条 · ' + t.preview.slice(0, 38)]),
      r.key,
    );
    modal(
      r.name + ' · ' + r.mode,
      `<div class="obs obsDialog"><div class="obsTools">${sel}${pill(r)}${button('Raw', raw ? '返回脱敏视图' : '查看原始日志', raw ? 'hide' : 'show')}</div>
  <p class="sub">${e([r.project, at(r), r.model, stateNames[r.status], ms(r.duration), num(r.usage.total) + ' Token'].filter(Boolean).join(' · '))}</p>
  <div class="obsTalk"><b>用户</b><pre>${e(r.question || '未记录独立提问')}</pre><b>云帆</b><pre>${e(r.answer || '无可见回复')}</pre></div>
  ${raw ? `<details open><summary>采集原文 · ${r.local ? '本机对话' : '客户端已过滤敏感字段'}</summary><pre>${e(JSON.stringify({ id: r.id, session: r.session, at: r.at, model: r.model, question: r.question, answer: r.answer, status: r.status, events: r.events, calls: r.calls }, null, 2))}</pre></details>` : ''}
  <section class="obsDiag"><div class="obsTools"><h3>诊断与建议</h3>${step ? button('Step', '定位步骤 ' + step, step) : ''}${button('Analyze', ai ? '重新分析' : 'AI 分析本轮', '', 'primary slim')}</div><strong>${e(d.reason)}</strong><p>${e(d.fix)}</p>${roll}</section>
  <h3>Trace · ${r.events.length} 步</h3>${r.inferred ? '<p class="notice">旧版只保留项目最后一次执行记录，按末次回复关联，轮次待核对。</p>' : ''}
  ${steps ? '<ul class="obsSteps">' + steps + '</ul>' : '<p class="sub">此条记录没有保存 Trace，不推测中间过程。</p>'}
  ${tokenRows.length ? table(['模型调用', '状态', '耗时', '输入', '输出', 'Token'], tokenRows) : '<p class="sub">无逐次模型用量记录。</p>'}
  ${field('复核备注与修改建议', 'obsNote', r.note, 3)}
  </div>`,
      button('Review', '撤销判定', '') +
        button('Review', '排除问题', 'ok') +
        button('Review', '确认有问题', 'bad', 'primary'),
      true,
    );
    dlg.classList.add('detailPanel');
    $('obsTurn').onchange = (ev) => {
      if (ev.target.value) open(ev.target.value).catch(fail);
    };
  }
  async function open(key, raw = false) {
    detail(await call('detail', { key, raw }), raw);
  }
  function setup(token = '') {
    modal(
      '接入云帆用户',
      `<div class="obs"><p>每人创建一个接入码。用户在新版云帆「模型与 Agent」设置页下方填写地址和接入码，同意后才会上报后续对话。</p>
   <b>接收地址</b><pre>${e(data.url || '未启动')}</pre>
   <p class="sub">127.0.0.1 只能用于同一台电脑。其他设备需使用指向独立采集端口的 HTTPS 地址。请勿转发评测台管理端口。${data.locked ? '管理口令已启用。' : '管理台仅限本机，未设置额外管理口令。'}</p>
   ${token ? `<strong>此接入码只展示一次，请妥善保存。</strong><pre>${e(token)}</pre>` : ''}
   ${field('用户代号', 'obsSourceName', '', '', '例如　内测用户 01')}${button('Issue', '生成接入码', '', 'primary slim')}
   <h3>已配置用户</h3>${data.sources.map((t) => `<div class="obsLine"><b>${e(t.name)}</b><span>${t.seen ? '最近连接 ' + time(t.seen) : '未接入'}</span>${t.enabled ? button('Revoke', '停用', t.id) : tag('已停用')}</div>`).join('') || '<p class="sub">还没有配置远端用户。</p>'}
  </div>`,
    );
  }
  async function action(a, id, el) {
    if (a === 'obsRefresh') {
      if ($('obsPassword')) auth = $('obsPassword').value;
      return mount();
    }
    if (a === 'obsReset') {
      query = actor = verdict = period = mode = '';
      page = 0;
      return mount();
    }
    if (a === 'obsTab') {
      tab = id;
      page = 0;
      return output();
    }
    if (a === 'obsPrev' || a === 'obsNext') {
      page += a === 'obsNext' ? 1 : -1;
      return output();
    }
    if (a === 'obsUser') {
      actor = id;
      tab = 'log';
      page = 0;
      return mount();
    }
    if (a === 'obsDetail') return open(id);
    if (a === 'obsSetup') return setup();
    if (a === 'obsStep') {
      const t = $('obsStep' + id);
      if (t) {
        t.scrollIntoView({ block: 'center' });
        t.animate([{ background: '#ffd49a' }, { background: 'transparent' }], 1700);
      }
      return;
    }
    const key = selected?.row.key;
    if (a === 'obsRaw') {
      const note = $('obsNote').value;
      await open(key, id === 'show');
      $('obsNote').value = note;
      return;
    }
    const prev = el.textContent;
    el.disabled = true;
    try {
      if (a === 'obsIssue') {
        const { token } = await call('source', { name: $('obsSourceName').value });
        await mount();
        return setup(token);
      }
      if (a === 'obsRevoke') {
        if (!(await sure('停止接收这个接入码的新日志。历史记录将保留。', '确认停用', true))) return;
        await call('source', { revoke: id });
        await mount();
        return setup();
      }
      if (a === 'obsReview') {
        await call('review', { key, status: id, note: $('obsNote').value });
        dlg.close();
        toast('已保存复核结果');
        return mount();
      }
      if (a === 'obsAnalyze') {
        if (
          !(await sure(
            '将本轮脱敏后的对话、Trace 和相邻两轮的摘要发送至 ' +
              data.engine +
              '，并消耗现有模型额度。内容可能包含业务信息，请确认有权分析。',
            '开始分析',
          ))
        )
          return;
        const note = $('obsNote').value;
        el.textContent = '正在分析…';
        await call('analyze', { key, confirm: true });
        if (el.isConnected && dlg.open) {
          await open(key);
          $('obsNote').value = note;
        }
        return mount();
      }
    } finally {
      el.disabled = false;
      el.textContent = prev;
    }
  }
  return { action, mount };
}
