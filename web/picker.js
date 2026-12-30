// 用自己画的列表代替系统下拉。原来的 <select> 还在，选完照常发出 change，别处的代码不用改。
// 选项上可以带 data-short（列表里显示的短名）、data-note（补充说明）、data-rate（0～1，画成小横条）、data-side（右侧文字）。
let now = null;
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const tick =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';
function close() {
  if (!now) return;
  const { box, sel } = now;
  now = null;
  box.remove();
  sel.removeAttribute('aria-activedescendant');
  sel.classList.remove('opened');
}
function place() {
  const { box, sel } = now,
    r = sel.getBoundingClientRect(),
    below = innerHeight - r.bottom - 14,
    above = r.top - 14;
  box.style.minWidth = Math.max(r.width, 180) + 'px';
  box.style.maxHeight = Math.min(440, Math.max(below, above)) + 'px';
  const up = box.offsetHeight > below && above > below;
  box.style.top = (up ? r.top - box.offsetHeight - 6 : r.bottom + 6) + 'px';
  box.style.left = Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + 'px';
}
function focus(i, scroll = 'nearest') {
  const { items, sel } = now;
  now.at = Math.max(0, Math.min(items.length - 1, i));
  items.forEach((x, n) => x.classList.toggle('at', n === now.at));
  sel.setAttribute('aria-activedescendant', items[now.at].id);
  if (scroll) items[now.at].scrollIntoView({ block: scroll });
}
function choose(i) {
  const { sel, options } = now,
    { value } = options[i],
    changed = sel.value !== value;
  close();
  if (!changed) return;
  sel.value = value;
  sel.dispatchEvent(new Event('input', { bubbles: true }));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
function show(sel) {
  close();
  const options = [...sel.options].filter((o) => !o.disabled);
  if (!options.length) return;
  const row = (o) => {
    const { short, note, rate, side } = o.dataset,
      on = o.value === sel.value;
    return `<div class="pickrow${on ? ' on' : ''}" role="option" id="pick-${options.indexOf(o)}" aria-selected="${on}">${tick}<span>${esc(short || o.textContent)}${note ? `<small>${esc(note)}</small>` : ''}</span>${rate ? `<i class="pickbar"><i style="width:${rate * 100}%"></i></i>` : ''}${side ? `<em>${esc(side)}</em>` : ''}</div>`;
  };
  const box = document.createElement('div');
  box.className = 'picker';
  box.popover = 'manual';
  box.setAttribute('role', 'listbox');
  box.innerHTML = [...sel.children]
    .map((x) =>
      x.tagName === 'OPTGROUP'
        ? `<div class="pickgroup">${esc(x.label)}</div>${[...x.children].filter((o) => options.includes(o)).map(row).join('')}`
        : options.includes(x)
          ? row(x)
          : '',
    )
    .join('');
  // 弹窗打开时，外面的元素点不动，所以列表要放进弹窗里。
  (sel.closest('dialog') || document.body).append(box);
  box.showPopover();
  now = { sel, box, options, items: [...box.querySelectorAll('.pickrow')], at: 0, typed: '', last: 0 };
  sel.classList.add('opened');
  sel.focus({ preventScroll: true });
  place();
  focus(Math.max(0, options.findIndex((o) => o.value === sel.value)), 'center');
  box.addEventListener('mousedown', (evt) => evt.preventDefault());
  box.addEventListener('mousemove', (evt) => {
    const i = now?.items.indexOf(evt.target.closest('.pickrow'));
    if (i >= 0 && i !== now.at) focus(i, false);
  });
  box.addEventListener('click', (evt) => {
    const i = now?.items.indexOf(evt.target.closest('.pickrow'));
    if (i >= 0) choose(i);
  });
}
export function setupPickers() {
  if (!HTMLElement.prototype.showPopover) return; // 太旧的浏览器继续用系统下拉
  document.addEventListener(
    'mousedown',
    (evt) => {
      const sel = evt.target.closest?.('select');
      if (sel && !sel.disabled && evt.button === 0) {
        evt.preventDefault();
        if (now?.sel === sel) close();
        else show(sel);
      } else if (now && !now.box.contains(evt.target)) close();
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (evt) => {
      const { key } = evt;
      if (!now) {
        if (evt.target.tagName !== 'SELECT' || !['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) return;
        evt.preventDefault();
        return show(evt.target);
      }
      const move = { ArrowDown: now.at + 1, ArrowUp: now.at - 1, Home: 0, End: now.items.length - 1 }[key];
      if (move !== undefined) focus(move);
      else if (key === 'Enter' || key === ' ') choose(now.at);
      else if (key === 'Escape') close();
      else if (key === 'Tab') return close();
      else if (key.length === 1 && !evt.metaKey && !evt.ctrlKey) {
        now.typed = Date.now() - now.last > 800 ? key : now.typed + key;
        now.last = Date.now();
        const i = now.items.findIndex((x) => x.textContent.toLowerCase().includes(now.typed.toLowerCase()));
        if (i >= 0) focus(i);
      } else return;
      evt.preventDefault();
      evt.stopPropagation();
    },
    true,
  );
  document.addEventListener('scroll', (evt) => now && !now.box.contains(evt.target) && close(), true);
  document.addEventListener('focusout', (evt) => evt.target === now?.sel && close());
  window.addEventListener('resize', close);
}
