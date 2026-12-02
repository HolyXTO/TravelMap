// -*- coding: utf-8 -*-
/**
 * satelliteService.js
 *
 * 卫星轨道要素目录服务：
 * - 本地开发 / 配置 API 时优先请求 `/api/satellites/catalog` (服务端已实现 >= 2h 缓存与退避)
 * - GitHub Pages 等静态部署环境使用 IndexedDB/localStorage 缓存与 `data/satellitesSnapshot.json`
 * - 严格分离 `fetchedAt` (采集时间) 与 `elementEpoch` (轨道要素历元)
 * - 显式状态机：`live` | `cached` | `stale` | `unavailable`
 */

import { classifySatellite } from "../utils/satelliteClassification";
import {
  inferSatelliteOwnerCode,
  getSatelliteOwnerGroupKey,
  getSatelliteCountryDisplay,
} from "../utils/satelliteOwners";

const BASE_URL = import.meta.env.BASE_URL || "/";
const API_BASE = (import.meta.env.VITE_SATELLITE_API_BASE || import.meta.env.VITE_API_BASE || "").replace(/\/+$/, "");
const LOCAL_CACHE_KEY = "travelmap_sat_catalog_meta_v1";
const IDB_NAME = "travelmap_celestrak_cache";
const IDB_STORE = "csv_cache";
const IDB_KEY_ACTIVE = "active_gp_csv_v1";
const CELESTRAK_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 严格遵守 CelesTrak 2 小时更新周期
const STALE_EPOCH_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;
const STALE_FETCH_THRESHOLD_MS = 48 * 60 * 60 * 1000;
const MANUAL_REFRESH_COOLDOWN_MS = 3 * 60 * 1000;

