/**
 * TravelMap Live World Cloudflare Worker Proxy (v2.1)
 *
 * 免费 Cloudflare Workers 反代 + 精准定时调度服务（零外部依赖，单文件可直接粘贴到 Cloudflare 在线编辑器部署，
 * 或使用同目录 wrangler.toml 执行 `npx wrangler deploy` 一键部署）。
 *
 * 支持路由：
 *   GET /health                                        健康检查（同时汇报 OpenSky OAuth2 与 GitHub Cron 配置状态）
 *   GET /api/raw/opensky                               OpenSky 全球民航实时坐标 (缓存 180s；支持免费 OAuth2 凭据防机房屏蔽)
 *   GET /api/raw/adsbfi-mil                            全球军用航空实时坐标 (主源 api.adsb.lol，备源 opendata.adsb.fi，缓存 60s)
 *   GET /api/raw/adsb-point?lat=..&lon=..&dist=250     指定空域 250 海里实时航班 (api.adsb.lol，缓存 30s)
 *   GET /api/aircraft?icao24=xxxxxx                    ADSBDB 航空器档案 (缓存 3600s)
 *   GET /api/flight-route?callsign=xxxxxx              ADSBDB 航线反查 (缓存 3600s)
 *   GET /api/cctv/texas/snapshot?district=..&id=..     德州 TxDOT 路况实时 JPEG 转码 (缓存 15s)
 *   GET /api/raw/celestrak?group=active                CelesTrak GP 轨道要素 CSV 备用代理 (缓存 7200s + 15m 退避)
 *   CRON scheduled()                                   每 2 小时精准触发 GitHub Actions sync-live-flights.yml 同步全球航班
 *
 * 可选环境变量（Cloudflare Worker → Settings → Variables and Secrets）：
 *   GITHUB_PAT             GitHub 细粒度 Token（仅需 TravelMap 仓库的 Actions: Read and write），用于 Cron 精准唤醒航班同步
 *   OPENSKY_CLIENT_ID      OpenSky 免费账号 OAuth2 Client ID
 *   OPENSKY_CLIENT_SECRET  OpenSky 免费账号 OAuth2 Client Secret
 *   ALLOWED_ORIGIN         默认 "*"，可按需限制为 "https://holyxto.github.io"
 */

const ALLOWED_CELESTRAK_GROUPS = new Set([
  "active",
  "stations",
  "starlink",
  "gps-ops",
  "beidou",
  "galileo",
  "glo-ops",
  "weather",
  "science",
  "military",
  "visual",
  "last-30-days",
]);

const USER_AGENT = "TravelMap/1.0 (+https://github.com/HolyXTO/TravelMap)";

const memoryCache = new Map(); // key -> { body: ArrayBuffer, contentType: string, fetchedAt: number }
let celestrakBlockedUntil = 0;
let openSkyTokenCache = { token: "", expiresAt: 0 };

function corsHeaders(env, extra = {}) {
  const allowOrigin = (env && env.ALLOWED_ORIGIN) ? String(env.ALLOWED_ORIGIN).trim() : "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin || "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Expose-Headers": "X-Proxy-Cache, X-Proxy-Fetched-At, X-Proxy-Upstream",
    "Access-Control-Max-Age": "86400",
    ...extra,
  };
}

function jsonResponse(env, payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: corsHeaders(env, {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    }),
  });
}

function base64ToUint8Array(base64Str) {
  const clean = String(base64Str || "").replace(/^data:image\/[a-z+]+;base64,/i, "").replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getOpenSkyBearerToken(env) {
  const clientId = env?.OPENSKY_CLIENT_ID ? String(env.OPENSKY_CLIENT_ID).trim() : "";
  const clientSecret = env?.OPENSKY_CLIENT_SECRET ? String(env.OPENSKY_CLIENT_SECRET).trim() : "";
  if (!clientId || !clientSecret) return "";

  const now = Date.now();
  if (openSkyTokenCache.token && now < openSkyTokenCache.expiresAt - 60000) {
    return openSkyTokenCache.token;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
    });
    const res = await fetch(
      "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": USER_AGENT,
        },
        body: body.toString(),
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (!res.ok) return "";
    const json = await res.json();
    if (json?.access_token) {
      const expiresInSec = Number(json.expires_in) || 1800;
      openSkyTokenCache = {
        token: json.access_token,
        expiresAt: Date.now() + expiresInSec * 1000,
      };
      return json.access_token;
    }
  } catch {
    clearTimeout(timer);
  }
  return "";
}

