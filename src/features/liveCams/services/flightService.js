/**
 * OSIRIS 同款全球实时航班数据服务 (Flight Service)
 * 支持 OpenSky 全球航空网络 + adsb.fi 军用航空网络多源聚合，
 * 附带 ADSBDB 航空器注册与起降航线反查。
 */

import { lookupAirport, greatCirclePoints, haversineKm, getCountryDisplayName } from "../utils/airports";
import { SUPABASE_URL } from "../../../lib/supabase";

// 缓存航班详情和航线，避免频繁网络请求
const routeCache = new Map();
const aircraftCache = new Map();
let lastValidFlightsPayload = null;

const EXTERNAL_API_BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/+$/, "");
const CLOUD_SYNC_FLIGHTS_URL = SUPABASE_URL
  ? `${SUPABASE_URL.replace(/\/+$/, "")}/storage/v1/object/public/live-data/flights.json`
  : "";

function canUseLocalBackendApi() {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname || "";
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.endsWith(".local") ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  );
}

const HELI_TYPES = new Set([
  "R22","R44","R66","B06","B06T","B204","B205","B206","B212","B222","B230",
  "B407","B412","B427","B429","B430","B505","B525","AS32","AS35","AS50","AS55","AS65",
  "EC20","EC25","EC30","EC35","EC45","EC55","EC75","H125","H130","H135","H145","H155","H160","H175","H215","H225",
  "S55","S58","S61","S64","S70","S76","S92","A109","A119","A139","A169","A189","AW09",
  "MD52","MD60","MDHI","MD90","NOTR","B47G","HUEY","GAMA","CABR","EXE",
]);
const PRIVATE_JET_TYPES = new Set([
  "G150","G200","G280","GLEX","G500","G550","G600","G650","G700","GLF2","GLF3","GLF4","GLF5","GLF6","GL5T","GL7T","GV","GIV",
  "CL30","CL35","CL60","BD70","BD10","C25A","C25B","C25C","C500","C510","C525","C550","C560","C56X","C680","C700","C750",
  "E35L","E50P","E55P","E545","E550","FA50","FA7X","FA8X","F900","F2TH","LJ35","LJ40","LJ45","LJ60","LJ70","LJ75",
  "PC12","PC24","TBM7","TBM8","TBM9","PRM1","SF50","EA50","VLJ",
]);
const MILITARY_INDICATORS = new Set([
  "C17","C5M","C130","C30J","KC10","KC46","KC35","E3CF","E3TF","E8A",
  "B1B","B2","B52","F16","F15","F18","F22","F35","A10","F117",
  "RC135","E6B","P8A","P3","MQ9","RQ4","U2","EP3","RC12",
  "V22","CH47","UH60","AH64","AH1Z","MV22","EUFI","RFAL","TORD","TYP","GR4",
]);
const AIRLINER_TYPES = new Set([
  "A319","A320","A321","A332","A333","A339","A343","A359","A388",
  "B737","B738","B739","B38M","B39M","B752","B753","B763","B764",
  "B772","B77L","B77W","B788","B789","B78X","E170","E175","E190","E195","CRJ7","CRJ9","AT43","AT72","DH8D",
]);
const BIZJET_OPERATORS = new Set([
  "EJA","EJM","NJE","LXJ","FJO","VJT","XOJ","JTL","WUP","GAJ","DPJ","CLY","TWY",
]);
const AIRLINE_CODE_RE = /^([A-Z]{3})\d/;
const CALLSIGN_RE = /^[A-Z0-9]{3,8}$/;
const MIL_CALLSIGN_RE = /^(RCH|KING|DUKE|EVAC|JAKE|REACH|CONVOY)\d/i;

