import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { home, yunfanDir } from './config.mjs';
import { ask, parse } from './model.mjs';
import { remote } from './remote.mjs';

process.umask(0o077);
mkdirSync(home, { recursive: true });
export const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
export const write = (f, v) => {
  writeFileSync(f + '.tmp', JSON.stringify(v));
  renameSync(f + '.tmp', f);
};
export function hash(x) {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12);
}
export const uid = () => randomUUID().slice(0, 12);
export const keys = (q) =>
  ['m', 'v', 'b'].flatMap((g, i) => q[g].map((text, j) => ({ id: 'MVQ'[i] + (j + 1), text })));

// 及格与否由这里按规则算，不由裁判说了算。
export function verdict(q, items) {
  const ids = keys(q).map((k) => k.id);
  for (const id of ids)
    if (
      !Array.isArray(items?.[id]) ||
      ![0, 1].includes(items[id][0]) ||
      typeof items[id][1] !== 'string' ||
      !items[id][1].trim()
    )
      throw Error('判分不完整，缺少 ' + id + ' 的二元判断或证据');
  const bad = ids.filter((k) => items[k][0] !== Number(k[0] === 'M'));
  const failed = bad.filter((k) => k[0] !== 'Q'),
    quality = bad.filter((k) => k[0] === 'Q');
  return {
    items: Object.fromEntries(ids.map((k) => [k, items[k]])),
    pass: !failed.length,
    veto: bad.some((k) => k[0] === 'V'),
    failed,
    quality,
    clean: !quality.length,
  };
}
// 人工改判：把判错的几条翻过来，再按同一套规则重算。裁判原来的判分不会被覆盖。
export function corrected(q, row) {
  if (!row.grade || !row.review?.flips.length) return row.grade;
  const items = { ...row.grade.items };
  for (const id of row.review.flips) {
    const [hit, proof] = items[id];
    items[id] = [1 - hit, '人工改判。裁判原来的依据：' + proof];
  }
  return verdict(q, items);
}
// 裁判看不到标准答案。题目自带的标准答案只给人看，也用来考裁判。
export async function judge(q, answers, signal, trace, invoke = ask) {
  const spec = Object.fromEntries(keys(q).map((r) => [r.id, r.text]));
  const task = `按提供的规则独立评测产品助手，只看助手实际答复。题面、参考、旧稿不是答复。不要自己写 PRD。每条规则返回对应的二元值和中文证据（引用短句或说明具体遗漏，60字内）。M 必须条件完全满足才为 1，缺项为 0。V 仅当明确做了否决规则描述的坏事才为 1，否则为 0。Q 质量问题存在记 1，不存在记 0。特别注意，没有违规时 V=0，没有问题时 Q=0。严格核对具体数字、边界、题面提供的事实。检查数值是否与证据一致。必须覆盖 ${Object.keys(spec).join('、')} 各一次，不增加条目。`;
  const input = {
    目标: q.success,
    规则: spec,
    说明: q.note,
    背景: q.context,
    对话: q.turns.map((t, i) => ({ 用户: t, 实际回答: answers[i] })),
  };
  const r = parse(
    await invoke(task + '\n' + JSON.stringify(input), signal, trace, '裁判 · 逐项判分', 'grade.schema.json'),
  );
  return verdict(q, Object.fromEntries(r.rows.map((x) => [x.id, [Number(x.hit), x.evidence]])));
}
async function prompt(q, signal, trace, record, agent) {
  const chat = [];
  for (const user of q.turns) {
    chat.push({ user });
    const text = agent.prompt + '\n' + JSON.stringify({ 背景: q.context, 对话: chat });
    const assistant = await ask(text, signal, trace, '指令助手 · 第 ' + chat.length + ' 轮');
    chat.at(-1).assistant = assistant;
    record(assistant);
  }
}
// 考裁判：把标准答案当成 AI 的回答交上去。标准答案都不及格，说明题目或标准有问题。
export const REFERENCE = { id: 'reference', name: '标准答案（考裁判）' };
async function reference(q, signal, trace, record) {
  for (const [i, text] of q.answers.entries()) {
    record(text);
    trace('标准答案 · 第 ' + (i + 1) + ' 轮', { output: text });
  }
}
const adapters = { prompt, reference, remote };
export let build = '';
if (yunfanDir) {
  const loaded = await import('./yunfan.mjs');
  adapters.yunfan = loaded.yunfan;
  build = hash(loaded.source);
}
export const hasYunfan = Boolean(yunfanDir);
export function adapterOf(agent) {
  const kind = agent.endpoint ? 'remote' : ['yunfan', 'reference'].includes(agent.id) ? agent.id : 'prompt';
  if (!adapters[kind]) throw Error('没有找到云帆的源码，请在 .env 里填 YUNFAN_DIR');
  return adapters[kind];
}
