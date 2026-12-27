const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { catalogRequest, playRequest, commandRequest, validID, favoriteRequest, playlistTrackRequest } = require('./policy.cjs');
const createEngine = require('./engine.cjs');
const messages = {
  'edge-required': '这台电脑需要 Microsoft Edge 来播放 Apple Music 完整曲目。',
  'page-loading': 'Apple Music 官方页面正在加载，请稍后重试。',
  'engine-start-failed': 'Apple Music 播放服务未能启动，请重试。',
  'engine-closed': 'Apple Music 播放服务已关闭，请重新连接。',
  'engine-unresponsive': 'Apple Music 登录窗口正在运行但未响应。请关闭旧版 MiviPlayer 后重试，登录资料会保留。',
  'account-window-unavailable': 'Apple Music 登录页已启动，但窗口未能显示。请重新点击连接。',
  'login-page-unavailable': 'Apple 官方登录页尚未加载完成。请检查已打开的 Apple Music 窗口，或稍后重试。',
  'sign-in-required': '请先登录 Apple Music 账户。',
  'subscription-required': '当前账户未提供有效的 Apple Music 订阅权限。',
  'subscription-unavailable': '暂时无法确认 Apple Music 订阅状态，请稍后重试。',
  'account-region-unavailable': '暂时无法读取账户的 Apple Music 地区，请重新连接后重试。',
  'permission-denied': 'Apple Music 未授权此内容，请检查账户和订阅。',
  'catalog-unavailable': '暂时无法读取 Apple Music 内容，请稍后重试。',
  'full-playback-unavailable': 'Apple Music 只返回了试听权限，已停止播放。请检查当前账户的订阅。',
  'playback-unavailable': '这首内容暂时无法播放，请检查账户、网络或换一首重试。',
  'explicit-content-restricted': 'Apple Music 正在限制露骨内容。请打开官方窗口，在设置的内容限制中允许播放后重试。',
  'command-unavailable': '当前播放内容不支持此操作。',
  'library-unavailable': 'Apple Music 资料库暂时无法更新。',
  'favorite-unavailable': '未能更新 Apple Music 收藏，请稍后重试。',
  'playlist-write-unavailable': '未能将歌曲加入 Apple Music 歌单，请稍后重试。',
  'playlist-readonly': '这个歌单由 Apple Music 管理或不可编辑，请选择你自己的歌单。',
  'request-timeout': 'Apple Music 响应超时，请重试。',
  'invalid-request': '这个操作暂时不可用。',
};