function readIdbCsvCache() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, "readonly");
          const getReq = tx.objectStore(IDB_STORE).get(IDB_KEY_ACTIVE);
          getReq.onsuccess = () => {
            db.close();
            resolve(getReq.result || null);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeIdbCsvCache(record) {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(record, IDB_KEY_ACTIVE);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        } catch {
          resolve();
        }
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

let memoryCatalog = null;
let lastManualAttemptMs = 0;
let bgRevalidatePromise = null;

// 应急保底轨道要素（仅当网络与静态快照均不可达时避免白屏，状态标为 unavailable）
const EMERGENCY_FALLBACK_CATALOG = {
  source: "emergency_fallback",
  elementSetId: "emergency-iss-25544",
  fetchedAt: "2026-11-17T06:00:00.000Z",
  elementEpoch: "2026-11-17T04:56:00.646656Z",
  totalCount: 1,
  satellites: [
    {
      noradId: "25544",
      name: "ISS (ZARYA)",
      objectId: "1998-067A",
      category: "science",
      classificationSource: "emergency_fallback",
      groups: ["stations"],
      elementEpoch: "2026-11-17T04:56:00.646656Z",
      omm: {
        OBJECT_NAME: "ISS (ZARYA)",
        OBJECT_ID: "1998-067A",
        EPOCH: "2026-11-17T04:56:00.646656",
        MEAN_MOTION: "15.49427836",
        ECCENTRICITY: ".00073782",
        INCLINATION: "51.6317",
        RA_OF_ASC_NODE: "262.8623",
        ARG_OF_PERICENTER: "34.8927",
        MEAN_ANOMALY: "325.2544",
        EPHEMERIS_TYPE: "0",
        CLASSIFICATION_TYPE: "U",
        NORAD_CAT_ID: "25544",
        ELEMENT_SET_NO: "999",
        REV_AT_EPOCH: "59547",
        BSTAR: ".17680433E-3",
        MEAN_MOTION_DOT: ".9453E-4",
        MEAN_MOTION_DDOT: "0",
      },
    },
  ],
};

function isLocalBackendHost() {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return host === "127.0.0.1" || host === "localhost";
}

function parseCsvLine(line) {
  const result = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result;
}

/**
 * 解析 Cloudflare Worker 透传的 CelesTrak GP CSV，并与静态快照中的国家/分组元信息融合，
 * 既能获得当天最新轨道要素，又保留完整的 SATCAT 所属国家分组。
 */
function mergeLiveCsvWithSnapshot(csvText, snapshotRaw, fetchedAtHeader) {
  const lines = String(csvText || "").trim().split(/\r?\n/);
  if (lines.length < 200) return null;

  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const idxOf = (key) => headers.indexOf(key);
  const iName = idxOf("OBJECT_NAME");
  const iObjId = idxOf("OBJECT_ID");
  const iEpoch = idxOf("EPOCH");
  const iMm = idxOf("MEAN_MOTION");
  const iEcc = idxOf("ECCENTRICITY");
  const iInc = idxOf("INCLINATION");
  const iRaan = idxOf("RA_OF_ASC_NODE");
  const iArgp = idxOf("ARG_OF_PERICENTER");
  const iMa = idxOf("MEAN_ANOMALY");
  const iNorad = idxOf("NORAD_CAT_ID");
  const iBstar = idxOf("BSTAR");
  const iMmd = idxOf("MEAN_MOTION_DOT");
  const iMmdd = idxOf("MEAN_MOTION_DDOT");
  if (iName < 0 || iNorad < 0 || iEpoch < 0 || iMm < 0) return null;

  // 从静态快照提取已有元数据（owner / category / groups），同时保留非 active 的补充目标
  const snapMetaByNorad = new Map();
  const extraSnapshotRows = [];
  if (Array.isArray(snapshotRaw?.rows)) {
    for (let i = 0; i < snapshotRaw.rows.length; i += 1) {
      const r = snapshotRaw.rows[i];
      if (!Array.isArray(r) || r.length < 13) continue;
      const nid = String(r[0] || "").trim();
      if (!nid) continue;
      snapMetaByNorad.set(nid, r);
    }
  }

  const seenLive = new Set();
  const mergedRows = [];
  let latestEpochMs = 0;
  let latestEpochIso = null;

  for (let i = 1; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw) continue;
    const cols = parseCsvLine(raw);
    const noradId = String(cols[iNorad] || "").trim();
    const name = String(cols[iName] || "").trim();
    const epochStr = String(cols[iEpoch] || "").trim();
    const meanMotion = String(cols[iMm] || "").trim();
    if (!noradId || !name || !epochStr || !meanMotion || seenLive.has(noradId)) continue;
    seenLive.add(noradId);

    const epochIso = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(epochStr) ? epochStr : `${epochStr}Z`;
    const epochMs = Date.parse(epochIso);
    if (Number.isFinite(epochMs) && epochMs > latestEpochMs) {
      latestEpochMs = epochMs;
      latestEpochIso = epochIso;
    }

    const oldRow = snapMetaByNorad.get(noradId);
    let category = oldRow?.[3] || "other";
    let classificationSource = oldRow?.[4] || "celestrak:active";
    let groups = Array.isArray(oldRow?.[5]) && oldRow[5].length > 0 ? oldRow[5] : ["active"];
    const owner = oldRow?.[16] || inferSatelliteOwnerCode({ owner: "", name });

    if (!oldRow) {
      const cls = classifySatellite({ name, groups });
      category = cls.category;
      classificationSource = cls.classificationSource;
    }

    mergedRows.push([
      noradId,
      name,
      String(cols[iObjId] || oldRow?.[2] || "").trim(),
      category,
      classificationSource,
      groups,
      epochStr,
      meanMotion,
      String(cols[iEcc] ?? "0").trim(),
      String(cols[iInc] ?? "0").trim(),
      String(cols[iRaan] ?? "0").trim(),
      String(cols[iArgp] ?? "0").trim(),
      String(cols[iMa] ?? "0").trim(),
      String(cols[iBstar] ?? "0").trim(),
      String(cols[iMmd] ?? "0").trim(),
      String(cols[iMmdd] ?? "0").trim(),
      owner,
    ]);
  }

  if (mergedRows.length < 500) return null;

  // 追加静态快照中其余目标（如高追踪轨道碎片等）保持完整规模
  for (const [nid, oldRow] of snapMetaByNorad.entries()) {
    if (!seenLive.has(nid)) {
      extraSnapshotRows.push(oldRow);
    }
  }
  const allRows = mergedRows.concat(extraSnapshotRows);
  const fetchedAt = fetchedAtHeader || new Date().toISOString();

  return {
    source: "celestrak-gp-csv",
    elementSetId: `celestrak-live-${fetchedAt.slice(0, 13)}-${allRows.length}`,
    fetchedAt,
    elementEpoch: latestEpochIso || fetchedAt,
    rows: allRows,
  };
}

