const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const createEngine = require('../electron/client/engine.cjs');
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mivi-login-window-'));
  const events = [];
  const first = createEngine({ profile, diagnostics: value => events.push(value) });
  const second = createEngine({ profile, diagnostics: value => events.push(value) });
  try {
    const connected = await first.connect();
    assert.equal(connected.accountWindowVisible, true, 'Official account window must actually be visible');
    assert.ok(connected.awaitingLogin || connected.authorized);
    let view;
    for (let attempt = 0; attempt < 30; attempt++) {
      view = await first.accountView();
      if (view.loginFieldVisible) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert.equal(view.loginFieldVisible, true, 'The official Apple ID login field must be visible');
    const reused = await second.connect();
    assert.equal(reused.accountWindowVisible, true);
    assert.ok(events.some(event => event.event === 'reusing-profile'));
    const report = { result: 'PASS', checkedAt: new Date().toISOString(), isolatedProfile: true, officialAccountWindowVisible: true, officialLoginFieldVisible: view.loginFieldVisible, existingServiceReattached: true, loginActionTriggered: !!connected.awaitingLogin, credentialsEntered: false, subscriptionAudioTested: false, events };
    const output = path.resolve('docs/verification/login-window.json');
    fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
  } finally { await second.close(); await first.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
