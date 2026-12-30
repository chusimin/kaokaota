// 页面上反复用到的小零件。
export const $ = (x) => document.getElementById(x);
export const dlg = $('dialog');
export const e = (x) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const paths = {
  chart: 'M4 20V10m5.3 10V4m5.4 16v-7M20 20V8',
  plug: 'M9 3v5m6-5v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  play: 'M8 5v14l11-7z',
  search: 'M16 16l4.5 4.5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  panel: 'M4 5h16v14H4zM9.5 5v14',
  list: 'M5 4h14v16H5zM9 9h6m-6 3.5h6M9 16h3',
  open: 'M14 4h6v6m0-6l-9 9m0-8H5v14h14v-6',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20l1-5L16 4l4 4L9 19z',
  check: 'M20 6L9 17l-5-5',
  stop: 'M6 6h12v12H6z',
  back: 'M20 12H4m6-6-6 6 6 6',
  down: 'M12 4v11m-5-5 5 5 5-5M5 20h14',
  share: 'M12 15V4M7 9l5-5 5 5M5 13v7h14v-7',
  copy: 'M9 9h11v11H9zM15 5V4H4v11h1',
  arrow: 'M9 5l7 7-7 7',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  spark: 'M11 4l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 3v4m-2-2h4',
  bot: 'M5 8h14v11H5zM12 8V4M9.5 13h.1M14.5 13h.1',
};
export const ico = (k, n = 16) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${k === 'more' ? 2.6 : 1.7}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
export const btn = (act, label, icon = '', cls = '', id = '') =>
  `<button type="button" class="${cls}" data-act="${act}" data-id="${e(id)}">${icon ? ico(icon) : ''}${e(label)}</button>`;
// 只有图标的按钮，名字给读屏软件和鼠标提示用。
export const iconBtn = (act, name, icon, id = '') =>
  `<button type="button" class="icon" data-act="${act}" data-id="${e(id)}" aria-label="${e(name)}" title="${e(name)}">${ico(icon)}</button>`;
export const menu = (name, items, icon = 'more', cls = '') =>
  items.some(Boolean)
    ? `<details class="menu ${cls}"><summary class="${icon === 'more' || icon === 'plus' ? 'icon' : 'btn'}" aria-label="${e(name)}" title="${e(name)}">${ico(icon)}${icon === 'more' || icon === 'plus' ? '' : e(name)}</summary><div>${items.filter(Boolean).join('')}</div></details>`
    : '';
export const tag = (s, tone = '') => `<span class="badge ${tone}">${e(s)}</span>`;
export const opt = (x, label, v) =>
  `<option value="${e(x)}" ${v === x ? 'selected' : ''}>${e(label)}</option>`;
export const select = (id, opts, cur, name = '') =>
  `<select id="${id}" ${name ? `aria-label="${e(name)}"` : ''}>${opts.map(([k, v]) => opt(k, v, cur)).join('')}</select>`;
export const tabs = (act, names, now) =>
  `<div class="tabs" role="tablist">${names.map((s, i) => `<button type="button" role="tab" aria-selected="${i === now}" data-act="${act}" data-id="${i}">${e(s)}</button>`).join('')}</div>`;
export const field = (name, id, s = '', rows = 0, place = '') =>
  `<label class="field">${e(name)}${rows ? `<textarea rows="${rows}" placeholder="${e(place)}" id="${id}">${e(s)}</textarea>` : `<input id="${id}" value="${e(s)}" placeholder="${e(place)}">`}</label>`;
export const time = (t) =>
  new Date(t).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
export const ms = (n) =>
  n == null ? '—' : n < 60000 ? (n / 1000).toFixed(1) + ' 秒' : Math.round(n / 60000) + ' 分钟';
export const unique = (a) => [...new Set(a)];
export async function api(name, data = {}, signal) {
  const res = await fetch('/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Studio': '1' },
    body: JSON.stringify(data),
    signal,
  });
  const x = await res.json();
  if (!res.ok) throw Error(x.error);
  return x;
}
let timer;
export function toast(s) {
  clearTimeout(timer);
  $('toast').textContent = s;
  timer = setTimeout(() => ($('toast').textContent = ''), 3600);
}
export function modal(title, html, foot = '', cls = '') {
  dlg.className = cls;
  dlg.innerHTML = `<div class="modalhead"><h2>${e(title)}</h2>${iconBtn('close', '关闭', 'close')}</div><div class="modalbody">${html}</div>${foot ? `<div class="modalfoot"><span class="dialogerror" id="err" role="alert"></span>${foot}</div>` : '<span id="err" hidden></span>'}`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
export function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
