// Plugin worker: answers `panel.read` with the drawn page. It adds no command of its own.
import { createCollector } from '../src/collect.js';
import { buildModel } from '../src/model.js';
import { render } from '../src/render.js';

export default function activate(orca, makeCollector = createCollector) {
  const collector = makeCollector(); // one for the life of the worker, so the cache stays
  orca.panels.handle('panel.read', async () => {
    try {
      const raw = await collector.read();
      return render(buildModel(raw, raw.config, Date.now()));
    } catch (error) {
      orca.log?.(`panel.read: ${error?.message}`);
      throw new Error('The panel cannot read the data.');
    }
  });
}