function classifyRawFlight(f) {
  const modelUpper = (f.t || "").toUpperCase();
  const flightStr = (f.flight || "").trim().toUpperCase();
  const dbFlags = f.dbFlags || 0;
  if (modelUpper === "TWR") return null;

  const lat = f.lat;
  const lon = f.lon;
  if (lat == null || lon == null || Number.isNaN(lat) || Number.isNaN(lon)) return null;

  const callsign = flightStr || f.hex || "UNKNOWN";
  const altRaw = f.alt_baro;
  const altMeters = typeof altRaw === "number" ? Math.round(altRaw * 0.3048) : 0;
  const speedKnots = typeof f.gs === "number" ? Math.round(f.gs * 10) / 10 : 0;
  const heading = typeof f.track === "number" ? Math.round(f.track) : 0;
  const isHeli = HELI_TYPES.has(modelUpper) || f.category_os === 8;
  const isGrounded = Boolean(f.grounded || (typeof altRaw === "number" && altRaw < 100));

  const isOsMilitary = f.category_os === 14;
  const isOsHighPerf = f.category_os === 7;
  const isOsLight = f.category_os === 2;
  const isOsHeavy = f.category_os === 4 || f.category_os === 5 || f.category_os === 6;

  const airlineMatch = AIRLINE_CODE_RE.exec(callsign);
  const airlineCode = airlineMatch ? airlineMatch[1] : "";
  const isGaCallsign = !airlineCode && CALLSIGN_RE.test(flightStr);
  const cruisesLikeAJet = altMeters > 8500 && speedKnots > 300;

  let category = "commercial";
  if (
    isOsMilitary ||
    (dbFlags & 1) ||
    MILITARY_INDICATORS.has(modelUpper) ||
    MIL_CALLSIGN_RE.test(flightStr)
  ) {
    category = "military";
  } else if (AIRLINER_TYPES.has(modelUpper) || isOsHeavy) {
    category = "commercial";
  } else if (
    BIZJET_OPERATORS.has(airlineCode) ||
    PRIVATE_JET_TYPES.has(modelUpper) ||
    isOsHighPerf ||
    (isGaCallsign && cruisesLikeAJet)
  ) {
    category = "jet";
  } else if (isGaCallsign || isOsLight) {
    category = "private";
  }

  return {
    callsign,
    lat: Math.round(lat * 10000) / 10000,
    lng: Math.round(lon * 10000) / 10000,
    alt: altMeters,
    heading,
    speed_knots: speedKnots,
    model: f.t || (isHeli ? "HELI" : "Unknown"),
    icao24: (f.hex || "").toLowerCase(),
    registration: f.r || "",
    squawk: f.squawk || "",
    airline_code: airlineCode,
    aircraft_category: isHeli ? "heli" : "plane",
    category,
    country: f.country || "",
    grounded: isGrounded,
    type: "flight",
  };
}

function isCloudflareWorkersHost(apiBase) {
  if (!apiBase) return false;
  try {
    return /\.workers\.dev$/i.test(new URL(apiBase).hostname);
  } catch {
    return false;
  }
}

/**
 * 通过外部自建非大厂机房代理拉取 OpenSky + adsb.fi 原始实时航班并在浏览器端完成分类合并
 */
async function fetchLiveFlightsViaExternalProxy(apiBase) {
  // 1. 若外部自建服务端直接提供聚合好的 /api/flights（如运行 tools/flightServerMiddleware.mjs）
  try {
    const aggRes = await fetch(`${apiBase}/api/flights`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (aggRes.ok) {
      const data = await aggRes.json();
      if (data && (data.total > 0 || (data.commercial_flights && data.commercial_flights.length > 0))) {
        const payload = normalizeFlightsPayload(data, "live");
        if (payload.total > 0) return payload;
      }
    }
  } catch {}

  // 2. 否则尝试透传端点 /api/raw/opensky + /api/raw/adsbfi-mil
  const [milRes, osRes] = await Promise.allSettled([
    fetch(`${apiBase}/api/raw/adsbfi-mil`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8500),
    }),
    fetch(`${apiBase}/api/raw/opensky`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    }),
  ]);

  const seenHex = new Set();
  const allRaw = [];
  let hasOpenSkyLive = false;

  if (milRes.status === "fulfilled" && milRes.value.ok) {
    try {
      const data = await milRes.value.json();
      if (Array.isArray(data?.ac)) {
        for (const item of data.ac) {
          const hex = (item.hex || "").toLowerCase().trim();
          if (hex && !seenHex.has(hex)) {
            seenHex.add(hex);
            allRaw.push(item);
          }
        }
      }
    } catch {}
  }

  if (osRes.status === "fulfilled" && osRes.value.ok) {
    try {
      const data = await osRes.value.json();
      if (Array.isArray(data?.states) && data.states.length > 500) {
        hasOpenSkyLive = true;
        for (const s of data.states) {
          const hex = (s[0] || "").toLowerCase().trim();
          if (hex && s[5] != null && s[6] != null && !seenHex.has(hex)) {
            seenHex.add(hex);
            allRaw.push({
              hex,
              flight: s[1]?.trim() || "",
              country: s[2] || "",
              lon: s[5],
              lat: s[6],
              alt_baro: typeof s[7] === "number" ? s[7] * 3.28084 : null,
              grounded: s[8] || false,
              gs: typeof s[9] === "number" ? s[9] * 1.94384 : null,
              track: s[10] || 0,
              squawk: s[14] || "",
              category_os: s[17],
            });
          }
        }
      }
    } catch {}
  }

  if (!hasOpenSkyLive || allRaw.length < 200) return null;

  const commercial = [];
  const privateFl = [];
  const jets = [];
  const military = [];
  for (const raw of allRaw) {
    const f = classifyRawFlight(raw);
    if (!f) continue;
    if (f.category === "military") military.push(f);
    else if (f.category === "jet") jets.push(f);
    else if (f.category === "private") privateFl.push(f);
    else commercial.push(f);
  }
  if (commercial.length === 0) return null;

  return normalizeFlightsPayload(
    {
      commercial_flights: commercial,
      private_flights: privateFl,
      private_jets: jets,
      military_flights: military,
      total: allRaw.length,
      source: "Live ADS-B",
      timestamp: new Date().toISOString(),
    },
    "live",
  );
}

