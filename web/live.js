// 让 Trace 动起来：正在跑的题边跑边长出新的一行，跑完的题可以快放一遍。
import { traceStory } from './viz.js';

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
// 数字只让变了的那几位淡进来，前面没变的不闪。
function roll(el, text) {
  const old = el.textContent;
  if (old === text) return;
  let i = 0;
  while (i < text.length && old[i] === text[i]) i++;
  el.replaceChildren(
    text.slice(0, i),
    ...[...text.slice(i)].map((c) => Object.assign(document.createElement('span'), { className: 'vz-d', textContent: c })),
  );
}
const keep = ['vz-new', 'located'];
const keyOf = (n) => n?.dataset?.key || '';
// 把旧页面改成新的样子，只动变了的地方。展开的行、选中的标签、滚动位置都留着。
export function morph(a, b) {
  if (a.nodeType !== 1) {
    if (a.data !== b.data) a.data = b.data;
    return;
  }
  if (b.dataset?.skip !== undefined) return;
  for (const { name, value } of [...b.attributes]) {
    if (['open', 'checked', 'class'].includes(name)) continue;
    if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  }
  for (const { name } of [...a.attributes])
    if (!['open', 'checked', 'class'].includes(name) && !b.hasAttribute(name)) a.removeAttribute(name);
  const look = [b.getAttribute('class') || '', ...keep.filter((c) => a.classList.contains(c))].filter(Boolean).join(' ');
  if ((a.getAttribute('class') || '') !== look) a.setAttribute('class', look);
  if (b.dataset?.num !== undefined) return roll(a, b.textContent);
  const kept = new Map([...a.children].filter(keyOf).map((x) => [keyOf(x), x]));
  let cur = a.firstChild;
  for (const n of [...b.childNodes]) {
    const key = keyOf(n),
      same = key ? kept.get(key) : cur && !keyOf(cur) && cur.nodeName === n.nodeName ? cur : null;
    if (same && same.nodeName === n.nodeName) {
      if (same === cur) cur = cur.nextSibling;
      else a.insertBefore(same, cur);
      morph(same, n);
    } else {
      if (key) n.classList.add('vz-new');
      a.insertBefore(n, cur);
    }
  }
  while (cur) {
    const next = cur.nextSibling;
    cur.remove();
    cur = next;
  }
}
export function morphHTML(el, html) {
  const next = document.createElement('template');
  next.innerHTML = html;
  const box = el.cloneNode(false);
  box.append(next.content);
  morph(el, box);
}
// 正在跑的那一行跟着往下走。人自己往上翻了就不拽回来。
let stick = false,
  moved = 0;
const newest = (root) => root.querySelector('.vz-s.running') || [...root.querySelectorAll('.vz-s')].at(-1);
const seen = (el) => {
  const r = el.getBoundingClientRect();
  return !r.height || (r.top > 60 && r.top < innerHeight - 110);
};
export function followFrom(root, on) {
  stick = on;
  moved = 0;
  root.onwheel = root.ontouchmove = root.onkeydown = () =>
    setTimeout(() => {
      const row = newest(root);
      if (row) stick = seen(row);
    }, 120);
}
export function follow(root, change) {
  change();
  const row = stick && newest(root);
  if (!row || seen(row) || Date.now() - moved < 500) return;
  moved = Date.now();
  row.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
}
// 快放：把整道题压到十几秒。返回某一刻的样子，时间按当时的真实用时走。
export function reel(detail) {
  const { r } = detail,
    full = traceStory(detail),
    real = r.trace.reduce((n, t) => n + (t.ms || 0), 0),
    long = Math.min(16000, Math.max(6000, r.trace.length * 700)),
    beat = 260,
    slow = Math.max(1000, long - r.trace.filter((t) => !t.ms).length * beat),
    base = r.trace.filter((t) => t.ms).length * 250;
  // 每一步至少停四分之一秒，剩下的按真实用时分。
  let at = 0;
  const cues = r.trace.map((t) => {
    const from = at;
    at += t.ms ? 250 + (t.ms / real) * Math.max(0, slow - base) : beat;
    return { from, to: at };
  });
  // 第几步之后，这一轮的回答就出来了。
  const ends = full.rounds.map((x) =>
    Math.max(-1, ...[...x.refs, ...x.steps.flatMap((s) => s.records)].map((t) => Number(t.num) - 1)),
  );
  return {
    length: at,
    speed: Math.max(1, Math.round(real / at)),
    frame(now) {
      const i = cues.findIndex((c) => now < c.to);
      if (i < 0) return null;
      const t = r.trace[i],
        spent = t.ms ? ((now - cues[i].from) / (cues[i].to - cues[i].from)) * t.ms : 0,
        first = r.trace.slice(0, i),
        half = t.ms ? { title: t.title, at: t.at, input: t.input, status: 'running' } : t;
      return {
        step: i,
        now: t.at + spent,
        detail: {
          ...detail,
          r: {
            ...r,
            state: 'running',
            duration: 0,
            trace: [...first, half],
            answers: r.answers.filter((_, n) => ends[n] < i || (ends[n] === i && !t.ms)),
          },
        },
      };
    },
  };
}