export function computeCategoryCounts(satellites = []) {
  const counts = {
    all: satellites.length,
    comms: 0,
    navigation: 0,
    earth_obs: 0,
    science: 0,
    military: 0,
    other: 0,
  };
  for (const s of satellites) {
    const key = s?.category && counts[s.category] !== undefined ? s.category : "other";
    counts[key] += 1;
  }
  return counts;
}

export function evaluateDataStatus({
  source,
  fetchedAt,
  elementEpoch,
  cacheHit = false,
  apiReachable = true,
  catalogLength = 0,
}) {
  if (source === "emergency_fallback" || catalogLength === 0) {
    return { status: "unavailable", label: "不可用(保底)", detail: "远端与静态快照均未加载" };
  }

  const now = Date.now();
  const epochMs = Date.parse(elementEpoch || "");
  const fetchedMs = Date.parse(fetchedAt || "");

  if (Number.isFinite(epochMs) && now - epochMs > STALE_EPOCH_THRESHOLD_MS) {
    return { status: "stale", label: "数据陈旧", detail: "轨道要素历元已超过 7 天，推算误差可能增大" };
  }

  if (
    !apiReachable &&
    Number.isFinite(fetchedMs) &&
    now - fetchedMs > STALE_FETCH_THRESHOLD_MS
  ) {
    return { status: "stale", label: "数据陈旧", detail: "当前使用较早的离线快照" };
  }

  if (source === "static-snapshot" || cacheHit || !apiReachable) {
    return {
      status: "cached",
      label: source === "static-snapshot" ? "静态缓存" : "本地缓存",
      detail: "当前基于本地或随站打包的 GP 轨道要素推算",
    };
  }

  return {
    status: "live",
    label: "实时更新",
    detail: "已装载最新 CelesTrak GP 轨道要素并在浏览器持续推算",
  };
}

function hasCatalogPayload(raw) {
  return (
    (Array.isArray(raw?.rows) && raw.rows.length > 0) ||
    (Array.isArray(raw?.satellites) && raw.satellites.length > 0)
  );
}

function inflateCompactRow(row, index, defaultEpoch) {
  if (!Array.isArray(row) || row.length < 13) return null;
  const noradId = String(row[0] || "").trim();
  const epochRaw = row[6];
  const meanMotion = row[7];
  if (!noradId || !epochRaw || !meanMotion) return null;

  const epochStr = String(epochRaw).trim();
  const epochIso = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(epochStr) ? epochStr : `${epochStr}Z`;
  const name = String(row[1] || "UNKNOWN").trim();
  const owner = inferSatelliteOwnerCode({ owner: row[16], name });
  const countryKey = getSatelliteOwnerGroupKey(owner);
  const countryDisplay = getSatelliteCountryDisplay(countryKey);

  return {
    index,
    noradId,
    name,
    objectId: String(row[2] || "").trim(),
    category: row[3] || "other",
    classificationSource: row[4] || "unclassified",
    groups: Array.isArray(row[5]) ? row[5] : [],
    owner,
    countryKey,
    countryDisplay,
    elementEpoch: epochIso || defaultEpoch || null,
    omm: {
      NORAD_CAT_ID: noradId,
      EPOCH: epochStr,
      MEAN_MOTION: String(meanMotion),
      ECCENTRICITY: String(row[8] ?? "0"),
      INCLINATION: String(row[9] ?? "0"),
      RA_OF_ASC_NODE: String(row[10] ?? "0"),
      ARG_OF_PERICENTER: String(row[11] ?? "0"),
      MEAN_ANOMALY: String(row[12] ?? "0"),
      BSTAR: String(row[13] ?? "0"),
      MEAN_MOTION_DOT: String(row[14] ?? "0"),
      MEAN_MOTION_DDOT: String(row[15] ?? "0"),
    },
  };
}

