// 首次启动时的内容：自带题集、默认的被测 Agent，和一份考裁判的真实示例。
import { existsSync } from 'node:fs';
import { here, home } from './config.mjs';
import { json, hasYunfan } from './engine.mjs';
import { withStarter } from './starter.mjs';
import { caseSuite } from './web/cases.js';

export const stateFile = home + '/state.json';
// 不接任何 Agent 也能跑。它也是对照组：你的 Agent 应该比直接问模型更好。
const plain = {
  id: 'plain',
  name: '直接问模型（对照组）',
  prompt:
    '你是一位产品经理助手。用中文、用大白话和用户一起把需求想清楚，再写成 PRD。只回复用户这一轮的话。没定的事给出建议，并标上「待确认」。',
};
const yunfan = { id: 'yunfan', name: '云帆 AI PM' };
export function withAgents(state) {
  const add = (agent, first) => {
    if (!state.agents.some((a) => a.id === agent.id)) state.agents[first ? 'unshift' : 'push'](agent);
  };
  if (hasYunfan) add(yunfan, true);
  add(plain);
  return state;
}
function fresh() {
  const sample = here + 'examples/calibration.json';
  return { suites: [], agents: [], batches: existsSync(sample) ? json(sample) : [] };
}
// 五道谁都看得懂的小题，拿来考自己的 Agent。已经有了就不动它。
export function withCases(state) {
  if (!state.suites.some((s) => s.id === caseSuite.id)) state.suites.push(structuredClone(caseSuite));
  return state;
}
export function load() {
  return withAgents(withCases(withStarter(existsSync(stateFile) ? json(stateFile) : fresh())));
}
