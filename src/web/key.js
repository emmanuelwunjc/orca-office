// The private key of the web page: one file. On POSIX systems only this login account can read it. On Windows, mode 0600 sets no access rights there; the home folder ACL protects the key.
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export async function readKey(home = homedir()) {
  const dir = join(home, '.orca', 'office-panel');
  const file = join(dir, 'web-key');
  await mkdir(dir, { recursive: true });
  try {
    await writeFile(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  await chmod(file, 0o600);
  const key = (await readFile(file, 'utf8')).trim();
  if (!/^[0-9a-f]{64}$/i.test(key)) throw new Error(`The key file ${file} is not valid. Delete it and start again.`);
  return key;
}
