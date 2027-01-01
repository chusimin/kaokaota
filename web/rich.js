export const escaped = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
// 只支持标准答案里用到的几种写法。内容先转义，不会输出原始 HTML。
export const richCSS =
  '.md{border:1px solid #ebebea;border-radius:12px;padding:12px 18px;margin:6px 0;line-height:1.75;overflow-wrap:anywhere}.md>:first-child{margin-top:0}.md>:last-child{margin-bottom:0}.md p,.md ul,.md ol{margin:8px 0}.md ul,.md ol{padding-left:22px}.md .h1{font-size:18px}.md .h2{font-size:16px}.md .h{font-weight:650;margin:16px 0 6px}.md .tablewrap{overflow-x:auto;margin:8px 0}.md table{border-collapse:collapse;width:100%;background:#fff;font-size:14px}.md th,.md td{border:1px solid #ebebea;padding:7px 10px;text-align:left;vertical-align:top;min-width:76px}.md th{background:#fafafa}.md pre{white-space:pre-wrap;background:#f4f4f3;padding:10px}';
// mark(行号) 可以给某一行对应的标签加属性，用来做跳转和高亮。
export function rich(source, mark) {
  const at = (n) => (mark ? ' ' + mark(n) : '');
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
      out.push('<pre>' + (mark ? body.map((t,n)=>'<span'+at(i+n+1)+'>'+escaped(t)+'</span>').join('\n') : escaped(body.join('\n'))) + '</pre>');
      i += body.length + 2;
    } else if (heading) {
      out.push(`<div class="h h${heading[1].length}"${at(i)}>${inline(heading[2])}</div>`);
      i++;
    } else if (/^\s*\|/.test(line) && /^\s*\|[\s:|-]+$/.test(lines[i + 1] || '')) {
      const rows = take(i, (t) => /^\s*\|/.test(t));
      const tr = (row, tag, n) =>
        `<tr${at(n)}>` +
        cells(row)
          .map((c) => `<${tag}>${c}</${tag}>`)
          .join('') +
        '</tr>';
      out.push(
        `<div class="tablewrap"><table>${tr(rows[0], 'th', i)}${rows
          .slice(2)
          .map((r, n) => tr(r, 'td', i + 2 + n))
          .join('')}</table></div>`,
      );
      i += rows.length;
    } else if (list) {
      const ordered = Boolean(list[1]);
      const rows = take(i, (t) => item.test(t) && Boolean(t.match(item)[1]) === ordered);
      const start = i;
      const body = rows
        .map((t, n) => `<li${at(start + n)}>` + inline(t.match(item)[2]) + '</li>')
        .join('');
      out.push(ordered ? `<ol start="${+list[1]}">${body}</ol>` : `<ul>${body}</ul>`);
      i += rows.length;
    } else {
      out.push(`<p${at(i)}>` + inline(line.replace(/^>\s?/, '')) + '</p>');
      i++;
    }
  }
  return out.join('');
}
