import { indexedRules, verdictWords } from './rule-tools.js';
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
// 只带走可见回答与当时的题面，不导出裁判、参考答案、内部调用与账号信息。
export function paper(b) {
  const items = b.rows
    .filter((r) => r.grade)
    .map((r) => {
      const q = b.suite.questions.find((q) => q.id === r.id);
      return {
        id: r.id,
        context: q.context,
        turns: q.turns,
        answers: r.answers,
        note: q.note,
        rules: indexedRules(q),
      };
    });
  if (!items.length) throw Error('本批次还没有判完的题');
  return { batch: b.id, rev: b.suite.rev, items };
}
export function sheet(p) {
  const questions = p.items
    .map(
      (q) => `<section><h2>${esc(q.id)}</h2><pre>${esc(q.context)}</pre>
 ${q.turns.map((t, i) => `<b>第 ${i + 1} 轮 · 用户</b><pre>${esc(t)}</pre><b>回答</b><pre>${esc(q.answers[i])}</pre>`).join('')}
 <p>${esc(q.note)}</p>
 ${q.rules.map((r) => `<fieldset><legend>${esc(r.id)}　${esc(r.text)}</legend><select required><option value="">请选择</option>${verdictWords[r.id[0]].map((v, i) => `<option value="${i}">${v}</option>`).join('')}<option value="x">缺少证据</option></select> <input placeholder="引用原话或指出遗漏" required pattern=".*\\S.*"></fieldset>`).join('')}</section>`,
    )
    .join('');
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>独立评分表</title>
 <style>body{max-width:860px;margin:32px auto;background:#f5f6fa;color:#182f43;padding:16px;font:16px/1.7 system-ui}section{background:white;border-radius:16px;padding:22px;margin:20px auto}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;max-height:50vh;overflow:auto}fieldset{border:1px solid #cad4de;border-radius:10px;margin:12px auto}input,select,button{font:inherit;padding:7px;border-radius:6px;border:1px solid #aabac8}fieldset input{width:65%}button{background:#12549a;color:white}</style>
 <h1>独立评分 · ${p.items.length} 题</h1><p>按本卷逐条判断。M 必须做到，V 触发即否决，Q 只记质量。缺证仅用于材料损坏，答复漏项请选没做到。填写完毕后下载并交回评分文件。关闭网页前请保存。</p>
 <form><label>评测人代号 <input id="who" required maxlength="40" pattern=".*\\S.*"></label>${questions}
 <button>保存判分文件</button></form>
 <script>
 document.querySelector('form').onsubmit=e=>{
 e.preventDefault();
 const reviewer=document.querySelector('#who').value.trim();
 const rows=Array.from(document.querySelectorAll('fieldset'),f=>[f.querySelector('select').value,f.querySelector('input').value.trim()]);
 const a=document.createElement('a');
 a.download='独立评分-'+reviewer+'.json';
 a.href=URL.createObjectURL(new Blob([JSON.stringify({batch:${JSON.stringify(p.batch).replaceAll('<', '\\u003c')},rev:${Number(p.rev)},reviewer,rows})],{type:'application/json'}));
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
 };</script></html>`;
}
export function compare(p, pair) {
  const n = p.items.reduce((sum, x) => sum + x.rules.length, 0);
  if (
    pair.length !== 2 ||
    pair.some(
      (x) =>
        x?.batch !== p.batch ||
        x.rev !== p.rev ||
        !Array.isArray(x.rows) ||
        x.rows.length !== n ||
        typeof x.reviewer !== 'string' ||
        !x.reviewer.trim() ||
        x.rows.some(
          (v) =>
            !Array.isArray(v) || !['0', '1', 'x'].includes(v[0]) || typeof v[1] !== 'string' || !v[1].trim(),
        ),
    )
  )
    throw Error('请选择同一批次、同一版的两份完整判分文件');
  if (pair[0].reviewer.trim() === pair[1].reviewer.trim()) throw Error('两位评测人需使用不同代号');
  const stats = { 整题: [0, 0, 0], M: [0, 0, 0], V: [0, 0, 0], Q: [0, 0, 0] },
    diff = [];
  function count(k, a, b) {
    const s = stats[k];
    if (a === 'x' || b === 'x') {
      s[2]++;
      return true;
    }
    s[1]++;
    if (a === b) s[0]++;
    return a !== b;
  }
  let i = 0;
  for (const q of p.items) {
    const pass = [true, true];
    for (const r of q.rules) {
      const v = pair.map((x) => x.rows[i]),
        k = r.id[0];
      i++;
      if (count(k, v[0][0], v[1][0])) diff.push({ id: q.id, rule: r, v });
      if (k !== 'Q')
        v.forEach(([val], j) => {
          if (val === 'x') pass[j] = 'x';
          else if (pass[j] !== 'x' && val !== (k === 'M' ? '1' : '0')) pass[j] = false;
        });
    }
    count('整题', ...pass);
  }
  return { stats, diff };
}
export function comparisonHTML(p, pair) {
  const { stats, diff } = compare(p, pair);
  return (
    '<h3>两人一致数 / 可比较数</h3>' +
    Object.entries(stats)
      .map(
        ([k, [yes, total, skip]]) =>
          `<p>${k}　${yes} / ${total}　${total ? Math.round((100 * yes) / total) + '%' : '暂无'}　缺证 ${skip}</p>`,
      )
      .join('') +
    (diff.length
      ? '<h3>分歧与缺证</h3>' +
        diff
          .map(
            ({ id, rule, v }) =>
              `<p><b>${esc(id)} · ${esc(rule.id)}</b> ${esc(rule.text)}</p>` +
              v
                .map(
                  ([bit, proof], j) =>
                    `<p>${esc(pair[j].reviewer)} · ${verdictWords[rule.id[0]][bit] || '缺证'}　${esc(proof)}</p>`,
                )
                .join(''),
          )
          .join('')
      : '没有分歧或缺证。')
  );
}
