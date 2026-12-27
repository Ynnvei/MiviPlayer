// Executed only inside our dedicated official Apple Music page. Auth tokens never leave that page.
async function pageOperation(request) {
  let mk;
  try {
    mk = window.MusicKit?.getInstance();
  } catch {}
  if (!mk)
    return request.kind === "status"
      ? { configured: false, authorized: false }
      : { error: "not-ready" };
  function state() {
    const loginPending = [...document.querySelectorAll("iframe")].some(
      (frame) => {
        try {
          const u = new URL(frame.src, location.href);
          const r = frame.getBoundingClientRect();
          return (
            u.hostname === "music.apple.com" &&
            /^\/includes\/commerce\/(authenticate|navigator)/.test(
              u.pathname,
            ) &&
            r.width > 0 &&
            r.height > 0
          );
        } catch {
          return false;
        }
      },
    );
    const subscribed =
      typeof mk.hasMusicSubscription === "boolean"
        ? mk.hasMusicSubscription
        : null;
    const duration = Number(mk.currentPlaybackDuration) || 0;
    const expected = window.__sequoiaExpectedDuration || 0;
    const preview =
      mk.nowPlayingItem?.isPreview === true ||
      (expected > 60 && duration > 0 && duration <= 35);
    return {
      configured: true,
      authorized: !!mk.isAuthorized,
      loginPending,
      loginMethod: window.__sequoiaLoginMethod || "",
      storefrontId: mk.storefrontId || "",
      time: Number(mk.currentPlaybackTime) || 0,
      duration,
      volume: Number.isFinite(mk.volume) ? mk.volume : 0.7,
      playbackState: Number(mk.playbackState) || 0,
      subscription: subscribed,
      playbackMode: preview ? "preview" : duration > 35 ? "full" : "unknown",
    };
  }
  if (request.kind === "status") return state();
  if (request.kind === "capabilities") {
    if (!window.__sequoiaDrmProbe)
      window.__sequoiaDrmProbe = (async () => {
        try {
          await navigator.requestMediaKeySystemAccess("com.widevine.alpha", [
            {
              initDataTypes: ["cenc"],
              audioCapabilities: [
                { contentType: 'audio/mp4; codecs="mp4a.40.2"' },
              ],
            },
          ]);
          return { drm: true };
        } catch {
          return { drm: false };
        }
      })();
    return window.__sequoiaDrmProbe;
  }
  if (request.kind === "authorize") {
    if (!mk.isAuthorized && !state().loginPending) {
      const button = document.querySelector(
        'button[data-testid="sign-in-button"]',
      );
      if (button) {
        window.__sequoiaLoginMethod = "website";
        button.click();
      }
    }
    return state();
  }
  if (!mk.isAuthorized) return { error: "not-authorized" };
  try {
    if (request.kind === "api") {
      const result = await mk.api.music(
        request.path,
        request.options || {},
        request.request,
      );
      return { data: JSON.parse(JSON.stringify(result.data)) };
    }
    const { operation, value } = request;
    if (operation === "queue") {
      window.__sequoiaExpectedDuration = request.expectedDuration || 0;
      if (request.library) {
        const data = { id: value, type: "library-songs" };
        const item =
          typeof window.MusicKit.MediaItem === "function"
            ? new window.MusicKit.MediaItem(data)
            : data;
        await mk.setQueue({ items: [item] });
      } else await mk.setQueue({ song: value });
    } else if (operation === "play") {
      if (state().subscription === false)
        return { error: "subscription-required" };
      await mk.play();
      if (state().playbackMode === "preview") {
        mk.pause();
        return { error: "preview-only" };
      }
    } else if (operation === "pause") mk.pause();
    else if (operation === "seek") await mk.seekToTime(value);
    else if (operation === "volume") mk.volume = value;
    return state();
  } catch (error) {
    const code = Number(
      error?.status || error?.statusCode || error?.response?.status,
    );
    return {
      error:
        code === 404 && request.kind === "api" ? "not-found" :
          code === 401 || code === 403 ? "permission-denied" : "request-failed",
    };
  }
}
module.exports = pageOperation;
