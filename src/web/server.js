// The office web server: eight GET paths on 127.0.0.1. Orca is read only when /data has the key.
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { buildModel } from '../model.js';
import { normalizeLang } from './i18n.mjs';

const HOST = '127.0.0.1';
const HEADERS = Object.freeze({
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
});
const HTML = 'text/html; charset=utf-8';
const PLAIN = 'text/plain; charset=utf-8';

// `page` is { shell, css, js, tie, poller, i18n, i18nDict, fragment(model, lang) }.
export function createOfficeServer({ collector, page, now = Date.now, port, key, log = console.error }) {
  if (!key) throw new Error('a key is necessary'); // an empty key would match a request with no header
  const secret = Buffer.from(key);
  const files = new Map([
    ['/', [HTML, page.shell]],
    ['/app.css', ['text/css; charset=utf-8', page.css]],
    ['/app.js', ['text/javascript; charset=utf-8', page.js]],
    ['/tie.mjs', ['text/javascript; charset=utf-8', page.tie]], // app.js imports it
    ['/poller.mjs', ['text/javascript; charset=utf-8', page.poller]], // app.js imports it
    ['/i18n.mjs', ['text/javascript; charset=utf-8', page.i18n]], // app.js imports it
    ['/i18n-dict.mjs', ['text/javascript; charset=utf-8', page.i18nDict]], // i18n.mjs imports it
  ]);
  let building = null;

  async function build() {
    await collector.read(); // starts each due command
    await collector.settled();
    const raw = await collector.read();
    const model = buildModel(raw, raw.config, now());
    const agents = model.sources.find((source) => source.name === 'agents')?.ok ? 'ok' : 'failed';
    return { model, agents };
  }
  // All requests that arrive during a build share it. A failed build is not kept.
  const data = () => (building ??= build().finally(() => { building = null; }));

  const hasKey = (header) => {
    const given = Buffer.from(header ?? '');
    return given.length === secret.length && timingSafeEqual(given, secret);
  };

  const server = createServer(async (req, res) => {
    const send = (status, type, body, extra) => {
      res.writeHead(status, { ...HEADERS, 'content-type': type, ...extra });
      res.end(body);
    };
    const refuse = (status) => send(status, PLAIN, status === 403 ? 'Refused.\n' : 'Not found.\n');
    const own = `127.0.0.1:${server.address().port}`;
    const { host, origin } = req.headers;
    if (host !== own || (origin !== undefined && origin !== `http://127.0.0.1:${server.address().port}`)) return refuse(403);
    if (req.method !== 'GET') return refuse(404);
    if (files.has(req.url)) return send(200, ...files.get(req.url));
    if (req.url !== '/data') return refuse(404);
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin' && site !== 'none') return refuse(403);
    if (!hasKey(req.headers['x-office-key'])) return refuse(403);
    try {
      const { model, agents } = await data();
      const lang = normalizeLang(req.headers['x-office-lang']);
      send(200, HTML, page.fragment(model, lang), { 'x-office-agents': agents });
    } catch {
      log('office-web: a page build failed.'); // the error can hold agent text
      send(500, PLAIN, 'The page cannot be made.\n');
    }
  });

  return {
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject).listen(port, HOST, () => resolve(server));
    }),
  };
}
