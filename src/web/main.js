// Starts the office web server: node src/web/main.js. OFFICE_PORT changes the port.
import { createCollector } from '../collect.js';
import { readKey } from './key.js';
import { page } from './page.js';
import { createOfficeServer } from './server.js';

const port = Number(process.env.OFFICE_PORT || 4747);
try {
  const key = await readKey();
  await createOfficeServer({ collector: createCollector(), page, port, key }).listen();
  console.log(`office-web: ready on http://127.0.0.1:${port}/ (see the README for the bookmark).`);
} catch (error) {
  console.error(`office-web: ${error.code === 'EADDRINUSE' ? `port ${port} is busy.` : error.message}`);
  process.exitCode = 1;
}