/**
 * 从 Supabase Storage 拉取由 GitHub Actions 定时同步的全球航班数据（单文件同名覆盖，浏览器直连 CORS *）
 */
async function fetchCloudSyncedFlights({ force = false } = {}) {
  if (!CLOUD_SYNC_FLIGHTS_URL) return null;
  try {
    const res = await fetch(CLOUD_SYNC_FLIGHTS_URL, {
      headers: { Accept: "application/json" },
      cache: force ? "no-cache" : "default",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && (data.total > 0 || (data.commercial_flights && data.commercial_flights.length > 0))) {
      const payload = normalizeFlightsPayload(data, "cloud");
      if (payload.total > 0) return payload;
    }
  } catch (err) {
    // 忽略网络异常并回退
  }
  return null;
}

/**
 * 获取全球实时航班数据：
 *   - 本地开发：优先尝试本地实时代理；若本地 OpenSky 限流降级，自动改读云端最新同步数据
 *   - 线上部署：优先尝试自建非 Cloudflare 实时代理，否则直连 Supabase Storage 定时同步的全球最新航班
 *   - 最终兜底：回退仓库内静态快照，确保永不空白
 */
export async function fetchFlightsData(options = {}) {
  const { force = false } = options || {};
  const base = import.meta.env.BASE_URL || "/";
  const snapshotUrl = `${base}data/flightsSnapshot.json`.replace(/\/{2,}/g, "/");
  let localMixedFallback = null;

  // 1a. 本地开发代理 (/api/flights)
  if (canUseLocalBackendApi()) {
    try {
      const res = await fetch("/api/flights", {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = await res.json();
        if (data && (data.total > 0 || (data.commercial_flights && data.commercial_flights.length > 0))) {
          if (!data.isSnapshotFallback) {
            const payload = normalizeFlightsPayload(data, "live");
            if (payload.total > 0) {
              lastValidFlightsPayload = payload;
              return payload;
            }
          } else {
            // 本地 OpenSky 被匿名限流，仅暂存以便云端同步不可达时兜底
            localMixedFallback = normalizeFlightsPayload(data, "snapshot");
          }
        }
      }
    } catch (err) {
      // 忽略并降级
    }
  } else if (EXTERNAL_API_BASE && !isCloudflareWorkersHost(EXTERNAL_API_BASE)) {
    // 1b. 自建非 Cloudflare 代理（如家宽/轻量主机）：尝试实时拉取全量 OpenSky 航班；
    // *.workers.dev 已知被 OpenSky 在网络防火墙层丢包，跳过以直接走云端同步文件
    try {
      const livePayload = await fetchLiveFlightsViaExternalProxy(EXTERNAL_API_BASE);
      if (livePayload && livePayload.total > 0) {
        lastValidFlightsPayload = livePayload;
        return livePayload;
      }
    } catch (err) {
      // 忽略并降级
    }
  }

  // 2. 拉取云端定时同步的最新全球航班 (Supabase Storage，GitHub Actions 每 2 小时覆盖更新)
  const cloudPayload = await fetchCloudSyncedFlights({ force });
  if (cloudPayload && cloudPayload.total > 0) {
    lastValidFlightsPayload = cloudPayload;
    return cloudPayload;
  }

  if (localMixedFallback && localMixedFallback.total > 0) {
    lastValidFlightsPayload = localMixedFallback;
    return localMixedFallback;
  }

  // 3. 降级读取静态快照
  try {
    const res = await fetch(snapshotUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) {
      const data = await res.json();
      const payload = normalizeFlightsPayload(data, "snapshot");
      if (payload.total > 0) {
        lastValidFlightsPayload = payload;
        return payload;
      }
    }
  } catch (err) {
    console.warn("[FlightService] Failed to load snapshot:", err);
  }

  // 4. 如果前后端都遭遇瞬时波动，返回最近一次合法快照，坚决不让数字归零闪烁
  if (lastValidFlightsPayload) {
    return lastValidFlightsPayload;
  }

  return {
    all: [],
    commercial: [],
    privateFlights: [],
    jets: [],
    military: [],
    total: 0,
    isSnapshot: true,
    isCloudSync: false,
    source: "offline",
    timestamp: new Date().toISOString(),
  };
}

/**
 * 格式化航班数据同步状态与更新时间（供侧栏和详情面板诚实展示）
 */
export function formatFlightSyncMeta(timestamp, isSnapshot = false, isCloudSync = false) {
  const dt = timestamp ? new Date(timestamp) : null;
  const valid = dt && Number.isFinite(dt.getTime());
  const pad = (n) => String(n).padStart(2, "0");

  let shortTime = "";
  let fullTime = "";
  let utcText = "";
  let relativeText = "";

  if (valid) {
    const now = new Date();
    const diffMin = Math.max(0, Math.round((now.getTime() - dt.getTime()) / 60000));
    const hhmm = `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
    const mmdd = `${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    const isSameDay =
      now.getFullYear() === dt.getFullYear() &&
      now.getMonth() === dt.getMonth() &&
      now.getDate() === dt.getDate();

    shortTime = isSameDay ? hhmm : `${mmdd} ${hhmm}`;
    fullTime = `${dt.getFullYear()}-${mmdd} ${hhmm}`;
    utcText = dt.toUTCString().replace("GMT", "UTC");

    if (diffMin < 2) relativeText = "刚刚";
    else if (diffMin < 60) relativeText = `${diffMin} 分钟前`;
    else if (diffMin < 24 * 60) relativeText = `${Math.floor(diffMin / 60)} 小时前`;
    else relativeText = `${Math.floor(diffMin / (24 * 60))} 天前`;
  }

  if (isSnapshot) {
    return {
      mode: "snapshot",
      badgeText: "SNAPSHOT",
      sidebarText: valid ? `离线快照 · ${fullTime}` : "离线快照",
      statusBarText: utcText ? `离线快照 · ${utcText}` : "离线快照",
      tooltip: valid ? `当前为离线静态快照 (本地时间 ${fullTime})` : "当前为离线静态快照",
    };
  }

  if (isCloudSync) {
    return {
      mode: "cloud",
      badgeText: shortTime ? `SYNC · ${shortTime}` : "CLOUD SYNC",
      sidebarText: valid
        ? `云端同步 · ${shortTime}（${relativeText}）`
        : "云端定时同步",
      statusBarText: utcText ? `云端同步 · ${utcText}` : "云端同步",
      tooltip: valid
        ? `全球 ADS-B 云端定时同步（本地时间 ${fullTime}，每 2 小时自动刷新）`
        : "全球 ADS-B 云端定时同步（每 2 小时自动刷新）",
    };
  }

  return {
    mode: "live",
    badgeText: "1090ES SYNC",
    sidebarText: valid ? `实时 ADS-B · ${shortTime}` : "实时 ADS-B",
    statusBarText: utcText ? `实时 ADS-B · ${utcText}` : "实时 ADS-B",
    tooltip: valid ? `实时 1090ES ADS-B 遥测 (本地时间 ${fullTime})` : "实时 1090ES ADS-B 遥测",
  };
}

/**
 * 标准化航班载荷
 */
function normalizeFlightsPayload(data, sourceMode) {
  const comm = Array.isArray(data.commercial_flights) ? data.commercial_flights : [];
  const priv = Array.isArray(data.private_flights) ? data.private_flights : [];
  const jet = Array.isArray(data.private_jets) ? data.private_jets : [];
  const mil = Array.isArray(data.military_flights) ? data.military_flights : [];

  const all = [...comm, ...priv, ...jet, ...mil];

  return {
    all,
    commercial: comm,
    privateFlights: priv,
    jets: jet,
    military: mil,
    total: all.length,
    isSnapshot: sourceMode === "snapshot",
    isCloudSync: sourceMode === "cloud",
    source:
      sourceMode === "snapshot"
        ? "ADS-B Snapshot"
        : sourceMode === "cloud"
        ? (data.source || "Cloud ADS-B Sync")
        : (data.source || "Live ADS-B"),
    timestamp: data.timestamp || new Date().toISOString(),
    counts: {
      total: all.length,
      commercial: comm.length,
      private: priv.length,
      jets: jet.length,
      military: mil.length,
    },
  };
}

/**
 * 全球主流航空公司三字 ICAO 代码名称映射表 (用于当 OpenSky 匿名广播帧不含机型时的实时语义解析)
 */
export const AIRLINE_ICAO_MAP = {
  EZY: "easyJet 易捷航空",
  EJU: "easyJet Europe",
  EZS: "easyJet Switzerland",
  BAW: "British Airways 英国航空",
  RYR: "Ryanair 瑞安航空",
  RUK: "Ryanair UK",
  WUK: "Wizz Air UK",
  WZZ: "Wizz Air 威兹航空",
  WMT: "Wizz Air Malta",
  VIR: "Virgin Atlantic 维珍航空",
  EXS: "Jet2.com",
  TOM: "TUI Airways",
  LOG: "Loganair",
  NHZ: "NHV Helicopters",
  SFY: "Swiftair",
  ULR: "Ultimate Air",
  DLH: "Lufthansa 汉莎航空",
  EWG: "Eurowings 欧洲之翼",
  CFG: "Condor 神鹰航空",
  AFR: "Air France 法国航空",
  TVF: "Transavia France",
  TRA: "Transavia",
  KLM: "KLM 荷兰皇家航空",
  SWR: "SWISS 瑞士国际航空",
  AUA: "Austrian 奥地利航空",
  BEL: "Brussels 布鲁塞尔航空",
  IBE: "Iberia 伊比利亚航空",
  VLG: "Vueling 伏林航空",
  AEA: "Air Europa 欧罗巴航空",
  ITY: "ITA Airways 意大利航空",
  TAP: "TAP Air Portugal",
  SAS: "SAS 北欧航空",
  NOZ: "Norwegian 挪威航空",
  NSZ: "Norwegian Sweden",
  FIN: "Finnair 芬兰航空",
  LOT: "LOT 波兰航空",
  AEE: "Aegean 爱琴海航空",
  EIN: "Aer Lingus 爱尔兰航空",
  ICE: "Icelandair 冰岛航空",
  BTI: "airBaltic 波罗的海航空",
  THY: "Turkish Airlines 土耳其航空",
  PGT: "Pegasus 飞马航空",
  SXS: "SunExpress",
  AIZ: "Arkia Israel Airlines",
  ELY: "El Al 以色列航空",
  ISR: "Israir Airlines",
  UAE: "Emirates 阿联酋航空",
  ETD: "Etihad 阿提哈德航空",
  FDB: "flydubai 迪拜航空",
  QTR: "Qatar Airways 卡塔尔航空",
  SVA: "Saudia 沙特航空",
  RJA: "Royal Jordanian 约旦皇家航空",
  GFA: "Gulf Air 海湾航空",
  OMA: "Oman Air 阿曼航空",
  KAC: "Kuwait Airways 科威特航空",
  CCA: "Air China 中国国际航空",
  CES: "China Eastern 中国东方航空",
  CSN: "China Southern 中国南方航空",
  CHH: "Hainan Airlines 海南航空",
  CSZ: "Shenzhen Airlines 深圳航空",
  CXA: "XiamenAir 厦门航空",
  CSC: "Sichuan Airlines 四川航空",
  CQH: "Spring Airlines 春秋航空",
  DKH: "Juneyao Air 吉祥航空",
  CPA: "Cathay Pacific 国泰航空",
  HKE: "HK Express 香港快运",
  CAL: "China Airlines 中华航空",
  EVA: "EVA Air 长荣航空",
  SJX: "Starlux 星宇航空",
  ANA: "ANA 全日空航空",
  JAL: "JAL 日本航空",
  ADO: "AIRDO 北海道航空",
  APJ: "Peach 乐桃航空",
  KAL: "Korean Air 大韩航空",
  AAR: "Asiana 韩亚航空",
  JJA: "Jeju Air 济州航空",
  ESR: "Eastar Jet 易斯达航空",
  TWB: "T'way Air 德威航空",
  SIA: "Singapore Airlines 新加坡航空",
  TGW: "Scoot 酷航",
  MAS: "Malaysia Airlines 马来西亚航空",
  AXM: "AirAsia 亚洲航空",
  THA: "Thai Airways 泰国国际航空",
  HVN: "Vietnam Airlines 越南航空",
  VJC: "VietJet Air 越捷航空",
  GIA: "Garuda Indonesia 印尼鹰航",
  PAL: "Philippine Airlines 菲律宾航空",
  IGO: "IndiGo 靛蓝航空",
  AIC: "Air India 印度航空",
  AXB: "Air India Express",
  AKJ: "Akasa Air",
  AAL: "American Airlines 美国航空",
  DAL: "Delta Air Lines 达美航空",
  UAL: "United Airlines 美联航",
  SWA: "Southwest 西南航空",
  JBU: "JetBlue 捷蓝航空",
  ASA: "Alaska Airlines 阿拉斯加航空",
  NKS: "Spirit Airlines 精神航空",
  FFT: "Frontier 边疆航空",
  SKW: "SkyWest Airlines",
  RPA: "Republic Airways",
  ENY: "Envoy Air",
  UPS: "UPS Airlines 联合包裹航空",
  FDX: "FedEx Express 联邦快递航空",
  GTI: "Atlas Air 阿特拉斯航空",
  ACA: "Air Canada 加拿大航空",
  WJA: "WestJet 西捷航空",
  AMX: "Aeroméxico 墨西哥航空",
  VOI: "Volaris",
  LAN: "LATAM Airlines",
  LPE: "LATAM Peru",
  TAM: "LATAM Brasil",
  ARE: "LATAM Colombia",
  AVA: "Avianca 哥伦比亚航空",
  CMP: "Copa Airlines 巴拿马航空",
  QFA: "Qantas 澳洲航空",
  VOZ: "Virgin Australia",
  ANZ: "Air New Zealand 新西兰航空",
  SAA: "South African Airways",
  ETH: "Ethiopian Airlines 埃塞俄比亚航空",
  MSR: "EgyptAir 埃及航空",
  RAM: "Royal Air Maroc 摩洛哥皇家航空",
};

export function getCachedAircraftDetail(icao24) {
  if (!icao24) return null;
  return aircraftCache.get(icao24.toLowerCase().trim()) || null;
}

export function resolveFlightSubLabel(flight, cachedDetail) {
  const detail = cachedDetail || getCachedAircraftDetail(flight?.icao24);
  if (detail?.model && detail.model !== "Unknown") {
    return detail.registration ? `${detail.model} · ${detail.registration}` : detail.model;
  }
  if (flight?.model && flight.model !== "Unknown") {
    return flight.registration ? `${flight.model} · ${flight.registration}` : flight.model;
  }
  const code = (flight?.airline_code || "").toUpperCase();
  const hexUpper = (flight?.icao24 || "").toUpperCase();
  if (code && AIRLINE_ICAO_MAP[code]) {
    return `${AIRLINE_ICAO_MAP[code]} · #${hexUpper}`;
  }
  if (flight?.squawk) {
    return `ICAO #${hexUpper} · 应答机 ${flight.squawk}`;
  }
  return `ICAO #${hexUpper}`;
}

/**
 * 查询指定航空器真实注册与型号资料 (ADSBDB)
 */
export async function fetchAircraftDetail(icao24) {
  if (!icao24) return null;
  const hex = icao24.toLowerCase().trim();
  if (aircraftCache.has(hex)) return aircraftCache.get(hex);

  // 尝试查询机身档案 (优先直接 API，若超时则回退本地代理或 Cloudflare Worker)
  const queryEndpoints = [`https://api.adsbdb.com/v0/aircraft/${encodeURIComponent(hex)}`];
  if (canUseLocalBackendApi()) {
    queryEndpoints.push(`/api/aircraft?icao24=${encodeURIComponent(hex)}`);
  } else if (EXTERNAL_API_BASE) {
    queryEndpoints.push(`${EXTERNAL_API_BASE}/api/aircraft?icao24=${encodeURIComponent(hex)}`);
  }

  for (const url of queryEndpoints) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const json = await res.json();
        const ac = json?.response?.aircraft;
        if (ac) {
          const mfr = (ac.manufacturer || "").trim();
          const rawType = (ac.type || ac.type_desc || ac.model || "").trim();
          const icaoType = (ac.icao_type || ac.icao_type_code || "").trim();
          const fullModel =
            mfr && rawType && !rawType.toLowerCase().startsWith(mfr.toLowerCase())
              ? `${mfr} ${rawType}`
              : rawType || mfr || icaoType || null;
          const detail = {
            icao24: hex,
            registration: ac.registration || null,
            typeCode: icaoType || rawType || null,
            model: fullModel,
            operator: ac.registered_owner || ac.operator || null,
            manufacturer: mfr || null,
          };
          aircraftCache.set(hex, detail);
          return detail;
        }
      } else if (res.status === 404) {
        const notFound = { icao24: hex, registration: null, typeCode: null, model: null, operator: null };
        aircraftCache.set(hex, notFound);
        return notFound;
      }
    } catch (err) {
      // 尝试下一个端点
    }
  }

  const fallback = { icao24: hex, registration: null, typeCode: null, model: null, operator: null };
  aircraftCache.set(hex, fallback);
  return fallback;
}