/**
 * 通用流式代理（支持多上游顺序容错 + Isolate 内存缓存 + Cloudflare Edge Cache + 陈旧回退）
 */
async function proxyWithCache({
  env,
  ctx,
  cacheKey,
  upstreamUrls,
  ttlSeconds,
  timeoutMs = 10000,
  defaultContentType = "application/json; charset=utf-8",
  validateTextPrefix = "",
  extraUpstreamHeaders = {},
  onUpstreamStatus,
}) {
  const urls = Array.isArray(upstreamUrls) ? upstreamUrls : [upstreamUrls];
  const now = Date.now();
  const ttlMs = ttlSeconds * 1000;
  const mem = memoryCache.get(cacheKey);

  // 1. 优先命中 Isolate 内存热缓存
  if (mem && now - mem.fetchedAt < ttlMs) {
    return new Response(mem.body.slice(0), {
      status: 200,
      headers: corsHeaders(env, {
        "Content-Type": mem.contentType,
        "Cache-Control": `public, max-age=${Math.max(10, Math.floor((ttlMs - (now - mem.fetchedAt)) / 1000))}`,
        "X-Proxy-Cache": "HIT-MEM",
        "X-Proxy-Fetched-At": new Date(mem.fetchedAt).toISOString(),
      }),
    });
  }

  // 2. 尝试命中 Cloudflare 边缘缓存（自定义域名下跨 Isolate 共享）
  const edgeCache = typeof caches !== "undefined" ? caches.default : null;
  const edgeCacheReq = new Request(`https://travelmap-cache.internal/${encodeURIComponent(cacheKey)}`, {
    method: "GET",
  });
  if (edgeCache) {
    try {
      const edgeHit = await edgeCache.match(edgeCacheReq);
      if (edgeHit) {
        const headers = new Headers(edgeHit.headers);
        const cors = corsHeaders(env);
        for (const [k, v] of Object.entries(cors)) headers.set(k, v);
        headers.set("X-Proxy-Cache", "HIT-EDGE");
        return new Response(edgeHit.body, { status: edgeHit.status, headers });
      }
    } catch {}
  }

  // 3. 顺序尝试候选上游源
  let lastError = "Upstream unavailable";
  for (const upstreamUrl of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const upstream = await fetch(upstreamUrl, {
        method: "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "*/*",
          ...extraUpstreamHeaders,
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (onUpstreamStatus) {
        onUpstreamStatus(upstream.status);
      }
      if (!upstream.ok) {
        lastError = `Upstream HTTP ${upstream.status}`;
        continue;
      }

      const buf = await upstream.arrayBuffer();
      if (buf.byteLength < 16) {
        lastError = "Upstream returned empty payload";
        continue;
      }

      if (validateTextPrefix) {
        const head = new TextDecoder("utf-8").decode(buf.slice(0, Math.min(64, buf.byteLength)));
        if (!head.startsWith(validateTextPrefix)) {
          lastError = "Upstream payload validation failed";
          continue;
        }
      }

      const contentType = upstream.headers.get("content-type") || defaultContentType;
      const fetchedAt = Date.now();
      memoryCache.set(cacheKey, { body: buf, contentType, fetchedAt });

      const upstreamHost = new URL(upstreamUrl).hostname;
      const responseHeaders = corsHeaders(env, {
        "Content-Type": contentType,
        "Cache-Control": `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`,
        "X-Proxy-Cache": "MISS",
        "X-Proxy-Fetched-At": new Date(fetchedAt).toISOString(),
        "X-Proxy-Upstream": upstreamHost,
      });

      if (edgeCache && ctx && typeof ctx.waitUntil === "function") {
        const cacheResp = new Response(buf.slice(0), {
          status: 200,
          headers: {
            "Content-Type": contentType,
            "Cache-Control": `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`,
            "X-Proxy-Fetched-At": new Date(fetchedAt).toISOString(),
            "X-Proxy-Upstream": upstreamHost,
          },
        });
        ctx.waitUntil(edgeCache.put(edgeCacheReq, cacheResp).catch(() => {}));
      }

      return new Response(buf.slice(0), { status: 200, headers: responseHeaders });
    } catch (err) {
      clearTimeout(timer);
      lastError = String(err?.message || err);
    }
  }

  // 4. 全部上游失败时回退至 Isolate 陈旧缓存
  if (mem) {
    return new Response(mem.body.slice(0), {
      status: 200,
      headers: corsHeaders(env, {
        "Content-Type": mem.contentType,
        "Cache-Control": "public, max-age=30",
        "X-Proxy-Cache": "STALE-FALLBACK",
        "X-Proxy-Fetched-At": new Date(mem.fetchedAt).toISOString(),
      }),
    });
  }

  return jsonResponse(
    env,
    { error: "Upstream unavailable", detail: lastError },
    502,
    { "Cache-Control": "no-store" },
  );
}

async function handleTexasCctv(url, env) {
  const district = (url.searchParams.get("district") || "").trim();
  const id = (url.searchParams.get("id") || "").trim();
  if (!district || !id) {
    return jsonResponse(env, { error: "Missing district or id" }, 400);
  }

  const target = `https://its.txdot.gov/its/DistrictIts/GetCctvSnapshotByIcdId?districtCode=${encodeURIComponent(
    district,
  )}&icdId=${encodeURIComponent(id)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch(target, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!upstream.ok) {
      return new Response("Upstream Error", { status: upstream.status, headers: corsHeaders(env) });
    }
    const json = await upstream.json();
    if (json?.snippet && typeof json.snippet === "string") {
      const jpegBytes = base64ToUint8Array(json.snippet);
      return new Response(jpegBytes, {
        status: 200,
        headers: corsHeaders(env, {
          "Content-Type": "image/jpeg",
          "Cache-Control": "public, max-age=15, s-maxage=15",
        }),
      });
    }
    return new Response("Not Found", { status: 404, headers: corsHeaders(env) });
  } catch {
    clearTimeout(timer);
    return new Response("Proxy Error", { status: 502, headers: corsHeaders(env) });
  }
}

async function triggerFlightSyncWorkflow(env) {
  const token = env?.GITHUB_PAT ? String(env.GITHUB_PAT).trim() : "";
  if (!token) {
    return { ok: false, reason: "GITHUB_PAT not configured" };
  }
  const owner = (env?.GITHUB_OWNER && String(env.GITHUB_OWNER).trim()) || "HolyXTO";
  const repo = (env?.GITHUB_REPO && String(env.GITHUB_REPO).trim()) || "TravelMap";
  const workflowFile =
    (env?.GITHUB_WORKFLOW_FILE && String(env.GITHUB_WORKFLOW_FILE).trim()) ||
    "sync-live-flights.yml";
  const ref = (env?.GITHUB_REF && String(env.GITHUB_REF).trim()) || "main";

  const endpoint = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo,
  )}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.status === 204 || res.ok) {
      return { ok: true, status: res.status, workflow: `${owner}/${repo}/${workflowFile}` };
    }
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    return { ok: false, status: res.status, detail };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: String(err?.message || err) };
  }
}

export default {
  async scheduled(event, env, ctx) {
    const task = triggerFlightSyncWorkflow(env).then((res) => {
      console.log("[FlightCron]", event?.cron || "manual", JSON.stringify(res));
    });
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(task);
    } else {
      await task;
    }
  },

  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonResponse(env, { error: "Method Not Allowed" }, 405);
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/" || pathname === "/health") {
      return jsonResponse(env, {
        ok: true,
        version: "2.1",
        service: "travelmap-live-proxy",
        openSkyOAuthConfigured: Boolean(env?.OPENSKY_CLIENT_ID && env?.OPENSKY_CLIENT_SECRET),
        githubCronConfigured: Boolean(env?.GITHUB_PAT),
        timestamp: new Date().toISOString(),
        routes: [
          "/api/raw/opensky",
          "/api/raw/adsbfi-mil",
          "/api/raw/adsb-point?lat=51.5&lon=-0.1&dist=250",
          "/api/aircraft?icao24=...",
          "/api/flight-route?callsign=...",
          "/api/cctv/texas/snapshot?district=...&id=...",
          "/api/raw/celestrak?group=active",
        ],
      });
    }

    // 1. OpenSky 全球民航（若配置免费 OAuth2 凭据自动附带 Bearer Token，否则快速 8s 超时由前端平滑降级）
    if (pathname === "/api/raw/opensky") {
      const bearer = await getOpenSkyBearerToken(env);
      const extraHeaders = bearer ? { Authorization: `Bearer ${bearer}` } : {};
      return proxyWithCache({
        env,
        ctx,
        cacheKey: "raw:opensky:all",
        upstreamUrls: ["https://opensky-network.org/api/states/all?extended=1"],
        ttlSeconds: 180,
        timeoutMs: bearer ? 14000 : 8000,
        defaultContentType: "application/json; charset=utf-8",
        extraUpstreamHeaders: extraHeaders,
      });
    }

    // 2. 全球军用航空（主源 api.adsb.lol 非 Cloudflare WAF，备源 opendata.adsb.fi）
    if (pathname === "/api/raw/adsbfi-mil") {
      return proxyWithCache({
        env,
        ctx,
        cacheKey: "raw:adsb:mil",
        upstreamUrls: [
          "https://api.adsb.lol/v2/mil",
          "https://opendata.adsb.fi/api/v2/mil",
        ],
        ttlSeconds: 60,
        timeoutMs: 9000,
        defaultContentType: "application/json; charset=utf-8",
      });
    }

    // 3. 指定空域 250 海里实时航班 (api.adsb.lol)
    if (pathname === "/api/raw/adsb-point") {
      const lat = Number(url.searchParams.get("lat"));
      const lon = Number(url.searchParams.get("lon"));
      const dist = Math.max(10, Math.min(250, Number(url.searchParams.get("dist")) || 250));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return jsonResponse(env, { error: "Invalid lat/lon" }, 400);
      }
      const rLat = Math.round(lat * 10) / 10;
      const rLon = Math.round(lon * 10) / 10;
      return proxyWithCache({
        env,
        ctx,
        cacheKey: `raw:adsb:pt:${rLat}:${rLon}:${dist}`,
        upstreamUrls: [`https://api.adsb.lol/v2/point/${rLat}/${rLon}/${dist}`],
        ttlSeconds: 30,
        timeoutMs: 8000,
        defaultContentType: "application/json; charset=utf-8",
      });
    }

    // 4. ADSBDB 单架航空器档案
    if (pathname === "/api/aircraft") {
      const icao = (url.searchParams.get("icao24") || "").trim().toLowerCase();
      if (!icao || !/^[0-9a-f]{4,8}$/.test(icao)) {
        return jsonResponse(env, { error: "Invalid icao24" }, 400);
      }
      return proxyWithCache({
        env,
        ctx,
        cacheKey: `adsbdb:aircraft:${icao}`,
        upstreamUrls: [`https://api.adsbdb.com/v0/aircraft/${encodeURIComponent(icao)}`],
        ttlSeconds: 3600,
        timeoutMs: 5000,
      });
    }

    // 5. ADSBDB 呼号起降航线
    if (pathname === "/api/flight-route") {
      const cs = (url.searchParams.get("callsign") || "").trim().toUpperCase();
      if (!cs || !/^[A-Z0-9]{2,10}$/.test(cs)) {
        return jsonResponse(env, { error: "Invalid callsign" }, 400);
      }
      return proxyWithCache({
        env,
        ctx,
        cacheKey: `adsbdb:route:${cs}`,
        upstreamUrls: [`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`],
        ttlSeconds: 3600,
        timeoutMs: 5000,
      });
    }

    // 6. 德州 TxDOT CCTV base64 -> JPEG 转码代理
    if (pathname === "/api/cctv/texas/snapshot") {
      return handleTexasCctv(url, env);
    }

    // 7. CelesTrak GP CSV 备用代理（前端优先浏览器直连以绕过机房限速）
    if (pathname === "/api/raw/celestrak") {
      const group = (url.searchParams.get("group") || "active").trim();
      if (!ALLOWED_CELESTRAK_GROUPS.has(group)) {
        return jsonResponse(env, { error: "Unsupported CelesTrak group" }, 400);
      }
      const cacheKey = `raw:celestrak:${group}`;
      if (Date.now() < celestrakBlockedUntil) {
        const stale = memoryCache.get(cacheKey);
        if (stale) {
          return new Response(stale.body.slice(0), {
            status: 200,
            headers: corsHeaders(env, {
              "Content-Type": stale.contentType,
              "Cache-Control": "public, max-age=300",
              "X-Proxy-Cache": "STALE-BACKOFF",
              "X-Proxy-Fetched-At": new Date(stale.fetchedAt).toISOString(),
            }),
          });
        }
        return jsonResponse(env, { error: "CelesTrak temporarily backed off" }, 503);
      }
      return proxyWithCache({
        env,
        ctx,
        cacheKey,
        upstreamUrls: [`https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=csv`],
        ttlSeconds: 7200,
        timeoutMs: 12000,
        defaultContentType: "text/csv; charset=utf-8",
        validateTextPrefix: "OBJECT_NAME,",
        onUpstreamStatus: (status) => {
          if (status === 403 || status === 429) {
            celestrakBlockedUntil = Date.now() + 15 * 60 * 1000;
          }
        },
      });
    }

    return jsonResponse(env, { error: "Not Found" }, 404);
  },
};
