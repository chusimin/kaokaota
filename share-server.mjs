import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';
import { singleReport, shareHTML } from './web/share.js';

export function networks() {
  return Object.values(networkInterfaces())
    .flat()
    .filter(
      (n) =>
        n.family === 'IPv4' && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address),
    );
}
function peer(ip, net) {
  const parts = ip.split('.'),
    local = net.address.split('.');
  return (
    parts.length === 4 &&
    net.netmask.split('.').every((m, i) => (Number(parts[i]) & m) === (Number(local[i]) & m))
  );
}
export function shareService(getNetworks = networks, ttl = 3600000) {
  const links = new Map();
  function revoke(token) {
    const item = links.get(token);
    if (!item) return;
    links.delete(token);
    clearTimeout(item.timer);
    item.server.close();
    item.server.closeAllConnections();
  }
  function info() {
    return { addresses: getNetworks().map((n) => n.address), links: [...links.values()].map((x) => x.info) };
  }
  async function open(b, d) {
    if (!d || typeof d.raw !== 'boolean') throw Error('请确认分享范围');
    const nic = getNetworks().find((n) => n.address === d.address);
    if (!nic) throw Error('当前局域网不可用，可下载单题网页分享');
    const r = b.rows.find((x) => x.id === d.qid),
      q = b.suite.questions.find((x) => x.id === d.qid);
    if (!r || !q || !['done', 'error', 'stopped'].includes(r.state))
      throw Error('请等待本题结束后再创建链接');
    const duplicate = info().links.find(
      (l) => l.batch === b.id && l.qid === q.id && l.raw === d.raw && l.address === nic.address,
    );
    if (duplicate) return duplicate;
    if (links.size >= 20) throw Error('已有 20 条链接，请先撤销不再需要的链接');
    const html = shareHTML(singleReport({ b, q, r }, d.raw));
    const token = randomBytes(24).toString('base64url'),
      path = '/s/' + token;
    const server = createServer((req, res) => {
      const entry = links.get(token);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      );
      if (
        !entry ||
        Date.now() >= entry.info.expires ||
        !['GET', 'HEAD'].includes(req.method) ||
        req.url !== path ||
        req.headers.host !== entry.host ||
        !peer(req.socket.remoteAddress || '', nic)
      ) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.setHeader('Content-Type', 'text/html;charset=utf-8');
      res.end(req.method === 'HEAD' ? undefined : html);
    });
    await new Promise((resolve, reject) => {
      server.once('error', () => reject(Error('无法打开局域网分享，请检查网络或改用下载网页')));
      server.listen(0, nic.address, resolve);
    });
    const host = nic.address + ':' + server.address().port;
    const link = {
      token,
      batch: b.id,
      qid: q.id,
      address: nic.address,
      url: 'http://' + host + path,
      expires: Date.now() + ttl,
      raw: d.raw,
    };
    const timer = setTimeout(() => revoke(token), ttl);
    timer.unref();
    links.set(token, { info: link, host, server, timer });
    return link;
  }
  return { info, revoke, open };
}