/**
 * 查询指定航班的预定航线 (起飞与降落机场)
 */
export async function fetchFlightRoute(callsign, icao24, currentLat, currentLng) {
  if (!callsign || callsign === "UNKNOWN") return null;
  const cs = callsign.trim().toUpperCase();
  if (routeCache.has(cs)) return routeCache.get(cs);

  const queryEndpoints = [`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`];
  if (canUseLocalBackendApi()) {
    queryEndpoints.push(`/api/flight-route?callsign=${encodeURIComponent(cs)}`);
  } else if (EXTERNAL_API_BASE) {
    queryEndpoints.push(`${EXTERNAL_API_BASE}/api/flight-route?callsign=${encodeURIComponent(cs)}`);
  }

  for (const url of queryEndpoints) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const json = await res.json();
        const fr = json?.response?.flightroute;
        if (fr) {
          let origin = null;
          if (fr.origin?.icao_code) origin = lookupAirport(fr.origin.icao_code);
          if (!origin && fr.origin?.iata_code) origin = lookupAirport(fr.origin.iata_code);

          let dest = null;
          if (fr.destination?.icao_code) dest = lookupAirport(fr.destination.icao_code);
          if (!dest && fr.destination?.iata_code) dest = lookupAirport(fr.destination.iata_code);

          // 如果本地库未收录，采用 ADSBDB 附带的经纬度与名称
          if (!origin && fr.origin) {
            const oLat = parseFloat(fr.origin.latitude);
            const oLng = parseFloat(fr.origin.longitude);
            if (Number.isFinite(oLat) && Number.isFinite(oLng)) {
              origin = {
                iata: fr.origin.iata_code || '',
                icao: fr.origin.icao_code || '',
                name: fr.origin.name || 'Origin',
                city: fr.origin.municipality || fr.origin.name || '',
                country: fr.origin.country_name || '',
                lat: oLat,
                lng: oLng,
              };
            }
          }
          if (!dest && fr.destination) {
            const dLat = parseFloat(fr.destination.latitude);
            const dLng = parseFloat(fr.destination.longitude);
            if (Number.isFinite(dLat) && Number.isFinite(dLng)) {
              dest = {
                iata: fr.destination.iata_code || '',
                icao: fr.destination.icao_code || '',
                name: fr.destination.name || 'Destination',
                city: fr.destination.municipality || fr.destination.name || '',
                country: fr.destination.country_name || '',
                lat: dLat,
                lng: dLng,
              };
            }
          }

          if (origin && dest && Number.isFinite(origin.lat) && Number.isFinite(dest.lat)) {
            const totalDistKm = Math.round(haversineKm(origin.lat, origin.lng, dest.lat, dest.lng));
            let progress = 0.5;
            let isMismatched = false;
            let mismatchReason = "";

            if (Number.isFinite(currentLat) && Number.isFinite(currentLng)) {
              const flownKm = haversineKm(origin.lat, origin.lng, currentLat, currentLng);
              const distToDest = haversineKm(currentLat, currentLng, dest.lat, dest.lng);

              // 智能航线合理度校验：
              // 1. 飞机已严重飞跃目的地 (如重庆飞菏泽，但飞机实际已飞到菏泽东北方400公里外的山东北部，说明前序航段已结束，正在执行下一航段如菏泽->长春)
              if (flownKm > totalDistKm + 180 && distToDest > 180) {
                isMismatched = true;
                mismatchReason = "previous_leg_finished";
              }
              // 2. 飞机位置与航线走廊彻底脱节 (如公务包机/私人机重复使用代号，静态库映射的是美欧跨大西洋航线，实际机身在英国境内)
              else if (totalDistKm > 0 && (flownKm + distToDest) / totalDistKm > 1.45 && Math.min(flownKm, distToDest) > 300) {
                isMismatched = true;
                mismatchReason = "charter_reused_callsign";
              }

              progress = Math.min(Math.max(flownKm / (totalDistKm || 1), 0.05), 0.98);
            }

            // 若航线明显与机身地理实际矛盾，坚决不在地图上绘制误导性的大圆弧线
            if (isMismatched) {
              const mismatchedData = {
                found: false,
                isMismatched: true,
                mismatchReason,
                callsign: cs,
                airline: fr.airline?.name || null,
                airlineIcao: fr.airline?.icao || null,
                staleRoute: {
                  origin,
                  destination: dest,
                  totalDistanceKm: totalDistKm,
                },
              };
              routeCache.set(cs, mismatchedData);
              return mismatchedData;
            }

            const routeData = {
              found: true,
              callsign: cs,
              airline: fr.airline?.name || null,
              airlineIcao: fr.airline?.icao || null,
              origin,
              destination: dest,
              totalDistanceKm: totalDistKm,
              progress: Math.round(progress * 100),
              geodesicPoints: greatCirclePoints(origin.lat, origin.lng, dest.lat, dest.lng, 48),
            };
            routeCache.set(cs, routeData);
            return routeData;
          }
        }
        const notFound = { found: false, callsign: cs };
        routeCache.set(cs, notFound);
        return notFound;
      } else if (res.status === 404) {
        const notFound = { found: false, callsign: cs };
        routeCache.set(cs, notFound);
        return notFound;
      }
    } catch (err) {
      // 尝试下一个端点
    }
  }

  return { found: false, callsign: cs };
}

