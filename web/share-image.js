import { brand } from './brand.js';
import { shareHTML } from './share.js';
// Keep page size bounded even for multi-section PRDs with long tool payloads.
const ink = '#1b1b1b',
  muted = '#6b6b6b',
  teal = '#14722f';
const tones = { red: '#b3261e', amber: '#855300', green: teal, muted };
const fonts = '-apple-system,"PingFang SC","Microsoft Yahei",sans-serif';
const width = 1280,
  limit = 8000,
  margin = 64;
function layout(s, ctx) {
  const pages = [[]];
  let y = 195;
  const page = () => {
    pages.push([]);
    y = 195;
  };
  const space = (n) => {
    if (y + n > limit - 90) page();
  };
  const row = (text, size, color = ink, bold = false, pad = 0, bg = '', keep = 0) => {
    if (!text) return;
    const font = (bold ? '600 ' : '400 ') + size + 'px ' + fonts;
    const line = Math.round(size * 1.53),
      max = width - 2 * margin - pad * 2;
    ctx.font = font;
    const draw = (str, first) => {
      space(line + (first ? keep : 0));
      pages.at(-1).push({ str, y, font, color, pad, bg, line });
      y += line;
    };
    let first = true;
    for (const para of String(text).replaceAll('\t', '    ').split(/\r?\n/)) {
      let buf = '',
        n = 0;
      for (const ch of para.match(/\d{1,15}(?:\.\d{1,10})?%?|[a-zA-Z]{1,24}|./gu) || []) {
        const w = ctx.measureText(ch).width;
        if (buf && n + w > max - 6) {
          draw(buf, first);
          buf = '';
          n = 0;
          first = false;
        }
        buf += ch;
        n += w;
      }
      draw(buf, first);
      first = false;
    }
  };
  const title = (text) => {
    y += 24;
    row(text, 32, ink, true, 0, '', 110);
    y += 14;
  };
  const block = (label, text) => {
    if (text) {
      y += 12;
      row(label, 23, muted, true, 0, '', 50);
      row(text, 25);
      y += 6;
    }
  };
  row(s.title, 38, ink, true);
  row(s.meta, 23, muted);
  row(s.context, 23, muted);
  row(s.time, 22, muted);
  y += 16;
  row(s.state + '    /    ' + s.score, 27, tones[s.tone], true, 16, s.tone === 'red' ? '#fde6e3' : '#d6f7dc');
  title('01   问题定位  ·  ' + s.issues.length);
  if (!s.issues.length) row(s.empty, 25);
  for (const x of s.issues) {
    row(x.title, 26, tones[x.tone], true, 12, x.tone === 'red' ? '#fde6e3' : '#fdf0cf', 88);
    row(x.location, 23, muted);
    row(x.reason, 26);
    if (x.source) row('相关原文「' + x.source + '」', 24, teal);
    y += 15;
  }
  title('02   逐项评分' + (s.grading ? '    /    判分步骤 ' + s.grading : ''));
  row(s.success, 26);
  for (const x of s.rules) {
    y += 18;
    row(x.id + '    ' + x.type + '    /    ' + x.verdict, 25, tones[x.tone], true, 0, '', 80);
    row(x.rule, 26);
    row(x.evidence || '暂无判分证据', 23, muted);
  }
  block('判分备注', s.note);
  title('03   题面与回答');
  block('已有背景', s.background);
  s.turns.forEach((t, i) => {
    block('第 ' + (i + 1) + ' 轮  ·  用户输入', t.input);
    row('第 ' + (i + 1) + ' 轮  ·  ' + (s.exam ? '标准答案' : 'Agent 回答'), 24, teal, true, 0, '', 52);
    t.answer
      .split('\n')
      .forEach((str, j) => row(str || ' ', 25, ink, false, 0, t.lines.includes(j + 1) ? '#fff0ca' : ''));
    block('标准答案', t.reference);
  });
  title('04   Trace  ·  ' + s.events.length + ' 步');
  row(s.traceNote, 23, muted);
  for (const t of s.events) {
    y += 17;
    row('#' + t.num + '   ' + t.title, 26, t.failed ? tones.red : ink, true, 0, '', 48);
    row(t.meta, 22, muted);
    row(t.summary, 24, teal);
    block('输入', t.input);
    block('输出', t.output);
  }
  return pages;
}
// 把导出的网页原样画成图片，和网页看起来一样。太长就在两行字中间断开，分成几张。
const paper = 960,
  tall = 5200,
  sharp = 2;