function normalizeCatalogPayload(raw, metaOverrides = {}) {
  let sats = [];
  if (Array.isArray(raw?.rows) && raw.rows.length > 0) {
    for (let i = 0; i < raw.rows.length; i += 1) {
      const inflated = inflateCompactRow(raw.rows[i], sats.length, raw.elementEpoch);
      if (inflated) sats.push(inflated);
    }
  } else if (Array.isArray(raw?.satellites)) {
    sats = raw.satellites
      .filter((s) => s && s.noradId && s.omm)
      .map((s, index) => {
        const name = String(s.name || "UNKNOWN").trim();
        const owner = inferSatelliteOwnerCode({ owner: s.owner, name });
        const countryKey = getSatelliteOwnerGroupKey(owner);
        return {
          index,
          noradId: String(s.noradId).trim(),
          name,
          objectId: String(s.objectId || "").trim(),
          category: s.category || "other",
          classificationSource: s.classificationSource || "unclassified",
          groups: Array.isArray(s.groups) ? s.groups : [],
          owner,
          countryKey,
          countryDisplay: getSatelliteCountryDisplay(countryKey),
          elementEpoch: s.elementEpoch || raw.elementEpoch || null,
          omm: s.omm,
        };
      });
  }

  const counts = computeCategoryCounts(sats);
  const source = metaOverrides.source || raw?.source || "static-snapshot";
  const fetchedAt = raw?.fetchedAt || new Date().toISOString();
  const elementEpoch = raw?.elementEpoch || fetchedAt;
  const statusInfo = evaluateDataStatus({
    source,
    fetchedAt,
    elementEpoch,
    cacheHit: Boolean(metaOverrides.cacheHit ?? raw?.cacheHit),
    apiReachable: metaOverrides.apiReachable ?? true,
    catalogLength: sats.length,
  });

  return {
    source,
    elementSetId: raw?.elementSetId || `sat-${fetchedAt}-${sats.length}`,
    fetchedAt,
    elementEpoch,
    totalCount: sats.length,
    counts,
    status: statusInfo.status,
    statusLabel: statusInfo.label,
    statusDetail: statusInfo.detail,
    satellites: sats,
  };
}

async function fetchLiveCelesTrakCsv() {
  const candidates = [
    "https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=csv",
    ...(API_BASE ? [`${API_BASE}/api/raw/celestrak?group=active`] : []),
  ];
  for (const candidateUrl of candidates) {
    try {
      const res = await fetch(candidateUrl, { signal: AbortSignal.timeout(14000) });
      if (res.ok) {
        const txt = await res.text();
        if (txt.startsWith("OBJECT_NAME,")) {
          const fetchedAt = res.headers.get("X-Proxy-Fetched-At") || new Date().toISOString();
          const cacheHit = (res.headers.get("X-Proxy-Cache") || "").startsWith("HIT");
          await writeIdbCsvCache({ csvText: txt, fetchedAt });
          return { csvText: txt, fetchedAt, cacheHit };
        }
      }
    } catch {}
  }
  return null;
}