// 中英文国家与城市/机场热词映射表 (赋能全局航班语义联想模糊搜索)
const ZH_COUNTRY_MAP = {
  "中国": "china",
  "美国": "united states",
  "法国": "france",
  "英国": "united kingdom",
  "德国": "germany",
  "日本": "japan",
  "俄罗斯": "russia",
  "印度": "india",
  "加拿大": "canada",
  "澳大利亚": "australia",
  "西班牙": "spain",
  "意大利": "italy",
  "荷兰": "netherlands",
  "瑞士": "switzerland",
  "韩国": "south korea",
  "新加坡": "singapore",
  "泰国": "thailand",
  "马来西亚": "malaysia",
  "阿联酋": "united arab emirates",
  "土耳其": "turkey",
  "墨西哥": "mexico",
  "巴西": "brazil",
};

const CITY_KEYWORD_EXPANSIONS = {
  "巴黎": ["france", "ory", "cdg", "tvf", "afr"],
  "paris": ["france", "ory", "cdg", "tvf", "afr"],
  "北京": ["china", "pek", "pkx", "cca"],
  "beijing": ["china", "pek", "pkx", "cca"],
  "上海": ["china", "pvg", "sha", "ces"],
  "shanghai": ["china", "pvg", "sha", "ces"],
  "广州": ["china", "can", "csn"],
  "guangzhou": ["china", "can", "csn"],
  "深圳": ["china", "szx", "csz"],
  "shenzhen": ["china", "szx", "csz"],
  "成都": ["china", "ctu", "tfu", "csu"],
  "chengdu": ["china", "ctu", "tfu", "csu"],
  "重庆": ["china", "ckg"],
  "chongqing": ["china", "ckg"],
  "伦敦": ["united kingdom", "lhr", "lgw", "baw"],
  "london": ["united kingdom", "lhr", "lgw", "baw"],
  "纽约": ["united states", "jfk", "ewr", "lga", "dal", "ual", "aal"],
  "new york": ["united states", "jfk", "ewr", "lga", "dal", "ual", "aal"],
  "洛杉矶": ["united states", "lax"],
  "los angeles": ["united states", "lax"],
  "东京": ["japan", "hnd", "nrt", "jal", "ana"],
  "tokyo": ["japan", "hnd", "nrt", "jal", "ana"],
  "首尔": ["south korea", "icn", "gmp", "kal", "aar"],
  "seoul": ["south korea", "icn", "gmp", "kal", "aar"],
  "法兰克福": ["germany", "fra", "dlh"],
  "frankfurt": ["germany", "fra", "dlh"],
  "香港": ["hong kong", "hkg", "cpa"],
  "hong kong": ["hong kong", "hkg", "cpa"],
  "迪拜": ["united arab emirates", "dxb", "uae"],
  "dubai": ["united arab emirates", "dxb", "uae"],
  "新加坡": ["singapore", "sin", "sia"],
  "singapore": ["singapore", "sin", "sia"],
  "罗马": ["italy", "fco", "cia", "ity"],
  "rome": ["italy", "fco", "cia", "ity"],
  "马德里": ["spain", "mad", "ibe"],
  "madrid": ["spain", "mad", "ibe"],
  "阿姆斯特丹": ["netherlands", "ams", "klm"],
  "amsterdam": ["netherlands", "ams", "klm"],
};

