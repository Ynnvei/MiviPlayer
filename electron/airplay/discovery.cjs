const { isIPv4 } = require('node:net');
const { createHash } = require('node:crypto');

function localAddress(value) {
  if (!isIPv4(value)) return false;
  const [a,b] = value.split('.').map(Number);
  return a === 10 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31 || a === 169 && b === 254;
}
module.exports = function createDiscovery({ Bonjour = require('bonjour-service').Bonjour, changed = () => {} } = {}) {
  const devices = new Map();
  let instance, browser, stopped = false;
  function accept(service) {
    const host = service.addresses?.find(localAddress);
    if (!host || !Number.isInteger(service.port) || service.port < 1 || service.port > 65535) return;
    const txt = service.txt || {}, model = String(txt.model || '');
    // This output path negotiates AirPlay 2; never offer an AirPlay 1-only sink.
    let features = 0n;
    try { const [low,high='0'] = String(txt.features || '0').split(','); features = BigInt(low) | BigInt(high) << 32n; } catch { return; }
    if (!(features & (1n << 38n | 1n << 48n))) return;
    const id = createHash('sha256').update(String(txt.deviceid || service.fqdn || host)).digest('hex').slice(0,24);
    devices.set(id, { id, name: String(service.name || 'AirPlay').slice(0,100), model: model.slice(0,80), host, port: service.port, seen: Date.now() });
    changed();
  }
  return {
    start() {
      if (stopped) throw Error('closed');
      if (!instance) {
        instance = new Bonjour({}, () => changed('discovery-unavailable'));
      }
      browser?.stop();
      browser = instance.find({ type: 'airplay' }, accept);
      browser.on('srv-update', accept); browser.on('txt-update', accept);
      browser.on('down', service => { for (const [id,value] of devices) if (value.name === service.name) devices.delete(id); changed(); });
      for (const [id,value] of devices) if (Date.now()-value.seen>120000) devices.delete(id);
    },
    pause() { browser?.stop(); },
    list: () => [...devices.values()].map(({id,name,model})=>({id,name,model})).sort((a,b)=>a.name.localeCompare(b.name)),
    get: id => devices.get(id),
    close() { stopped = true; browser?.stop(); instance?.destroy(); devices.clear(); },
  };
};
