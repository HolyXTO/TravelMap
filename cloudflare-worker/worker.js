/**
 * TravelMap Live World Cloudflare Worker Proxy
 *
 * 免费 Cloudflare Workers 反代服务（零外部依赖，单文件可直接粘贴到 Cloudflare 在线编辑器部署，
 * 或使用同目录 wrangler.toml 执行 `npx wrangler deploy` 一键部署）。
 *
 * 架构亮点：
 * - 全程透传上游原始响应体，不在 Worker 内做大体积 JSON/CSV 解析，CPU 耗时 < 1ms（远低于免费版 10ms 上限）
 * - 同时结合 Cloudflare Edge Cache + Isolate 内存缓存与失败陈旧回退，避免触发 OpenSky / CelesTrak 限流
 *
 * 支持路由：
 *   GET /health                                        健康检查
 *   GET /api/raw/opensky                               OpenSky 全球民航实时坐标 (缓存 180s)
 *   GET /api/raw/adsbfi-mil                            adsb.fi 全球军用航空实时坐标 (缓存 60s)
 *   GET /api/aircraft?icao24=xxxxxx                    ADSBDB 航空器档案 (缓存 3600s)
 *   GET /api/flight-route?callsign=xxxxxx              ADSBDB 航线反查 (缓存 3600s)
 *   GET /api/cctv/texas/snapshot?district=..&id=..     德州 TxDOT 路况实时 JPEG 转码 (缓存 15s)
 *   GET /api/raw/celestrak?group=active                CelesTrak GP 轨道要素 CSV (缓存 7200s + 15m 限流退避)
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

const USER_AGENT = "Mozilla/5.0 TravelMap-Cloudflare-Proxy/1.0";

// Isolate 级内存缓存（同时保障 *.workers.dev 免费子域名与自定义域名均具备缓存与上游异常兜底）
const memoryCache = new Map(); // key -> { body: ArrayBuffer, contentType: string, fetchedAt: number }
let celestrakBlockedUntil = 0;

function corsHeaders(env, extra = {}) {
  const allowOrigin = (env && env.ALLOWED_ORIGIN) ? String(env.ALLOWED_ORIGIN).trim() : "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin || "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Expose-Headers": "X-Proxy-Cache, X-Proxy-Fetched-At",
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

/**
 * 通用流式代理 + 双层缓存（Isolate 内存 + Cloudflare Edge Cache）+ 陈旧兜底
 */
