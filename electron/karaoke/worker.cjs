const port = process.parentPort || require('node:worker_threads').parentPort;
const { createSeparator } = require('./separator.cjs');
let separator, busy = false;
port.on('message', async event => {
  const m = event.data || event;
  if (busy) return port.postMessage({ id: m.id, error: 'karaoke-overloaded' });
  busy = true;
  try {
    if (m.action === 'init') { separator = await createSeparator(); port.postMessage({ id: m.id, config: separator.config }); }
    else if (m.action === 'process' && separator) {
      const result = await separator.process(new Float32Array(m.left), new Float32Array(m.right));
      port.postMessage({ id: m.id, ...result });
    } else throw Error('karaoke-unavailable');
  } catch (e) { port.postMessage({ id: m.id, error: e.message }); }
  finally { busy = false; }
});