/**
 * 航班多维条件检索 (深度支持多语言国家、代表城市、航空公司及机场代码联想)
 */
export function filterFlights({ flights = [], category = "all", searchQuery = "", limit = 500 }) {
  if (!flights || flights.length === 0) return [];

  let list = flights;

  // 1. 类别过滤
  if (category && category !== "all") {
    if (category === "heli") {
      list = list.filter((f) => f.aircraft_category === "heli");
    } else {
      list = list.filter((f) => f.category === category);
    }
  }

  // 2. 关键词模糊检索 (支持呼号、ICAO24、机型、中英国家名、城市联想)
  const q = (searchQuery || "").trim().toLowerCase();
  if (q) {
    const zhCountryTarget = ZH_COUNTRY_MAP[searchQuery.trim()];
    const cityExpansions = CITY_KEYWORD_EXPANSIONS[q] || CITY_KEYWORD_EXPANSIONS[searchQuery.trim()];

    list = list.filter((f) => {
      const cs = (f.callsign || "").toLowerCase();
      const hex = (f.icao24 || "").toLowerCase();
      const model = (f.model || "").toLowerCase();
      const country = (f.country || "").toLowerCase();
      const reg = (f.registration || "").toLowerCase();
      const airlineCode = (f.airline_code || "").toLowerCase();

      // 基础属性匹配
      if (
        cs.includes(q) ||
        hex.includes(q) ||
        model.includes(q) ||
        country.includes(q) ||
        reg.includes(q) ||
        airlineCode.includes(q)
      ) {
        return true;
      }

      // 全量中文国家名与别名匹配 (如搜索 "巴林"、"孟加拉"、"乌克兰" 等均精准匹配)
      const countryDisplay = getCountryDisplayName(f.country || "Other");
      if (countryDisplay.zh && countryDisplay.zh.toLowerCase().includes(q)) {
        return true;
      }
      if (zhCountryTarget && country.includes(zhCountryTarget)) {
        return true;
      }

      // 城市热词关联拓展匹配 (如搜索 "巴黎" / "paris" 匹配法国航司、法国机身及 ORY/CDG 相关航班)
      if (cityExpansions) {
        for (const word of cityExpansions) {
          if (country.includes(word) || cs.includes(word) || airlineCode.includes(word)) {
            return true;
          }
        }
      }

      return false;
    });
  }

  return limit ? list.slice(0, limit) : list;
}