function cutPoints(doc, total) {
  const boxes = [];
  const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT),
    range = doc.createRange();
  while (walk.nextNode())
    if (walk.currentNode.data.trim()) {
      range.selectNodeContents(walk.currentNode);
      for (const r of range.getClientRects()) boxes.push([r.top, r.bottom]);
    }
  for (const el of doc.querySelectorAll('.vz-tile,.vz-stage,.vz-c,.vz-tr,.vz-top,.vz-alert,.row,tr,.verdict,.problem')) {
    const r = el.getBoundingClientRect();
    if (r.height && r.height < 600) boxes.push([r.top, r.bottom]);
  }
  const cuts = [0];
  while (total - cuts.at(-1) > tall) {
    const start = cuts.at(-1);
    let y = start + tall,
      hit;
    while ((hit = boxes.find(([a, b]) => a < y && b > y)) && hit[0] - 4 > start + 400) y = hit[0] - 4;
    cuts.push(Math.floor(y));
  }
  return [...cuts, total];
}
export async function pageImages(html, { open = true, label = '', onProgress = () => {} } = {}) {
  const frame = document.createElement('iframe'),
    url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.style.cssText = `position:fixed;left:-3000px;top:0;width:${paper}px;height:900px;border:0`;
  frame.src = url;
  try {
    await new Promise((ok, no) => {
      frame.onload = ok;
      setTimeout(() => no(Error('图片生成超时')), 20000);
      document.body.append(frame);
    });
    const doc = frame.contentDocument;
    doc.querySelector('nav')?.remove();
    // 图片里点不开，收起来的原文就不画了。
    const style = doc.querySelector('style');
    style.textContent += '*,*::before,*::details-content{animation:none!important;transition:none!important}.vz-io pre,.vz-paper{overflow:hidden!important}';
    if (open)
      doc.querySelectorAll('details').forEach((x) => (x.open = !x.matches('.vz-s') || Boolean(x.querySelector('.vz-io'))));
    else doc.querySelector('#all')?.remove();
    for (const x of doc.querySelectorAll('.vz-io pre'))
      if (x.scrollHeight > x.clientHeight + 4) x.previousElementSibling.textContent += '（太长，图片里只放开头，全文看网页版）';
    const total = Math.ceil(doc.querySelector('main').getBoundingClientRect().height),
      cuts = cutPoints(doc, total),
      files = [];
    doc.body.prepend(style.cloneNode(true));
    const body = new XMLSerializer()
      .serializeToString(doc.body)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d', { alpha: false });
    for (let i = 0; i < cuts.length - 1; i++) {
      onProgress(i + 1, cuts.length - 1);
      const top = cuts[i],
        height = cuts[i + 1] - top,
        foot = cuts.length > 2 ? 40 : 0;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${paper}" height="${height}"><foreignObject x="0" y="${-top}" width="${paper}" height="${total}">${body}</foreignObject></svg>`;
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      canvas.width = paper * sharp;
      canvas.height = (height + foot) * sharp;
      ctx.scale(sharp, sharp);
      ctx.fillStyle = '#f1f1f0';
      ctx.fillRect(0, 0, paper, height + foot);
      ctx.drawImage(img, 0, 0, paper, height);
      if (foot) {
        ctx.font = '400 13px ' + fonts;
        ctx.fillStyle = muted;
        ctx.textAlign = 'center';
        ctx.fillText([label, i + 1 + ' / ' + (cuts.length - 1)].filter(Boolean).join('　'), paper / 2, height + 24);
      }
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw Error('图片生成失败，请改用网页');
      files.push(blob);
    }
    return files.length === 1 ? files[0] : zipImages(files);
  } finally {
    frame.remove();
    URL.revokeObjectURL(url);
  }
}
// 有的浏览器不让把网页画进图片，这时退回只有文字的版本。
export async function reportImages(s, onProgress = () => {}) {
  try {
    return await pageImages(shareHTML(s), { label: brand + ' / ' + s.batch + ' / ' + s.id, onProgress });
  } catch (err) {
    console.warn('改用纯文字图片', err);
    return textImages(s, onProgress);
  }
}
async function textImages(s, onProgress) {
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw Error('无法创建图片，请改用单题网页');
  const pages = layout(s, ctx),
    files = [];
  for (const [i, lines] of pages.entries()) {
    onProgress(i + 1, pages.length);
    const last = lines.at(-1);
    canvas.width = width;
    canvas.height = Math.ceil(last.y + last.line + 88);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, canvas.height);
    ctx.fillStyle = '#f1f1f0';
    ctx.fillRect(0, 0, width, 146);
    ctx.textBaseline = 'top';
    ctx.font = '600 26px ' + fonts;
    ctx.fillStyle = muted;
    ctx.fillText(brand + '    /    单题评测记录', margin, 29);
    ctx.fillStyle = ink;
    ctx.font = '600 32px ' + fonts;
    ctx.fillText(s.id + '    ·    ' + s.state, margin, 78);
    ctx.textAlign = 'right';
    ctx.fillText(i + 1 + ' / ' + pages.length, width - margin, 76);
    ctx.textAlign = 'left';
    for (const l of lines) {
      if (l.bg) {
        ctx.fillStyle = l.bg;
        ctx.fillRect(margin - 6, l.y, width - 2 * margin + 12, l.line);
      }
      ctx.font = l.font;
      ctx.fillStyle = l.color;
      ctx.fillText(l.str, margin + l.pad, l.y + 5, width - 2 * (margin + l.pad));
    }
    ctx.font = '400 20px ' + fonts;
    ctx.fillStyle = muted;
    ctx.fillText(
      brand + '   /   ' + s.batch + '   /   ' + s.id + '     ·     ' + (i + 1) + ' / ' + pages.length,
      margin,
      canvas.height - 47,
    );
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) throw Error('图片生成失败，请改用单题网页');
    files.push(blob);
  }
  canvas.width = canvas.height = 1;
  return files.length === 1 ? files[0] : zipImages(files);
}
// Store the PNGs without recompression so the browser only downloads one file.
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let n = 0; n < 8; n++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
  return i;
});
function record(size, values) {
  const b = new Uint8Array(size),
    dv = new DataView(b.buffer);
  for (const [offset, v, n = 2] of values)
    n === 2 ? dv.setUint16(offset, v, true) : dv.setUint32(offset, v, true);
  return b;
}
export async function zipImages(files) {
  const entries = [],
    directory = [];
  let offset = 0,
    total = 0;
  for (const [i, file] of files.entries()) {
    const name = new TextEncoder().encode('page-' + String(i + 1).padStart(3, '0') + '.png');
    let crc = 0xffffffff;
    for (const b of new Uint8Array(await file.arrayBuffer())) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255];
    const header = record(30, [
      [0, 0x04034b50, 4],
      [4, 20],
      [12, 33],
      [14, crc ^ 0xffffffff, 4],
      [18, file.size, 4],
      [22, file.size, 4],
      [26, name.length],
    ]);
    const item = record(46, [
      [0, 0x02014b50, 4],
      [4, 20],
      [42, offset, 4],
    ]);
    item.set(header.subarray(4), 6);
    entries.push(header, name, file);
    directory.push(item, name);
    offset += header.length + name.length + file.size;
    total += item.length + name.length;
  }
  const end = record(22, [
    [0, 0x06054b50, 4],
    [8, files.length],
    [10, files.length],
    [12, total, 4],
    [16, offset, 4],
  ]);
  return new Blob([...entries, ...directory, end], { type: 'application/zip' });
}
