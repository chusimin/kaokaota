import { make } from './run.mjs';

// Each attempt has its own immutable copy of the selected suite, a fresh session
// and its own report. The controller covers the whole series.
export function series(suite, ids, agent, version, count = 1) {
  if (![1, 2, 3].includes(count)) throw Error('每题运行次数仅支持 1、2 或 3 次');
  const runs = Array.from({ length: count }, () => make(structuredClone(suite), ids, agent, version));
  if (count > 1)
    runs.forEach((b, i) => {
      b.group = runs[0].id;
      b.iteration = i + 1;
      b.repeats = count;
      if (i) b.status = 'waiting';
    });
  return runs;
}
export async function runSeries(runs, signal, execute, persist) {
  for (const b of runs) persist(b);
  try {
    for (const b of runs) {
      if (signal.aborted) break;
      if (b.status === 'waiting') {
        b.start = Date.now();
        b.status = 'running';
      }
      await execute(b, signal);
      if (b.status !== 'done') break;
    }
  } finally {
    for (const b of runs) {
      if (!['waiting', 'running', 'syncing'].includes(b.status)) continue;
      b.status = 'stopped';
      b.end = Date.now();
      for (const row of b.rows) if (!row.grade) row.state = 'stopped';
      persist(b);
    }
  }
}
