// Keep page size bounded even for multi-section PRDs with long tool payloads.
const ink = '#183045',
  muted = '#536b80',
  teal = '#006e62';
const tones = { red: '#b33336', amber: '#925208', green: teal, muted };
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
    row(text, 32, teal, true, 0, '', 110);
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
  row(s.state + '    /    ' + s.score, 27, tones[s.tone], true, 16, s.tone === 'red' ? '#ffefed' : '#e7f6f3');
  title('01   问题定位  ·  ' + s.issues.length);
  if (!s.issues.length) row(s.empty, 25);
  for (const x of s.issues) {
    row(x.title, 26, tones[x.tone], true, 12, x.tone === 'red' ? '#fff0ee' : '#fff4de', 88);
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
    row('第 ' + (i + 1) + ' 轮  ·  Agent 回答', 24, teal, true, 0, '', 52);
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
export async function reportImages(s, onProgress = () => {}) {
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
    ctx.fillStyle = '#102e3c';
    ctx.fillRect(0, 0, width, 146);
    ctx.textBaseline = 'top';
    ctx.font = '600 26px ' + fonts;
    ctx.fillStyle = '#8ee6c9';
    ctx.fillText('评镜    /    单题评测记录', margin, 29);
    ctx.fillStyle = '#fff';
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
      '评镜   /   ' + s.batch + '   /   ' + s.id + '     ·     ' + (i + 1) + ' / ' + pages.length,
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
