module.exports = (output, ctx) => {
  const r = JSON.parse(require('fs').readFileSync(process.env.YF_RECORD)).rows.find(
    (x) => x.id === ctx.vars.id,
  );
  if (output !== r.answers.join('\n\n')) throw Error('回放内容不匹配');
  const g = r.grade,
    pass = Object.entries(g.items).every(
      ([k, [hit]]) => k.startsWith('Q') || hit === Number(k.startsWith('M')),
    );
  return {
    pass,
    score: Number(pass),
    reason: Object.entries(g.items)
      .map(([k, [n, t]]) => k + ' = ' + n + ' · ' + t)
      .join('\n'),
  };
};
