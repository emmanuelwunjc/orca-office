import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readKey } from '../src/web/key.js';

const newHome = () => mkdtempSync(join(tmpdir(), 'office-'));
const file = (home) => join(home, '.orca', 'office-panel', 'web-key');
const mode = (home) => statSync(file(home)).mode & 0o777;

test('the key is made one time, with its folder, mode 0600', async () => {
  const home = newHome();
  const key = await readKey(home);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(readFileSync(file(home), 'utf8'), key);
  if (process.platform !== 'win32') assert.equal(mode(home), 0o600);
  chmodSync(file(home), 0o644);
  assert.equal(await readKey(home), key);
  if (process.platform !== 'win32') assert.equal(mode(home), 0o600);
  assert.notEqual(await readKey(newHome()), key);
});

test('a bad key file stops the start, and the message does not show its text', async () => {
  for (const text of ['', 'secretwords', 'a'.repeat(63), 'g'.repeat(64), `${'a'.repeat(64)}b`]) {
    const home = newHome();
    mkdirSync(join(home, '.orca', 'office-panel'), { recursive: true });
    writeFileSync(file(home), text);
    await assert.rejects(readKey(home), (error) => /not valid/.test(error.message) && (text === '' || !error.message.includes(text)), text);
    assert.equal(readFileSync(file(home), 'utf8'), text, 'the file stays');
  }
});

test('main.js on a busy port writes one line, no key, and exits with an error code', async (t) => {
  const busy = createServer();
  await new Promise((ok) => busy.listen(0, '127.0.0.1', ok));
  t.after(() => busy.close());
  const home = newHome();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/web/main.js', import.meta.url))],
    { env: { HOME: home, USERPROFILE: home, PATH: '/usr/bin:/bin', OFFICE_PORT: String(busy.address().port) }, timeout: 10000 });
  let out = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => { out += part; });
  const code = await new Promise((ok) => child.on('close', ok));
  assert.equal(code, 1);
  assert.equal(out, `office-web: port ${busy.address().port} is busy.\n`);
  assert.ok(!out.includes(readFileSync(file(home), 'utf8')));
});