async function proxyWithCache({
  request,
  env,
  ctx,
  cacheKey,
  upstreamUrl,
  ttlSeconds,
  timeoutMs = 15000,
  defaultContentType = "application/json; charset=utf-8",
  validateTextPrefix = "",
  onUpstreamStatus,
}) {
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
    } catch {
      // 忽略边缘缓存不可用
    }
  }

  // 3. 回源拉取（带超时保护）
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstream = await fetch(upstreamUrl, {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "*/*",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (onUpstreamStatus) {
      onUpstreamStatus(upstream.status);
    }

    if (!upstream.ok) {
      throw new Error(`Upstream HTTP ${upstream.status}`);
    }

    const buf = await upstream.arrayBuffer();
    if (buf.byteLength < 16) {
      throw new Error("Upstream returned empty payload");
    }

    if (validateTextPrefix) {
      const head = new TextDecoder("utf-8").decode(buf.slice(0, Math.min(64, buf.byteLength)));
      if (!head.startsWith(validateTextPrefix)) {
        throw new Error("Upstream payload validation failed");
      }
    }

    const contentType = upstream.headers.get("content-type") || defaultContentType;
    const fetchedAt = Date.now();
    memoryCache.set(cacheKey, { body: buf, contentType, fetchedAt });

    const responseHeaders = corsHeaders(env, {
      "Content-Type": contentType,
      "Cache-Control": `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`,
      "X-Proxy-Cache": "MISS",
      "X-Proxy-Fetched-At": new Date(fetchedAt).toISOString(),
    });

    if (edgeCache && ctx && typeof ctx.waitUntil === "function") {
      const cacheResp = new Response(buf.slice(0), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`,
          "X-Proxy-Fetched-At": new Date(fetchedAt).toISOString(),
        },
      });
      ctx.waitUntil(edgeCache.put(edgeCacheReq, cacheResp).catch(() => {}));
    }

    return new Response(buf.slice(0), { status: 200, headers: responseHeaders });
  } catch (err) {
    clearTimeout(timer);
    // 上游限流或抖动时优先返回内存里的最近一次有效缓存，绝不白屏/清零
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
      { error: "Upstream unavailable", detail: String(err?.message || err) },
      502,
      { "Cache-Control": "no-store" },
    );
  }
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
  } catch (err) {
    clearTimeout(timer);
    return new Response("Proxy Error", { status: 502, headers: corsHeaders(env) });
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonResponse(env, { error: "Method Not Allowed" }, 405);
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    // 0. 健康检查与端点一览
    if (pathname === "/" || pathname === "/health") {
      return jsonResponse(env, {
        ok: true,
        service: "travelmap-live-proxy",
        timestamp: new Date().toISOString(),
        routes: [
          "/api/raw/opensky",
          "/api/raw/adsbfi-mil",
          "/api/aircraft?icao24=...",
          "/api/flight-route?callsign=...",
          "/api/cctv/texas/snapshot?district=...&id=...",
          "/api/raw/celestrak?group=active",
        ],
      });
    }

    // 1. OpenSky 全球民航实时数据（180秒缓存，防 429）
    if (pathname === "/api/raw/opensky") {
      return proxyWithCache({
        request,
        env,
        ctx,
        cacheKey: "raw:opensky:all",
        upstreamUrl: "https://opensky-network.org/api/states/all?extended=1",
        ttlSeconds: 180,
        timeoutMs: 16000,
        defaultContentType: "application/json; charset=utf-8",
      });
    }

    // 2. adsb.fi 全球军用航空实时数据（60秒缓存）
    if (pathname === "/api/raw/adsbfi-mil") {
      return proxyWithCache({
        request,
        env,
        ctx,
        cacheKey: "raw:adsbfi:mil",
        upstreamUrl: "https://opendata.adsb.fi/api/v2/mil",
        ttlSeconds: 60,
        timeoutMs: 12000,
        defaultContentType: "application/json; charset=utf-8",
      });
    }

    // 3. ADSBDB 单架航空器档案（1小时缓存）
    if (pathname === "/api/aircraft") {
      const icao = (url.searchParams.get("icao24") || "").trim().toLowerCase();
      if (!icao || !/^[0-9a-f]{4,8}$/.test(icao)) {
        return jsonResponse(env, { error: "Invalid icao24" }, 400);
      }
      return proxyWithCache({
        request,
        env,
        ctx,
        cacheKey: `adsbdb:aircraft:${icao}`,
        upstreamUrl: `https://api.adsbdb.com/v0/aircraft/${encodeURIComponent(icao)}`,
        ttlSeconds: 3600,
        timeoutMs: 5000,
      });
    }

    // 4. ADSBDB 呼号起降航线（1小时缓存）
    if (pathname === "/api/flight-route") {
      const cs = (url.searchParams.get("callsign") || "").trim().toUpperCase();
      if (!cs || !/^[A-Z0-9]{2,10}$/.test(cs)) {
        return jsonResponse(env, { error: "Invalid callsign" }, 400);
      }
      return proxyWithCache({
        request,
        env,
        ctx,
        cacheKey: `adsbdb:route:${cs}`,
        upstreamUrl: `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`,
        ttlSeconds: 3600,
        timeoutMs: 5000,
      });
    }

    // 5. 德州 TxDOT CCTV base64 -> JPEG 转码代理
    if (pathname === "/api/cctv/texas/snapshot") {
      return handleTexasCctv(url, env);
    }

    // 6. CelesTrak GP 轨道要素 CSV（严格 2 小时缓存 + 403/429 退避 15 分钟）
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
        request,
        env,
        ctx,
        cacheKey,
        upstreamUrl: `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=csv`,
        ttlSeconds: 7200,
        timeoutMs: 18000,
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