export async function fetchSatelliteCatalog({ forceRefresh = false, onLiveUpgrade = null } = {}) {
  if (forceRefresh) {
    const now = Date.now();
    if (now - lastManualAttemptMs < MANUAL_REFRESH_COOLDOWN_MS && memoryCatalog) {
      return {
        ...memoryCatalog,
        rateLimitedNote: "已沿用最近缓存（遵守 CelesTrak 频次保护，避免重复抓取）",
      };
    }
    lastManualAttemptMs = now;
  } else if (memoryCatalog) {
    return memoryCatalog;
  }

  const snapshotUrl = `${BASE_URL}data/satellitesSnapshot.json`;

  // 1a. 本地开发中间件 (/api/satellites/catalog)
  if (isLocalBackendHost()) {
    const apiUrl = `/api/satellites/catalog${forceRefresh ? "?refresh=1" : ""}`;
    try {
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const json = await res.json();
        if (hasCatalogPayload(json)) {
          const normalized = normalizeCatalogPayload(json, {
            source: "celestrak-gp-csv",
            cacheHit: Boolean(json.cacheHit),
            apiReachable: true,
          });
          memoryCatalog = normalized;
          try {
            localStorage.setItem(
              LOCAL_CACHE_KEY,
              JSON.stringify({
                elementSetId: normalized.elementSetId,
                fetchedAt: normalized.fetchedAt,
                elementEpoch: normalized.elementEpoch,
              }),
            );
          } catch {}
          return normalized;
        }
      }
    } catch {
      // 回退静态快照
    }
  } else {
    // 1b. GitHub Pages 线上模式（先秒开、后台无感热升级 Stale-While-Revalidate）：
    // - 非手动强刷时：优先 0.5–1 秒内用本地 IndexedDB 缓存或站内快照立刻画出全部 19,700+ 颗卫星；
    // - 若缓存缺失或超过 2 小时：在后台静默浏览器直连 CelesTrak (CORS *) 拉取当天最新轨道要素，
    //   拉完后通过 onLiveUpgrade 无感热替换并写入 2 小时 IndexedDB 缓存，彻底告别 5–10 秒首屏等待。
    try {
      const [idbHit, snapshotRaw] = await Promise.all([
        readIdbCsvCache(),
        fetch(snapshotUrl, { signal: AbortSignal.timeout(12000) })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

      const idbFresh = Boolean(
        idbHit?.csvText &&
        idbHit.fetchedAt &&
        Date.now() - Date.parse(idbHit.fetchedAt) < CELESTRAK_CACHE_TTL_MS,
      );

      // 情况 1：2 小时内本地缓存有效且非手动强刷 → 直接秒开最新缓存
      if (idbFresh && !forceRefresh) {
        const merged = mergeLiveCsvWithSnapshot(idbHit.csvText, snapshotRaw, idbHit.fetchedAt);
        if (merged) {
          const normalized = normalizeCatalogPayload(merged, {
            source: "celestrak-gp-csv",
            cacheHit: true,
            apiReachable: true,
          });
          memoryCatalog = normalized;
          return normalized;
        }
      }

      // 情况 2：手动点击刷新按钮 → 直接等待拉取当天最新 CelesTrak 数据
      if (forceRefresh) {
        const live = await fetchLiveCelesTrakCsv();
        if (live?.csvText) {
          const merged = mergeLiveCsvWithSnapshot(live.csvText, snapshotRaw, live.fetchedAt);
          if (merged) {
            const normalized = normalizeCatalogPayload(merged, {
              source: "celestrak-gp-csv",
              cacheHit: live.cacheHit,
              apiReachable: true,
            });
            memoryCatalog = normalized;
            return normalized;
          }
        }
      }

      // 情况 3：首次进入或缓存超过 2 小时 → 先用旧缓存/站内快照 1 秒内秒开，再后台静默热升级
      let instantCatalog = null;
      if (idbHit?.csvText) {
        const mergedOld = mergeLiveCsvWithSnapshot(
          idbHit.csvText,
          snapshotRaw,
          idbHit.fetchedAt || new Date().toISOString(),
        );
        if (mergedOld) {
          instantCatalog = normalizeCatalogPayload(mergedOld, {
            source: "celestrak-gp-csv",
            cacheHit: true,
            apiReachable: true,
          });
        }
      }
      if (!instantCatalog && snapshotRaw && hasCatalogPayload(snapshotRaw)) {
        instantCatalog = normalizeCatalogPayload(snapshotRaw, {
          source: "static-snapshot",
          cacheHit: true,
          apiReachable: false,
        });
      }

      if (instantCatalog) {
        memoryCatalog = instantCatalog;
        // 触发后台静默拉取 CelesTrak 最新轨道（单飞去重，不阻塞首屏）
        if (!bgRevalidatePromise) {
          bgRevalidatePromise = fetchLiveCelesTrakCsv()
            .then((live) => {
              if (!live?.csvText) return null;
              const merged = mergeLiveCsvWithSnapshot(live.csvText, snapshotRaw, live.fetchedAt);
              if (!merged) return null;
              const freshNormalized = normalizeCatalogPayload(merged, {
                source: "celestrak-gp-csv",
                cacheHit: live.cacheHit,
                apiReachable: true,
              });
              memoryCatalog = freshNormalized;
              return freshNormalized;
            })
            .catch(() => null)
            .finally(() => {
              bgRevalidatePromise = null;
            });
        }
        if (typeof onLiveUpgrade === "function") {
          bgRevalidatePromise.then((fresh) => {
            if (fresh) onLiveUpgrade(fresh);
          });
        }
        return instantCatalog;
      }

      // 极端兜底：静态快照不可用时直接同步等待拉取 CelesTrak
      const live = await fetchLiveCelesTrakCsv();
      if (live?.csvText) {
        const merged = mergeLiveCsvWithSnapshot(live.csvText, snapshotRaw, live.fetchedAt);
        if (merged) {
          const normalized = normalizeCatalogPayload(merged, {
            source: "celestrak-gp-csv",
            cacheHit: live.cacheHit,
            apiReachable: true,
          });
          memoryCatalog = normalized;
          return normalized;
        }
      }
    } catch {
      // 回退静态快照
    }
  }

  // 2. 静态托管快照 (`public/data/satellitesSnapshot.json`)
  try {
    const res = await fetch(snapshotUrl, {
      cache: forceRefresh ? "reload" : "default",
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) {
      const json = await res.json();
      if (hasCatalogPayload(json)) {
        const normalized = normalizeCatalogPayload(json, {
          source: "static-snapshot",
          cacheHit: true,
          apiReachable: false,
        });
        memoryCatalog = normalized;
        return normalized;
      }
    }
  } catch {
    // 进入保底回退
  }

  // 3. 保底目录（仅 ISS 以便仍可验证 SGP4 推算与 3D 展示）
  const fallback = normalizeCatalogPayload(EMERGENCY_FALLBACK_CATALOG, {
    source: "emergency_fallback",
    cacheHit: true,
    apiReachable: false,
  });
  memoryCatalog = fallback;
  return fallback;
}

export function filterSatellites({ satellites = [], category = "all", searchQuery = "" }) {
  const q = String(searchQuery || "").trim().toLowerCase();
  const isAll = !category || category === "all";

  if (isAll && !q) {
    return satellites;
  }

  return satellites.filter((sat) => {
    if (!isAll && sat.category !== category) {
      return false;
    }
    if (!q) return true;

    const nameMatch = sat.name.toLowerCase().includes(q);
    const noradMatch = sat.noradId.toLowerCase().includes(q);
    const objectIdMatch = sat.objectId && sat.objectId.toLowerCase().includes(q);
    const groupMatch = sat.groups.some((g) => g.toLowerCase().includes(q));
    const countryZh = sat.countryDisplay?.zh?.toLowerCase() || "";
    const countryEn = sat.countryDisplay?.en?.toLowerCase() || "";
    const ownerCode = sat.owner?.toLowerCase() || "";
    return (
      nameMatch ||
      noradMatch ||
      objectIdMatch ||
      groupMatch ||
      countryZh.includes(q) ||
      countryEn.includes(q) ||
      ownerCode === q
    );
  });
}
