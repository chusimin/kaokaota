// Older suites contain exactly one flow per scenario.
export function withFlows(questions) {
  const defaults = new Map(questions.filter((q) => q.branch === '主线').map((q) => [q.scenario, q.name]));
  return questions.map((q) => ({ ...q, flow: q.flow?.trim() || defaults.get(q.scenario) || '主流程' }));
}
export const sameFlow = (a, b) => a.scenario === b.scenario && a.flow === b.flow;
export function validateFlows(qs) {
  const ids = new Set();
  const flows = new Set();
  for (const q of qs) {
    if (ids.has(q.id)) throw Error('题号重复');
    ids.add(q.id);
    const key = JSON.stringify([q.scenario, q.flow]);
    if (!q.flow || q.flow.length > 2000) throw Error('请填写流程名称，最多 2000 字');
    if (flows.has(key) === (q.branch === '主线'))
      throw Error('每条流程以一道主线题开始，后续题目请选择“是”或“否”分支');
    flows.add(key);
  }
}
