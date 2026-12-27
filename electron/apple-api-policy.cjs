function validateAppleAPI(payload) {
  const raw = payload?.path;
  if (
    typeof raw !== "string" ||
    !raw.startsWith("/v1/") ||
    raw.length > 1800 ||
    /[\\\u0000-\u001f]/.test(raw)
  )
    throw new Error("不允许的 Apple Music 请求路径");
  const url = new URL(raw, "https://api.music.apple.com");
  const method = String(
    payload.request?.fetchOptions?.method || "GET",
  ).toUpperCase();
  const p = url.pathname;
  const read =
    /^(?:\/v1\/me\/(?:storefront|library\/(?:songs|playlists)(?:\/[^/]+\/tracks)?)|\/v1\/catalog\/[a-z]{2}\/(?:search|charts|songs\/\d+(?:\/(?:lyrics|syllable-lyrics))?|albums\/\d+(?:\/tracks)?))$/.test(
      p,
    );
  const addLibrary = method === "POST" && p === "/v1/me/library";
  const playlistWrite =
    method === "POST" &&
    /^\/v1\/me\/library\/playlists(?:\/[^/]+\/tracks)?$/.test(p);
  if (!((method === "GET" && read) || addLibrary || playlistWrite))
    throw new Error("不允许的 Apple Music 请求操作");
  const allowedKeys = new Set([
    "limit",
    "offset",
    "include",
    "extend",
    "term",
    "types",
    "l",
    "ids[songs]",
  ]);
  const options = Object.fromEntries(url.searchParams);
  for (const [key, value] of Object.entries(payload.options || {}))
    options[key] = value;
  for (const [key, value] of Object.entries(options)) {
    if (!allowedKeys.has(key)) throw new Error("不允许的 Apple Music 查询参数");
    if (key === "limit")
      options[key] = Math.max(
        1,
        Math.min(100, Math.floor(Number(value) || 25)),
      );
    else if (key === "offset") {
      if (!/^\d{1,8}$/.test(String(value))) throw new Error("无效的分页位置");
      options[key] = Number(value);
    } else if (key === "term") options[key] = String(value).slice(0, 200);
    else if (
      key === "types" &&
      ![
        "songs",
        "songs,albums",
        "songs,albums,artists",
        "albums",
        "playlists",
      ].includes(value)
    )
      throw new Error("无效的目录类型");
    else if (key === "ids[songs]" && !/^\d+(?:,\d+)*$/.test(String(value)))
      throw new Error("无效的歌曲编号");
    else if (String(value).length > 250) throw new Error("查询参数过长");
  }
  let request;
  if (method === "POST") {
    if (addLibrary) {
      if (!options["ids[songs]"]) throw new Error("请选择要加入资料库的歌曲");
      request = { fetchOptions: { method } };
    } else {
      let body;
      try {
        body = JSON.parse(payload.request.fetchOptions.body || "{}");
      } catch {
        throw new Error("无效的播放列表数据");
      }
      const isCreate = p === "/v1/me/library/playlists";
      if (isCreate) {
        const name = body?.attributes?.name;
        if (typeof name !== "string" || !name.trim() || name.length > 100)
          throw new Error("请输入播放列表名称");
        body = { attributes: { name: name.trim() } };
      } else {
        if (
          !Array.isArray(body.data) ||
          !body.data.length ||
          body.data.length > 100
        )
          throw new Error("无效的播放列表歌曲");
        body = {
          data: body.data.map((track) => {
            if (
              !(track.type === "songs" && /^\d+$/.test(track.id)) &&
              !(track.type === "library-songs" && /^[\w.-]+$/.test(track.id))
            )
              throw new Error("无效的播放列表歌曲编号");
            return { id: track.id, type: track.type };
          }),
        };
      }
      request = { fetchOptions: { method, body: JSON.stringify(body) } };
    }
  }
  return { path: p, options, request };
}
module.exports = { validateAppleAPI };
