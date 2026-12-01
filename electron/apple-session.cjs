const { BrowserWindow, session } = require("electron");
const { allowAppleStorage } = require("./apple-permissions.cjs");

const PARTITION = "persist:sequoia-apple-official";
const APPLE_MUSIC = "https://music.apple.com/";
function appleURL(url) {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      (u.hostname === "apple.com" || u.hostname.endsWith(".apple.com"))
    );
  } catch {
    return false;
  }
}

const pageOperation = require("./apple-page.cjs");
const { validateAppleAPI } = require("./apple-api-policy.cjs");
const { safeProxyRoute } = require("./network-status.cjs");

module.exports = function createAppleSession({
  parent,
  userData,
  isTest = false,
}) {
  let officialWindow = null;
  let authorized = false;
  let loadingError = "";
  let destroying = false;
  let verifiedStorefront = "";
  let nativeDrm;
  let engineStarting = false;
  let preferredVolume = 0.7;
  let queueGeneration = 0;
  let queueWork = Promise.resolve();
  const edge = require("./edge-engine.cjs")({ userData, isTest });
  const appleSession = session.fromPartition(PARTITION);
  appleSession.setPermissionCheckHandler(
    (contents, permission, requestingOrigin, details) =>
      allowAppleStorage(
        permission,
        requestingOrigin,
        contents?.getURL(),
        details.embeddingOrigin,
      ),
  );
  appleSession.setPermissionRequestHandler(
    (contents, permission, callback, details) =>
      callback(
        allowAppleStorage(permission, details.requestingUrl, contents.getURL()),
      ),
  );

  function secureNavigation(contents) {
    contents.on("will-navigate", (event, url) => {
      if (!appleURL(url)) event.preventDefault();
    });
    contents.on("will-redirect", (event, url) => {
      if (!appleURL(url)) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url }) =>
      appleURL(url)
        ? {
            action: "allow",
            overrideBrowserWindowOptions: {
              width: 660,
              height: 780,
              show: !isTest,
              autoHideMenuBar: true,
              webPreferences: {
                partition: PARTITION,
                sandbox: true,
                contextIsolation: true,
                nodeIntegration: false,
                preload: undefined,
                backgroundThrottling: !isTest,
              },
            },
          }
        : { action: "deny" },
    );
    contents.on("did-create-window", (popup) =>
      secureNavigation(popup.webContents),
    );
  }
  async function execute(request) {
    if (!officialWindow || officialWindow.isDestroyed())
      return { error: "window-closed" };
    if (
      new URL(officialWindow.webContents.getURL() || APPLE_MUSIC).hostname !==
      "music.apple.com"
    )
      return { error: "not-ready" };
    try {
      return await officialWindow.webContents.executeJavaScript(
        `(${pageOperation.toString()})(${JSON.stringify(request)})`,
        request.kind === "authorize",
      );
    } catch {
      return { error: "not-ready" };
    }
  }
  async function status() {
    if (!officialWindow || officialWindow.isDestroyed())
      return {
        open: false,
        configured: false,
        authorized: false,
        loadingError,
      };
    const value = await execute({ kind: "status" });
    if ("authorized" in value) authorized = value.authorized;
    const playback = edge.active()
      ? await edge.execute({ kind: "status" })
      : null;
    return {
      open: true,
      loadingError,
      ...value,
      ...(playback && !playback.error
        ? {
            time: playback.time,
            duration: playback.duration,
            playbackState: playback.playbackState,
            playbackMode: playback.playbackMode,
            subscription: playback.subscription,
          }
        : {}),
      storefrontId: verifiedStorefront || value.storefrontId,
      engine: edge.active()
        ? "edge"
        : engineStarting
          ? "edge-sign-in"
          : nativeDrm === true
            ? "native"
            : edge.available()
              ? "edge-ready"
              : "native",
      drm: edge.active() ? true : (nativeDrm ?? null),
    };
  }
  function open(silent = false) {
    loadingError = "";
    if (officialWindow && !officialWindow.isDestroyed()) {
      if (!isTest && !silent) {
        officialWindow.show();
        officialWindow.focus();
      }
      return { opened: true };
    }
    officialWindow = new BrowserWindow({
      title: "Apple Music · 官方账户登录",
      width: 1050,
      height: 800,
      minWidth: 650,
      minHeight: 600,
      show: !isTest && !silent,
      autoHideMenuBar: true,
      backgroundColor: "#1d1d1f",
      parent: parent(),
      webPreferences: {
        partition: PARTITION,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        backgroundThrottling: false,
      },
    });
    secureNavigation(officialWindow.webContents);
    officialWindow.webContents.on("did-finish-load", () => {
      loadingError = "";
    });
    officialWindow.on("close", (event) => {
      if (authorized && !destroying) {
        event.preventDefault();
        officialWindow.hide();
      }
    });
    officialWindow.on("closed", () => {
      officialWindow = null;
      authorized = false;
    });
    void officialWindow.loadURL(APPLE_MUSIC).catch(() => {
      loadingError = "Apple Music 官方页面加载失败，请检查网络并重试。";
    });
    return { opened: true };
  }
  return {
    async handle(action, payload) {
      if (action === "open") return open(!!payload?.silent);
      if (action === "status") return status();
      if (action === "authorize") return execute({ kind: "authorize" });
      if (action === "hide") {
        officialWindow?.hide();
        return { hidden: true };
      }
      if (action === "show-engine") {
        await edge.show();
        return { shown: true };
      }
      if (action === "network") {
        const uiSession = parent().webContents.session;
        if (payload?.refresh) {
          await Promise.all([appleSession.setProxy({ mode: "system" }), uiSession.setProxy({ mode: "system" })]);
          await Promise.all([appleSession.closeAllConnections(), uiSession.closeAllConnections()]);
        }
        const routes = await Promise.all([
          ["Apple Music 官网", "https://music.apple.com/", appleSession],
          ["账户与歌词接口", "https://amp-api.music.apple.com/", appleSession],
          ["动态封面 CDN", "https://mvod.itunes.apple.com/", uiSession],
        ].map(async ([name, url, target]) => ({ name, route: safeProxyRoute(await target.resolveProxy(url)) })));
        return { mode: "system", routes, engine: "Microsoft Edge 沿用系统代理" };
      }
      if (action === "capabilities") {
        const result = await execute({ kind: "capabilities" });
        nativeDrm = !!result.drm;
        return { drm: nativeDrm, edgeAvailable: edge.available() };
      }
      if (action === "logout") {
        destroying = true;
        if (officialWindow && !officialWindow.isDestroyed())
          officialWindow.destroy();
        officialWindow = null;
        authorized = false;
        destroying = false;
        await appleSession.clearStorageData();
        await appleSession.clearCache();
        await edge.logout();
        verifiedStorefront = "";
        nativeDrm = undefined;
        return { signedOut: true };
      }
      if (action === "api") {
        const request = validateAppleAPI(payload);
        const result = await execute({ kind: "api", ...request });
        if (
          request.path === "/v1/me/storefront" &&
          /^[a-z]{2}$/.test(result.data?.data?.[0]?.id || "")
        )
          verifiedStorefront = result.data.data[0].id;
        return result;
      }
      if (action === "control") {
        const operation = payload?.operation;
        if (!["play", "pause", "queue", "seek", "volume"].includes(operation))
          throw new Error("不允许的播放操作");
        let value = payload?.value;
        if (
          operation === "queue" &&
          (typeof value !== "string" ||
            !(payload.library ? /^[\w.-]+$/ : /^\d+$/).test(value))
        )
          throw new Error("无效的歌曲编号");
        if (operation === "volume") {
          value = Math.max(0, Math.min(1, Number(value) || 0));
          preferredVolume = value;
        }
        if (operation === "seek")
          value = Math.max(0, Math.min(86400, Number(value) || 0));
        const request = {
          kind: "control",
          operation,
          value,
          library: !!payload.library,
          expectedDuration: Math.max(
            0,
            Math.min(86400, Number(payload.expectedDuration) || 0),
          ),
        };
        const generation =
          operation === "queue" ? ++queueGeneration : queueGeneration;
        const run = async () => {
          if (operation === "queue" && generation !== queueGeneration)
            return { error: "superseded" };
          if (operation === "queue" || operation === "play") {
            if (nativeDrm === undefined) {
              const capability = await execute({ kind: "capabilities" });
              nativeDrm = !!capability.drm;
            }
            if (!nativeDrm) {
              if (!verifiedStorefront) return { error: "storefront-required" };
              engineStarting = true;
              try {
                const ready = await edge.ensure(verifiedStorefront);
                if (ready.error) return ready;
                await edge.execute({ kind: "control", operation: "volume", value: preferredVolume });
              } finally {
                engineStarting = false;
              }
              if (operation === "queue" && generation !== queueGeneration)
                return { error: "superseded" };
              return edge.execute(request);
            }
          }
          return edge.active() ? edge.execute(request) : execute(request);
        };
        if (operation === "queue") {
          queueWork = queueWork.catch(() => {}).then(run);
          return queueWork;
        }
        return run();
      }
      throw new Error("不允许的 Apple Music 操作");
    },
    async destroy() {
      destroying = true;
      if (officialWindow && !officialWindow.isDestroyed())
        officialWindow.destroy();
      await edge.destroy();
    },
  };
};
