const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const pageOperation = require("./apple-page.cjs");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function executable() {
  return [
    path.join(
      process.env["PROGRAMFILES(X86)"] || "C:/Program Files (x86)",
      "Microsoft/Edge/Application/msedge.exe",
    ),
    path.join(
      process.env.PROGRAMFILES || "C:/Program Files",
      "Microsoft/Edge/Application/msedge.exe",
    ),
    path.join(
      process.env.LOCALAPPDATA || "",
      "Microsoft/Edge/Application/msedge.exe",
    ),
  ].find((file) => fs.existsSync(file));
}
module.exports = function createEdgeEngine({ userData, isTest = false }) {
  let context,
    page,
    connecting,
    active = false;
  async function run(request) {
    if (!page || page.isClosed()) return { error: "engine-closed" };
    try {
      if (new URL(page.url()).hostname !== "music.apple.com")
        return { error: "not-ready" };
      return await page.evaluate(pageOperation, request);
    } catch {
      return { error: "not-ready" };
    }
  }
  async function minimize() {
    try {
      const client = await context.newCDPSession(page);
      const { windowId } = await client.send("Browser.getWindowForTarget");
      await client.send("Browser.setWindowBounds", {
        windowId,
        bounds: { windowState: "minimized" },
      });
      await client.detach();
    } catch {}
  }
  async function show() {
    if (!page || page.isClosed()) return;
    const client = await context.newCDPSession(page);
    const { windowId } = await client.send("Browser.getWindowForTarget");
    await client.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    await page.bringToFront(); await client.detach();
  }
  async function start(storefront) {
    const exe = executable();
    if (!exe) return { error: "edge-unavailable" };
    try {
      if (!context || !page || page.isClosed()) {
        const url = `https://music.apple.com/${/^[a-z]{2}$/.test(storefront) ? storefront : "tr"}/new`;
        context = await chromium.launchPersistentContext(
          path.join(userData, "edge-playback"),
          {
            executablePath: exe,
            headless: false,
            viewport: null,
            args: [
              `--app=${url}`,
              "--autoplay-policy=no-user-gesture-required",
              ...(isTest ? ["--window-position=-32000,-32000"] : []),
            ],
            ignoreDefaultArgs: ["--disable-component-update", "about:blank"],
          },
        );
        page =
          context
            .pages()
            .find((p) => p.url().startsWith("https://music.apple.com/")) ||
          context.pages()[0] ||
          (await context.newPage());
        if (!page.url().startsWith("https://music.apple.com/"))
          await page.goto(url, {
            waitUntil: "domcontentloaded",
            timeout: 45000,
          });
        context.on("close", () => {
          active = false;
          context = null;
          page = null;
        });
      }
      const deadline = Date.now() + 10 * 60 * 1000;
      let requested = false;
      while (Date.now() < deadline) {
        if (!page || page.isClosed()) return { error: "engine-closed" };
        const state = await run({ kind: "status" });
        if (state.authorized) {
          const account = await run({ kind: "api", path: "/v1/me/storefront" });
          const region = account.data?.data?.[0]?.id;
          if (region && region !== storefront) return { error: "engine-account-mismatch" };
          const capability = await run({ kind: "capabilities" });
          if (!capability.drm) return { error: "drm-unavailable" };
          active = true;
          await minimize();
          return { ...state, engine: "edge", drm: true };
        }
        if (state.configured && !requested) {
          requested = true;
          if (!isTest) await show();
          await run({ kind: "authorize" });
        }
        await delay(1500);
      }
      return { error: "engine-login-timeout" };
    } catch {
      return { error: "engine-start-failed" };
    }
  }
  return {
    available: () => !!executable(),
    active: () => active && page && !page.isClosed(),
    async ensure(storefront) {
      if (active && page && !page.isClosed()) {
        const state = await run({ kind: "status" });
        if (state.authorized) return state;
        active = false;
      }
      if (!connecting)
        connecting = start(storefront).finally(() => {
          connecting = null;
        });
      return connecting;
    },
    async execute(request) {
      return { engine: "edge", drm: true, ...(await run(request)) };
    },
    show,
    async logout() {
      if (context) {
        await context.clearCookies();
        try {
          await page.evaluate(() => {
            localStorage.clear();
            sessionStorage.clear();
          });
        } catch {}
      }
      if (context) await context.close();
      active = false;
    },
    async destroy() {
      if (context) await context.close();
      active = false;
    },
  };
};
