module.exports = class Studio {
  id() {
    return 'studio:record';
  }
  async callApi(_, ctx) {
    const r = JSON.parse(require('fs').readFileSync(process.env.YF_RECORD)).rows.find(
      (x) => x.id === ctx.vars.id,
    );
    return {
      output: r.answers.join('\n\n'),
      metadata: { duration: r.duration, quality: r.grade.quality.join(' ') },
    };
  }
};