module.exports = function createClientSession({ userData, engineFactory = createEngine }) {
  const marker = path.join(userData, 'apple-client-enabled.json');
  let savedMarker;
  try { savedMarker = JSON.parse(fs.readFileSync(marker, 'utf8')); } catch {}
  let cacheScope = typeof savedMarker?.cacheScope === 'string' ? savedMarker.cacheScope : '';
  const engine = engineFactory({ profile: path.join(userData, 'AppleMusicEngine') });
  let state = { ready: false, authorized: false, playing: false, position: 0, duration: 0, storefront: '', subscription: null, item: null };
  let enabled = fs.existsSync(marker), pendingStatus, generation = 0, lifecycle = 0, playSequence = 0, destroyed = false;
  async function operation(request) {
    const result = await engine.execute(request);
    if (result?.error) throw new Error(result.error);
    return result;
  }
  function accept(next) {
    const connected = !!next.authorized;
    if (connected && !state.authorized) {
      cacheScope ||= randomUUID();
      generation++; fs.mkdirSync(userData, { recursive: true }); fs.writeFileSync(marker, JSON.stringify({ enabled: true, cacheScope }));
      void engine.hide();
    }
    // MusicKit can briefly report unauthorized while restoring its session.
    // This is not a logout: retain the connection marker and offline library.
    // The explicit disconnect handler alone clears this scope.
    state = { ...state, ...next, cacheScope: cacheScope || undefined, restoring: false, generation, available: engine.available() };
    return state;
  }
  async function status() {
    const cached = () => ({ ...state, cacheScope: cacheScope || undefined, restoring: !!cacheScope && !state.ready, available: engine.available(), generation });
    if (!enabled || destroyed) return cached();
    if (pendingStatus) return cacheScope && !state.ready ? cached() : pendingStatus;
    const epoch = lifecycle;
    const task = operation({ kind: 'status' }).then(next => epoch === lifecycle ? accept(next) : state).catch(error => ({ ...cached(), error: error.message })).finally(() => { if (pendingStatus === task) pendingStatus = undefined; });
    pendingStatus = task;
    return cacheScope && !state.ready ? cached() : task;
  }
  async function catalog(input) {
    const request = catalogRequest(input);
    enabled = true;
    return (await operation({ kind: 'catalog', ...request })).resource;
  }
  return {
    status,
    async captureKaraoke(token, receive) { const current = await status(); if (!current.authorized || !current.item) throw Error('sign-in-required'); return engine.captureKaraoke(token, receive); },
    stopKaraoke: token => engine.stopKaraoke(token),
    async audioSource() { const current = await status(); if (!current.authorized) throw new Error('sign-in-required'); return engine.audioSource(); },
    async api(apiPath, options) { return catalog({ path: apiPath, options }); },
    async handle(action, payload) {
      try {
        if (destroyed) throw new Error('engine-closed');
        let data;
        if (action === 'status') data = await status();
        else if (action === 'connection-details') data = engine.accountView ? await engine.accountView() : {};
        else if (action === 'connect') { enabled = true; const opened = await engine.connect(); data = !opened ? await status() : opened.authorized ? accept(opened) : { ...state, ...opened, available: engine.available(), awaitingLogin: true }; }
        else if (action === 'content-permission') { await engine.connect(); data = { opened: true }; }
        else if (action === 'catalog') data = await catalog(payload);
        else if (action === 'play') {
          const media = playRequest(payload);
          const sequence = ++playSequence;
          // Coalesce intents from this event turn. The Apple-page transport
          // serializes queue edits, but a slow old audio confirmation must not
          // hold the newest selection behind it for up to eight seconds.
          await Promise.resolve();
          if(sequence!==playSequence||destroyed)throw new Error('superseded');
          data = await operation({ kind: 'play', media });
          if (sequence !== playSequence) return { ok: false, error: { code: 'superseded', message: '' } };
          data = accept(data);
        } else if (action === 'command') data = accept(await operation({ kind: 'command', command: commandRequest(payload) }));
        else if (action === 'favorite') data = await operation({ kind: 'favorite', favorite: favoriteRequest(payload) });
        else if (action === 'playlist-add') data = await operation({ kind: 'playlist-add', playlist: playlistTrackRequest(payload) });
        else if (action === 'profile') data = await operation({ kind: 'profile' });
        else if (action === 'save') {
          if (!validID(payload?.id) || !/^\d+$/.test(payload.id)) throw new Error('invalid-request');
          data = await operation({ kind: 'save', id: payload.id });
        } else if (action === 'disconnect') {
          playSequence++; lifecycle++; pendingStatus = undefined;
          await operation({ kind: 'disconnect' });
          generation++; enabled = false; cacheScope = '';
          if (fs.existsSync(marker)) fs.unlinkSync(marker);
          state = { ready: true, authorized: false, playing: false, position: 0, duration: 0, storefront: '', subscription: null, item: null, generation };
          data = state;
        } else throw new Error('invalid-request');
        return { ok: true, data };
      } catch (error) { return { ok: false, error: { code: error.message, message: messages[error.message] || 'Apple Music 暂时无法完成操作，请重试。' } }; }
    },
    async destroy() { destroyed = true; playSequence++; lifecycle++; await engine.close(); },
  };
};
