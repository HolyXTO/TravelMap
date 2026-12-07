import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Database,
  Globe2,
  Layers3,
  ListFilter,
  LogIn,
  MapPin,
  MapPinned,
  Minus,
  Pencil,
  Plus,
  Quote,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trash2,
  User,
  X,
  Users,
  Calendar,
  Map as MapIcon,
  Play,
  Pause,
  Sparkles,
  Clock,
  Compass,
  GripVertical,
  ArrowRightLeft,
  CheckCircle2,
  Swords,
} from "lucide-react";
import {
  initialVisits,
  initialRoutes,
  placeLevels,
  places,
  profiles,
  tripTypes,
} from "./data/mockData";
import countryGalleryImages from "./data/countryGallery";
import provinceGalleryImages from "./data/provinceGallery";
import { supabase } from "./lib/supabase";
import { defaultTravelNotes } from "./data/defaultNotes";
import LeftSidebarNav from "./LeftSidebarNav";

const TravelGuessGame = lazy(() => import("./TravelGuessGame"));
const MapFillGame = lazy(() => import("./MapFillGame"));
const TravelBattleGame = lazy(() => import("./TravelBattleGame"));
const QuestionBankStatsPopover = lazy(() => import("./QuestionBankStatsPopover"));
const WorldLiveCams = lazy(() => import("./features/liveCams/WorldLiveCams"));


const staticVisits = initialVisits.map((v) => {
  const meta = parseVisitMeta(v.note || "");
  let visitDates = meta.visitDates && meta.visitDates.length ? meta.visitDates : [];
  if (!visitDates.length && (v.dateDisplay || v.visitedAt || v.visited_at)) {
    visitDates = [String(v.dateDisplay || v.visitedAt || v.visited_at).trim()];
  }
  const updatedAt =
    v.updatedAt ||
    meta.updatedAt ||
    v.createdAt ||
    v.created_at ||
    v.visitedAt ||
    v.visited_at;
  return {
    id: v.id,
    profileId: v.profileId || v.profile_id,
    placeId: v.placeId || v.place_id,
    visitedAt: v.visitedAt || v.visited_at,
    createdAt: v.createdAt || v.created_at || v.visitedAt || v.visited_at,
    updatedAt,
    dateDisplay: meta.dateDisplay || v.dateDisplay || v.visitedAt || v.visited_at,
    datePrecision: meta.datePrecision || v.datePrecision || "day",
    visitDates,
    type: v.type || v.trip_type,
    note: meta.text || v.note || "",
    comment: meta.comment || v.comment || "",
    rating: meta.rating || v.rating || 10,
    photos: v.photos || [],
  };
});

const PHOTO_BUCKET = "travel-photos";
const ASSET_BASE_URL = import.meta.env.BASE_URL || "/";

function handleImageLoadError(e) {
  const img = e.target;
  const maxRetries = 6;
  if (!img.dataset.retryCount) {
    img.dataset.retryCount = "0";
  }
  let count = parseInt(img.dataset.retryCount, 10);
  if (count < maxRetries) {
    count++;
    img.dataset.retryCount = String(count);
    const originalSrc = img.src.split("?")[0];
    setTimeout(() => {
      img.src = `${originalSrc}?r=${count}-${Date.now()}`;
    }, 1500 * count);
  }
}

const GLOBE_SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
const routeTransportOptions = [
  { id: "flight", label: "飞机" },
  { id: "ship", label: "轮船" },
  { id: "car", label: "汽车" },
  { id: "train", label: "火车" },
  { id: "walk", label: "步行" },
  { id: "other", label: "其他" },
];
const sortedStaticProfiles = [...profiles].sort((a, b) => {
  const nameA = (a.name || "").trim().toLowerCase();
  const nameB = (b.name || "").trim().toLowerCase();
  if (nameA === "xiao" && nameB !== "xiao") return -1;
  if (nameB === "xiao" && nameA !== "xiao") return 1;
  if (nameA === "tang" && nameB !== "tang") return -1;
  if (nameB === "tang" && nameA !== "tang") return 1;
  return 0;
});
const PROFILE_ID_ORDER = new Map(sortedStaticProfiles.map((profile, index) => [profile.id, index]));
const PROFILE_COLOR_ORDER = new Map(
  sortedStaticProfiles.map((profile, index) => [(profile.color || "").toLowerCase(), index]),
);
const CHINA_BOUNDS = [
  [18, 73],
  [54, 135],
];
const CHINA_MODAL_BOUNDS = [
  [18.0, 73.4],
  [53.7, 135.2],
];
// Principal mainland/core bounds [[south, west], [north, east]] so countries with
// distant overseas territories or antimeridian wraps frame their core territory cleanly.
const COUNTRY_PRINCIPAL_BOUNDS = {
  CHN: CHINA_MODAL_BOUNDS,
  RUS: [[41.1, 19.5], [77.8, 190.4]],
  FRA: [[41.25, -5.25], [51.15, 9.65]],
  USA: [[24.4, -124.9], [49.45, -66.85]],
  GBR: [[49.85, -8.25], [60.88, 1.85]],
  NLD: [[50.72, 3.32], [53.58, 7.26]],
  DNK: [[54.52, 8.02], [57.78, 15.22]],
  NOR: [[57.9, 4.5], [71.2, 31.2]],
  ESP: [[35.95, -9.35], [43.82, 4.35]],
  PRT: [[36.92, -9.55], [42.18, -6.15]],
  AUS: [[-43.68, 113.1], [-10.55, 153.7]],
  NZL: [[-47.35, 166.35], [-34.35, 178.65]],
  CAN: [[41.65, -141.0], [72.5, -52.6]],
  CHL: [[-55.95, -75.75], [-17.48, -66.4]],
  ECU: [[-5.05, -81.1], [1.5, -75.15]],
  JPN: [[26.0, 127.3], [45.6, 145.9]],
  FJI: [[-19.2, 177.0], [-16.1, 180.6]],
  KIR: [[-4.8, 169.4], [4.8, 202.7]],
  ZAF: [[-34.85, 16.45], [-22.1, 32.95]],
  ATA: [[-85.0, -180.0], [-62.0, 180.0]],
};
const ANTIMERIDIAN_UNWRAP_COUNTRIES = new Set(["RUS", "FJI", "KIR"]);
const CHINA_REGION_LABEL_CENTERS = {
  "CHN-1155": [40.65, 116.3], // 北京
  "CHN-1816": [39.32, 118.45], // 天津
  "CHN-1811": [38.05, 115.1], // 河北
  "CHN-1819": [31.22, 122.42], // 上海
  "CHN-1818": [33.25, 119.55], // 江苏
  "CHN-1820": [29.0, 120.2], // 浙江
  "CHN-1179": [31.85, 117.15], // 安徽
  "CHN-1180": [23.68, 113.55], // 广东
  "CN-HK": [21.82, 115.18], // 香港
  "CN-MO": [21.42, 112.92], // 澳门
  "CHN-1150": [38.55, 101.85], // 甘肃
  "CHN-1803": [37.35, 106.05], // 宁夏
  "CHN-1804": [35.2, 108.95], // 陕西
  "CHN-1838": [43.65, 114.8], // 内蒙古
};
const WORLD_BOUNDS = [
  [-56, -170],
  [81, 179],
];
const WORLD_DEFAULT_VIEW = {
  center: [10, 35],
  zoom: 1.75,
};
const WORLD_WRAP_OFFSETS = [-360, 0, 360];
const CHINA_SPECIAL_REGION_PARENT_IDS = {
  CN081: "CN-HK",
  CN082: "CN-MO",
};
const CONTINENT_LABELS = {
  Asia: "亚洲",
  Europe: "欧洲",
  Africa: "非洲",
  Oceania: "大洋洲",
  "North America": "北美洲",
  "South America": "南美洲",
  Antarctica: "南极洲",
};

const SOUTH_AMERICA_CODES = new Set([
  "ARG",
  "BOL",
  "BRA",
  "CHL",
  "COL",
  "ECU",
  "GUY",
  "PER",
  "PRY",
  "SUR",
  "URY",
  "VEN",
]);

const CONTINENT_ACCENTS = {
  亚洲: "#2563eb",
  北美洲: "#16a34a",
  欧洲: "#ea580c",
  非洲: "#0891b2",
  大洋洲: "#7c3aed",
  南美洲: "#dc2626",
  南极洲: "#64748b",
};

const COUNTRY_DOT_COLORS = ["#2563eb", "#16a34a", "#ea580c", "#7c3aed", "#dc2626", "#0f766e", "#ca8a04"];
const PROFILE_TONES = [
  {
    fill: "#6aa6d9",
    stroke: "#2463a8",
    marker: "#2563eb",
  },
  {
    fill: "#f3a6bd",
    stroke: "#be4469",
    marker: "#d9467a",
  },
];
function countryDotColor(id) {
  const source = id || "";
  const hash = source.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return COUNTRY_DOT_COLORS[hash % COUNTRY_DOT_COLORS.length];
}

function visitTone(visitInfo, profiles = [], mapTheme, activeProfile = "all") {
  if (!visitInfo || !visitInfo.count) return null;
  const theme = mapTheme || MAP_THEMES[0];
  const bothTone = {
    fill: theme.bothFill || theme.visitedFill,
    stroke: theme.bothStroke || theme.visitedStroke,
    marker: theme.bothMarker || theme.markerFill,
  };
  const xiaoTone = PROFILE_TONES[0];
  const tangTone = PROFILE_TONES[1];

  if (activeProfile === "person-a") {
    return xiaoTone;
  }
  if (activeProfile === "person-b") {
    return tangTone;
  }
  if (activeProfile !== "all") {
    return bothTone;
  }

  const profileIds = visitInfo.profileIds || new Set();
  const firstId = profiles[0]?.id || "person-a";
  const secondId = profiles[1]?.id || "person-b";

  const hasFirst = profileIds.has(firstId);
  const hasSecond = profileIds.has(secondId);

  if (hasFirst && hasSecond) {
    return bothTone;
  }
  if (hasFirst) return xiaoTone;
  if (hasSecond) return tangTone;

  return bothTone;
}

const MAP_TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

const outOfChina = (lat, lng) => {
  if (lng < 72.004 || lng > 137.8347) return true;
  if (lat < 18.0 || lat > 55.8271) return true;
  return false;
};

const withTimeout = (promise, ms = 4000) => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Supabase 连接超时，可能是由于未开启代理加速器或网络限制。"));
    }, ms);
    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
};

const isNoteDomestic = (note) => {
  if (!note) return false;
  if (note.center) {
    return !outOfChina(note.center[0], note.center[1]);
  }
  if (note.addresses && note.addresses.length > 0) {
    const first = note.addresses[0];
    if (first.coordinates) {
      return !outOfChina(first.coordinates.lat, first.coordinates.lng);
    }
  }
  return false;
};

const wgs84ToGcj02 = (lat, lng) => {
  if (outOfChina(lat, lng)) {
    return [lat, lng];
  }

  const pi = 3.1415926535897932384626;
  const a = 6378245.0;
  const ee = 0.00669342162296594323;

  const transformLat = (x, y) => {
    let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * pi) + 20.0 * Math.sin(2.0 * x * pi)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(y * pi) + 40.0 * Math.sin(y / 3.0 * pi)) * 2.0 / 3.0;
    ret += (160.0 * Math.sin(y / 12.0 * pi) + 320 * Math.sin(y * pi / 30.0)) * 2.0 / 3.0;
    return ret;
  };

  const transformLng = (x, y) => {
    let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    ret += (20.0 * Math.sin(6.0 * x * pi) + 20.0 * Math.sin(2.0 * x * pi)) * 2.0 / 3.0;
    ret += (20.0 * Math.sin(x * pi) + 40.0 * Math.sin(x / 3.0 * pi)) * 2.0 / 3.0;
    ret += (150.0 * Math.sin(x / 12.0 * pi) + 300.0 * Math.sin(x / 30.0 * pi)) * 2.0 / 3.0;
    return ret;
  };

  const dLat = transformLat(lng - 105.0, lat - 35.0);
  const dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = lat / 180.0 * pi;
  let magic = Math.sin(radLat);
  magic = 1.0 - ee * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  const transformDLat = (dLat * 180.0) / ((a * (1.0 - ee)) / (magic * sqrtMagic) * pi);
  const transformDLng = (dLng * 180.0) / (a / sqrtMagic * Math.cos(radLat) * pi);
  
  return [lat + transformDLat, lng + transformDLng];
};

const adjustCoords = (coords, tileSource) => {
  if (!coords) return coords;
  const lat = coords.lat ?? coords[0];
  const lng = coords.lng ?? coords[1];
  
  if (tileSource === "amap") {
    const [adjLat, adjLng] = wgs84ToGcj02(lat, lng);
    return Array.isArray(coords) ? [adjLat, adjLng] : { lat: adjLat, lng: adjLng };
  }
  return coords;
};

const TIANDITU_KEY = "68a2c44c031deb6991a26247553e0dbe";

const getTileLayersConfigs = (tileSource) => {
  // 天地图街道/政区底图（国内游记行程地图）
  if (tileSource === "tianditu") {
    return [
      {
        url: `https://t{s}.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${TIANDITU_KEY}`,
        attribution: "&copy; 国家地理信息公共服务平台 (天地图)",
        subdomains: "01234567",
      },
      {
        url: `https://t{s}.tianditu.gov.cn/cva_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cva&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${TIANDITU_KEY}`,
        attribution: "&copy; 国家地理信息公共服务平台 (天地图)",
        subdomains: "01234567",
      },
    ];
  }

  // 高德地图（国内高精度路网，带火星坐标纠偏）
  if (tileSource === "amap") {
    return [
      {
        url: "https://wprd0{s}.is.autonavi.com/appmaptile?x={x}&y={y}&z={z}&lang=zh_cn&size=1&scl=1&style=7",
        attribution: "&copy; 高德地图 (AutoNavi)",
        subdomains: "1234",
      },
    ];
  }

  // 默认国外/全球开源街道底图 (OpenStreetMap - 无水印、稳定通用)
  return [
    {
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
  ];
};

function useNearViewport(rootMargin = "320px") {
  const ref = useRef(null);
  const [isNear, setIsNear] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setIsNear(true);
      return undefined;
    }

    const marginPx = parseInt(String(rootMargin), 10) || 320;
    const isNearOrPassed = () => {
      const rect = node.getBoundingClientRect();
      return rect.top <= window.innerHeight + marginPx;
    };

    if (isNearOrPassed()) {
      setIsNear(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        if (latest?.isIntersecting || isNearOrPassed()) {
          setIsNear(true);
          // 锁定为加载状态后，立即注销对该元素的观察，降低浏览器开销
          observer.unobserve(node);
        }
      },
      { root: null, rootMargin, threshold: 0.01 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [rootMargin]);

  return [ref, isNear];
}

function useInViewport(rootMargin = "420px", topClipPx = 0) {
  const ref = useRef(null);
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;

    const marginPx = parseInt(String(rootMargin), 10) || 0;
    const minBottom = topClipPx > 0 ? topClipPx : -marginPx;
    let rafId = 0;

    const evaluateNow = () => {
      rafId = 0;
      const pageVisible = typeof document === "undefined" || document.visibilityState !== "hidden";
      if (!pageVisible) {
        setIsVisible(false);
        return;
      }
      const rect = node.getBoundingClientRect();
      const inView = rect.height > 0 && rect.bottom >= minBottom && rect.top <= window.innerHeight + marginPx;
      setIsVisible(inView);
    };

    const scheduleEvaluate = () => {
      if (!rafId) rafId = window.requestAnimationFrame(evaluateNow);
    };

    evaluateNow();

    let observer = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const latest = entries[entries.length - 1];
          if (latest) {
            const pageVisible = typeof document === "undefined" || document.visibilityState !== "hidden";
            const rect = latest.boundingClientRect;
            const inView =
              rect.height > 0 && rect.bottom >= minBottom && rect.top <= window.innerHeight + marginPx;
            setIsVisible(Boolean(inView && pageVisible));
          }
        },
        { root: null, rootMargin, threshold: 0 },
      );
      observer.observe(node);
    }

    window.addEventListener("scroll", scheduleEvaluate, { passive: true });
    window.addEventListener("resize", scheduleEvaluate, { passive: true });
    document.addEventListener("visibilitychange", evaluateNow);
    return () => {
      if (observer) observer.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleEvaluate);
      window.removeEventListener("resize", scheduleEvaluate);
      document.removeEventListener("visibilitychange", evaluateNow);
    };
  }, [rootMargin, topClipPx]);

  return [ref, isVisible];
}

const MAP_THEMES = [
  {
    id: "nordic",
    label: "北欧凛冽",
    category: "冷冽极简",
    swatches: ["#bfd9e6", "#42a882"],
    background: "#bfd9e6",
    emptyFill: "#ffffff",
    emptyStroke: "#9ec1d2",
    countryBaseFill: "#dbeef5",
    visitedFill: "#42a882",
    visitedStroke: "#277a5e",
    bothFill: "#42a882",
    bothStroke: "#277a5e",
    bothMarker: "#277a5e",
    selectedStroke: "#1a5340",
    markerFill: "#42a882",
    markerStroke: "#ffffff",
  },
  {
    id: "ocean",
    label: "浩瀚蔚蓝",
    category: "海洋风尚",
    swatches: ["#b9ddf8", "#34628c"],
    background: "#b9ddf8",
    emptyFill: "#ffffff",
    emptyStroke: "#94c1e8",
    countryBaseFill: "#e0f0fe",
    visitedFill: "#34628c",
    visitedStroke: "#1e4266",
    bothFill: "#34628c",
    bothStroke: "#1e4266",
    bothMarker: "#1e4266",
    selectedStroke: "#153350",
    markerFill: "#34628c",
    markerStroke: "#ffffff",
  },
  {
    id: "vintage",
    label: "传统羊皮纸",
    category: "传统经典",
    swatches: ["#9bb7c4", "#b85d19"],
    background: "#9bb7c4",
    emptyFill: "#faf6ee",
    emptyStroke: "#c2b097",
    countryBaseFill: "#f0e6d6",
    visitedFill: "#b85d19",
    visitedStroke: "#853808",
    bothFill: "#b85d19",
    bothStroke: "#853808",
    bothMarker: "#853808",
    selectedStroke: "#522203",
    markerFill: "#b85d19",
    markerStroke: "#fdfaf4",
  },
  {
    id: "cyberpunk",
    label: "赛博霓虹",
    category: "未来科幻",
    swatches: ["#080b16", "#00f0ff"],
    background: "#080b16",
    emptyFill: "#1d2436",
    emptyStroke: "#2e3a59",
    countryBaseFill: "#263047",
    visitedFill: "#00f0ff",
    visitedStroke: "#00b8c4",
    bothFill: "#00f0ff",
    bothStroke: "#38bdf8",
    bothMarker: "#00f0ff",
    selectedStroke: "#ffe600",
    markerFill: "#ffe600",
    markerStroke: "#080b16",
  },
  {
    id: "midnight",
    label: "深空曜黑",
    category: "暗色极简",
    swatches: ["#101114", "#e5b85a"],
    background: "#101114",
    emptyFill: "#262932",
    emptyStroke: "#3c414f",
    countryBaseFill: "#313540",
    visitedFill: "#e5b85a",
    visitedStroke: "#b88a32",
    bothFill: "#e5b85a",
    bothStroke: "#b88a32",
    bothMarker: "#e5b85a",
    selectedStroke: "#fbbf24",
    markerFill: "#e5b85a",
    markerStroke: "#101114",
  },
  {
    id: "mint",
    label: "清新薄荷",
    category: "自然清新",
    swatches: ["#c6e6d8", "#16a34a"],
    background: "#c6e6d8",
    emptyFill: "#ffffff",
    emptyStroke: "#a2c7b5",
    countryBaseFill: "#e6f5ee",
    visitedFill: "#16a34a",
    visitedStroke: "#15803d",
    bothFill: "#16a34a",
    bothStroke: "#14532d",
    bothMarker: "#14532d",
    selectedStroke: "#047857",
    markerFill: "#16a34a",
    markerStroke: "#ffffff",
  },
  {
    id: "sunset",
    label: "晚霞暖橘",
    category: "暖色柔和",
    swatches: ["#d5dbe4", "#ea580c"],
    background: "#d5dbe4",
    emptyFill: "#fff8f0",
    emptyStroke: "#fed7aa",
    countryBaseFill: "#faebd7",
    visitedFill: "#ea580c",
    visitedStroke: "#b93803",
    bothFill: "#ea580c",
    bothStroke: "#9a3412",
    bothMarker: "#9a3412",
    selectedStroke: "#c2410c",
    markerFill: "#ea580c",
    markerStroke: "#ffffff",
  },
  {
    id: "morandi",
    label: "莫兰迪灰",
    category: "艺术微风",
    swatches: ["#c2cdc9", "#8c6d53"],
    background: "#c2cdc9",
    emptyFill: "#f6f5f0",
    emptyStroke: "#b0bcb8",
    countryBaseFill: "#e5e3dc",
    visitedFill: "#8c6d53",
    visitedStroke: "#634d3a",
    bothFill: "#8c6d53",
    bothStroke: "#4d3a2b",
    bothMarker: "#4d3a2b",
    selectedStroke: "#443428",
    markerFill: "#634d3a",
    markerStroke: "#fbfaf8",
  },
  {
    id: "nebula",
    label: "暮色星云",
    category: "幻夜星河",
    swatches: ["#110e20", "#a855f7"],
    background: "#110e20",
    emptyFill: "#241e3d",
    emptyStroke: "#3d3363",
    countryBaseFill: "#2e264e",
    visitedFill: "#a855f7",
    visitedStroke: "#7e22ce",
    bothFill: "#a855f7",
    bothStroke: "#6b21a8",
    bothMarker: "#a855f7",
    selectedStroke: "#c084fc",
    markerFill: "#c084fc",
    markerStroke: "#110e20",
  },
  {
    id: "celadon",
    label: "东方青瓷",
    category: "国风青绿",
    swatches: ["#bad2ca", "#1f6d60"],
    background: "#bad2ca",
    emptyFill: "#faf9f4",
    emptyStroke: "#98b3aa",
    countryBaseFill: "#d4e4de",
    visitedFill: "#1f6d60",
    visitedStroke: "#134e44",
    bothFill: "#1f6d60",
    bothStroke: "#0f3832",
    bothMarker: "#0f3832",
    selectedStroke: "#06231f",
    markerFill: "#1f6d60",
    markerStroke: "#fafffc",
  },
];

const MAP_THEME_PICKER_ORDER = [
  "nordic",
  "ocean",
  "vintage",
  "cyberpunk",
  "midnight",
  "mint",
  "sunset",
  "morandi",
  "nebula",
  "celadon",
];

const LEGACY_THEME_ID_MAP = {
  copper: "vintage",
  ink: "midnight",
  coral: "sunset",
};

const ORDERED_MAP_THEMES = MAP_THEME_PICKER_ORDER
  .map((id) => MAP_THEMES.find((theme) => theme.id === id))
  .filter(Boolean);

const CONTINENT_ICONS = {
  [CONTINENT_LABELS.Asia]: "🌏",
  [CONTINENT_LABELS.Europe]: "🌍",
  [CONTINENT_LABELS.Africa]: "🌍",
  [CONTINENT_LABELS.Oceania]: "🌏",
  [CONTINENT_LABELS["North America"]]: "🌎",
  [CONTINENT_LABELS["South America"]]: "🌎",
  [CONTINENT_LABELS.Antarctica]: "🇦🇶",
};

const CONTINENT_SHAPES = {
  [CONTINENT_LABELS.Asia]:
    "M7 17 C12 9 22 7 31 9 C40 6 52 11 58 20 C55 28 48 29 44 35 C39 32 35 38 30 35 C27 30 21 30 16 26 C12 26 9 23 7 17 Z M33 31 C37 34 38 40 33 43 C30 39 29 35 33 31 Z M48 29 C54 31 58 36 54 42 C49 39 46 34 48 29 Z",
  [CONTINENT_LABELS.Europe]:
    "M10 18 C14 12 22 10 29 12 C36 8 46 12 51 19 C48 25 40 26 35 23 C31 28 27 31 22 27 C17 30 12 25 10 18 Z M23 8 C26 3 33 4 35 9 C31 12 27 11 23 8 Z M30 25 C34 29 33 35 29 38 C27 34 27 29 30 25 Z",
  [CONTINENT_LABELS.Africa]:
    "M29 4 C38 7 45 15 46 24 C43 32 37 41 31 45 C24 41 18 33 15 24 C15 15 20 7 29 4 Z M43 25 C50 24 54 28 50 33 C45 33 42 30 43 25 Z",
  [CONTINENT_LABELS.Oceania]:
    "M8 29 C17 23 31 23 42 31 C37 38 23 39 13 34 C10 33 9 31 8 29 Z M43 18 C51 18 59 23 58 29 C50 32 43 28 43 18 Z M51 36 C57 36 60 40 56 44 C51 43 48 40 51 36 Z",
  [CONTINENT_LABELS["North America"]]:
    "M6 14 C15 7 28 6 41 13 C50 15 58 23 56 31 C49 36 39 35 31 27 C24 29 15 25 9 20 C7 18 6 16 6 14 Z M30 27 C37 31 39 37 32 43 C27 38 25 32 30 27 Z",
  [CONTINENT_LABELS["South America"]]:
    "M29 4 C38 9 42 17 39 27 C35 35 31 45 25 47 C20 41 18 34 16 26 C13 17 19 8 29 4 Z",
};

const CONTINENT_ICON_IMAGES = {
  [CONTINENT_LABELS.Asia]: "continent-icons/asia.png",
  [CONTINENT_LABELS.Europe]: "continent-icons/europe.png",
  [CONTINENT_LABELS.Africa]: "continent-icons/africa.png",
  [CONTINENT_LABELS.Oceania]: "continent-icons/oceania.png",
  [CONTINENT_LABELS["North America"]]: "continent-icons/north-america.png",
  [CONTINENT_LABELS["South America"]]: "continent-icons/south-america.png",
  [CONTINENT_LABELS.Antarctica]: "continent-icons/antarctica.png",
};

const CONTINENT_ENGLISH_LABELS = {
  亚洲: "Asia",
  欧洲: "Europe",
  非洲: "Africa",
  大洋洲: "Oceania",
  北美洲: "North America",
  南美洲: "South America",
  南极洲: "Antarctica",
};

const COUNTRY_GALLERY_ALIASES = {
  阿拉伯联合酋长国: "阿联酋",
  波斯尼亚和黑塞哥维那: "波黑",
  捷克共和国: "捷克",
  大韩民国: "韩国",
  俄罗斯联邦: "俄罗斯",
  梵蒂冈城国: "梵蒂冈",
  教廷: "梵蒂冈",
  黑山共和国: "黑山",
  朝鲜民主主义人民共和国: "朝鲜",
  大不列颠及北爱尔兰联合王国: "英国",
  联合王国: "英国",
  密克罗尼西亚联邦: "密克罗尼西亚",
  北马其顿共和国: "北马其顿",
  巴勒斯坦国: "巴勒斯坦",
  伊朗伊斯兰共和国: "伊朗",
  阿富汗伊斯兰酋长国: "阿富汗",
  阿拉伯叙利亚共和国: "叙利亚",
  沙特阿拉伯王国: "沙特阿拉伯",
  特立尼达和多巴哥共和国: "特立尼达和多巴哥",
  摩尔多瓦共和国: "摩尔多瓦",
  巴布亚新几内亚独立国: "巴布亚新几内亚",
  圣马力诺共和国: "圣马力诺",
  斯洛伐克共和国: "斯洛伐克",
};

const COUNTRY_GALLERY_META = {
  中国: { english: "China", native: "中国" },
  丹麦: { english: "Denmark", native: "Danmark" },
  保加利亚: { english: "Bulgaria", native: "България" },
  克罗地亚: { english: "Croatia", native: "Hrvatska" },
  冰岛: { english: "Iceland", native: "Ísland" },
  列支敦士登: { english: "Liechtenstein", native: "Liechtenstein" },
  匈牙利: { english: "Hungary", native: "Magyarország" },
  南非: { english: "South Africa", native: "South Africa" },
  卡塔尔: { english: "Qatar", native: "قطر" },
  卢森堡: { english: "Luxembourg", native: "Lëtzebuerg" },
  圣马力诺: { english: "San Marino", native: "San Marino" },
  塞尔维亚: { english: "Serbia", native: "Србија" },
  塞浦路斯: { english: "Cyprus", native: "Κύπρος" },
  奥地利: { english: "Austria", native: "Österreich" },
  安道尔: { english: "Andorra", native: "Andorra" },
  希腊: { english: "Greece", native: "Ελλάδα" },
  德国: { english: "Germany", native: "Deutschland" },
  意大利: { english: "Italy", native: "Italia" },
  拉脱维亚: { english: "Latvia", native: "Latvija" },
  挪威: { english: "Norway", native: "Norge" },
  捷克: { english: "Czechia", native: "Česko" },
  摩纳哥: { english: "Monaco", native: "Monaco" },
  斯洛伐克: { english: "Slovakia", native: "Slovensko" },
  斯洛文尼亚: { english: "Slovenia", native: "Slovenija" },
  新加坡: { english: "Singapore", native: "Singapore" },
  新西兰: { english: "New Zealand", native: "Aotearoa" },
  梵蒂冈: { english: "Vatican City", native: "Città del Vaticano" },
  比利时: { english: "Belgium", native: "België" },
  波兰: { english: "Poland", native: "Polska" },
  法国: { english: "France", native: "France" },
  瑞典: { english: "Sweden", native: "Sverige" },
  瑞士: { english: "Switzerland", native: "Schweiz" },
  爱沙尼亚: { english: "Estonia", native: "Eesti" },
  罗马尼亚: { english: "Romania", native: "România" },
  芬兰: { english: "Finland", native: "Suomi" },
  荷兰: { english: "Netherlands", native: "Nederland" },
  葡萄牙: { english: "Portugal", native: "Portugal" },
  西班牙: { english: "Spain", native: "España" },
  马耳他: { english: "Malta", native: "Malta" },
  阿尔巴尼亚: { english: "Albania", native: "Shqipëria" },
  阿联酋: { english: "United Arab Emirates", native: "الإمارات العربية المتحدة" },
  波黑: { english: "Bosnia and Herzegovina", native: "Bosna i Hercegovina" },
  黑山: { english: "Montenegro", native: "Crna Gora" },
  韩国: { english: "South Korea", native: "한국" },
  立陶宛: { english: "Lithuania", native: "Lietuva" },
  乌克兰: { english: "Ukraine", native: "Україна" },
  也门: { english: "Yemen", native: "اليمن" },
  以色列: { english: "Israel", native: "ישראל" },
  伊拉克: { english: "Iraq", native: "العراق" },
  伊朗: { english: "Iran", native: "ایران" },
  俄罗斯: { english: "Russia", native: "Россия" },
  北马其顿: { english: "North Macedonia", native: "Северна Македонија" },
  印度: { english: "India", native: "भारत" },
  印度尼西亚: { english: "Indonesia", native: "Indonesia" },
  叙利亚: { english: "Syria", native: "سوريا" },
  土耳其: { english: "Turkey", native: "Türkiye" },
  圣文森特和格林纳丁斯: { english: "Saint Vincent and the Grenadines", native: "Saint Vincent" },
  埃及: { english: "Egypt", native: "مصر" },
  墨西哥: { english: "Mexico", native: "México" },
  密克罗尼西亚: { english: "Micronesia", native: "Micronesia" },
  巴勒斯坦: { english: "Palestine", native: "فلسطين" },
  巴基斯坦: { english: "Pakistan", native: "پاکستان" },
  巴巴多斯: { english: "Barbados", native: "Barbados" },
  巴布亚新几内亚: { english: "Papua New Guinea", native: "Papua New Guinea" },
  巴林: { english: "Bahrain", native: "البحرين" },
  摩尔多瓦: { english: "Moldova", native: "Moldova" },
  斐济: { english: "Fiji", native: "Fiji" },
  斯里兰卡: { english: "Sri Lanka", native: "ශ්‍රී ලංකාව" },
  日本: { english: "Japan", native: "日本" },
  朝鲜: { english: "North Korea", native: "조선" },
  沙特阿拉伯: { english: "Saudi Arabia", native: "السعودية" },
  澳大利亚: { english: "Australia", native: "Australia" },
  爱尔兰: { english: "Ireland", native: "Éire" },
  特立尼达和多巴哥: { english: "Trinidad and Tobago", native: "Trinidad and Tobago" },
  白俄罗斯: { english: "Belarus", native: "Беларусь" },
  科威特: { english: "Kuwait", native: "الكويت" },
  约旦: { english: "Jordan", native: "الأردن" },
  英国: { english: "United Kingdom", native: "United Kingdom" },
  菲律宾: { english: "Philippines", native: "Pilipinas" },
  蒙古: { english: "Mongolia", native: "Монгол" },
  阿富汗: { english: "Afghanistan", native: "افغانستان" },
  阿曼: { english: "Oman", native: "عمان" },
  阿根廷: { english: "Argentina", native: "Argentina" },
  马尔代夫: { english: "Maldives", native: "ދިވެހި" },
  马来西亚: { english: "Malaysia", native: "Malaysia" },
  黎巴嫩: { english: "Lebanon", native: "لبنان" },
  阿尔及利亚: { english: "Algeria", native: "الجزائر" },
  阿塞拜疆: { english: "Azerbaijan", native: "Azərbaycan" },
  埃塞俄比亚: { english: "Ethiopia", native: "ኢትዮጵያ" },
  安哥拉: { english: "Angola", native: "Angola" },
  安提瓜和巴布达: { english: "Antigua and Barbuda", native: "Antigua and Barbuda" },
  巴哈马: { english: "Bahamas", native: "The Bahamas" },
  巴拉圭: { english: "Paraguay", native: "Paraguái" },
  巴拿马: { english: "Panama", native: "Panamá" },
  巴西: { english: "Brazil", native: "Brasil" },
  贝宁: { english: "Benin", native: "Bénin" },
  玻利维亚: { english: "Bolivia", native: "Bolivia" },
  伯利兹: { english: "Belize", native: "Belize" },
  博茨瓦纳: { english: "Botswana", native: "Botswana" },
  不丹: { english: "Bhutan", native: "འབྲུག་ཡུལ" },
  布基纳法索: { english: "Burkina Faso", native: "Burkina Faso" },
  布隆迪: { english: "Burundi", native: "Burundi" },
  赤道几内亚: { english: "Equatorial Guinea", native: "Guinea Ecuatorial" },
  东帝汶: { english: "Timor-Leste", native: "Timor-Leste" },
  多哥: { english: "Togo", native: "Togo" },
  多米尼加: { english: "Dominican Republic", native: "República Dominicana" },
  多米尼克: { english: "Dominica", native: "Dominica" },
  厄瓜多尔: { english: "Ecuador", native: "Ecuador" },
  厄立特里亚: { english: "Eritrea", native: "ኤርትራ" },
  佛得角: { english: "Cabo Verde", native: "Cabo Verde" },
  冈比亚: { english: "The Gambia", native: "The Gambia" },
  "刚果(布)": { english: "Republic of the Congo", native: "République du Congo" },
  "刚果(金)": { english: "Democratic Republic of the Congo", native: "République démocratique du Congo" },
  哥伦比亚: { english: "Colombia", native: "Colombia" },
  哥斯达黎加: { english: "Costa Rica", native: "Costa Rica" },
  格林纳达: { english: "Grenada", native: "Grenada" },
  格鲁吉亚: { english: "Georgia", native: "საქართველო" },
  古巴: { english: "Cuba", native: "Cuba" },
  圭亚那: { english: "Guyana", native: "Guyana" },
  哈萨克斯坦: { english: "Kazakhstan", native: "Қазақстан" },
  海地: { english: "Haiti", native: "Haïti" },
  洪都拉斯: { english: "Honduras", native: "Honduras" },
  基里巴斯: { english: "Kiribati", native: "Kiribati" },
  吉布提: { english: "Djibouti", native: "Djibouti" },
  吉尔吉斯斯坦: { english: "Kyrgyzstan", native: "Кыргызстан" },
  几内亚: { english: "Guinea", native: "Guinée" },
  几内亚比绍: { english: "Guinea-Bissau", native: "Guiné-Bissau" },
  加拿大: { english: "Canada", native: "Canada" },
  加纳: { english: "Ghana", native: "Ghana" },
  加蓬: { english: "Gabon", native: "Gabon" },
  柬埔寨: { english: "Cambodia", native: "កម្ពុជា" },
  津巴布韦: { english: "Zimbabwe", native: "Zimbabwe" },
  喀麦隆: { english: "Cameroon", native: "Cameroun" },
  科摩罗: { english: "Comoros", native: "Comores" },
  科特迪瓦: { english: "Cote d'Ivoire", native: "Côte d'Ivoire" },
  肯尼亚: { english: "Kenya", native: "Kenya" },
  莱索托: { english: "Lesotho", native: "Lesotho" },
  老挝: { english: "Laos", native: "ລາວ" },
  利比里亚: { english: "Liberia", native: "Liberia" },
  利比亚: { english: "Libya", native: "ليبيا" },
  卢旺达: { english: "Rwanda", native: "Rwanda" },
  马达加斯加: { english: "Madagascar", native: "Madagasikara" },
  马拉维: { english: "Malawi", native: "Malawi" },
  马里: { english: "Mali", native: "Mali" },
  马绍尔群岛: { english: "Marshall Islands", native: "Aelōn̄ in M̧ajeļ" },
  毛里求斯: { english: "Mauritius", native: "Moris" },
  毛里塔尼亚: { english: "Mauritania", native: "موريتانيا" },
  美国: { english: "United States", native: "United States" },
  孟加拉国: { english: "Bangladesh", native: "বাংলাদেশ" },
  秘鲁: { english: "Peru", native: "Perú" },
  缅甸: { english: "Myanmar", native: "မြန်မာ" },
  摩洛哥: { english: "Morocco", native: "المغرب" },
  莫桑比克: { english: "Mozambique", native: "Moçambique" },
  纳米比亚: { english: "Namibia", native: "Namibia" },
  南苏丹: { english: "South Sudan", native: "South Sudan" },
  瑙鲁: { english: "Nauru", native: "Naoero" },
  尼加拉瓜: { english: "Nicaragua", native: "Nicaragua" },
  尼泊尔: { english: "Nepal", native: "नेपाल" },
  尼日尔: { english: "Niger", native: "Niger" },
  尼日利亚: { english: "Nigeria", native: "Nigeria" },
  帕劳: { english: "Palau", native: "Belau" },
  萨尔瓦多: { english: "El Salvador", native: "El Salvador" },
  萨摩亚: { english: "Samoa", native: "Sāmoa" },
  塞拉利昂: { english: "Sierra Leone", native: "Sierra Leone" },
  塞内加尔: { english: "Senegal", native: "Sénégal" },
  塞舌尔: { english: "Seychelles", native: "Sesel" },
  圣多美和普林西比: { english: "Sao Tome and Principe", native: "São Tomé e Príncipe" },
  圣基茨和尼维斯: { english: "Saint Kitts and Nevis", native: "Saint Kitts and Nevis" },
  圣卢西亚: { english: "Saint Lucia", native: "Saint Lucia" },
  斯威士兰: { english: "Eswatini", native: "Eswatini" },
  苏丹: { english: "Sudan", native: "السودان" },
  苏里南: { english: "Suriname", native: "Suriname" },
  所罗门群岛: { english: "Solomon Islands", native: "Solomon Islands" },
  索马里: { english: "Somalia", native: "Soomaaliya" },
  塔吉克斯坦: { english: "Tajikistan", native: "Тоҷикистон" },
  泰国: { english: "Thailand", native: "ประเทศไทย" },
  坦桑尼亚: { english: "Tanzania", native: "Tanzania" },
  汤加: { english: "Tonga", native: "Tonga" },
  突尼斯: { english: "Tunisia", native: "تونس" },
  图瓦卢: { english: "Tuvalu", native: "Tuvalu" },
  土库曼斯坦: { english: "Turkmenistan", native: "Türkmenistan" },
  瓦努阿图: { english: "Vanuatu", native: "Vanuatu" },
  危地马拉: { english: "Guatemala", native: "Guatemala" },
  委内瑞拉: { english: "Venezuela", native: "Venezuela" },
  文莱: { english: "Brunei", native: "Brunei" },
  乌干达: { english: "Uganda", native: "Uganda" },
  乌拉圭: { english: "Uruguay", native: "Uruguay" },
  乌兹别克斯坦: { english: "Uzbekistan", native: "Oʻzbekiston" },
  牙买加: { english: "Jamaica", native: "Jamaica" },
  亚美尼亚: { english: "Armenia", native: "Հայաստան" },
  越南: { english: "Vietnam", native: "Việt Nam" },
  赞比亚: { english: "Zambia", native: "Zambia" },
  乍得: { english: "Chad", native: "Tchad" },
  智利: { english: "Chile", native: "Chile" },
  中非: { english: "Central African Republic", native: "République centrafricaine" },
};

const PLACE_NAME_OVERRIDES = {
  "W-3191281": { localName: "萨拉热窝", aliases: ["Sarajevo", "塞拉耶佛"] },
  "W-2193733": { localName: "奥克兰", aliases: ["奥克兰都會区", "Auckland"] },
  "W-3042030": { localName: "瓦杜兹", aliases: ["瓦都兹", "Vaduz"] },
  "W-727011": { localName: "索非亚", aliases: ["索菲亚", "Sofia"] },
};

const SUPPLEMENTAL_PLACES = [
  {
    id: "EXTRA-LONGYEARBYEN",
    level: "city",
    parentId: "NOR",
    countryCode: "NOR",
    countryName: "挪威",
    isoA2: "NO",
    name: "Longyearbyen",
    localName: "朗伊尔城",
    province: "斯瓦尔巴群岛",
    center: [15.6469, 78.2232],
    aliases: ["Svalbard", "斯瓦尔巴", "斯瓦尔巴群岛"],
  },
  {
    id: "EXTRA-SVALBARD",
    level: "city",
    parentId: "NOR",
    countryCode: "NOR",
    countryName: "挪威",
    isoA2: "NO",
    name: "Svalbard",
    localName: "斯瓦尔巴群岛",
    province: "斯瓦尔巴群岛",
    center: [16.0, 78.0],
    aliases: ["Longyearbyen", "朗伊尔城"],
  },
  {
    id: "EXTRA-SANTORINI",
    level: "city",
    parentId: "GRC",
    countryCode: "GRC",
    countryName: "希腊",
    isoA2: "GR",
    name: "Santorini",
    localName: "圣托里尼",
    province: "南爱琴",
    center: [25.4615, 36.3932],
    aliases: ["Thira", "锡拉"],
  },
  {
    id: "EXTRA-LOFOTEN",
    level: "city",
    parentId: "NOR",
    countryCode: "NOR",
    countryName: "挪威",
    isoA2: "NO",
    name: "Lofoten Islands",
    localName: "罗弗敦群岛",
    province: "诺尔兰",
    center: [13.8, 68.25],
    aliases: ["Lofoten", "罗弗敦"],
  },
  {
    id: "EXTRA-BLED",
    level: "city",
    parentId: "SVN",
    countryCode: "SVN",
    countryName: "斯洛文尼亚",
    isoA2: "SI",
    name: "Bled",
    localName: "布莱德",
    province: "上卡尼奥拉",
    center: [14.1136, 46.3683],
    aliases: ["Lake Bled", "布莱德湖"],
  },
  {
    id: "EXTRA-BUDVA",
    level: "city",
    parentId: "MNE",
    countryCode: "MNE",
    countryName: "黑山",
    isoA2: "ME",
    name: "Budva",
    localName: "布德瓦",
    province: "布德瓦",
    center: [18.84, 42.286],
    aliases: ["Budva Municipality"],
  },
  {
    id: "EXTRA-AYIA-NAPA",
    level: "city",
    parentId: "CYP",
    countryCode: "CYP",
    countryName: "塞浦路斯",
    isoA2: "CY",
    name: "Ayia Napa",
    localName: "圣纳帕",
    province: "法马古斯塔区",
    center: [34.0018, 34.9823],
    aliases: ["Agia Napa", "Ayia Napa Municipality"],
  },
  {
    id: "EXTRA-VIK",
    level: "city",
    parentId: "ISL",
    countryCode: "ISL",
    countryName: "冰岛",
    isoA2: "IS",
    name: "Vik",
    localName: "维克",
    province: "南部区",
    center: [-19.006, 63.419],
    aliases: ["Vík", "Vik i Myrdal", "Vík í Mýrdal"],
  },
  {
    id: "EXTRA-JURMALA",
    level: "city",
    parentId: "LVA",
    countryCode: "LVA",
    countryName: "拉脱维亚",
    isoA2: "LV",
    name: "Jurmala",
    localName: "尤尔马拉",
    province: "尤尔马拉",
    center: [23.779, 56.968],
    aliases: ["Jūrmala"],
  },
  {
    id: "EXTRA-MENTON",
    level: "city",
    parentId: "FRA",
    countryCode: "FRA",
    countryName: "法国",
    isoA2: "FR",
    name: "Menton",
    localName: "芒通",
    province: "普罗旺斯-阿尔卑斯-蓝色海岸",
    center: [7.504, 43.775],
    aliases: ["Menton, France"],
  },
  {
    id: "EXTRA-CANNES",
    level: "city",
    parentId: "FRA",
    countryCode: "FRA",
    countryName: "法国",
    isoA2: "FR",
    name: "Cannes",
    localName: "戛纳",
    province: "普罗旺斯-阿尔卑斯-蓝色海岸",
    center: [7.017, 43.552],
    aliases: ["Cannes, France"],
  },
  {
    id: "EXTRA-RIMINI",
    level: "city",
    parentId: "ITA",
    countryCode: "ITA",
    countryName: "意大利",
    isoA2: "IT",
    name: "Rimini",
    localName: "里米尼",
    province: "艾米利亚-罗马涅",
    center: [12.568, 44.067],
    aliases: ["Rimini, Italy"],
  },
  {
    id: "EXTRA-FRIEDRICHSHAFEN",
    level: "city",
    parentId: "DEU",
    countryCode: "DEU",
    countryName: "德国",
    isoA2: "DE",
    name: "Friedrichshafen",
    localName: "腓特烈港",
    province: "Baden-Württemberg",
    center: [9.474, 47.651],
    aliases: ["Friedrichshafen, Germany", "腓特烈港 (德国)", "博登湖", "Bodensee"],
  },
];

const LEGACY_PLACE_ID_ALIASES = {
  it: "ITA",
  "city-rome": "W-3169070",
};

function canonicalPlaceId(placeId) {
  return LEGACY_PLACE_ID_ALIASES[placeId] || placeId;
}

const regionNamesZh =
  typeof Intl !== "undefined" && Intl.DisplayNames
    ? new Intl.DisplayNames(["zh-CN"], { type: "region" })
    : null;

const COUNTRY_NAME_ZH_OVERRIDES = {
  CHN: "中国",
  PRK: "朝鲜",
  KOR: "韩国",
  JPN: "日本",
  VAT: "梵蒂冈",
  PSE: "巴勒斯坦",
  ATA: "南极洲",
};

const CIRCLE_FLAG_ICON_ALIASES = {
  ARE: ["阿联酋"],
  BIH: ["波斯尼亚和黑塞哥维那"],
  CAF: ["中非"],
  COD: ["刚果(金)"],
  COG: ["刚果(布)"],
  CZE: ["捷克共和国"],
  DOM: ["多米尼加"],
  FSM: ["密克罗尼西亚联邦"],
  MKD: ["马其顿"],
  VAT: ["梵蒂冈"],
};

const COUNTRY_LABEL_CENTERS = {
  PRK: [40.25, 127.35],
  KOR: [36.35, 127.85],
  JPN: [38.1, 138.15],
  CHN: [35.6, 103.8],
  FRA: [46.6, 2.3],
  RUS: [61.8, 94.0],
  USA: [39.6, -98.4],
  GBR: [54.2, -2.5],
  NLD: [52.2, 5.4],
  DNK: [56.0, 9.8],
  NOR: [61.4, 8.8],
  ESP: [40.2, -3.7],
  PRT: [39.6, -8.1],
  AUS: [-25.5, 134.5],
  NZL: [-41.8, 172.6],
  CAN: [57.5, -104.5],
  CHL: [-35.2, -71.5],
  ECU: [-1.4, -78.4],
  FJI: [-17.8, 178.0],
  ZAF: [-28.8, 24.8],
};

const COUNTRY_GLOBE_ANCHORS = {
  // Country display anchors are [lng, lat]. Denmark's country geometry includes
  // Greenland, so the automatic representative point lands far from Denmark proper.
  AUS: [134.5, -25.6],
  CAN: [-96.8, 55.2],
  DNK: [10.0, 56.15],
  MYS: [102.25, 4.05],
  RUS: [90.0, 61.5],
};

function antarcticaGlobePoint() {
  const basePath = ASSET_BASE_URL;
  return {
    id: "ATA-SOUTH-POLE",
    lat: -90,
    lng: 0,
    name: "南极洲",
    flag: "AQ",
    flagIconUrls: [`${basePath}flags/circle-195/${encodeURIComponent("南极")}.png`],
    isoA2: "AQ",
    count: 0,
  };
}

function geometryCenter(geometry) {
  const points = [];
  const collect = (item) => {
    if (!Array.isArray(item)) return;
    if (typeof item[0] === "number") {
      points.push(item);
      return;
    }
    item.forEach(collect);
  };
  collect(geometry?.coordinates ?? geometry);
  if (points.length === 0) return [0, 0];
  const bounds = points.reduce(
    (acc, [lon, lat]) => ({
      minLon: Math.min(acc.minLon, lon),
      maxLon: Math.max(acc.maxLon, lon),
      minLat: Math.min(acc.minLat, lat),
      maxLat: Math.max(acc.maxLat, lat),
    }),
    { minLon: 180, maxLon: -180, minLat: 90, maxLat: -90 },
  );
  return [
    (bounds.minLon + bounds.maxLon) / 2,
    (bounds.minLat + bounds.maxLat) / 2,
  ];
}

function flagEmoji(isoA2) {
  if (!isoA2 || isoA2.length !== 2) return "◇";
  return isoA2
    .toUpperCase()
    .split("")
    .map((char) => String.fromCodePoint(0x1f1e6 + char.charCodeAt(0) - 65))
    .join("");
}

function isoA2ForPlace(place) {
  if (place?.id === "cn" || place?.mapId === "CHN") return "cn";
  if (place?.isoA2?.length === 2) return place.isoA2.toLowerCase();
  if (place?.countryCode === "CHN" || place?.id === "CHN" || place?.flag === "CN") return "cn";
  return "";
}

function countryNameZh(code, isoA2, fallback) {
  if (COUNTRY_NAME_ZH_OVERRIDES[code]) return COUNTRY_NAME_ZH_OVERRIDES[code];
  if (isoA2 && regionNamesZh) {
    try {
      const name = regionNamesZh.of(isoA2.toUpperCase());
      if (name && !/^[A-Z]{2}$/i.test(name)) return name;
    } catch {
      // Keep the source name when the browser cannot localize a code.
    }
  }
  return fallback;
}

function cleanPlaceName(value) {
  return String(value || "")
    .replace(/[\[〔【（(]\s*\d+\s*[\]〕】）)]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function mergePlaceGeometriesAsMultiPolygon(places = []) {
  const polygons = [];
  for (const place of places) {
    const geometry = place.geometry;
    if (!geometry) continue;
    if (geometry.type === "Polygon") {
      polygons.push(geometry.coordinates);
    } else if (geometry.type === "MultiPolygon") {
      polygons.push(...geometry.coordinates);
    } else if (Array.isArray(geometry)) {
      polygons.push([geometry]);
    }
  }
  return polygons.length > 0
    ? { type: "MultiPolygon", coordinates: polygons }
    : null;
}

function edgePointKey(point) {
  const [lon, lat] = point;
  return `${Number(lon).toFixed(5)},${Number(lat).toFixed(5)}`;
}

function pointFromEdgeKey(key) {
  return key.split(",").map(Number);
}

function edgeKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function addBoundarySegment(edges, a, b) {
  if (a === b) return;
  const key = edgeKey(a, b);
  if (edges.has(key)) {
    edges.delete(key);
  } else {
    edges.set(key, [a, b]);
  }
}

function extractOuterBoundaryGeometry(places = []) {
  const edges = new Map();
  const addRing = (ring = []) => {
    for (let index = 0; index < ring.length - 1; index += 1) {
      addBoundarySegment(edges, edgePointKey(ring[index]), edgePointKey(ring[index + 1]));
    }
  };

  for (const place of places) {
    const geometry = place.geometry;
    if (!geometry) continue;
    if (geometry.type === "Polygon") {
      geometry.coordinates.forEach(addRing);
    } else if (geometry.type === "MultiPolygon") {
      geometry.coordinates.forEach((polygon) => polygon.forEach(addRing));
    }
  }

  const adjacency = new Map();
  const pointLookup = new Map();
  const connect = (a, b) => {
    if (!adjacency.has(a)) adjacency.set(a, []);
    adjacency.get(a).push(b);
    pointLookup.set(a, pointFromEdgeKey(a));
    pointLookup.set(b, pointFromEdgeKey(b));
  };
  edges.forEach(([a, b]) => {
    connect(a, b);
    connect(b, a);
  });

  adjacency.forEach((neighbors, key) => {
    const [lon, lat] = pointLookup.get(key);
    neighbors.sort((aKey, bKey) => {
      const [aLon, aLat] = pointLookup.get(aKey);
      const [bLon, bLat] = pointLookup.get(bKey);
      return Math.atan2(aLat - lat, aLon - lon) - Math.atan2(bLat - lat, bLon - lon);
    });
  });

  const visited = new Set();
  const directedEdgeKey = (a, b) => `${a}->${b}`;
  const polygons = [];

  for (const [edgeA, edgeB] of edges.values()) {
    for (const [startA, startB] of [
      [edgeA, edgeB],
      [edgeB, edgeA],
    ]) {
      if (visited.has(directedEdgeKey(startA, startB))) continue;

      const ringKeys = [];
      let previous = startA;
      let current = startB;

      for (let guard = 0; guard < edges.size * 2 + 20; guard += 1) {
        const currentDirectedKey = directedEdgeKey(previous, current);
        if (visited.has(currentDirectedKey)) break;
        visited.add(currentDirectedKey);
        ringKeys.push(previous);

        const candidates = adjacency.get(current) || [];
        const previousIndex = candidates.indexOf(previous);
        if (previousIndex < 0) break;

        const next = candidates[(previousIndex - 1 + candidates.length) % candidates.length];
        previous = current;
        current = next;

        if (previous === startA && current === startB) {
          ringKeys.push(previous);
          break;
        }
      }

      if (ringKeys.length > 3 && ringKeys[ringKeys.length - 1] === startA) {
        polygons.push([ringKeys.map(pointFromEdgeKey)]);
      }
    }
  }

  return polygons.length > 0
    ? {
        type: "MultiPolygon",
        coordinates: polygons
          .map((polygon) => ({ polygon, area: ringSignedArea(polygon[0]) }))
          .filter((item) => item.area > 1)
          .sort((a, b) => b.area - a.area)
          .map((item) => item.polygon),
      }
    : null;
}

function ringSignedArea(ring = []) {
  let area = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    area += ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1];
  }
  return area / 2;
}

function appendPlaceGeometries(geometry, places = []) {
  if (!geometry) return geometry;
  const coordinates = [...(geometry.coordinates || [])];
  for (const place of places) {
    const source = place.geometry;
    if (!source) continue;
    if (source.type === "Polygon") {
      coordinates.push(source.coordinates);
    } else if (source.type === "MultiPolygon") {
      coordinates.push(...source.coordinates);
    }
  }
  return { ...geometry, coordinates };
}

function applyChinaRegionGeometry(countryPlaces, regionPlaces) {
  const chinaRegions = regionPlaces.filter((place) => place.countryCode === "CHN" && place.level === "region");
  const specialRegionGeometries = chinaRegions.filter((place) => place.id === "CN-HK" || place.id === "CN-MO");
  const chinaGeometry =
    appendPlaceGeometries(extractOuterBoundaryGeometry(chinaRegions), specialRegionGeometries) ||
    mergePlaceGeometriesAsMultiPolygon(chinaRegions);
  if (!chinaGeometry) return countryPlaces;
  return countryPlaces.map((place) =>
    place.id === "CHN"
      ? {
          ...place,
          geometry: chinaGeometry,
          center: geometryCenter(chinaGeometry),
        }
      : place,
  );
}

function featureToPlace(feature) {
  const props = feature.properties;
  const localName = countryNameZh(
    props.code || props.countryCode || props.id,
    props.isoA2,
    props.localName || props.name,
  );
  const name = cleanPlaceName(props.name);
  const cleanLocalName = cleanPlaceName(localName || name);
  return {
    ...props,
    id: props.id,
    level: props.level,
    name,
    localName: cleanLocalName,
    parentId: props.parentId,
    countryCode: props.countryCode || props.code || props.id,
    countryName: cleanPlaceName(props.country || cleanLocalName || name),
    province: cleanPlaceName(props.province),
    flag: flagEmoji(props.isoA2),
    region: props.region || props.continent,
    geometry: feature.geometry,
    center:
      props.longitude && props.latitude
        ? [Number(props.longitude), Number(props.latitude)]
        : geometryCenter(feature.geometry),
  };
}

function normalizePlace(place) {
  const override = PLACE_NAME_OVERRIDES[place.id] || {};
  const next = {
    ...place,
    ...override,
    aliases: [...(place.aliases || []), ...(override.aliases || [])],
  };
  if (next.countryCode === "CN") {
    next.countryCode = "CHN";
    next.countryName = "中国";
  }
  if (next.parentId && CHINA_SPECIAL_REGION_PARENT_IDS[next.parentId]) {
    next.parentId = CHINA_SPECIAL_REGION_PARENT_IDS[next.parentId];
  }
  if (next.provinceCode && CHINA_SPECIAL_REGION_PARENT_IDS[next.provinceCode]) {
    next.parentId = CHINA_SPECIAL_REGION_PARENT_IDS[next.provinceCode];
  }
  if (next.id === "CN081010") {
    next.parentId = "CN-HK";
    next.countryCode = "CHN";
    next.countryName = "中国";
    next.province = "香港";
  }
  if (next.id === "CN082010") {
    next.parentId = "CN-MO";
    next.countryCode = "CHN";
    next.countryName = "中国";
    next.province = "澳门";
  }
  next.name = cleanPlaceName(next.name);
  next.localName = cleanPlaceName(next.localName || next.name);
  next.countryName = cleanPlaceName(next.countryName);
  next.province = cleanPlaceName(next.province);
  next.aliases = [...new Set((next.aliases || []).map(cleanPlaceName).filter(Boolean))];
  return next;
}

function normalizeProvinceName(value) {
  return cleanPlaceName(value)
    .replace(/\s+/g, "")
    .trim();
}

function linkChinaCityParents(regionPlaces, candidatePlaces) {
  const regionByName = new Map(
    regionPlaces
      .filter((place) => place.countryCode === "CHN" && place.level === "region")
      .map((place) => [normalizeProvinceName(place.localName || place.name), place]),
  );

  return candidatePlaces.map((place) => {
    if (place.countryCode !== "CHN" || place.level !== "city" || !place.province) {
      return place;
    }
    const region = regionByName.get(normalizeProvinceName(place.province));
    return region ? { ...place, parentId: region.id } : place;
  });
}

function buildChinaRegionCityIndex(regionPlaces = [], cityPlaces = []) {
  const chinaRegions = regionPlaces.filter(
    (place) => place.countryCode === "CHN" && place.level === "region",
  );
  const chinaCities = cityPlaces.filter(
    (place) => place.countryCode === "CHN" && place.level === "city",
  );
  const citiesByRegionId = new Map(chinaRegions.map((region) => [region.id, []]));
  for (const city of chinaCities) {
    if (!city.parentId || !citiesByRegionId.has(city.parentId)) continue;
    citiesByRegionId.get(city.parentId).push(city);
  }
  return { chinaCities, chinaRegions, citiesByRegionId };
}

function placeToFeature(place) {
  return {
    type: "Feature",
    id: place.id,
    properties: {
      id: place.id,
      level: place.level,
      name: place.name,
      localName: place.localName,
      center: place.center,
      countryCode: place.countryCode,
      isoA2: place.isoA2,
    },
    geometry: Array.isArray(place.geometry)
      ? { type: "Polygon", coordinates: [place.geometry] }
      : place.geometry,
  };
}

function shiftGeometryLongitudes(geometry, offset) {
  if (!geometry || !offset) return geometry;
  const shift = (item) => {
    if (!Array.isArray(item)) return item;
    if (typeof item[0] === "number" && typeof item[1] === "number") {
      return [item[0] + offset, item[1], ...item.slice(2)];
    }
    return item.map(shift);
  };
  return {
    ...geometry,
    coordinates: shift(geometry.coordinates),
  };
}

function placeToFeatureWithOffset(place, offset = 0) {
  const feature = placeToFeature(place);
  return {
    ...feature,
    id: offset ? `${place.id}:${offset}` : place.id,
    properties: {
      ...feature.properties,
      wrapOffset: offset,
    },
    geometry: shiftGeometryLongitudes(feature.geometry, offset),
  };
}

function placesToMapFeatures(items, wrap = false) {
  if (!wrap) return items.map(placeToFeature);
  return WORLD_WRAP_OFFSETS.flatMap((offset) =>
    items.map((place) => placeToFeatureWithOffset(place, offset)),
  );
}

function findPlace(placeId, placeLookup) {
  const canonicalId = canonicalPlaceId(placeId);

  return (
    placeLookup?.get(canonicalId) ||
    placeLookup?.get(placeId) ||
    places.find((place) => place.id === canonicalId || place.id === placeId)
  );
}

function placeChain(placeId, placeLookup) {
  const chain = [];
  let current = findPlace(placeId, placeLookup);
  const seen = new Set();
  while (current) {
    if (seen.has(current.id)) break;
    seen.add(current.id);
    chain.unshift(current);
    current = current.parentId ? findPlace(current.parentId, placeLookup) : null;
  }
  return chain;
}

function resolvePlaceForLevel(placeId, level, placeLookup) {
  const chain = placeChain(placeId, placeLookup);
  if (level === "country") {
    return chain.find((place) => place.level === "country");
  }
  if (level === "region") {
    return chain.find((place) => place.level === "region") ?? chain[0];
  }
  return findPlace(placeId, placeLookup);
}

function resolveMapIdForLevel(placeId, level, placeLookup) {
  const place = resolvePlaceForLevel(placeId, level, placeLookup);
  return place?.mapId || canonicalPlaceId(place?.id);
}

function formatPath(placeId, placeLookup) {
  const chain = placeChain(placeId, placeLookup);
  if (chain.length > 0) {
    return chain.map((place) => displayPlaceName(place)).join(" / ");
  }
  return displayPlaceName(placeLookup.get(placeId)) ?? placeId;
}

function regionLabel(region) {
  return CONTINENT_LABELS[region] || region || "其他";
}

function continentLabelForCountry(country) {
  const source = country?.region || country?.continent;
  if (source === "Americas") {
    return SOUTH_AMERICA_CODES.has(country?.id || country?.countryCode) ? "南美洲" : "北美洲";
  }
  return regionLabel(source || "Other");
}

function placeSearchText(place) {
  return [
    place.flag,
    displayPlaceName(place),
    displayCountryName({ id: place.countryCode, isoA2: place.isoA2, localName: place.countryName }),
    place.localName,
    place.name,
    place.countryName,
    place.province,
    place.region,
    ...(place.aliases || []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function displayPlaceName(place) {
  if (!place) return "未知地点";
  if (place.level === "country") {
    return countryNameZh(place.id || place.countryCode, place.isoA2, place.localName || place.name);
  }
  return place.localName || place.name || "未知地点";
}

function displayCountryName(place) {
  if (!place) return "未知地区";
  return countryNameZh(
    place.id || place.countryCode,
    place.isoA2,
    place.localName || place.countryName || place.name,
  );
}

function formatCoordinate(lat, lng) {
  if (lat === undefined || lng === undefined) return "";
  const latStr = lat >= 0 ? `${lat.toFixed(2)}° N` : `${Math.abs(lat).toFixed(2)}° S`;
  const lngStr = lng >= 0 ? `${lng.toFixed(2)}° E` : `${Math.abs(lng).toFixed(2)}° W`;
  return `${latStr}, ${lngStr}`;
}

function getExtremesForVisits(visitsList, placeLookup) {
  let extremes = {
    north: { country: null, city: null },
    south: { country: null, city: null },
    east: { country: null, city: null },
    west: { country: null, city: null },
  };

  const uniqueCountries = new Map();
  const uniqueCities = new Map();

  for (const visit of visitsList) {
    const country = resolvePlaceForLevel(visit.placeId, "country", placeLookup);
    const city = resolvePlaceForLevel(visit.placeId, "city", placeLookup);
    
    if (country) {
      const cKey = country.mapId || canonicalPlaceId(country.id);
      const latLng = placeLatLng(country);
      if (latLng) {
        uniqueCountries.set(cKey, { place: country, ...latLng });
      }
    }
    
    if (city && city.level === "city") {
      const cityKey = city.mapId || canonicalPlaceId(city.id);
      const latLng = placeLatLng(city);
      if (latLng) {
        uniqueCities.set(cityKey, { place: city, ...latLng });
      }
    }
  }

  const countriesArr = Array.from(uniqueCountries.values());
  const citiesArr = Array.from(uniqueCities.values());

  if (countriesArr.length > 0) {
    extremes.north.country = countriesArr.reduce((prev, curr) => (curr.lat > prev.lat ? curr : prev));
    extremes.south.country = countriesArr.reduce((prev, curr) => (curr.lat < prev.lat ? curr : prev));
    extremes.east.country = countriesArr.reduce((prev, curr) => (curr.lng > prev.lng ? curr : prev));
    extremes.west.country = countriesArr.reduce((prev, curr) => (curr.lng < prev.lng ? curr : prev));
  }

  if (citiesArr.length > 0) {
    extremes.north.city = citiesArr.reduce((prev, curr) => (curr.lat > prev.lat ? curr : prev));
    extremes.south.city = citiesArr.reduce((prev, curr) => (curr.lat < prev.lat ? curr : prev));
    extremes.east.city = citiesArr.reduce((prev, curr) => (curr.lng > prev.lng ? curr : prev));
    extremes.west.city = citiesArr.reduce((prev, curr) => (curr.lng < prev.lng ? curr : prev));
  }

  return extremes;
}

function countryGalleryNameVariants(name) {
  if (!name) return [];
  const clean = cleanPlaceName(name);
  const seeds = [
    name,
    clean,
    COUNTRY_GALLERY_ALIASES[name],
    COUNTRY_GALLERY_ALIASES[clean],
  ].filter(Boolean);
  const suffixes = [
    "伊斯兰酋长国",
    "伊斯兰共和国",
    "民主主义人民共和国",
    "独立国",
    "共和国",
    "王国",
    "联邦",
    "苏丹国",
    "城国",
    "国",
  ];
  const variants = new Set(seeds);
  seeds.forEach((seed) => {
    suffixes.forEach((suffix) => {
      if (seed.endsWith(suffix) && seed.length > suffix.length + 1) {
        variants.add(seed.slice(0, -suffix.length));
      }
    });
  });
  return Array.from(variants).filter(Boolean);
}

function countryGalleryKey(country) {
  const candidates = [
    country?.name,
    displayCountryName(country?.place),
    country?.place?.localName,
    country?.place?.countryName,
    country?.place?.name,
  ]
    .filter(Boolean)
    .flatMap((name) => countryGalleryNameVariants(name))
    .filter(Boolean);

  return candidates.find((name) => countryGalleryImages[name]) || null;
}

function countryGallerySubtitle(country, galleryKey) {
  const meta = COUNTRY_GALLERY_META[galleryKey] || {};
  const english = meta.english || country?.place?.name || country?.name || galleryKey;
  const native = meta.native;
  if (!native || native === english) return english;
  const full = `${english} · ${native}`;
  return full.length > 32 ? english : full;
}

function circularFlagIconUrls(country) {
  const basePath = ASSET_BASE_URL;
  const code = country?.id || country?.countryCode;
  const names = [
    displayCountryName(country),
    ...(CIRCLE_FLAG_ICON_ALIASES[code] || []),
    country?.localName,
    country?.countryName,
    country?.name,
    code,
    country?.isoA2,
  ]
    .filter(Boolean)
    .map((name) => cleanPlaceName(name))
    .filter(Boolean);
  return Array.from(new Set(names)).flatMap((name) => [
    `${basePath}flags/circle-195/${encodeURIComponent(name)}.png`,
    `${basePath}flags/circle/${encodeURIComponent(name)}.png`,
  ]);
}

function displayProfileName(name) {
  if (name === "Person A") return "Bobo";
  if (name === "Person B" || name === "Person") return "Yier";
  return name;
}

function profileStableIndex(profile) {
  const name = (profile?.name || "").trim().toLowerCase();
  if (name === "xiao") return 0;
  if (name === "tang") return 1;
  if (name === "bobo" || name === "person a") return 2;
  if (name === "yier" || name === "person b") return 3;

  if (PROFILE_ID_ORDER.has(profile?.id)) return PROFILE_ID_ORDER.get(profile.id) + 4;
  const colorIndex = PROFILE_COLOR_ORDER.get((profile?.color || "").toLowerCase());
  if (colorIndex !== undefined) return colorIndex + 10;
  return 99;
}

function sortProfilesStable(items = []) {
  return [...items].sort((a, b) => {
    const order = profileStableIndex(a) - profileStableIndex(b);
    if (order !== 0) return order;
    return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
  });
}

function normalizeProfilesForDisplay(items = []) {
  return sortProfilesStable(items);
}

function normalizeDateStr(val) {
  const s = String(val || "").trim().replace(/\//g, "-").replace(/\s+/g, "");
  if (!s) return "";
  if (s === "居住" || s === "多次") return s;
  const mDay = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (mDay) {
    return `${mDay[1]}-${mDay[2].padStart(2, "0")}-${mDay[3].padStart(2, "0")}`;
  }
  const mMonth = s.match(/^(\d{4})-(\d{1,2})$/);
  if (mMonth) {
    return `${mMonth[1]}-${mMonth[2].padStart(2, "0")}`;
  }
  return s;
}

function sortVisitDates(dates = []) {
  if (!Array.isArray(dates)) return [];
  const calendarDates = [];
  const specialTags = [];
  dates.forEach((d) => {
    const s = normalizeDateStr(d);
    if (!s) return;
    if (s === "居住" || s === "多次") {
      if (!specialTags.includes(s)) specialTags.push(s);
    } else {
      if (!calendarDates.includes(s)) calendarDates.push(s);
    }
  });
  calendarDates.sort((a, b) => a.localeCompare(b));
  return [...calendarDates, ...specialTags];
}

function parseVisitMeta(note) {
  if (!note) return { rating: 0, text: "", comment: "", datePrecision: "day", dateDisplay: "", visitDates: [], transportMode: "", updatedAt: "" };
  try {
    const parsed = JSON.parse(note);
    if (parsed && typeof parsed === "object") {
      let visitDates = Array.isArray(parsed.visitDates) ? sortVisitDates(parsed.visitDates) : [];
      if (visitDates.length === 0 && parsed.dateDisplay) {
        visitDates = sortVisitDates([parsed.dateDisplay]);
      }
      return {
        rating: Number(parsed.rating) || 0,
        text: parsed.text || "",
        comment: parsed.comment || "",
        datePrecision: parsed.datePrecision || "day",
        dateDisplay: parsed.dateDisplay || (visitDates[visitDates.length - 1] || ""),
        visitDates,
        transportMode: parsed.transportMode || "",
        updatedAt: parsed.updatedAt || parsed.updated_at || "",
      };
    }
  } catch {
    // Existing plain-text notes are preserved as text.
  }
  return { rating: 0, text: note, comment: "", datePrecision: "day", dateDisplay: "", visitDates: [], transportMode: "", updatedAt: "" };
}

function buildVisitNote({ dateDisplay = "", datePrecision = "day", rating = 0, text = "", comment = "", transportMode = "", visitDates = [], updatedAt = "" } = {}) {
  const normalizedRating = Math.max(0, Math.min(10, Number(rating) || 0));
  const cleanDates = sortVisitDates(Array.isArray(visitDates) ? visitDates : [dateDisplay]);
  const primaryDisplay = cleanDates[cleanDates.length - 1] || dateDisplay || "";
  const effectiveUpdatedAt = updatedAt || new Date().toISOString();
  if (!normalizedRating && !text && !comment && !primaryDisplay && !transportMode && !cleanDates.length) return "";
  return JSON.stringify({
    dateDisplay: primaryDisplay,
    datePrecision,
    rating: normalizedRating,
    text,
    comment,
    transportMode,
    visitDates: cleanDates,
    updatedAt: effectiveUpdatedAt,
  });
}

function normalizeVisitDateInput(value) {
  const raw = String(value || "").trim().replace(/\//g, "-").replace(/\s+/g, "");
  if (!raw) {
    return { dbDate: null, display: "", precision: "none" };
  }
  if (raw === "居住" || raw === "多次") {
    return { dbDate: null, display: raw, precision: raw === "居住" ? "living" : "multiple" };
  }
  const yearOnly = raw.match(/^(\d{4})$/);
  if (yearOnly) {
    return { dbDate: `${yearOnly[1]}-01-01`, display: yearOnly[1], precision: "year" };
  }
  const yearMonth = raw.match(/^(\d{4})-(\d{1,2})$/);
  if (yearMonth) {
    const month = yearMonth[2].padStart(2, "0");
    return { dbDate: `${yearMonth[1]}-${month}-01`, display: `${yearMonth[1]}-${month}`, precision: "month" };
  }
  const fullDate = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (fullDate) {
    const month = fullDate[2].padStart(2, "0");
    const day = fullDate[3].padStart(2, "0");
    return { dbDate: `${fullDate[1]}-${month}-${day}`, display: `${fullDate[1]}-${month}-${day}`, precision: "day" };
  }
  return { dbDate: null, display: raw, precision: "custom" };
}

function DatePrecisionInput({ disabled = false, onChange, value }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("day");

  function applyDate(nextValue) {
    onChange(nextValue || "");
    if (nextValue && (mode === "day" || nextValue === "居住" || nextValue === "多次")) {
      setOpen(false);
    }
  }

  return (
    <div className="date-precision-input">
      <input
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder="YYYY / YYYY-MM / YYYY-MM-DD / 居住 / 多次"
        type="text"
        value={value || ""}
      />
      <button
        aria-label="打开日期选择"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        title="选择日期或类型"
        type="button"
      >
        <CalendarDays size={16} />
      </button>
      {open && !disabled && (
        <div className="date-picker-popover">
          <div className="date-picker-modes">
            {[
              ["year", "年"],
              ["month", "年月"],
              ["day", "年月日"],
            ].map(([id, label]) => (
              <button
                className={mode === id ? "active" : ""}
                key={id}
                onClick={() => setMode(id)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          {mode === "year" && (
            <input
              max="2100"
              min="1900"
              onChange={(event) => applyDate(event.target.value)}
              placeholder="YYYY"
              type="number"
              value={/^\d{4}$/.test(value || "") ? value : ""}
            />
          )}
          {mode === "month" && (
            <input
              onChange={(event) => applyDate(event.target.value)}
              type="month"
              value={/^\d{4}-\d{2}$/.test(value || "") ? value : ""}
            />
          )}
          {mode === "day" && (
            <input
              onChange={(event) => applyDate(event.target.value)}
              type="date"
              value={/^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value : ""}
            />
          )}
          <div className="date-picker-presets">
            <span className="presets-label">快捷标记：</span>
            <button
              type="button"
              className={`preset-btn ${value === "居住" ? "active" : ""}`}
              onClick={() => applyDate("居住")}
            >
              居住
            </button>
            <button
              type="button"
              className={`preset-btn ${value === "多次" ? "active" : ""}`}
              onClick={() => applyDate("多次")}
            >
              多次
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function displayVisitDate(visit) {
  if (visit?.visitDates && visit.visitDates.length > 0) {
    return sortVisitDates(visit.visitDates).join("、");
  }
  return visit?.dateDisplay || visit?.visitedAt || "";
}

function resetMapViewport(map, level) {
  if (!map) return;
  if (level === "country") {
    map.setView(WORLD_DEFAULT_VIEW.center, WORLD_DEFAULT_VIEW.zoom, { animate: false });
    return;
  }
  const bounds = L.latLngBounds(CHINA_BOUNDS);
  if (bounds.isValid()) {
    map.fitBounds(bounds, { padding: [10, 10], animate: false });
  }
}

function calculateVisitStats(targetVisits, placeLookup) {
  const countries = new Set();
  const regions = new Set();
  const cities = new Set();
  const domesticCities = new Set();
  const internationalCities = new Set();
  for (const visit of targetVisits) {
    const chain = placeChain(visit.placeId, placeLookup);
    const country = chain.find((place) => place.level === "country");
    const region = chain.find((place) => place.level === "region");
    const city = chain.find((place) => place.level === "city");
    if (country) countries.add(country.mapId || country.id);
    if (region && country?.id === "CHN") regions.add(region.mapId || region.id);
    if (city) {
      const cityId = city.mapId || city.id;
      cities.add(cityId);
      if (country?.id === "CHN") domesticCities.add(cityId);
      else internationalCities.add(cityId);
    }
  }
  return {
    countries: countries.size,
    regions: regions.size,
    cities: cities.size,
    domesticCities: domesticCities.size,
    internationalCities: internationalCities.size,
    visits: targetVisits.length,
  };
}

function placeLatLng(place) {
  const [lng, lat] = place?.center || [];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function buildJourneyPoints(targetVisits, placeLookup) {
  const uniquePoints = new Map();
  const sequence = [];
  const orderedVisits = [...targetVisits].reverse();
  for (const visit of orderedVisits) {
    const place =
      resolvePlaceForLevel(visit.placeId, "city", placeLookup) ||
      findPlace(visit.placeId, placeLookup);
    const latLng = placeLatLng(place);
    if (!place || !latLng) continue;
    const id = canonicalPlaceId(place.id);
    const point = {
      id,
      lat: latLng.lat,
      lng: latLng.lng,
      name: displayPlaceName(place),
      country: displayCountryName(resolvePlaceForLevel(visit.placeId, "country", placeLookup)),
    };
    if (!uniquePoints.has(id)) uniquePoints.set(id, point);
    if (sequence.at(-1)?.id !== id) sequence.push(point);
  }
  const points = Array.from(uniquePoints.values()).slice(0, 220);
  const arcs = [];
  for (let index = 1; index < sequence.length && arcs.length < 90; index += 1) {
    const start = sequence[index - 1];
    const end = sequence[index];
    if (start.id !== end.id) arcs.push({ id: `${start.id}-${end.id}-${index}`, start, end });
  }
  return { points, arcs };
}

function polygonSignedArea(ring) {
  if (!ring?.length) return 0;
  let area = 0;
  for (let index = 0, prev = ring.length - 1; index < ring.length; prev = index, index += 1) {
    area += (ring[prev][0] * ring[index][1]) - (ring[index][0] * ring[prev][1]);
  }
  return area / 2;
}

function representativePointForGeometry(geometry, fallback) {
  const polygons = geometryPolygons(geometry)
    .filter((rings) => rings?.[0]?.length)
    .map((rings) => ({
      bounds: ringBounds(rings[0]),
      rings,
      area: Math.abs(polygonSignedArea(rings[0])),
    }))
    .sort((a, b) => b.area - a.area);
  if (polygons.length === 0) return fallback;

  const isInside = ([lng, lat], polygon) => isPointInPolygon(lng, lat, polygon);
  if (fallback && polygons.some((polygon) => isInside(fallback, polygon))) return fallback;

  for (const polygon of polygons) {
    const { bounds, rings } = polygon;
    const candidates = [
      [(bounds.minLng + bounds.maxLng) / 2, (bounds.minLat + bounds.maxLat) / 2],
      [
        rings[0].reduce((sum, point) => sum + point[0], 0) / rings[0].length,
        rings[0].reduce((sum, point) => sum + point[1], 0) / rings[0].length,
      ],
      ...rings[0].filter((_, index) => index % Math.max(1, Math.floor(rings[0].length / 18)) === 0),
    ];
    const match = candidates.find((candidate) => isInside(candidate, polygon));
    if (match) return match;
  }

  return fallback || [
    (polygons[0].bounds.minLng + polygons[0].bounds.maxLng) / 2,
    (polygons[0].bounds.minLat + polygons[0].bounds.maxLat) / 2,
  ];
}

function buildCountryGlobePoints(targetVisits, placeLookup) {
  const countries = new Map();
  for (const visit of targetVisits) {
    const country = resolvePlaceForLevel(visit.placeId, "country", placeLookup);
    if (!country || country.id === "ATA") continue;
    const id = canonicalPlaceId(country.mapId || country.id);
    const fallback = country.center || null;
    const center =
      COUNTRY_GLOBE_ANCHORS[id] ||
      COUNTRY_GLOBE_ANCHORS[country.id] ||
      representativePointForGeometry(country.geometry, fallback);
    const latLng = placeLatLng({ center });
    if (!latLng) continue;
    const existing = countries.get(id);
    countries.set(id, {
      id,
      lat: latLng.lat,
      lng: latLng.lng,
      name: displayCountryName(country),
      flag: country.flag || flagEmoji(country.isoA2),
      flagIconUrls: circularFlagIconUrls(country),
      isoA2: country.isoA2,
      count: (existing?.count || 0) + 1,
    });
  }
  return Array.from(countries.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"),
  );
}

function buildAllCountryGlobePoints(countryPlaces = []) {
  return countryPlaces
    .filter((country) => country && country.id !== "ATA")
    .map((country) => {
      const id = canonicalPlaceId(country.mapId || country.id);
      const fallback = country.center || null;
      const center =
        COUNTRY_GLOBE_ANCHORS[id] ||
        COUNTRY_GLOBE_ANCHORS[country.id] ||
        representativePointForGeometry(country.geometry, fallback);
      const latLng = placeLatLng({ center });
      if (!latLng) return null;
      return {
        id,
        lat: latLng.lat,
        lng: latLng.lng,
        name: displayCountryName(country),
        flag: country.flag || flagEmoji(country.isoA2),
        flagIconUrls: circularFlagIconUrls(country),
        isoA2: country.isoA2,
        count: 0,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
}

function mapRoute(row) {
  const meta = parseVisitMeta(row.note);
  return {
    id: row.id,
    profileId: row.profile_id,
    startPlaceId: row.start_place_id,
    endPlaceId: row.end_place_id,
    traveledAt: row.traveled_at,
    dateDisplay: meta.dateDisplay || row.traveled_at || "",
    datePrecision: meta.datePrecision || "day",
    transportMode: meta.transportMode || "flight",
  };
}

function routeTransportLabel(mode) {
  return routeTransportOptions.find((item) => item.id === mode)?.label || "交通";
}

function routeArcFromPlaces(route, placeLookup) {
  const startPlace = findPlace(route.startPlaceId, placeLookup);
  const endPlace = findPlace(route.endPlaceId, placeLookup);
  const startLatLng = placeLatLng(startPlace);
  const endLatLng = placeLatLng(endPlace);
  if (!startPlace || !endPlace || !startLatLng || !endLatLng) return null;
  return {
    id: `route-${route.id}`,
    routeId: route.id,
    profileId: route.profileId,
    start: {
      id: canonicalPlaceId(startPlace.id),
      lat: startLatLng.lat,
      lng: startLatLng.lng,
      name: displayPlaceName(startPlace),
      country: displayCountryName(resolvePlaceForLevel(startPlace.id, "country", placeLookup)),
    },
    end: {
      id: canonicalPlaceId(endPlace.id),
      lat: endLatLng.lat,
      lng: endLatLng.lng,
      name: displayPlaceName(endPlace),
      country: displayCountryName(resolvePlaceForLevel(endPlace.id, "country", placeLookup)),
    },
    dateDisplay: route.dateDisplay,
    transportMode: route.transportMode,
    generated: false,
  };
}

function buildRouteArcs(routes, placeLookup) {
  return routes
    .map((route) => routeArcFromPlaces(route, placeLookup))
    .filter(Boolean);
}

function collectGeometryCoordinates(geometry, output = []) {
  if (!geometry) return output;
  const walk = (item) => {
    if (!Array.isArray(item)) return;
    if (typeof item[0] === "number" && typeof item[1] === "number") {
      output.push(item);
      return;
    }
    item.forEach(walk);
  };
  walk(geometry.coordinates || geometry);
  return output;
}

function geometryPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates || []];
  if (geometry.type === "MultiPolygon") return geometry.coordinates || [];
  return [];
}

function ringBounds(ring) {
  return ring.reduce(
    (bounds, point) => ({
      minLng: Math.min(bounds.minLng, point[0]),
      maxLng: Math.max(bounds.maxLng, point[0]),
      minLat: Math.min(bounds.minLat, point[1]),
      maxLat: Math.max(bounds.maxLat, point[1]),
    }),
    { minLng: 180, maxLng: -180, minLat: 90, maxLat: -90 },
  );
}

function isPointInBounds(lng, lat, bounds) {
  return lng >= bounds.minLng && lng <= bounds.maxLng && lat >= bounds.minLat && lat <= bounds.maxLat;
}

function isPointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function isPointInPolygon(lng, lat, polygon) {
  if (!polygon.rings.length || !isPointInBounds(lng, lat, polygon.bounds)) return false;
  if (!isPointInRing(lng, lat, polygon.rings[0])) return false;
  return !polygon.rings.slice(1).some((ring) => isPointInRing(lng, lat, ring));
}

function buildWorldShapeDots(countryPlaces) {
  const polygons = countryPlaces
    .filter((country) => country.id !== "ATA")
    .flatMap((country) =>
      geometryPolygons(country.geometry)
        .filter((rings) => rings?.[0]?.length)
        .map((rings) => ({
          bounds: ringBounds(rings[0]),
          rings,
        })),
    );
  const dots = [];
  const latStep = 2.15;
  const lngStep = 2.15;
  let row = 0;
  for (let lat = 82; lat >= -57; lat -= latStep, row += 1) {
    const offset = row % 2 === 0 ? 0 : lngStep / 2;
    for (let lng = -178 + offset; lng <= 180; lng += lngStep) {
      if (polygons.some((polygon) => isPointInPolygon(lng, lat, polygon))) {
        dots.push({ id: `${lng.toFixed(2)},${lat.toFixed(2)}`, lat, lng });
      }
    }
  }
  return dots;
}

function collectUniquePlacesForLevel(targetVisits, placeLookup, level) {
  const result = new Map();
  for (const visit of targetVisits) {
    const place = resolvePlaceForLevel(visit.placeId, level, placeLookup);
    const country = resolvePlaceForLevel(visit.placeId, "country", placeLookup);
    if (!place) continue;
    if (level === "region" && country?.id !== "CHN") continue;
    if (level === "country" && place.id === "ATA") continue;
    result.set(place.mapId || place.id, place);
  }
  return result;
}

// 与 calculateVisitStats 使用同一套层级解析，保证悬停清单数量与统计卡片数字完全一致
function buildVisitedPlaceLists(targetVisits, placeLookup) {
  const regions = new Map();
  const domesticCities = new Map();
  const internationalCities = new Map();
  for (const visit of targetVisits) {
    const chain = placeChain(visit.placeId, placeLookup);
    const country = chain.find((place) => place.level === "country");
    const region = chain.find((place) => place.level === "region");
    const city = chain.find((place) => place.level === "city");
    if (region && country?.id === "CHN") regions.set(region.mapId || region.id, region);
    if (city) {
      const target = country?.id === "CHN" ? domesticCities : internationalCities;
      target.set(city.mapId || city.id, city);
    }
  }
  const sortPlaces = (map) =>
    Array.from(map.values()).sort((a, b) =>
      displayPlaceName(a).localeCompare(displayPlaceName(b), "zh-CN"),
    );
  return {
    regions: sortPlaces(regions),
    domesticCities: sortPlaces(domesticCities),
    internationalCities: sortPlaces(internationalCities),
  };
}

function buildPlaceDifference(leftMap, rightMap) {
  const sortPlaces = (items) =>
    items.sort((a, b) => displayPlaceName(a).localeCompare(displayPlaceName(b), "zh-CN"));
  return {
    leftOnly: sortPlaces(Array.from(leftMap.entries()).filter(([id]) => !rightMap.has(id)).map(([, place]) => place)),
    rightOnly: sortPlaces(Array.from(rightMap.entries()).filter(([id]) => !leftMap.has(id)).map(([, place]) => place)),
  };
}

function buildContinentSummary(visits, placeLookup, countryPlaces = []) {
  const buckets = new Map();
  for (const country of countryPlaces) {
    if (country.id === "ATA") continue;
    const continent = continentLabelForCountry(country);
    if (!buckets.has(continent)) {
      buckets.set(continent, {
        label: continent,
        count: 0,
        cityIds: new Set(),
        visitedCountryIds: new Set(),
        countryTotal: 0,
        countries: new Map(),
      });
    }
    buckets.get(continent).countryTotal += 1;
  }
  for (const visit of visits) {
    const canonicalVisitPlaceId = canonicalPlaceId(visit.placeId);
    const chain = placeChain(canonicalVisitPlaceId, placeLookup);
    const country = chain.find((place) => place.level === "country");
    const region = chain.find((place) => place.level === "region");
    const city = chain.find((place) => place.level === "city");
    const continent = continentLabelForCountry(country);
    if (!buckets.has(continent)) {
      buckets.set(continent, {
        label: continent,
        count: 0,
        cityIds: new Set(),
        visitedCountryIds: new Set(),
        countryTotal: 0,
        countries: new Map(),
      });
    }
    const bucket = buckets.get(continent);
    bucket.count += 1;
    if (country?.id) bucket.visitedCountryIds.add(country.id);
    bucket.cityIds.add(city?.id || canonicalVisitPlaceId);
    const countryId = country?.id || "unknown";
    if (!bucket.countries.has(countryId)) {
      bucket.countries.set(countryId, {
        id: countryId,
        name: displayCountryName(country),
        place: country,
        regions: new Set(),
        cities: new Set(),
        cityNames: new Set(),
        regionNames: new Set(),
        detailGroups: new Map(),
        visits: 0,
      });
    }
    const item = bucket.countries.get(countryId);
    item.visits += 1;
    if (region) {
      item.regions.add(region.id);
      item.regionNames.add(displayPlaceName(region));
    }
    if (city) {
      item.cities.add(city.id);
      item.cityNames.add(displayPlaceName(city));
    }
    const visitedPlace = findPlace(canonicalVisitPlaceId, placeLookup);
    const detailId = region?.id || country?.id || "other";
    const detailName = region ? displayPlaceName(region) : country ? "已标记地点" : "其他地点";
    const tagPlace = city || (visitedPlace?.level !== "country" ? visitedPlace : null);
    if (tagPlace) {
      if (!item.detailGroups.has(detailId)) {
        item.detailGroups.set(detailId, {
          id: detailId,
          name: detailName,
          cities: new Map(),
        });
      }
      item.detailGroups.get(detailId).cities.set(tagPlace.id, displayPlaceName(tagPlace));
    }
  }

  const order = ["亚洲", "欧洲", "北美洲", "南美洲", "非洲", "大洋洲", "南极洲"];
  return Array.from(buckets.values())
    .map((bucket) => ({
      ...bucket,
      cityCount: bucket.cityIds.size,
      countryCount: bucket.visitedCountryIds.size,
      countries: Array.from(bucket.countries.values())
        .map((country) => ({
          ...country,
          detailGroups: Array.from(country.detailGroups.values())
            .map((group) => ({
              ...group,
              cities: Array.from(group.cities.values()).sort((a, b) => a.localeCompare(b, "zh-CN")),
            }))
            .sort((a, b) => b.cities.length - a.cities.length || a.name.localeCompare(b.name, "zh-CN")),
        }))
        .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name, "zh-CN")),
    }))
    .sort((a, b) => {
      const aHasVisits = a.cityCount > 0 || a.countryCount > 0;
      const bHasVisits = b.cityCount > 0 || b.countryCount > 0;
      if (aHasVisits !== bHasVisits) return aHasVisits ? -1 : 1;
      const ai = order.indexOf(a.label);
      const bi = order.indexOf(b.label);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
}

function photoFromPath(path) {
  const { data } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path);
  return {
    name: path.split("/").pop() || "旅行照片",
    url: data.publicUrl,
  };
}

function mapProfile(row) {
  return {
    id: row.id,
    name: displayProfileName(row.display_name),
    color: row.color,
    createdAt: row.created_at,
  };
}

function mapVisit(row) {
  const meta = parseVisitMeta(row.note || "");
  let visitDates = meta.visitDates && meta.visitDates.length ? meta.visitDates : [];
  if (!visitDates.length && (meta.dateDisplay || row.visited_at)) {
    visitDates = [String(meta.dateDisplay || row.visited_at).trim()];
  }
  const updatedAt =
    meta.updatedAt ||
    row.updated_at ||
    row.created_at ||
    row.visited_at;
  return {
    id: row.id,
    profileId: row.profile_id,
    placeId: row.place_id,
    visitedAt: row.visited_at,
    createdAt: row.created_at || row.visited_at,
    updatedAt,
    dateDisplay: meta.dateDisplay || row.visited_at,
    datePrecision: meta.datePrecision || "day",
    visitDates,
    type: row.trip_type,
    note: meta.text,
    comment: meta.comment || "",
    rating: meta.rating,
    photos: (row.visit_photos || []).map((photo) =>
      photoFromPath(photo.storage_path),
    ),
  };
}

function safeStorageName(name) {
  return name.replace(/[^\w.-]+/g, "_").slice(-100) || "photo";
}

function getPhotoFilesFromForm(formElement, fieldName = "photo") {
  const input = formElement?.elements?.[fieldName];
  if (!input?.files) return [];
  return Array.from(input.files).filter((file) => file && file.size);
}

const googleFonts = {
  // Chinese
  "霞鹜文楷 (LXGW WenKai)": "LXGW+WenKai",
  "思源黑体 (Noto Sans SC)": "Noto+Sans+SC:wght@300;400;500;700",
  "思源宋体 (Noto Serif SC)": "Noto+Serif+SC:wght@300;400;700",
  "日式楷体 (Klee One)": "Klee+One",
  "站酷快乐体 (ZCOOL KuaiLe)": "ZCOOL+KuaiLe",
  "站酷黄油体 (ZCOOL HuangYou)": "ZCOOL+QingKe+HuangYou",
  "站酷小薇体 (ZCOOL XiaoWei)": "ZCOOL+XiaoWei",
  "芝麻星草书 (Zhi Mang Xing)": "Zhi+Mang+Xing",
  "龙仓手写体 (Long Cang)": "Long+Cang",
  "马善政毛笔楷书 (Ma Shan Zheng)": "Ma+Shan+Zheng",
  "刘建毛草书 (Liu Jian Mao Cao)": "Liu+Jian+Mao+Cao",
  
  // English / Numeric
  "Nunito": "Nunito:wght@400;600;700;800;900",
  "Ubuntu": "Ubuntu:wght@400;500;700",
  "Inter": "Inter:wght@300;400;500;700",
  "Roboto": "Roboto:wght@300;400;500;700",
  "Open Sans": "Open+Sans:wght@300;400;500;700",
  "Montserrat": "Montserrat:wght@300;400;500;700",
  "Poppins": "Poppins:wght@300;400;500;700",
  "Raleway": "Raleway:wght@300;400;500;700",
  "Lato": "Lato:wght@300;400;700",
  "Playfair Display": "Playfair+Display:ital,wght@0,400;0,700;1,400",
  "Lora": "Lora:ital,wght@0,400;0,700;1,400",
  "Merriweather": "Merriweather:ital,wght@0,400;0,700;1,400",
  "PT Serif": "PT+Serif:ital,wght@0,400;0,700;1,400",
  "Cinzel": "Cinzel:wght@400;700",
  "Cormorant Garamond": "Cormorant+Garamond:ital,wght@0,400;0,700;1,400",
  "JetBrains Mono": "JetBrains+Mono:wght@300;400;500;700",
  "Fira Code": "Fira+Code:wght@400;500;700",
  "Source Code Pro": "Source+Code+Pro:wght@400;500;700",
  "Oswald": "Oswald:wght@400;700",
  "Pacifico": "Pacifico",
  "Dancing Script": "Dancing+Script:wght@400;700"
};



const localFontFallbacks = {
  // English Local Fonts
  "sans-serif": ["Arial", "Helvetica", "Segoe UI"],
  "Arial": ["Arial", "Helvetica"],
  "Helvetica": ["Helvetica", "Arial"],
  "Georgia": ["Georgia", "Times New Roman"],
  "Times New Roman": ["Times New Roman", "Times"],
  "Courier New": ["Courier New", "Courier"],
  "Verdana": ["Verdana", "Geneva"],
  "Trebuchet MS": ["Trebuchet MS", "Arial"],
  "Impact": ["Impact", "Arial Black"],
  "Garamond": ["Garamond", "Adobe Garamond Pro", "EB Garamond", "Georgia"],
  "Palatino": ["Palatino Linotype", "Palatino", "Book Antiqua", "Georgia"],
  "Bookman": ["Bookman Old Style", "Bookman", "Georgia"],
  
  // Chinese Local Fonts
  "system-ui, sans-serif": ["Segoe UI", "Microsoft YaHei", "PingFang SC"],
  "Microsoft YaHei": ["Microsoft YaHei", "PingFang SC", "Heiti SC"],
  "PingFang SC": ["PingFang SC", "Microsoft YaHei", "Heiti SC"],
  "STHeiti": ["STHeiti", "Heiti SC", "Microsoft YaHei"],
  "SimHei": ["SimHei", "Heiti SC", "Microsoft YaHei"],
  "SimSun": ["SimSun", "Songti SC", "STSong"],
  "STZhongsong": ["STZhongsong", "SimSun", "Songti SC"],
  "STKaiti": ["STKaiti", "Kaiti SC", "KaiTi"],
  "FangSong": ["FangSong", "STFangsong", "FangSong SC"],
  "YouYuan": ["YouYuan", "Microsoft YaHei"],
  "LiSu": ["LiSu", "Microsoft YaHei"],
  "STXingkai": ["STXingkai", "Microsoft YaHei"],
  "STXinwei": ["STXinwei", "Microsoft YaHei"],
  "STLiti": ["STLiti", "Microsoft YaHei"],
  "FZShuTi": ["FZShuTi", "Microsoft YaHei"],
  "FZYaoTi": ["FZYaoTi", "Microsoft YaHei"]
};

async function fetchAndModifyFont(fontFamilyName, aliasName, unicodeRange) {
  const gfont = googleFonts[fontFamilyName];
  if (!gfont) {
    const fallbacks = localFontFallbacks[fontFamilyName] || [fontFamilyName];
    const srcList = fallbacks.map(f => `local('${f}')`).join(", ");
    let css = `
      @font-face {
        font-family: '${aliasName}';
        src: ${srcList};
    `;
    if (unicodeRange) {
      css += `\n  unicode-range: ${unicodeRange};`;
    }
    css += `\n}`;
    return css;
  }
  
  try {
    const fetchOpts =
      typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? { signal: AbortSignal.timeout(10000) }
        : undefined;
    const res = await fetch(`https://fonts.googleapis.com/css2?family=${gfont}&display=swap`, fetchOpts);
    if (!res.ok) throw new Error("Fetch failed");
    const cssText = await res.text();
    let modifiedCss = cssText.replace(/font-family:\s*['"]?([^'"]+)['"]?;/g, `font-family: '${aliasName}';`);
    // Strip original unicode-range to avoid overrides
    modifiedCss = modifiedCss.replace(/unicode-range:\s*[^;]+;/g, "");
    if (unicodeRange) {
      modifiedCss = modifiedCss.replace(/src:\s*[^;]+;/g, (match) => {
        return `${match}\n  unicode-range: ${unicodeRange};`;
      });
    }
    return modifiedCss;
  } catch (err) {
    console.error("Failed to load font " + fontFamilyName, err);
    const fallbacks = localFontFallbacks[fontFamilyName] || [fontFamilyName];
    const srcList = fallbacks.map(f => `local('${f}')`).join(", ");
    let css = `
      @font-face {
        font-family: '${aliasName}';
        src: ${srcList};
    `;
    if (unicodeRange) {
      css += `\n  unicode-range: ${unicodeRange};`;
    }
    css += `\n}`;
    return css;
  }
}

function App() {
  const [dynamicCss, setDynamicCss] = useState("");

  useEffect(() => {
    let active = true;
    async function updateFonts() {
      const [enCss, upperEnCss, upperNumCss] = await Promise.all([
        fetchAndModifyFont("Poppins", "DynamicPanelEnglish", "U+0041-005A, U+0061-007A"),
        fetchAndModifyFont("Cinzel", "UpperEnglish", "U+0041-005A, U+0061-007A"),
        fetchAndModifyFont("Lato", "UpperNumeric", "U+0030-0039")
      ]);
      
      if (active) {
        setDynamicCss(`
          ${enCss}
          ${upperEnCss}
          ${upperNumCss}
          
          /* Upper section dynamic styles */
          .prophet-brand h1,
          .prophet-nav > button,
          .prophet-theme-nav > button,
          .prophet-status span,
          .segmented button,
          .metric p,
          .comparison-metric p,
          .metric strong,
          .metric-comparison-rows strong em,
          .metric-comparison-rows strong span,
          .metric-comparison-rows strong small,
          .metric small {
            font-family: 'UpperEnglish', 'UpperNumeric', var(--prophet-serif) !important;
          }
          
          .topbar .eyebrow {
            font-family: 'UpperEnglish', 'UpperNumeric', var(--prophet-code) !important;
          }
          
          /* Footprint panel & Map dynamic styles */
          .quick-add-dock,
          .quick-add-dock *,
          .leaflet-map,
          .leaflet-container,
          .leaflet-popup,
          .leaflet-tooltip,
          .leaflet-map *,
          .leaflet-container * {
            font-family: 'DynamicPanelEnglish', "Microsoft YaHei", sans-serif !important;
          }
          
          .map-surface .eyebrow {
            font-family: 'UpperEnglish', var(--prophet-code) !important;
          }
          
          /* Card eyebrows and counts typography overrides */
          .aceternity-globe-card .eyebrow,
          .aceternity-world-card .eyebrow {
            font-family: 'UpperEnglish', var(--prophet-code) !important;
            letter-spacing: 0.08em !important;
          }
          
          .globe-card-actions > span,
          .aceternity-world-card > div:first-child > span {
            font-family: 'UpperEnglish', 'UpperNumeric', var(--prophet-code) !important;
          }
        `);
      }
    }
    updateFonts();
    return () => {
      active = false;
    };
  }, []);

  const [activeProfile, setActiveProfile] = useState("all");
  const [activeLevel, setActiveLevel] = useState("country");
  const [yearFilter, setYearFilter] = useState("all");
  const [regionFilter, setRegionFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [query, setQuery] = useState("");

  // 回到顶部按钮状态与平滑滚动逻辑
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 300);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = useCallback(() => {
    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });
  }, []);
  const [activeMapThemeId, setActiveMapThemeId] = useState(() => {
    try {
      const saved = localStorage.getItem("travel_map_theme_id");
      if (!saved) return "nordic";
      const mapped = LEGACY_THEME_ID_MAP[saved] || saved;
      return MAP_THEMES.some((theme) => theme.id === mapped) ? mapped : "nordic";
    } catch {
      return "nordic";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("travel_map_theme_id", activeMapThemeId);
    } catch {}
  }, [activeMapThemeId]);
  const [mapTileSource, setMapTileSource] = useState(() => {
    try {
      return localStorage.getItem("map_tile_source") || "direct";
    } catch {
      return "direct";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("map_tile_source", mapTileSource);
    } catch {}
  }, [mapTileSource]);

  const topNavRef = useRef(null);
  useEffect(() => {
    const trackedIds = [
      "map-section",
      "country-gallery-section",
      "province-gallery-section",
      "overview-section",
      "visual-journey-section",
      "travel-notes-section",
      "travel-ratings-section",
      "travel-game-section",
      "live-cams-section",
    ];
    let rafId = 0;
    let lastActive = "";
    const updateActive = () => {
      rafId = 0;
      const probeY = 160;
      let current = "map-section";
      for (const id of trackedIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= probeY) {
          current = id;
        }
      }
      if (current === lastActive) return;
      lastActive = current;
      const nav = topNavRef.current;
      if (!nav) return;
      nav.querySelectorAll("[data-nav-sections]").forEach((btn) => {
        const sections = (btn.getAttribute("data-nav-sections") || "").split(",");
        btn.classList.toggle("is-nav-active", sections.includes(current));
      });
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateActive);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    updateActive();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const [activeGameTab, setActiveGameTab] = useState("guess");
  const hashScrollCleanupRef = useRef(null);
  const [activeLiveTab, setActiveLiveTab] = useState(() => {
    try {
      const h = (typeof window !== "undefined" ? window.location.hash : "").toLowerCase();
      if (h === "#live-satellites" || h === "#satellites" || h === "#space") {
        return "satellites";
      }
      if (h === "#live-flights" || h === "#live-aviation" || h === "#aviation") {
        return "aviation";
      }
    } catch {}
    return "cameras";
  });

  // 监听 URL Hash 快速深链定位 (支持 #live-flights / #live-satellites 直达全球动态模块)
  useEffect(() => {
    const handleHashNav = (isInitial = false) => {
      const hash = (window.location.hash || "").toLowerCase();
      if (hash === "#live-satellites" || hash === "#satellites" || hash === "#space") {
        if (isInitial && "scrollRestoration" in window.history) {
          window.history.scrollRestoration = "manual";
        }
        setActiveLiveTab("satellites");
        scrollToPageSection("live-cams-section", { instant: isInitial });
      } else if (hash === "#live-flights" || hash === "#live-aviation" || hash === "#aviation") {
        if (isInitial && "scrollRestoration" in window.history) {
          window.history.scrollRestoration = "manual";
        }
        setActiveLiveTab("aviation");
        scrollToPageSection("live-cams-section", { instant: isInitial });
      } else if (hash === "#live-cams" || hash === "#live-cams-section" || hash === "#cameras") {
        if (isInitial && "scrollRestoration" in window.history) {
          window.history.scrollRestoration = "manual";
        }
        setActiveLiveTab("cameras");
        scrollToPageSection("live-cams-section", { instant: isInitial });
      }
    };
    handleHashNav(true);
    const onHashChange = () => handleHashNav(false);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      if (hashScrollCleanupRef.current) {
        hashScrollCleanupRef.current();
        hashScrollCleanupRef.current = null;
      }
    };
  }, []);

  const [appProfiles, setAppProfiles] = useState(() => normalizeProfilesForDisplay(profiles));
  const [visits, setVisits] = useState(() => {
    try {
      const cached = localStorage.getItem("travel_cached_visits");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn("Failed to read cached visits:", e);
    }
    return staticVisits;
  });

  useEffect(() => {
    try {
      if (visits && visits.length > 0) {
        localStorage.setItem("travel_cached_visits", JSON.stringify(visits));
      }
    } catch (e) {
      console.warn("Failed to cache visits:", e);
    }
  }, [visits]);

  const [recentInteractions, setRecentInteractions] = useState(() => {
    try {
      const saved = localStorage.getItem("travel_recent_interactions");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("travel_recent_interactions", JSON.stringify(recentInteractions));
    } catch (e) {
      console.warn("Failed to save recentInteractions:", e);
    }
  }, [recentInteractions]);

  const [routes, setRoutes] = useState(initialRoutes || []);
  const [routeMessage, setRouteMessage] = useState("");
  const [selectedPlaceId, setSelectedPlaceId] = useState("CHN");
  const [countryModalId, setCountryModalId] = useState(null);
  const [mapPlaces, setMapPlaces] = useState({ country: [], region: [], city: [] });
  const [searchPlaces, setSearchPlaces] = useState([]);
  const [mapStatus, setMapStatus] = useState("正在加载真实边界");
  const [dataStatus, setDataStatus] = useState("正在连接 Supabase");
  const [session, setSession] = useState(null);
  const [isEditor, setIsEditor] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authPanelOpen, setAuthPanelOpen] = useState(false);
  const [editMessage, setEditMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [editingPlace, setEditingPlace] = useState(null);
  const [quickAddFocusRequest, setQuickAddFocusRequest] = useState(null);
  const [mapFocusTarget, setMapFocusTarget] = useState(null);
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false);
  const [profileSettingsMessage, setProfileSettingsMessage] = useState("");

  function openVisitEditor(item) {
    setAuthMessage("");
    setEditMessage("");
    if (!item) return;
    let target = null;
    if (item.placeId) {
      target = findPlace(item.placeId, placeLookup);
    } else if (item.id && (item.level || item.countryCode || item.localName || item.name)) {
      target = item;
    } else if (typeof item === "string") {
      target = findPlace(item, placeLookup);
    }
    setEditingPlace(target || item);
  }

  const profileFilters = useMemo(
    () => [
      { id: "all", label: "X & T" },
      ...appProfiles.map((profile) => ({ id: profile.id, label: profile.name })),
    ],
    [appProfiles],
  );

  useEffect(() => {
    if (
      activeProfile !== "all" &&
      !appProfiles.some((profile) => profile.id === activeProfile)
    ) {
      setActiveProfile("all");
    }
  }, [activeProfile, appProfiles]);

  useEffect(() => {
    setRouteMessage("");
  }, [activeProfile]);

  const loadTravelData = async () => {
    try {
      setDataStatus("正在同步 Supabase 数据");
      const [profilesResult, visitsResult] = await withTimeout(Promise.all([
        supabase
          .from("travel_profiles")
          .select("id, display_name, color, created_at")
          .order("created_at", { ascending: true }),
        supabase
          .from("visits")
          .select(
            "id, profile_id, place_id, visited_at, trip_type, note, created_at, visit_photos(id, storage_path, caption)",
          )
          .order("created_at", { ascending: false }),
      ]), 3500);

      if (profilesResult.error) throw profilesResult.error;
      if (visitsResult.error) throw visitsResult.error;

      // 云端拉取的真实数据，直接覆盖更新 state，不再混入任何老旧的示例 mock 脏数据
      const dbProfiles = normalizeProfilesForDisplay(profilesResult.data.map(mapProfile));
      setAppProfiles(dbProfiles);

      const dbVisits = visitsResult.data.map((row) => {
        const mapped = mapVisit(row);
        const meta = parseVisitMeta(row.note || "");
        const staticMatch = staticVisits.find((sv) => sv.id === mapped.id);
        const effectiveUpdatedAt =
          meta.updatedAt ||
          mapped.updatedAt ||
          mapped.createdAt;
        if (!meta.visitDates || meta.visitDates.length === 0) {
          if (staticMatch && staticMatch.visitDates?.length > 0) {
            return {
              ...mapped,
              visitDates: staticMatch.visitDates,
              dateDisplay: staticMatch.dateDisplay,
              datePrecision: staticMatch.datePrecision,
              visitedAt: staticMatch.visitedAt || mapped.visitedAt,
              rating: staticMatch.rating || mapped.rating,
              comment: staticMatch.comment || mapped.comment,
              updatedAt: effectiveUpdatedAt,
            };
          }
        }
        return {
          ...mapped,
          updatedAt: effectiveUpdatedAt,
        };
      });
      setVisits(dbVisits);

      const routesResult = await withTimeout(supabase
        .from("travel_routes")
        .select("id, profile_id, start_place_id, end_place_id, traveled_at, note, created_by, created_at")
        .order("created_at", { ascending: false }), 8000);
      if (routesResult.error) {
        console.warn("travel_routes is not ready yet", routesResult.error);
        setRoutes((prev) => (prev && prev.length > 0 ? prev : (initialRoutes || [])));
        setRouteMessage("轨迹表还未创建，执行 supabase/schema.sql 后可保存真实轨迹。");
      } else if (routesResult.data && routesResult.data.length > 0) {
        setRoutes(routesResult.data.map(mapRoute));
        setRouteMessage("");
      }
      setDataStatus("Supabase 已连接");
    } catch (error) {
      console.warn("Supabase fetch failed or timed out:", error);
      // 超时或失败时，完全不污染 state，继续使用已初始化好的纯净本地固化数据
      setRoutes((prev) => (prev && prev.length > 0 ? prev : (initialRoutes || [])));
      setDataStatus("Supabase 暂不可用");
    }
  };

  useEffect(() => {
    let cancelled = false;
    async function loadMaps() {
      try {
        const base = ASSET_BASE_URL;
        const [
          countriesResponse,
          statesResponse,
          citiesResponse,
          indexResponse,
        ] = await Promise.all([
          fetch(`${base}maps/countries.geojson`),
          fetch(`${base}maps/states.geojson`),
          fetch(`${base}maps/china-cities.geojson`),
          fetch(`${base}maps/place-index.json`),
        ]);
        if (
          !countriesResponse.ok ||
          !statesResponse.ok ||
          !citiesResponse.ok ||
          !indexResponse.ok
        ) {
          throw new Error("Map response was not ok");
        }
        const [countries, states, cities, placeIndex] = await Promise.all([
          countriesResponse.json(),
          statesResponse.json(),
          citiesResponse.json(),
          indexResponse.json(),
        ]);
        if (!cancelled) {
          const rawCountryPlaces = countries.features.map((feature) => normalizePlace(featureToPlace(feature)));
          const regionPlaces = states.features.map((feature) => normalizePlace(featureToPlace(feature)));
          const countryPlaces = applyChinaRegionGeometry(rawCountryPlaces, regionPlaces);
          const cityPlaces = linkChinaCityParents(
              regionPlaces,
              cities.features.map((feature) => normalizePlace(featureToPlace(feature))),
          );
          const searchIndex = linkChinaCityParents(
              regionPlaces,
              [...placeIndex.map(normalizePlace), ...SUPPLEMENTAL_PLACES.map(normalizePlace)],
          );
          setMapPlaces({
            country: countryPlaces,
            region: regionPlaces,
            city: cityPlaces,
          });
          setSearchPlaces(searchIndex);
          setMapStatus(
            `${countries.metadata?.countryCount || countries.features.length} 个国家，${states.features.length} 个中国省级单位，${cities.features.length} 个中国城市`,
          );
        }
      } catch {
        if (!cancelled) setMapStatus("真实边界未加载，使用示例边界");
      }
    }
    loadMaps();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      // 默默地在后台拉取最新的云端足迹。如果网络通畅，就会平滑同步最新的改动（如新加的卡塔尔）
      try {
        loadTravelData();
      } catch (e) {
        console.warn("Silent background load failed:", e);
      }

      try {
        const { data } = await withTimeout(supabase.auth.getSession(), 1500);
        if (data && data.session) {
          if (!cancelled) setSession(data.session);
        }
      } catch (err) {
        console.warn("supabase auth session timed out:", err);
      }
    }

    boot();
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthMessage("");
      if (nextSession) {
        loadTravelData();
      }
    });

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function checkEditor() {
      if (!session) {
        setIsEditor(false);
        return;
      }
      const { data, error } = await supabase.rpc("is_travelmap_editor");
      if (!cancelled) {
        setIsEditor(Boolean(data) && !error);
        if (error) setAuthMessage("登录成功，但暂时无法确认编辑权限。");
      }
    }

    checkEditor();
    return () => {
      cancelled = true;
    };
  }, [session]);

  const hasRoundedRef = useRef(false);

  useEffect(() => {
    if (!session || !isEditor || visits.length === 0 || hasRoundedRef.current) return;
    const needsRounding = visits.filter((v) => v.rating > 0 && (v.rating * 10) % 5 !== 0);
    if (needsRounding.length === 0) return;

    hasRoundedRef.current = true;
    console.log(`Rounding ${needsRounding.length} visits to nearest 0.5...`);

    setVisits((prev) =>
      prev.map((v) => {
        if (v.rating > 0 && (v.rating * 10) % 5 !== 0) {
          return { ...v, rating: Math.round(v.rating * 2) / 2 };
        }
        return v;
      })
    );

    (async () => {
      for (const v of needsRounding) {
        const rounded = Math.round(v.rating * 2) / 2;
        try {
          const { error } = await supabase
            .from("visits")
            .update({
              note: buildVisitNote({
                dateDisplay: v.dateDisplay,
                datePrecision: v.datePrecision,
                rating: rounded,
                comment: v.comment || "",
                text: v.note || "",
                visitDates: v.visitDates,
                transportMode: v.transportMode,
                updatedAt: v.updatedAt || new Date().toISOString(),
              }),
            })
            .eq("id", v.id);
          if (error) {
            console.error("Failed to round rating in DB:", error.message);
          }
        } catch (e) {
          console.error("Failed to round rating in DB:", e);
        }
      }
      console.log("Rating rounding complete.");
      loadTravelData();
    })();
  }, [session, isEditor, visits]);

  const cityPlaces = useMemo(
    () => searchPlaces.filter((place) => place.level === "city" && place.countryCode === "CHN"),
    [searchPlaces],
  );

  const placeLookup = useMemo(() => {
    const lookup = new Map();
    for (const place of places) lookup.set(place.id, place);
    for (const level of ["country", "region", "city"]) {
      for (const place of mapPlaces[level]) lookup.set(place.id, place);
    }
    for (const place of searchPlaces) {
      const existing = lookup.get(place.id);
      lookup.set(place.id, {
        ...existing,
        ...place,
        geometry: existing?.geometry || place.geometry,
      });
    }
    return lookup;
  }, [mapPlaces, searchPlaces]);

  const filteredVisits = useMemo(() => {
    return visits.filter((visit) => {
      const place = findPlace(visit.placeId, placeLookup);
      const chain = placeChain(visit.placeId, placeLookup);
      const country = chain.find((item) => item.level === "country");
      const text = `${formatPath(visit.placeId, placeLookup)} ${visit.note}`.toLowerCase();
      const year = visit.visitedAt ? visit.visitedAt.slice(0, 4) : "";
      const profileMatch =
        activeProfile === "all" || visit.profileId === activeProfile;
      const yearMatch = yearFilter === "all" || year === yearFilter;
      const regionMatch =
        regionFilter === "all" ||
        place?.region === regionFilter ||
        country?.region === regionFilter;
      const typeMatch = typeFilter === "all" || visit.type === typeFilter;
      const queryMatch = !query || text.includes(query.toLowerCase());
      return profileMatch && yearMatch && regionMatch && typeMatch && queryMatch;
    });
  }, [
    activeProfile,
    placeLookup,
    query,
    regionFilter,
    typeFilter,
    visits,
    yearFilter,
  ]);

  useEffect(() => {
    setQuickAddFocusRequest(null);
  }, [activeProfile, activeLevel]);

  const visitedByLevel = useMemo(() => {
    const result = new Map();
    for (const visit of filteredVisits) {
      const mapId = resolveMapIdForLevel(visit.placeId, activeLevel, placeLookup);
      if (!mapId) continue;
      const current = result.get(mapId) ?? {
        count: 0,
        profileIds: new Set(),
        visits: [],
      };
      current.count += 1;
      current.profileIds.add(visit.profileId);
      current.visits.push(visit);
      result.set(mapId, current);
    }
    return result;
  }, [activeLevel, filteredVisits, placeLookup]);

  const visitedByCountry = useMemo(() => {
    const result = new Map();
    for (const visit of filteredVisits) {
      const countryId = resolveMapIdForLevel(visit.placeId, "country", placeLookup);
      if (!countryId) continue;
      const current = result.get(countryId) ?? {
        count: 0,
        profileIds: new Set(),
        visits: [],
      };
      current.count += 1;
      current.profileIds.add(visit.profileId);
      current.visits.push(visit);
      result.set(countryId, current);
    }
    return result;
  }, [filteredVisits, placeLookup]);

  const displayPlaces = useMemo(() => {
    const loaded = mapPlaces[activeLevel];
    if (activeLevel === "city" && loaded.length > 0) {
      const { citiesByRegionId } = buildChinaRegionCityIndex(mapPlaces.region, loaded);
      const regionFallbacks = mapPlaces.region.filter(
        (place) =>
          place.countryCode === "CHN" &&
          (citiesByRegionId.get(place.id)?.length || 0) === 0,
      );
      return [...loaded, ...regionFallbacks];
    }
    return loaded.length > 0
      ? loaded
      : places.filter((place) => place.level === activeLevel);
  }, [activeLevel, mapPlaces]);

  const selectedVisits = useMemo(() => {
    const selected = findPlace(selectedPlaceId, placeLookup);
    if (!selected) return [];
    return filteredVisits.filter((visit) => {
      if (selected.level === "city") {
        return resolveMapIdForLevel(visit.placeId, "city", placeLookup) === selected.id;
      }
      return resolveMapIdForLevel(visit.placeId, selected.level, placeLookup) === selected.id;
    });
  }, [filteredVisits, placeLookup, selectedPlaceId]);

  const stats = useMemo(
    () => calculateVisitStats(filteredVisits, placeLookup),
    [filteredVisits, placeLookup],
  );

  const profileStats = useMemo(
    () =>
      appProfiles.map((profile) => ({
        profile,
        stats: calculateVisitStats(
          visits.filter((visit) => visit.profileId === profile.id),
          placeLookup,
        ),
      })),
    [appProfiles, placeLookup, visits],
  );

  const years = useMemo(
    () =>
      Array.from(new Set(visits.map((visit) => (visit.visitedAt ? visit.visitedAt.slice(0, 4) : "")).filter(Boolean))).sort(),
    [visits],
  );

  const visitedPlaceIds = useMemo(
    () => new Set(visits.map((visit) => canonicalPlaceId(visit.placeId))),
    [visits],
  );

  const visibleVisitedPlaceIds = useMemo(
    () => new Set(filteredVisits.map((visit) => canonicalPlaceId(visit.placeId))),
    [filteredVisits],
  );

  const visibleVisitedPlaces = useMemo(
    () => searchPlaces.filter((place) => visibleVisitedPlaceIds.has(canonicalPlaceId(place.id))),
    [searchPlaces, visibleVisitedPlaceIds],
  );

  const handleMapPlaceFocus = useCallback((placeId) => {
    setQuickAddFocusRequest({ placeId, token: Date.now() });
  }, []);

  const profileScopedVisits = useMemo(
    () =>
      activeProfile === "all"
        ? visits
        : visits.filter((visit) => visit.profileId === activeProfile),
    [activeProfile, visits],
  );

  const profileScopedVisitedPlaceIds = useMemo(
    () => new Set(profileScopedVisits.map((visit) => canonicalPlaceId(visit.placeId))),
    [profileScopedVisits],
  );

  const visitedCityVisits = useMemo(() => {
    const result = new Map();
    for (const visit of filteredVisits) {
      const cityId = resolveMapIdForLevel(visit.placeId, "city", placeLookup);
      if (!cityId) continue;
      const current = result.get(cityId) ?? [];
      current.push(visit);
      result.set(cityId, current);
    }
    return result;
  }, [filteredVisits, placeLookup]);

  const visitedCountries = useMemo(() => {
    const byId = new Map();
    for (const visit of filteredVisits) {
      const country = resolvePlaceForLevel(visit.placeId, "country", placeLookup);
      if (country?.id && country.id !== "ATA") byId.set(country.id, country);
    }
    return Array.from(byId.values()).sort((a, b) =>
      displayCountryName(a).localeCompare(displayCountryName(b), "zh-CN"),
    );
  }, [filteredVisits, placeLookup]);

  const visitedPlaceLists = useMemo(
    () => buildVisitedPlaceLists(filteredVisits, placeLookup),
    [filteredVisits, placeLookup],
  );

  const selectedCountryId = useMemo(
    () => resolveMapIdForLevel(selectedPlaceId, "country", placeLookup) || "CHN",
    [placeLookup, selectedPlaceId],
  );

  const selectedCountry = findPlace(selectedCountryId, placeLookup);
  const modalCountry = countryModalId ? findPlace(countryModalId, placeLookup) : null;
  const activeMapTheme =
    MAP_THEMES.find((theme) => theme.id === activeMapThemeId) ?? MAP_THEMES[0];

  const selectedCountryPlaces = useMemo(
    () =>
      searchPlaces.filter(
        (place) =>
          place.countryCode === selectedCountryId &&
          place.level !== "country",
      ),
    [searchPlaces, selectedCountryId],
  );

  const selectedCountryVisits = useMemo(
    () =>
      filteredVisits.filter(
        (visit) =>
          resolveMapIdForLevel(visit.placeId, "country", placeLookup) === selectedCountryId,
      ),
    [filteredVisits, placeLookup, selectedCountryId],
  );

  const continentSummary = useMemo(
    () => buildContinentSummary(filteredVisits, placeLookup, mapPlaces.country),
    [filteredVisits, placeLookup, mapPlaces.country],
  );

  const profileContinentSummaries = useMemo(
    () =>
      appProfiles.map((profile) => ({
        profile,
        summary: buildContinentSummary(
          visits.filter((visit) => visit.profileId === profile.id),
          placeLookup,
          mapPlaces.country,
        ),
      })),
    [appProfiles, placeLookup, mapPlaces.country, visits],
  );

  const comparisonDiffs = useMemo(() => {
    if (appProfiles.length < 2) return null;
    const [leftProfile, rightProfile] = appProfiles;
    const leftVisits = visits.filter((visit) => visit.profileId === leftProfile.id);
    const rightVisits = visits.filter((visit) => visit.profileId === rightProfile.id);
    return {
      leftLabel: leftProfile.name,
      rightLabel: rightProfile.name,
      countries: buildPlaceDifference(
        collectUniquePlacesForLevel(leftVisits, placeLookup, "country"),
        collectUniquePlacesForLevel(rightVisits, placeLookup, "country"),
      ),
      regions: buildPlaceDifference(
        collectUniquePlacesForLevel(leftVisits, placeLookup, "region"),
        collectUniquePlacesForLevel(rightVisits, placeLookup, "region"),
      ),
      cities: buildPlaceDifference(
        collectUniquePlacesForLevel(leftVisits, placeLookup, "city"),
        collectUniquePlacesForLevel(rightVisits, placeLookup, "city"),
      ),
    };
  }, [appProfiles, placeLookup, visits]);

  const generatedJourneyVisuals = useMemo(
    () => buildJourneyPoints(filteredVisits, placeLookup),
    [filteredVisits, placeLookup],
  );

  const countryGlobePoints = useMemo(
    () => buildCountryGlobePoints(filteredVisits, placeLookup),
    [filteredVisits, placeLookup],
  );

  const allCountryGlobePoints = useMemo(
    () => buildAllCountryGlobePoints(mapPlaces.country),
    [mapPlaces.country],
  );

  const journeyExtremes = useMemo(() => {
    if (activeProfile === "all") {
      const result = {};
      appProfiles.forEach((profile) => {
        const profileVisits = filteredVisits.filter((v) => v.profileId === profile.id);
        result[profile.id] = getExtremesForVisits(profileVisits, placeLookup);
      });
      return { type: "all", profiles: result };
    } else {
      return { type: "single", data: getExtremesForVisits(filteredVisits, placeLookup) };
    }
  }, [activeProfile, filteredVisits, placeLookup, appProfiles]);

  const profileScopedRoutes = useMemo(
    () =>
      activeProfile === "all"
        ? routes
        : routes.filter((route) => route.profileId === activeProfile),
    [activeProfile, routes],
  );

  const routeArcs = useMemo(
    () => buildRouteArcs(profileScopedRoutes, placeLookup),
    [placeLookup, profileScopedRoutes],
  );

  const journeyVisuals = useMemo(
    () => ({
      points: generatedJourneyVisuals.points,
      arcs: routeArcs.length > 0 ? routeArcs : generatedJourneyVisuals.arcs,
    }),
    [generatedJourneyVisuals.points, generatedJourneyVisuals.arcs, routeArcs],
  );

  const worldShapeDots = useMemo(
    () => buildWorldShapeDots(mapPlaces.country),
    [mapPlaces.country],
  );
  const [journeyVisualGateRef, isJourneyVisualsNear] = useNearViewport("900px");
  const [journeyVisualsLoaded, setJourneyVisualsLoaded] = useState(() => {
    try {
      const h = (typeof window !== "undefined" ? window.location.hash : "").toLowerCase();
      return [
        "#live-satellites",
        "#satellites",
        "#space",
        "#live-flights",
        "#live-aviation",
        "#aviation",
        "#live-cams",
        "#live-cams-section",
        "#cameras",
        "#visual-journey-section",
        "#spherical-globe-section",
        "#dot-matrix-section",
        "#journey-timeline-section",
        "#travel-notes-section",
        "#travel-ratings-section",
        "#travel-game-section",
      ].includes(h);
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (isJourneyVisualsNear) {
      setJourneyVisualsLoaded(true);
    }
  }, [isJourneyVisualsNear]);

  const [travelGameGateRef, isTravelGameNear] = useNearViewport("750px");
  const [gamesLoaded, setGamesLoaded] = useState(() => {
    try {
      const h = (typeof window !== "undefined" ? window.location.hash : "").toLowerCase();
      return ["#travel-game-section", "#game", "#guess", "#fill", "#battle"].includes(h);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (isTravelGameNear) setGamesLoaded(true);
  }, [isTravelGameNear]);

  const [liveWorldGateRef, isLiveWorldNear] = useNearViewport("750px");
  const [liveWorldLoaded, setLiveWorldLoaded] = useState(() => {
    try {
      const h = (typeof window !== "undefined" ? window.location.hash : "").toLowerCase();
      return [
        "#live-satellites",
        "#satellites",
        "#space",
        "#live-flights",
        "#live-aviation",
        "#aviation",
        "#live-cams",
        "#live-cams-section",
        "#cameras",
      ].includes(h);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (isLiveWorldNear) setLiveWorldLoaded(true);
  }, [isLiveWorldNear]);

  function changeLevel(levelId) {
    setActiveLevel(levelId);
    if (levelId === "region" || levelId === "city") {
      setSelectedPlaceId("CHN");
    }
  }

  async function uploadVisitPhotos(visitId, photoFiles = []) {
    for (const [index, file] of photoFiles.entries()) {
      const storagePath = `${session.user.id}/${visitId}/${Date.now()}-${index}-${safeStorageName(file.name)}`;
      const { error: uploadError } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(storagePath, file, {
          contentType: file.type || "application/octet-stream",
          upsert: false,
        });
      if (uploadError) throw uploadError;

      const { error: photoError } = await supabase.from("visit_photos").insert({
        visit_id: visitId,
        storage_path: storagePath,
        created_by: session.user.id,
      });
      if (photoError) throw photoError;
    }
  }

  async function saveVisit({ file, files, placeId, profileId, resetTarget, type, visitedAt }) {
    if (!session || !isEditor) {
      setAuthMessage("请先用已授权账号登录。");
      return false;
    }
    try {
      setIsSaving(true);
      setAuthMessage("");
      const targetCityId = resolveMapIdForLevel(placeId, "city", placeLookup) || canonicalPlaceId(placeId);
      const duplicateVisit = visits.find(
        (visit) =>
          visit.profileId === profileId &&
          (resolveMapIdForLevel(visit.placeId, "city", placeLookup) || canonicalPlaceId(visit.placeId)) === targetCityId,
      );
      if (duplicateVisit) {
        const normalizedDate = normalizeVisitDateInput(visitedAt);
        const existingDates = duplicateVisit.visitDates?.length
          ? duplicateVisit.visitDates
          : duplicateVisit.dateDisplay
          ? [duplicateVisit.dateDisplay]
          : [];
        if (normalizedDate.display && !existingDates.includes(normalizedDate.display)) {
          const newDates = [...existingDates, normalizedDate.display];
          const { error: updateError } = await supabase
            .from("visits")
            .update({
              visited_at: normalizedDate.dbDate || duplicateVisit.visitedAt,
              trip_type: type || duplicateVisit.type || "旅行",
              note: buildVisitNote({
                dateDisplay: normalizedDate.display,
                datePrecision: normalizedDate.precision,
                rating: duplicateVisit.rating,
                text: duplicateVisit.note || "",
                comment: duplicateVisit.comment || "",
                visitDates: newDates,
              }),
            })
            .eq("id", duplicateVisit.id);
          if (updateError) throw updateError;
          await loadTravelData();
          const canonicalId = canonicalPlaceId(placeId);
          setRecentInteractions((prev) => [canonicalId, ...prev.filter((id) => id !== canonicalId)]);
          setAuthMessage(`已为该地点追加新到访时间：${normalizedDate.display}`);
          resetTarget?.reset?.();
          return true;
        } else {
          openVisitEditor(placeId);
          setAuthMessage("该地点已添加过，已打开双栏编辑窗口。");
          return false;
        }
      }
      const normalizedDate = normalizeVisitDateInput(visitedAt);
      const visitDates = normalizedDate.display ? [normalizedDate.display] : [];
      const { data: createdVisit, error: visitError } = await supabase
        .from("visits")
        .insert({
          profile_id: profileId,
          place_id: placeId,
          visited_at: normalizedDate.dbDate,
          trip_type: type || "旅行",
          note: buildVisitNote({
            dateDisplay: normalizedDate.display,
            datePrecision: normalizedDate.precision,
            visitDates,
          }),
          created_by: session.user.id,
        })
        .select("id")
        .single();

      if (visitError) throw visitError;

      const photoFiles = files?.length ? files : file && file.size ? [file] : [];
      await uploadVisitPhotos(createdVisit.id, photoFiles);

      await loadTravelData();
      const canonicalId = canonicalPlaceId(placeId);
      setRecentInteractions((prev) => [canonicalId, ...prev.filter((id) => id !== canonicalId)]);
      setSelectedPlaceId(resolveMapIdForLevel(placeId, activeLevel, placeLookup) || placeId);
      setAuthMessage("已保存到 Supabase。");
      resetTarget?.reset?.();
      return true;
    } catch (error) {
      console.error(error);
      setAuthMessage(`保存失败：${error.message}`);
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function addVisit(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    await saveVisit({
      file: form.get("photo"),
      files: getPhotoFilesFromForm(formElement),
      placeId: form.get("placeId"),
      profileId: form.get("profileId"),
      resetTarget: formElement,
      type: form.get("type"),
      visitedAt: form.get("visitedAt"),
    });
  }

  async function addPlace(place, options = {}) {
    const targetProfile =
      options.profileId ||
      (activeProfile !== "all" ? activeProfile : "all");

    if (targetProfile === "all" || targetProfile === "both") {
      const p1 = appProfiles[0]?.id || "person-a";
      const p2 = appProfiles[1]?.id || "person-b";
      const ok1 = await saveVisit({
        placeId: place.id,
        profileId: p1,
        type: options.type || "旅行",
        visitedAt: options.visitedAt || "",
      });
      const ok2 = await saveVisit({
        placeId: place.id,
        profileId: p2,
        type: options.type || "旅行",
        visitedAt: options.visitedAt || "",
      });
      return ok1 || ok2;
    }
    return saveVisit({
      placeId: place.id,
      profileId: targetProfile,
      type: options.type || "旅行",
      visitedAt: options.visitedAt || "",
    });
  }

  async function saveDualVisit({ placeId, xiaoData, tangData, files }) {
    if (!session || !isEditor) {
      setEditMessage("请先用已授权账号登录。");
      return false;
    }
    try {
      setIsSaving(true);
      setEditMessage("");

      const canonicalId = canonicalPlaceId(placeId);
      const xiaoProfile = appProfiles.find((p) => p.id === "person-a") || appProfiles[0] || { id: "person-a" };
      const tangProfile = appProfiles.find((p) => p.id === "person-b") || appProfiles[1] || { id: "person-b" };

      const existingXiao = visits.find((v) => v.profileId === xiaoProfile.id && canonicalPlaceId(v.placeId) === canonicalId);
      const existingTang = visits.find((v) => v.profileId === tangProfile.id && canonicalPlaceId(v.placeId) === canonicalId);

      const processProfile = async (profileId, data, existing) => {
        if (!data || !data.enabled) {
          if (existing) {
            const { error } = await supabase.from("visits").delete().eq("id", existing.id);
            if (error) throw error;
          }
          return null;
        }

        const cleanDates = (data.dates || []).map((d) => String(d || "").trim()).filter(Boolean);
        const latestDate = cleanDates[cleanDates.length - 1] || "";
        const normDate = normalizeVisitDateInput(latestDate);
        const nowIso = new Date().toISOString();
        const notePayload = buildVisitNote({
          dateDisplay: normDate.display,
          datePrecision: normDate.precision,
          rating: data.rating,
          text: data.note || (existing?.note || ""),
          comment: data.comment || "",
          visitDates: cleanDates,
          transportMode: existing?.transportMode || "",
          updatedAt: nowIso,
        });

        if (existing) {
          const { error } = await supabase
            .from("visits")
            .update({
              visited_at: normDate.dbDate,
              trip_type: data.type || "旅行",
              note: notePayload,
            })
            .eq("id", existing.id);
          if (error) throw error;
          return existing.id;
        } else {
          const { data: created, error } = await supabase
            .from("visits")
            .insert({
              profile_id: profileId,
              place_id: placeId,
              visited_at: normDate.dbDate,
              trip_type: data.type || "旅行",
              note: notePayload,
              created_by: session.user.id,
            })
            .select("id")
            .single();
          if (error) throw error;
          return created.id;
        }
      };

      const xiaoVisitId = await processProfile(xiaoProfile.id, xiaoData, existingXiao);
      const tangVisitId = await processProfile(tangProfile.id, tangData, existingTang);

      const targetVisitId = xiaoVisitId || tangVisitId;
      if (files?.length && targetVisitId) {
        await uploadVisitPhotos(targetVisitId, files);
      }

      const nowIso = new Date().toISOString();
      setVisits((prev) =>
        prev.map((v) =>
          canonicalPlaceId(v.placeId) === canonicalId
            ? { ...v, updatedAt: nowIso }
            : v
        )
      );
      setRecentInteractions((prev) => [canonicalId, ...prev.filter((id) => id !== canonicalId)]);
      await loadTravelData();
      setRecentInteractions((prev) => [canonicalId, ...prev.filter((id) => id !== canonicalId)]);
      setEditMessage("足迹已更新。");
      return true;
    } catch (error) {
      console.error(error);
      setEditMessage(`保存失败：${error.message}`);
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteVisit(visitId) {
    if (!session || !isEditor) {
      setAuthMessage("请先用已授权账号登录。");
      return false;
    }
    const ok = window.confirm("确认删除这条足迹记录吗？");
    if (!ok) return false;
    try {
      setIsSaving(true);
      const { error } = await supabase.from("visits").delete().eq("id", visitId);
      if (error) throw error;
      await loadTravelData();
      setAuthMessage("已删除。");
      return true;
    } catch (error) {
      console.error(error);
      setAuthMessage(`删除失败：${error.message}`);
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function updateVisit(visitId, { file, files, rating, comment, type, visitedAt }) {
    if (!session || !isEditor) {
      setEditMessage("请先用已授权账号登录。");
      return false;
    }
    try {
      setIsSaving(true);
      setEditMessage("");
      const normalizedDate = normalizeVisitDateInput(visitedAt);
      const oldVisit = visits.find((v) => v.id === visitId);
      const targetComment = comment !== undefined ? comment : (oldVisit?.comment || "");
      const nowIso = new Date().toISOString();
      const { error: updateError } = await supabase
        .from("visits")
        .update({
          visited_at: normalizedDate.dbDate,
          trip_type: type || "旅行",
          note: buildVisitNote({
            dateDisplay: normalizedDate.display,
            datePrecision: normalizedDate.precision,
            rating,
            text: oldVisit?.note || "",
            comment: targetComment,
            visitDates: oldVisit?.visitDates || [],
            updatedAt: nowIso,
          }),
        })
        .eq("id", visitId);

      if (updateError) throw updateError;

      const photoFiles = files?.length ? files : file && file.size ? [file] : [];
      await uploadVisitPhotos(visitId, photoFiles);

      if (oldVisit) {
        const canonicalId = canonicalPlaceId(oldVisit.placeId);
        setVisits((prev) =>
          prev.map((v) =>
            canonicalPlaceId(v.placeId) === canonicalId
              ? { ...v, updatedAt: nowIso }
              : v
          )
        );
        setRecentInteractions((prev) => [canonicalId, ...prev.filter((id) => id !== canonicalId)]);
      }
      await loadTravelData();
      if (oldVisit) {
        const canonicalId = canonicalPlaceId(oldVisit.placeId);
        setRecentInteractions((prev) => [canonicalId, ...prev.filter((id) => id !== canonicalId)]);
      }
      setEditMessage("已更新足迹。");
      return true;
    } catch (error) {
      console.error(error);
      setEditMessage(`更新失败：${error.message}`);
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function updateVisitRatings(visitIds, newRating, newComment) {
    if (!session || !isEditor) return false;
    const normalizedRating = Math.max(0, Math.min(10, Number(newRating) || 0));
    const nowIso = new Date().toISOString();

    setVisits((prev) =>
      prev.map((v) =>
        visitIds.includes(v.id)
          ? {
              ...v,
              rating: normalizedRating,
              comment: newComment !== undefined ? newComment : (v.comment || ""),
              updatedAt: nowIso,
            }
          : v,
      ),
    );

    const targetPlaceIds = visits
      .filter((v) => visitIds.includes(v.id))
      .map((v) => canonicalPlaceId(v.placeId));

    if (targetPlaceIds.length > 0) {
      setRecentInteractions((prev) => {
        const next = [...prev];
        targetPlaceIds.forEach((pId) => {
          const idx = next.indexOf(pId);
          if (idx !== -1) next.splice(idx, 1);
          next.unshift(pId);
        });
        return next;
      });
    }

    try {
      for (const id of visitIds) {
        const oldVisit = visits.find((v) => v.id === id);
        if (!oldVisit) continue;
        const targetComment = newComment !== undefined ? newComment : (oldVisit.comment || "");
        await supabase
          .from("visits")
          .update({
            note: buildVisitNote({
              dateDisplay: oldVisit.dateDisplay,
              datePrecision: oldVisit.datePrecision,
              rating: normalizedRating,
              text: oldVisit.note || "",
              comment: targetComment,
              visitDates: oldVisit.visitDates || [],
              updatedAt: nowIso,
            }),
          })
          .eq("id", id);
      }
      return true;
    } catch (error) {
      console.error("Failed to batch update ratings:", error);
      return false;
    }
  }

  async function saveRoute({ endPlaceId, id, profileId, startPlaceId, transportMode, traveledAt }) {
    if (!session || !isEditor) {
      setRouteMessage("请先用已授权账号登录后再保存轨迹。");
      return false;
    }
    if (!profileId || !startPlaceId || !endPlaceId) {
      setRouteMessage("请选择人物、起点和终点。");
      return false;
    }
    if (canonicalPlaceId(startPlaceId) === canonicalPlaceId(endPlaceId)) {
      setRouteMessage("起点和终点不能是同一个地点。");
      return false;
    }
    try {
      setIsSaving(true);
      setRouteMessage("");
      const normalizedDate = normalizeVisitDateInput(traveledAt);
      const payload = {
        profile_id: profileId,
        start_place_id: startPlaceId,
        end_place_id: endPlaceId,
        traveled_at: normalizedDate.dbDate,
        note: buildVisitNote({
          dateDisplay: normalizedDate.display,
          datePrecision: normalizedDate.precision,
          transportMode,
        }),
        created_by: session.user.id,
      };
      const result = id
        ? await supabase.from("travel_routes").update(payload).eq("id", id)
        : await supabase.from("travel_routes").insert(payload);
      if (result.error) throw result.error;
      await loadTravelData();
      setRouteMessage(id ? "轨迹已更新。" : "轨迹已保存。");
      return true;
    } catch (error) {
      console.error(error);
      setRouteMessage(`轨迹保存失败：${error.message}`);
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteRoute(routeId) {
    if (!session || !isEditor) {
      setRouteMessage("请先用已授权账号登录后再删除轨迹。");
      return false;
    }
    const ok = window.confirm("确认删除这条轨迹吗？");
    if (!ok) return false;
    try {
      setIsSaving(true);
      setRouteMessage("");
      const { error } = await supabase.from("travel_routes").delete().eq("id", routeId);
      if (error) throw error;
      await loadTravelData();
      setRouteMessage("轨迹已删除。");
      return true;
    } catch (error) {
      console.error(error);
      setRouteMessage(`轨迹删除失败：${error.message}`);
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function signIn(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setAuthMessage("正在登录");
    const { error } = await supabase.auth.signInWithPassword({
      email: form.get("email"),
      password: form.get("password"),
    });
    setAuthMessage(error ? `登录失败：${error.message}` : "登录成功。");
  }

  async function signOut() {
    await supabase.auth.signOut();
    setAuthMessage("已退出登录。");
  }

  async function updateProfileNames(nextNames) {
    if (!session || !isEditor) {
      setProfileSettingsMessage("请先登录有编辑权限的账号。");
      return false;
    }
    const cleanedNames = nextNames.map((name) => name.trim());
    if (cleanedNames.some((name) => !name)) {
      setProfileSettingsMessage("两个人的名字都不能为空。");
      return false;
    }
    try {
      setIsSaving(true);
      setProfileSettingsMessage("");
      const orderedProfiles = sortProfilesStable(appProfiles);
      const results = await Promise.all(
        orderedProfiles.map((profile, index) =>
          supabase
            .from("travel_profiles")
            .update({ display_name: cleanedNames[index] })
            .eq("id", profile.id),
        ),
      );
      const error = results.find((result) => result.error)?.error;
      if (error) throw error;
      await loadTravelData();
      setProfileSettingsMessage("名字已保存。");
      return true;
    } catch (error) {
      console.error(error);
      setProfileSettingsMessage(`保存失败：${error.message}`);
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  function scrollToPageSection(rawSectionId, options = {}) {
    const { instant = false } = options || {};
    const sectionId =
      rawSectionId === "live-flights-section" ? "live-cams-section" : rawSectionId;

    if (hashScrollCleanupRef.current) {
      hashScrollCleanupRef.current();
      hashScrollCleanupRef.current = null;
    }

    if (sectionId === "map-section") {
      window.scrollTo({ top: 0, behavior: instant ? "auto" : "smooth" });
      return;
    }

    const isVisualSection =
      sectionId === "travel-notes-section" ||
      sectionId === "visual-journey-section" ||
      sectionId === "spherical-globe-section" ||
      sectionId === "dot-matrix-section" ||
      sectionId === "journey-timeline-section" ||
      sectionId === "travel-ratings-section" ||
      sectionId === "travel-game-section" ||
      sectionId === "live-cams-section";

    const didTriggerLazyVisuals = Boolean(isVisualSection && !journeyVisualsLoaded);
    if (didTriggerLazyVisuals) {
      setJourneyVisualsLoaded(true);
    }
    if (sectionId === "travel-game-section") {
      setGamesLoaded(true);
    }
    if (sectionId === "live-cams-section") {
      setLiveWorldLoaded(true);
    }

    const offset = 102;
    let cancelled = false;
    let initialScrollTimer = null;
    let initialRaf = null;
    let intervalId = null;
    let expireTimer = null;
    let resizeObserver = null;
    const startTime = Date.now();
    // 平滑滚动期间避免与原生滚动动画抢控制权，初始定位或动画完成后遇到异步高度变化（如游记/图片/图表撑开）则立刻纠正锁定
    const settleStartAfter = instant ? 0 : (didTriggerLazyVisuals ? 850 : 650);

    const alignTarget = (behavior = "auto") => {
      if (cancelled) return;
      const target = document.getElementById(sectionId);
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (behavior === "auto" && Math.abs(rect.top - offset) <= 5) return;
      const top = Math.max(0, rect.top + window.scrollY - offset);
      window.scrollTo({ top, behavior });
    };

    const cleanup = () => {
      if (cancelled) return;
      cancelled = true;
      if (initialRaf) cancelAnimationFrame(initialRaf);
      if (initialScrollTimer) clearTimeout(initialScrollTimer);
      if (intervalId) clearInterval(intervalId);
      if (expireTimer) clearTimeout(expireTimer);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener("wheel", onUserInteract);
      window.removeEventListener("touchstart", onUserInteract);
      window.removeEventListener("keydown", onKeyInteract);
      if (hashScrollCleanupRef.current === cleanup) {
        hashScrollCleanupRef.current = null;
      }
    };

    const onUserInteract = () => cleanup();
    const onKeyInteract = (e) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) {
        cleanup();
      }
    };

    window.addEventListener("wheel", onUserInteract, { passive: true });
    window.addEventListener("touchstart", onUserInteract, { passive: true });
    window.addEventListener("keydown", onKeyInteract);

    const initialDelay = didTriggerLazyVisuals ? 140 : 0;
    initialScrollTimer = setTimeout(() => {
      if (cancelled) return;
      initialRaf = requestAnimationFrame(() => {
        alignTarget(instant ? "auto" : "smooth");
      });
    }, initialDelay);

    if (typeof ResizeObserver !== "undefined" && document.body) {
      resizeObserver = new ResizeObserver(() => {
        if (cancelled) return;
        if (Date.now() - startTime < settleStartAfter) return;
        alignTarget("auto");
      });
      resizeObserver.observe(document.body);
    }

    intervalId = setInterval(() => {
      if (cancelled) return;
      if (Date.now() - startTime < settleStartAfter) return;
      alignTarget("auto");
    }, 180);

    expireTimer = setTimeout(cleanup, 3000);
    hashScrollCleanupRef.current = cleanup;
  }

  function getProfileAccentColor(profile) {
    const name = (profile.name || "").toLowerCase();
    if (name === "xiao") return "#2563eb"; // Blue
    if (name === "tang") return "#db2777"; // Pink
    return profile.color || "#64748b";
  }

  function renderProfileTableCellCity(cityInfo, profile) {
    const isXiao = (profile.name || "").toLowerCase() === "xiao";
    const isTang = (profile.name || "").toLowerCase() === "tang";
    const badgeClass = isXiao ? "xiao" : (isTang ? "tang" : "");
    const accentColor = isXiao ? "#2563eb" : (isTang ? "#db2777" : profile.color);

    if (!cityInfo) {
      return (
        <div className="extreme-cell-city-info" key={profile.id}>
          <span className="place-name">
            <span className={`profile-pill-badge ${badgeClass}`} style={{ backgroundColor: accentColor }}>{profile.name}</span>
            <span className="no-record">暂无记录</span>
          </span>
        </div>
      );
    }

    return (
      <div className="extreme-cell-city-info" key={profile.id}>
        <span className="place-name">
          <span className={`profile-pill-badge ${badgeClass}`} style={{ backgroundColor: accentColor }}>{profile.name}</span>
          <FlagIcon place={cityInfo.place} />
          {displayCountryName(resolvePlaceForLevel(cityInfo.place.id, "country", placeLookup))} · {displayPlaceName(cityInfo.place)}
        </span>
        <span className="coordinates">
          {formatCoordinate(cityInfo.lat, cityInfo.lng)}
        </span>
      </div>
    );
  }

  return (
    <main className="app-shell">
      <style dangerouslySetInnerHTML={{ __html: dynamicCss }} />
      <LeftSidebarNav
        scrollToPageSection={scrollToPageSection}
        activeLevel={activeLevel}
        changeLevel={changeLevel}
        activeProfile={activeProfile}
        setActiveProfile={setActiveProfile}
        activeMapThemeId={activeMapThemeId}
        setActiveMapThemeId={setActiveMapThemeId}
        themes={ORDERED_MAP_THEMES}
        profiles={appProfiles}
        activeGameTab={activeGameTab}
        setActiveGameTab={setActiveGameTab}
        activeLiveTab={activeLiveTab}
        setActiveLiveTab={setActiveLiveTab}
      />
      <header className="topbar">
        <div className="prophet-brand">
          <span className="prophet-brand-icon" aria-hidden="true">
            <img src={`${ASSET_BASE_URL}brand/travelmap-icon.png`} alt="" />
          </span>
          <div>
            <h1>足迹地图</h1>
            <p className="eyebrow">TravelMap X</p>
          </div>
        </div>
        <nav className="prophet-nav" aria-label="页面导航" ref={topNavRef}>
          <button
            className="is-nav-active"
            data-nav-sections="map-section"
            onClick={() => scrollToPageSection("map-section")}
            type="button"
          >
            地图
          </button>
          <div className="prophet-dropdown-nav">
            <button
              data-nav-sections="country-gallery-section,province-gallery-section"
              onClick={() => scrollToPageSection("country-gallery-section")}
              type="button"
            >
              图鉴
            </button>
            <div className="prophet-dropdown-menu">
              <button onClick={() => scrollToPageSection("country-gallery-section")} type="button">
                国家图鉴
              </button>
              <button onClick={() => scrollToPageSection("province-gallery-section")} type="button">
                省份图鉴
              </button>
            </div>
          </div>
          <button
            data-nav-sections="overview-section"
            onClick={() => scrollToPageSection("overview-section")}
            type="button"
          >
            统计数据
          </button>
          <div className="prophet-dropdown-nav">
            <button
              data-nav-sections="visual-journey-section"
              onClick={() => scrollToPageSection("visual-journey-section")}
              type="button"
            >
              足迹可视化
            </button>
            <div className="prophet-dropdown-menu">
              <button onClick={() => scrollToPageSection("spherical-globe-section")} type="button">
                球形足迹
              </button>
              <button onClick={() => scrollToPageSection("dot-matrix-section")} type="button">
                点阵轨迹
              </button>
              <button onClick={() => scrollToPageSection("journey-timeline-section")} type="button">
                时间线
              </button>
            </div>
          </div>
          <button
            data-nav-sections="travel-notes-section"
            onClick={() => scrollToPageSection("travel-notes-section")}
            type="button"
          >
            旅行记录
          </button>
          <button
            data-nav-sections="travel-ratings-section"
            onClick={() => scrollToPageSection("travel-ratings-section")}
            type="button"
          >
            评分
          </button>
          <div className="prophet-dropdown-nav">
            <button
              data-nav-sections="travel-game-section"
              onClick={() => scrollToPageSection("travel-game-section")}
              type="button"
            >
              地图游戏
            </button>
            <div className="prophet-dropdown-menu">
              <button
                type="button"
                onClick={() => {
                  setActiveGameTab("guess");
                  scrollToPageSection("travel-game-section");
                }}
              >
                实景图寻
              </button>
              <button
                type="button"
                onClick={() => {
                  setGamesLoaded(true);
                  setActiveGameTab("wikimedia");
                  scrollToPageSection("travel-game-section");
                }}
              >
                Wikimedia 图寻
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveGameTab("fill");
                  scrollToPageSection("travel-game-section");
                }}
              >
                地图盲填
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveGameTab("battle");
                  scrollToPageSection("travel-game-section");
                }}
              >
                实时对战
              </button>
            </div>
          </div>
          <div className="prophet-dropdown-nav">
            <button
              data-nav-sections="live-cams-section"
              onClick={() => scrollToPageSection("live-cams-section")}
              type="button"
            >
              实时地球
            </button>
            <div className="prophet-dropdown-menu">
              <button
                type="button"
                onClick={() => {
                  setActiveLiveTab("cameras");
                  scrollToPageSection("live-cams-section");
                }}
              >
                全球实时摄像头
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveLiveTab("aviation");
                  scrollToPageSection("live-cams-section");
                }}
              >
                全球实时航班
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveLiveTab("satellites");
                  scrollToPageSection("live-cams-section");
                }}
              >
                全球实时卫星
              </button>
            </div>
          </div>
          <div className="prophet-theme-nav">
            <button type="button">地图主题</button>
            <MapThemePicker
              activeThemeId={activeMapThemeId}
              onChange={setActiveMapThemeId}
              themes={ORDERED_MAP_THEMES}
              variant="nav"
            />
          </div>
        </nav>
        
        <div className="topbar-right-controls">
          <div className="status-strip prophet-status"
            aria-label="项目状态"
            onClick={() => setAuthPanelOpen(true)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") setAuthPanelOpen(true);
            }}
            role="button"
            tabIndex={0}
          >
            <span className={session ? "db-connected" : "db-disconnected"}>
              <Database size={16} /> {session ? "数据库已连接" : "未登录"}
            </span>
          </div>
        </div>
      </header>

      <section className="control-band" aria-label="地图控制">
        <div className="segmented">
          {profileFilters.map((profile) => (
            <button
              className={activeProfile === profile.id ? "active" : ""}
              key={profile.id}
              onClick={() => setActiveProfile(profile.id)}
              type="button"
            >
              {profile.id === "all" ? <Users size={16} /> : <User size={16} />}
              {profile.label}
            </button>
          ))}
        </div>
        <div className="segmented">
          {placeLevels.map((level) => {
            const LevelIcon = level.id === "country" ? Globe2 : level.id === "city" ? MapPinned : Layers3;
            return (
              <button
                className={activeLevel === level.id ? "active" : ""}
                key={level.id}
                onClick={() => changeLevel(level.id)}
                title={level.description}
                type="button"
              >
                <LevelIcon size={16} />
                {level.label}
              </button>
            );
          })}
        </div>
      </section>

      <section className="metric-grid three" aria-label="统计数据">
        {activeProfile === "all" ? (
          <>
            <ComparisonMetric
              icon={<Globe2 />}
              label="去过国家"
              popover={comparisonDiffs && <ComparisonDiffPopover diff={comparisonDiffs.countries} leftLabel={comparisonDiffs.leftLabel} rightLabel={comparisonDiffs.rightLabel} type="country" />}
              rows={profileStats.map((item) => ({ label: item.profile.name, value: item.stats.countries }))}
            />
            <ComparisonMetric
              icon={<Layers3 />}
              label="去过中国省州"
              popover={comparisonDiffs && <ComparisonDiffPopover diff={comparisonDiffs.regions} leftLabel={comparisonDiffs.leftLabel} rightLabel={comparisonDiffs.rightLabel} type="text" />}
              rows={profileStats.map((item) => ({ label: item.profile.name, value: item.stats.regions }))}
            />
            <ComparisonMetric
              icon={<MapPinned />}
              label="去过城市"
              popover={comparisonDiffs && <ComparisonDiffPopover diff={comparisonDiffs.cities} leftLabel={comparisonDiffs.leftLabel} rightLabel={comparisonDiffs.rightLabel} type="text" />}
              rows={profileStats.map((item) => ({ label: item.profile.name, value: item.stats.cities, detail: `国内 / 国际 ${item.stats.domesticCities} / ${item.stats.internationalCities}` }))}
            />
          </>
        ) : (
          <>
            <Metric
              icon={<Globe2 />}
              label="去过国家"
              popover={
                visitedCountries.length > 0 && (
                  <div className="metric-flag-popover">
                    {visitedCountries.map((country) => (
                      <span key={country.id} title={displayCountryName(country)}>
                        <FlagIcon place={country} />
                      </span>
                    ))}
                  </div>
                )
              }
              value={stats.countries}
            />
            <Metric
              icon={<Layers3 />}
              label="去过中国省州"
              popover={
                <VisitedPlacesPopover
                  groups={[{ title: "已去省州", items: visitedPlaceLists.regions }]}
                />
              }
              popoverVariant="list"
              value={stats.regions}
            />
            <Metric
              detail={`国内 / 国际 ${stats.domesticCities} / ${stats.internationalCities}`}
              icon={<MapPinned />}
              label="去过城市"
              popover={
                <VisitedPlacesPopover
                  groups={[
                    { title: "国内城市", items: visitedPlaceLists.domesticCities },
                    { title: "国际城市", items: visitedPlaceLists.internationalCities },
                  ]}
                />
              }
              popoverVariant="list"
              value={stats.cities}
            />
          </>
        )}
      </section>



      <section className="workspace" id="map-section">
        <QuickAddDock
          activeProfile={activeProfile}
          addPlace={addPlace}
          authMessage={authMessage}
          isEditor={isEditor}
          isSaving={isSaving}
          onEditVisit={openVisitEditor}
          onSignIn={signIn}
          onSignOut={signOut}
          profiles={appProfiles}
          searchPlaces={searchPlaces}
          session={session}
          visitedPlaceIds={profileScopedVisitedPlaceIds}
          visits={profileScopedVisits}
          allVisits={visits}
          onDeleteVisit={deleteVisit}
          focusRequest={quickAddFocusRequest}
          onFocusConsumed={() => setQuickAddFocusRequest(null)}
          recentInteractions={recentInteractions}
          onSelectProfile={setActiveProfile}
        />
        <MapView
          activeLevel={activeLevel}
          activeProfile={activeProfile}
          countryPlaces={mapPlaces.country}
          displayPlaces={displayPlaces}
          mapStatus={mapStatus}
          mapTheme={activeMapTheme}
          mapThemes={ORDERED_MAP_THEMES}
          placeLookup={placeLookup}
          profiles={appProfiles}
          regionPlaces={mapPlaces.region}
          selectedPlaceId={selectedPlaceId}
          setSelectedPlaceId={setSelectedPlaceId}
          setMapThemeId={setActiveMapThemeId}
          onCountryOpen={setCountryModalId}
          visitedByLevel={visitedByLevel}
          visitedByCountry={visitedByCountry}
          visitedCityVisits={visitedCityVisits}
          visitedPlaces={visibleVisitedPlaces}
          onPlaceFocus={handleMapPlaceFocus}
          mapTileSource={mapTileSource}
          mapFocusTarget={mapFocusTarget}
        />
      </section>

      {/* 极点统计长展示框 */}
      <section className="journey-extremes-panel" id="extremes-section" aria-label="足迹四极统计">
        <div className="extremes-header-container">
          <div className="extremes-header">
            <p className="eyebrow">Extremes</p>
            <h3>足迹四极</h3>
          </div>
        </div>
        <div 
          className="extremes-table-layout"
          style={{ gridTemplateRows: activeProfile === "all" ? "38px 54px 54px" : "38px 54px" }}
        >
          {/* Left Column Labels (Xiao / Tang) */}
          {(activeProfile === "all" ? appProfiles : appProfiles.filter(p => p.id === activeProfile)).map((profile, index) => {
            const accentColor = getProfileAccentColor(profile);
            const isXiao = (profile.name || "").toLowerCase() === "xiao";
            const isTang = (profile.name || "").toLowerCase() === "tang";
            const profileClass = isXiao ? "xiao" : (isTang ? "tang" : "");
            
            // In dynamic alignment: row 2 and row 3 are Xiao and Tang respectively (desktop)
            const gridRow = index + 2; 

            return (
              <div 
                className={`profile-row-label ${profileClass}`} 
                key={profile.id}
                style={{ gridColumn: 1, gridRow }}
              >
                <span className={`profile-row-dot ${profileClass}`} style={{ backgroundColor: accentColor }} />
                <span>{profile.name}</span>
                <span className={`profile-row-bar ${profileClass}`} style={{ backgroundColor: accentColor }} />
              </div>
            );
          })}

          {/* Unified Column Cards */}
          {/* Card 1: 最北 */}
          <div className="extreme-column-card north" style={{ gridColumn: 2, gridRow: activeProfile === "all" ? "1 / span 3" : "1 / span 2" }}>
            <div className="column-card-header north">
              <span className="direction-badge north">N</span>
              <h4>最北 · Northernmost</h4>
            </div>
            {(activeProfile === "all" ? appProfiles : appProfiles.filter(p => p.id === activeProfile)).map((profile) => {
              const extremes = activeProfile === "all" 
                ? journeyExtremes.profiles[profile.id] || {} 
                : journeyExtremes.data;
              return (
                <div className="column-card-data-row" key={profile.id}>
                  {renderProfileTableCellCity(extremes.north?.city, profile)}
                </div>
              );
            })}
          </div>

          {/* Card 2: 最南 */}
          <div className="extreme-column-card south" style={{ gridColumn: 3, gridRow: activeProfile === "all" ? "1 / span 3" : "1 / span 2" }}>
            <div className="column-card-header south">
              <span className="direction-badge south">S</span>
              <h4>最南 · Southernmost</h4>
            </div>
            {(activeProfile === "all" ? appProfiles : appProfiles.filter(p => p.id === activeProfile)).map((profile) => {
              const extremes = activeProfile === "all" 
                ? journeyExtremes.profiles[profile.id] || {} 
                : journeyExtremes.data;
              return (
                <div className="column-card-data-row" key={profile.id}>
                  {renderProfileTableCellCity(extremes.south?.city, profile)}
                </div>
              );
            })}
          </div>

          {/* Card 3: 最东 */}
          <div className="extreme-column-card east" style={{ gridColumn: 4, gridRow: activeProfile === "all" ? "1 / span 3" : "1 / span 2" }}>
            <div className="column-card-header east">
              <span className="direction-badge east">E</span>
              <h4>最东 · Easternmost</h4>
            </div>
            {(activeProfile === "all" ? appProfiles : appProfiles.filter(p => p.id === activeProfile)).map((profile) => {
              const extremes = activeProfile === "all" 
                ? journeyExtremes.profiles[profile.id] || {} 
                : journeyExtremes.data;
              return (
                <div className="column-card-data-row" key={profile.id}>
                  {renderProfileTableCellCity(extremes.east?.city, profile)}
                </div>
              );
            })}
          </div>

          {/* Card 4: 最西 */}
          <div className="extreme-column-card west" style={{ gridColumn: 5, gridRow: activeProfile === "all" ? "1 / span 3" : "1 / span 2" }}>
            <div className="column-card-header west">
              <span className="direction-badge west">W</span>
              <h4>最西 · Westernmost</h4>
            </div>
            {(activeProfile === "all" ? appProfiles : appProfiles.filter(p => p.id === activeProfile)).map((profile) => {
              const extremes = activeProfile === "all" 
                ? journeyExtremes.profiles[profile.id] || {} 
                : journeyExtremes.data;
              return (
                <div className="column-card-data-row" key={profile.id}>
                  {renderProfileTableCellCity(extremes.west?.city, profile)}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {modalCountry && (
        <CountryModal
          key={modalCountry.id}
          activeProfile={activeProfile}
          addPlace={addPlace}
          authMessage={authMessage}
          cityPlaces={mapPlaces.city}
          country={modalCountry}
          countryPlaces={searchPlaces.filter(
            (place) => place.countryCode === modalCountry.id && place.level !== "country",
          )}
          isEditor={isEditor}
          isSaving={isSaving}
          onEditVisit={openVisitEditor}
          onClose={() => {
            setCountryModalId(null);
            setQuickAddFocusRequest(null);
          }}
          onDeleteVisit={deleteVisit}
            profiles={appProfiles}
          regionPlaces={mapPlaces.region}
          placeLookup={placeLookup}
          session={session}
          visits={filteredVisits.filter(
            (visit) =>
              resolveMapIdForLevel(visit.placeId, "country", placeLookup) === modalCountry.id,
          )}
          visitedPlaceIds={visitedPlaceIds}
          visitedByLevel={visitedByLevel}
          mapTileSource={mapTileSource}
          recentInteractions={recentInteractions}
        />
      )}

      <CountryGallery continentSummary={continentSummary} countryPlaces={mapPlaces.country} />

      <ProvinceGallery regionPlaces={mapPlaces.region} filteredVisits={filteredVisits} placeLookup={placeLookup} />

      <TravelOverview
        activeProfile={activeProfile}
        continentSummary={continentSummary}
        placeLookup={placeLookup}
        profileSummaries={profileContinentSummaries}
      />
      <div
        className={`journey-visual-gate ${journeyVisualsLoaded ? "active" : "idle"}`}
        id="visual-journey-section"
        ref={journeyVisualGateRef}
      >
        {journeyVisualsLoaded ? (
          <JourneyVisuals
            activeProfile={activeProfile}
            arcs={journeyVisuals.arcs}
            allCountryPoints={allCountryGlobePoints}
            countryPoints={countryGlobePoints}
            isEditor={isEditor}
            isSaving={isSaving}
            onDeleteRoute={deleteRoute}
            onSaveRoute={saveRoute}
            points={journeyVisuals.points}
            profiles={appProfiles}
            routeMessage={routeMessage}
            routes={profileScopedRoutes}
            searchPlaces={searchPlaces}
            session={session}
            visits={visits}
            worldDots={worldShapeDots}
            placeLookup={placeLookup}
            onSelectPlace={(place) => {
              if (!place) return;
              const pid = place.id || place.placeId;
              const targetPlace = findPlace(pid, placeLookup) || place;
              setSelectedPlaceId(pid);
              handleMapPlaceFocus(canonicalPlaceId(pid));

              // 自动切换到合理地图层级，避免在国家层级以极大缩放显示粗糙矢量
              const isChina =
                targetPlace.country === "CHN" ||
                targetPlace.countryId === "CHN" ||
                String(targetPlace.id || "").startsWith("CN");

              if (isChina && (targetPlace.level === "city" || targetPlace.level === "region")) {
                setActiveLevel(targetPlace.level === "region" ? "region" : "city");
              }

              const latLng = placeLatLng(targetPlace);
              if (latLng) {
                const targetZoom =
                  targetPlace.level === "country"
                    ? 4
                    : isChina
                    ? (targetPlace.level === "city" ? 6 : 5)
                    : 5;

                setMapFocusTarget({
                  placeId: pid,
                  place: targetPlace,
                  lat: latLng.lat,
                  lng: latLng.lng,
                  zoom: targetZoom,
                  token: Date.now(),
                });
              }
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            onEditVisit={openVisitEditor}
          />
        ) : (
          <section className="journey-visual-placeholder" aria-label="足迹视觉展示">
            <div className="section-title overview-title journey-title">
              <h2>
                足迹可视化·<span className="major-title-en">Visual Journey</span>
              </h2>
            </div>
            <span>继续向下滚动时加载球形足迹与点阵轨迹</span>
          </section>
        )}
      </div>
      
      {/* 旅行记录 */}
      <TravelNotesSection
        isEditor={isEditor}
        session={session}
        activeProfile={activeProfile}
        profiles={appProfiles}
        mapTileSource={mapTileSource}
        setMapTileSource={setMapTileSource}
      />
      {/* 评分功能 */}
      <TravelRatingsSection
        isEditor={isEditor}
        session={session}
        activeProfile={activeProfile}
        profiles={appProfiles}
        visits={visits}
        onUpdateVisitRatings={updateVisitRatings}
        placeLookup={placeLookup}
      />
      {/* 小游戏区域（支持“中国地图盲填”与“旅行图寻”双模式切换） */}
      <section className="travel-games-master-container" id="travel-game-section" ref={travelGameGateRef}>
        <div style={{ display: "flex", justifyContent: "center", marginBottom: "16px" }}>
          <div className="travel-games-tab-switcher">
            <button
              type="button"
              className={`game-nav-tab-btn ${activeGameTab === "guess" ? "is-active" : ""}`}
              onClick={() => {
                setGamesLoaded(true);
                setActiveGameTab("guess");
              }}
            >
              <Compass size={16} />
              <span>实景图寻</span>
            </button>
            <button
              type="button"
              className={`game-nav-tab-btn ${activeGameTab === "wikimedia" ? "is-active" : ""}`}
              onClick={() => {
                setGamesLoaded(true);
                setActiveGameTab("wikimedia");
              }}
            >
              <Globe2 size={16} />
              <span>Wikimedia 图寻</span>
            </button>
            <button
              type="button"
              className={`game-nav-tab-btn ${activeGameTab === "fill" ? "is-active" : ""}`}
              onClick={() => {
                setGamesLoaded(true);
                setActiveGameTab("fill");
              }}
            >
              <MapIcon size={16} />
              <span>地图盲填</span>
            </button>
            <button
              type="button"
              className={`game-nav-tab-btn ${activeGameTab === "battle" ? "is-active" : ""}`}
              onClick={() => {
                setGamesLoaded(true);
                setActiveGameTab("battle");
              }}
            >
              <Swords size={16} />
              <span>实时对战</span>
            </button>
          </div>
        </div>

        {gamesLoaded ? (
          <Suspense
            fallback={
              <div className="journey-visual-placeholder" style={{ minHeight: "360px" }}>
                <span>正在按需加载地图游戏模块…</span>
              </div>
            }
          >
            {activeGameTab === "fill" ? (
              <MapFillGame />
            ) : activeGameTab === "battle" ? (
              <TravelBattleGame
                onBackToExplore={() => setActiveGameTab("guess")}
              />
            ) : activeGameTab === "wikimedia" ? (
              <TravelGuessGame key="wikimedia" mode="wikimedia" />
            ) : (
              <TravelGuessGame key="guess" mode="photo" />
            )}
          </Suspense>
        ) : (
          <div className="journey-visual-placeholder" style={{ minHeight: "360px" }}>
            <span>继续向下滚动或点击上方模式标签以加载地图游戏</span>
          </div>
        )}
      </section>

      {/* 全球实时摄像头与航班 · Live World */}
      <section id="live-cams-section" className="live-cams-section" ref={liveWorldGateRef}>
        {liveWorldLoaded ? (
          <Suspense
            fallback={
              <div className="journey-visual-placeholder" style={{ minHeight: "480px" }}>
                <span>正在按需加载 LIVE WORLD 全球实时地球…</span>
              </div>
            }
          >
            <WorldLiveCams
              activeTab={activeLiveTab}
              onTabChange={setActiveLiveTab}
            />
          </Suspense>
        ) : (
          <div className="journey-visual-placeholder" style={{ minHeight: "480px" }}>
            <div className="section-title overview-title journey-title">
              <h2>
                LIVE WORLD · <span className="major-title-en">全球实时地球</span>
              </h2>
            </div>
            <span>继续向下滚动以加载全球实时摄像头、航班雷达与在轨卫星</span>
          </div>
        )}
      </section>
      {editingPlace && (
        <VisitEditDialog
          authMessage={editMessage}
          isSaving={isSaving}
          onClose={() => setEditingPlace(null)}
          onDeleteVisit={deleteVisit}
          onSaveDualVisit={saveDualVisit}
          place={editingPlace}
          visits={visits}
          profiles={appProfiles}
        />
      )}
      {authPanelOpen && (
        <AuthDialog
          authMessage={authMessage}
          isEditor={isEditor}
          onClose={() => setAuthPanelOpen(false)}
          onSignIn={signIn}
          onSignOut={signOut}
          session={session}
        />
      )}
      <ProfileNameSettings
        isEditor={isEditor}
        isOpen={profileSettingsOpen}
        isSaving={isSaving}
        message={profileSettingsMessage}
        onClose={() => setProfileSettingsOpen(false)}
        onOpen={() => {
          setProfileSettingsMessage("");
          setProfileSettingsOpen(true);
        }}
        onSave={updateProfileNames}
        profiles={appProfiles}
        session={session}
      />

      {/* 网页右下角精致玻璃质感回到顶部按钮 (位于四个隐藏按钮上方) */}
      <button
        aria-label="回到顶部"
        className={`back-to-top-btn ${showBackToTop ? "visible" : ""}`}
        onClick={scrollToTop}
        title="回到顶部"
        type="button"
      >
        <ChevronUp size={20} strokeWidth={2.4} />
      </button>
    </main>
  );
}

function ProfileNameSettings({
  isEditor,
  isOpen,
  isSaving,
  message,
  onClose,
  onOpen,
  onSave,
  profiles,
  session,
}) {
  const [names, setNames] = useState(profiles.map((profile) => profile.name));

  useEffect(() => {
    if (isOpen) setNames(profiles.map((profile) => profile.name));
  }, [isOpen, profiles]);

  async function submit(event) {
    event.preventDefault();
    await onSave(names);
  }

  return (
    <>
      <button
        aria-label="修改两个人的名字"
        className="hidden-profile-trigger"
        onClick={onOpen}
        title="修改名字"
        type="button"
      >
        <SlidersHorizontal size={17} />
      </button>
      {isOpen && (
        <div className="profile-settings-popover" role="dialog" aria-label="修改名字">
          <header>
            <div>
              <p className="eyebrow">Names</p>
              <strong>修改显示名字</strong>
            </div>
            <button aria-label="关闭" onClick={onClose} type="button">
              <X size={18} />
            </button>
          </header>
          <form onSubmit={submit}>
            {profiles.map((profile, index) => (
              <label key={profile.id}>
                第 {index + 1} 个人
                <input
                  disabled={!session || !isEditor || isSaving}
                  onChange={(event) => {
                    const next = [...names];
                    next[index] = event.target.value;
                    setNames(next);
                  }}
                  value={names[index] || ""}
                />
              </label>
            ))}
            {!session && <p className="form-message">当前未登录，登录编辑账号后才能保存。</p>}
            {session && !isEditor && <p className="form-message">当前账号没有编辑权限。</p>}
            {message && <p className="form-message">{message}</p>}
            <button
              className="primary-action"
              disabled={!session || !isEditor || isSaving}
              type="submit"
            >
              {isSaving ? "保存中..." : "保存名字"}
            </button>
          </form>
        </div>
      )}
    </>
  );
}

function JourneyVisuals({
  activeProfile,
  allCountryPoints,
  arcs,
  countryPoints,
  isEditor,
  isSaving,
  onDeleteRoute,
  onSaveRoute,
  points,
  profiles,
  routeMessage,
  routes,
  searchPlaces,
  session,
  visits,
  worldDots,
  placeLookup,
  onSelectPlace,
  onEditVisit,
}) {
  return (
    <section className="journey-visual-section" aria-label="足迹视觉展示">
      <div className="section-title overview-title journey-title">
        <h2>
          足迹可视化·<span className="major-title-en">Visual Journey</span>
        </h2>
      </div>
      <div className="journey-visual-grid">
        <AceternityStyleGlobeV2
          activeProfile={activeProfile}
          allCountryPoints={allCountryPoints}
          arcs={arcs}
          countryPoints={countryPoints}
          isEditor={isEditor}
          isSaving={isSaving}
          onDeleteRoute={onDeleteRoute}
          onSaveRoute={onSaveRoute}
          points={points}
          profiles={profiles}
          routeMessage={routeMessage}
          routes={routes}
          searchPlaces={searchPlaces}
          session={session}
          visits={visits}
          worldDots={worldDots}
        />
        <AceternityStyleWorldMap arcs={arcs} points={points} worldDots={worldDots} />
      </div>
      {/* 位于点阵轨迹下方的足迹时间线 */}
      <VisualJourneyTimeline
        visits={visits}
        profiles={profiles}
        activeProfile={activeProfile}
        placeLookup={placeLookup}
        onSelectPlace={onSelectPlace}
        onEditVisit={onEditVisit}
        isEditor={isEditor}
      />
    </section>
  );
}

const YEAR_THEME_LABELS = {
  "2013": "浔阳初探 · 旅程起点",
  "2015": "岭南初逢 · 羊城漫步",
  "2017": "南国海疆 · 湾区北国",
  "2018": "秦川蜀道 · 金陵姑苏",
  "2019": "蓉城重游 · 锦官漫调",
  "2020": "塞上江南 · 大漠津沽",
  "2021": "华夏古都 · 赣鄂山水",
  "2022": "荆楚漫步 · 澴川寻幽",
  "2023": "黔山湘水 · 远涉重洋",
  "2024": "欧罗巴壮游 · 极光与海",
  "2025": "环球行迹 · 闽桂新程",
  "2026": "雪域圣境 · 漫溯江南",
  "常驻/多次": "江城常驻 · 岁月长青",
};

const SAME_DAY_ORDERS_STORAGE_KEY = "travelmap_timeline_sameday_orders";

const DEFAULT_SAME_DAY_ORDERS = {
  // 默认游历先后顺序预设：2025-06-10 布拉格在瓦莱塔之前
  "2025-06-10": ["W-4548393", "W-2562305"],
};

function loadInitialSameDayOrders() {
  let saved = {};
  try {
    const raw = localStorage.getItem(SAME_DAY_ORDERS_STORAGE_KEY);
    if (raw) saved = JSON.parse(raw);
  } catch (e) {
    console.warn("Failed to read timeline same-day orders from localStorage", e);
  }
  return { ...DEFAULT_SAME_DAY_ORDERS, ...saved };
}

function VisualJourneyTimeline({
  visits,
  profiles,
  activeProfile: parentActiveProfile,
  placeLookup,
  onSelectPlace,
  onEditVisit,
  isEditor,
}) {
  const [timelineProfile, setTimelineProfile] = useState("all");
  const [selectedYear, setSelectedYear] = useState("all");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [scrubberIndex, setScrubberIndex] = useState(0);
  const [viewMode, setViewMode] = useState("stream"); // "stream" (连续长轴) | "focus" (单年聚焦)
  const timelineScrollRef = useRef(null);
  const playTimerRef = useRef(null);

  // 同一天游览多个地点的先后顺序状态
  const [sameDayOrders, setSameDayOrders] = useState(loadInitialSameDayOrders);
  const [draggingMomentId, setDraggingMomentId] = useState(null);
  const [dragOverMomentId, setDragOverMomentId] = useState(null);
  const [dropSuccessIds, setDropSuccessIds] = useState([]);
  const [reorderToast, setReorderToast] = useState(null);
  const [collapsedYears, setCollapsedYears] = useState(() => new Set());
  const [expandedFlagYears, setExpandedFlagYears] = useState(() => new Set());
  const toastTimerRef = useRef(null);
  const successTimerRef = useRef(null);

  // 尝试从云端加载同一天先后顺序设置
  useEffect(() => {
    let isMounted = true;
    async function loadRemoteOrders() {
      try {
        const { data, error } = await supabase
          .from("travel_notes")
          .select("summary")
          .eq("id", "config_timeline_sameday_orders")
          .maybeSingle();
        if (!error && data && data.summary && isMounted) {
          const remoteOrders = JSON.parse(data.summary);
          if (remoteOrders && typeof remoteOrders === "object") {
            setSameDayOrders((prev) => {
              const merged = { ...prev, ...remoteOrders };
              try {
                localStorage.setItem(SAME_DAY_ORDERS_STORAGE_KEY, JSON.stringify(merged));
              } catch (e) {}
              return merged;
            });
          }
        }
      } catch (e) {
        // 静默容错
      }
    }
    loadRemoteOrders();
    return () => {
      isMounted = false;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  // 同步外部人员筛选
  useEffect(() => {
    if (parentActiveProfile) {
      setTimelineProfile(parentActiveProfile);
    }
  }, [parentActiveProfile]);

  const xiaoProfile = profiles?.find((p) => p.name?.toLowerCase().includes("xiao") || p.id === "person-a");
  const tangProfile = profiles?.find((p) => p.name?.toLowerCase().includes("tang") || p.id === "person-b");
  const xiaoId = xiaoProfile ? xiaoProfile.id : "person-a";
  const tangId = tangProfile ? tangProfile.id : "person-b";

  // 解析并聚合合并所有足迹时刻
  const allMoments = useMemo(() => {
    if (!visits || !visits.length) return [];
    const groupMap = {};

    visits.forEach((v) => {
      const meta = parseVisitMeta(v.note || "");
      let rawDates = [];
      if (Array.isArray(v.visitDates) && v.visitDates.length > 0) {
        rawDates = v.visitDates;
      } else if (Array.isArray(meta.visitDates) && meta.visitDates.length > 0) {
        rawDates = meta.visitDates;
      } else if (v.dateDisplay) {
        rawDates = [v.dateDisplay];
      } else if (meta.dateDisplay) {
        rawDates = [meta.dateDisplay];
      } else if (v.visitedAt) {
        rawDates = [v.visitedAt];
      }

      const validDates = sortVisitDates(rawDates.filter((d) => d && d !== "居住" && d !== "多次"));
      const tags = rawDates.filter((d) => d === "居住" || d === "多次");
      if (v.dateDisplay && (v.dateDisplay === "居住" || v.dateDisplay === "多次") && !tags.includes(v.dateDisplay)) {
        tags.push(v.dateDisplay);
      }
      if (meta.dateDisplay && (meta.dateDisplay === "居住" || meta.dateDisplay === "多次") && !tags.includes(meta.dateDisplay)) {
        tags.push(meta.dateDisplay);
      }

      const effectiveDates = validDates.length > 0 ? validDates : (tags.length > 0 ? ["常驻/多次"] : []);

      effectiveDates.forEach((d) => {
        const canonicalId = canonicalPlaceId(v.placeId);
        const key = `${d}___${canonicalId}`;

        if (!groupMap[key]) {
          const cityPlace = resolvePlaceForLevel(v.placeId, "city", placeLookup) || findPlace(v.placeId, placeLookup);
          const countryPlace = resolvePlaceForLevel(v.placeId, "country", placeLookup);

          let year = "其他";
          let month = "";
          let day = "";
          if (d.startsWith("20") || d.startsWith("19")) {
            year = d.slice(0, 4);
            if (d.length >= 7) month = d.slice(5, 7);
            if (d.length >= 10) day = d.slice(8, 10);
          } else if (d === "常驻/多次") {
            year = "常驻/多次";
          }

          groupMap[key] = {
            id: key,
            date: d,
            year,
            month,
            day,
            placeId: v.placeId,
            canonicalId,
            cityPlace,
            countryPlace,
            cityName: displayPlaceName(cityPlace),
            countryName: displayCountryName(countryPlace),
            profiles: [],
            ratings: {},
            comments: {},
            tags: new Set(),
            photos: [],
            visits: [],
          };
        }

        if (!groupMap[key].profiles.includes(v.profileId)) {
          groupMap[key].profiles.push(v.profileId);
        }
        const rating = v.rating ?? meta.rating;
        const comment = v.comment ?? meta.comment;
        if (rating) groupMap[key].ratings[v.profileId] = rating;
        if (comment) groupMap[key].comments[v.profileId] = comment;
        tags.forEach((t) => groupMap[key].tags.add(t));
        if (v.photos && v.photos.length) groupMap[key].photos.push(...v.photos);
        groupMap[key].visits.push(v);
      });
    });

    const list = Object.values(groupMap);
    // 按时间倒序排列（最新到访的城市排在最前面；常驻/多次始终排在最后）：
    list.sort((a, b) => {
      if (a.date === "常驻/多次") return 1;
      if (b.date === "常驻/多次") return -1;
      const dateDiff = b.date.localeCompare(a.date);
      if (dateDiff !== 0) return dateDiff;

      // 同一天多地点先后顺序
      const orderList = sameDayOrders[a.date] || DEFAULT_SAME_DAY_ORDERS[a.date];
      if (orderList && Array.isArray(orderList)) {
        const getRank = (item) => {
          const idxFull = orderList.indexOf(item.id);
          if (idxFull !== -1) return idxFull;
          const idxCanonical = orderList.indexOf(item.canonicalId);
          if (idxCanonical !== -1) return idxCanonical;
          const idxPlace = orderList.indexOf(item.placeId);
          if (idxPlace !== -1) return idxPlace;
          const idxCity = orderList.indexOf(item.cityName);
          if (idxCity !== -1) return idxCity;
          return 999;
        };
        const rankA = getRank(a);
        const rankB = getRank(b);
        if (rankA !== rankB) return rankA - rankB;
      }
      return a.id.localeCompare(b.id);
    });

    return list;
  }, [visits, placeLookup, sameDayOrders]);

  // 年份统计元数据（含各国国旗对象收集与感知非线性高度归一化，彻底消除单年峰值压扁其余年份的问题）
  const yearsSummary = useMemo(() => {
    const summary = {};
    allMoments.forEach((m) => {
      const y = m.year;
      if (!summary[y]) {
        summary[y] = {
          year: y,
          count: 0,
          cities: new Set(),
          countries: new Set(),
          countryPlacesMap: new Map(),
          months: {},
          themeTag: YEAR_THEME_LABELS[y] || "行止之间 · 岁月沉香",
        };
      }
      summary[y].count++;
      if (m.cityName) summary[y].cities.add(m.cityName);
      if (m.countryName) summary[y].countries.add(m.countryName);
      if (m.countryPlace && m.countryName) {
        if (!summary[y].countryPlacesMap.has(m.countryName)) {
          summary[y].countryPlacesMap.set(m.countryName, m.countryPlace);
        }
      }
      if (m.month) {
        summary[y].months[m.month] = (summary[y].months[m.month] || 0) + 1;
      }
    });

    const sortedYears = Object.keys(summary).sort((a, b) => {
      if (a === "常驻/多次") return 1;
      if (b === "常驻/多次") return -1;
      return b.localeCompare(a);
    });

    let maxDatedCount = 1;
    let maxCount = 1;
    sortedYears.forEach((y) => {
      if (summary[y].count > maxCount) maxCount = summary[y].count;
      if (y !== "常驻/多次" && summary[y].count > maxDatedCount) {
        maxDatedCount = summary[y].count;
      }
    });

    return {
      years: sortedYears,
      data: summary,
      maxCount,
      maxDatedCount: Math.max(1, maxDatedCount),
    };
  }, [allMoments]);

  const availableYears = yearsSummary.years;

  // 筛选后的足迹
  const filteredMoments = useMemo(() => {
    return allMoments.filter((m) => {
      // 人员筛选
      if (timelineProfile === xiaoId) {
        if (!m.profiles.includes(xiaoId)) return false;
      } else if (timelineProfile === tangId) {
        if (!m.profiles.includes(tangId)) return false;
      }

      // 年份筛选（单年聚焦模式或指定年份）
      if (viewMode === "focus" || selectedYear !== "all") {
        if (selectedYear !== "all" && m.year !== selectedYear) return false;
        if (selectedMonth !== "all" && m.month && m.month !== selectedMonth) {
          return false;
        }
      }

      // 搜索关键词
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchCity = (m.cityName || "").toLowerCase().includes(q);
        const matchCountry = (m.countryName || "").toLowerCase().includes(q);
        const matchDate = (m.date || "").toLowerCase().includes(q);
        const matchComment = Object.values(m.comments).some((c) => String(c).toLowerCase().includes(q));
        if (!matchCity && !matchCountry && !matchDate && !matchComment) return false;
      }

      return true;
    });
  }, [allMoments, timelineProfile, viewMode, selectedYear, selectedMonth, searchQuery, xiaoId, tangId]);

  // 为每条足迹生成全局编年序号 (按时间先后从 NO. 001 ~ NO. N)
  const momentSerialMap = useMemo(() => {
    const map = new Map();
    const chronological = [...allMoments].sort((a, b) => {
      if (a.date === "常驻/多次") return 1;
      if (b.date === "常驻/多次") return -1;
      const d = a.date.localeCompare(b.date);
      if (d !== 0) return d;
      return a.id.localeCompare(b.id);
    });
    chronological.forEach((m, idx) => {
      map.set(m.id, String(idx + 1).padStart(3, "0"));
    });
    return map;
  }, [allMoments]);

  // 计算每个年份在时光波浪图中的感知高度百分比与平滑贝塞尔曲线路径（仅连接真实年份，不连接常驻）
  const yearWaveMetrics = useMemo(() => {
    const n = availableYears.length;
    if (n === 0) return { heights: {}, linePath: "", areaPath: "", points: [] };

    const heights = {};
    const pts = availableYears.map((y, idx) => {
      const count = yearsSummary.data[y]?.count || 0;
      const refMax = y === "常驻/多次" ? yearsSummary.maxCount : yearsSummary.maxDatedCount;
      const ratio = Math.min(1, count / Math.max(1, refMax));
      const pct = count === 0 ? 18 : Math.round(24 + Math.pow(ratio, 0.48) * 74);
      heights[y] = pct;

      const x = n === 1 ? 500 : ((idx + 0.5) / n) * 1000;
      const yCoord = 96 - (pct / 100) * 76;
      return { x, y: yCoord, year: y, count, pct };
    });

    // 仅对真实编年（2026 -> 2013）绘制连续波浪线，不把最后的“常驻/多次”连入曲线
    const datedPts = pts.filter((p) => p.year !== "常驻/多次");
    let linePath = "";
    if (datedPts.length > 0) {
      linePath = `M ${datedPts[0].x.toFixed(1)} ${datedPts[0].y.toFixed(1)}`;
      for (let i = 0; i < datedPts.length - 1; i++) {
        const p0 = datedPts[i];
        const p1 = datedPts[i + 1];
        const cx = ((p0.x + p1.x) / 2).toFixed(1);
        linePath += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
      }
    }

    const firstX = datedPts[0]?.x.toFixed(1) || "0";
    const lastX = datedPts[datedPts.length - 1]?.x.toFixed(1) || "1000";
    const areaPath = linePath ? `${linePath} L ${lastX} 100 L ${firstX} 100 Z` : "";

    return { heights, linePath, areaPath, points: pts };
  }, [availableYears, yearsSummary]);

  // 按年份分组供视图渲染
  const groupedMomentsByYear = useMemo(() => {
    const groups = {};
    filteredMoments.forEach((m) => {
      if (!groups[m.year]) groups[m.year] = [];
      groups[m.year].push(m);
    });
    return groups;
  }, [filteredMoments]);

  // 滚动至年份里程碑（仅在时间线内部容器内滚动，严禁触发浏览器外部页面滚动）
  const scrollToYearElement = useCallback((year, smooth = true) => {
    const container = timelineScrollRef.current;
    const el = document.getElementById(`timeline-year-node-${year}`);
    if (container && el) {
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const relativeTop = elRect.top - containerRect.top + container.scrollTop;
      container.scrollTo({
        top: Math.max(0, relativeTop),
        behavior: smooth ? "smooth" : "auto",
      });
    }
  }, []);

  const handleScrubberChange = (e) => {
    const idx = Number(e.target.value);
    setScrubberIndex(idx);
    const targetYear = availableYears[idx];
    if (targetYear) {
      if (viewMode === "focus") {
        setSelectedYear(targetYear);
        setSelectedMonth("all");
      } else {
        scrollToYearElement(targetYear, false);
      }
    }
  };

  const handleSelectYear = (year) => {
    const idx = availableYears.indexOf(year);
    if (idx !== -1) setScrubberIndex(idx);
    setCollapsedYears((prev) => {
      if (!prev.has(year)) return prev;
      const next = new Set(prev);
      next.delete(year);
      return next;
    });
    if (viewMode === "focus") {
      setSelectedYear(year);
      setSelectedMonth("all");
    } else {
      setTimeout(() => scrollToYearElement(year, true), 20);
    }
  };

  const toggleYearCollapse = useCallback((year) => {
    setCollapsedYears((prev) => {
      const next = new Set(prev);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });
  }, []);

  const toggleFlagExpand = useCallback((e, year) => {
    e.stopPropagation();
    setExpandedFlagYears((prev) => {
      const next = new Set(prev);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });
  }, []);

  // 时光回放定时器
  useEffect(() => {
    if (!isPlaying) {
      if (playTimerRef.current) clearInterval(playTimerRef.current);
      return;
    }

    playTimerRef.current = setInterval(() => {
      setScrubberIndex((prev) => {
        const next = (prev + 1) % availableYears.length;
        const targetYear = availableYears[next];
        if (viewMode === "focus") {
          setSelectedYear(targetYear);
          setSelectedMonth("all");
        } else {
          scrollToYearElement(targetYear, true);
        }
        return next;
      });
    }, 1800);

    return () => {
      if (playTimerRef.current) clearInterval(playTimerRef.current);
    };
  }, [isPlaying, availableYears, viewMode, scrollToYearElement]);

  const currentScrubberYear = availableYears[scrubberIndex] || availableYears[0] || "2024";
  const currentScrubberData = yearsSummary.data[currentScrubberYear];

  const totalStats = useMemo(() => {
    const cities = new Set();
    const countries = new Set();
    filteredMoments.forEach((m) => {
      if (m.cityName) cities.add(m.cityName);
      if (m.countryName) countries.add(m.countryName);
    });
    return {
      momentsCount: filteredMoments.length,
      cityCount: cities.size,
      countryCount: countries.size,
    };
  }, [filteredMoments]);

  // 统计每个日期的足迹数量，识别同一天游览多地的卡片
  const sameDayCounts = useMemo(() => {
    const counts = {};
    allMoments.forEach((m) => {
      if (m.date && m.date !== "常驻/多次") {
        counts[m.date] = (counts[m.date] || 0) + 1;
      }
    });
    return counts;
  }, [allMoments]);

  // 拖拽开始
  const handleDragStart = (e, moment) => {
    if (e.target.closest("button") || e.target.closest("a")) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", moment.id);
    setTimeout(() => {
      setDraggingMomentId(moment.id);
    }, 10);
  };

  // 拖拽悬停检查
  const handleDragOver = (e, moment) => {
    if (!draggingMomentId) return;
    const dragged = allMoments.find((m) => m.id === draggingMomentId);
    if (!dragged) return;

    if (dragged.date === moment.date && dragged.id !== moment.id) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dragOverMomentId !== moment.id) {
        setDragOverMomentId(moment.id);
      }
    } else {
      e.dataTransfer.dropEffect = "none";
    }
  };

  // 拖拽离开
  const handleDragLeave = (e, moment) => {
    if (dragOverMomentId === moment.id) {
      setDragOverMomentId(null);
    }
  };

  // 拖拽放置完成排序
  const handleDrop = (e, targetMoment) => {
    e.preventDefault();
    setDragOverMomentId(null);
    if (!draggingMomentId) return;

    const draggedMoment = allMoments.find((m) => m.id === draggingMomentId);
    setDraggingMomentId(null);
    if (
      !draggedMoment ||
      draggedMoment.date !== targetMoment.date ||
      draggedMoment.id === targetMoment.id
    ) {
      return;
    }

    const date = draggedMoment.date;
    const sameDayList = allMoments.filter((m) => m.date === date);
    const oldIds = sameDayList.map((m) => m.id);

    const fromIdx = oldIds.indexOf(draggedMoment.id);
    const toIdx = oldIds.indexOf(targetMoment.id);
    if (fromIdx === -1 || toIdx === -1) return;

    const newIds = [...oldIds];
    const [removed] = newIds.splice(fromIdx, 1);
    newIds.splice(toIdx, 0, removed);

    const nextOrders = { ...sameDayOrders, [date]: newIds };
    setSameDayOrders(nextOrders);

    try {
      localStorage.setItem(SAME_DAY_ORDERS_STORAGE_KEY, JSON.stringify(nextOrders));
    } catch (err) {
      console.warn("Failed to persist same-day order to localStorage", err);
    }

    if (supabase && isEditor) {
      supabase
        .from("travel_notes")
        .upsert({
          id: "config_timeline_sameday_orders",
          city: "系统配置",
          summary: JSON.stringify(nextOrders),
        })
        .then(({ error }) => {
          if (error) console.warn("Sync same-day orders to Supabase failed:", error);
        });
    }

    setDropSuccessIds([draggedMoment.id, targetMoment.id]);
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    successTimerRef.current = setTimeout(() => {
      setDropSuccessIds([]);
    }, 1200);

    const reorderedMoments = newIds.map((id) => sameDayList.find((m) => m.id === id)).filter(Boolean);
    const orderDescriptions = reorderedMoments.map((m) => m.cityName).join(" → ");
    const toastMsg = `✨ 已调整 ${date} 的先后顺序：${orderDescriptions}`;

    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setReorderToast(toastMsg);
    toastTimerRef.current = setTimeout(() => {
      setReorderToast(null);
    }, 3500);
  };

  // 拖拽结束
  const handleDragEnd = () => {
    setDraggingMomentId(null);
    setDragOverMomentId(null);
  };

  // 格式化经纬度显示（兼容 place.center = [lng, lat] 与 place.lat/lng）
  const formatMomentCoords = (place) => {
    if (!place) return null;
    const coords =
      placeLatLng(place) ||
      (typeof place.lat === "number" && typeof place.lng === "number"
        ? { lat: place.lat, lng: place.lng }
        : null);
    if (!coords) return null;
    const latStr = `${Math.abs(coords.lat).toFixed(2)}°${coords.lat >= 0 ? "N" : "S"}`;
    const lngStr = `${Math.abs(coords.lng).toFixed(2)}°${coords.lng >= 0 ? "E" : "W"}`;
    return `${latStr} · ${lngStr}`;
  };

  // 严格按照 availableYears（2026 -> 2013 -> 常驻/多次）顺序生成年份列表，避免 JS Object.keys 将数字年份强制升序排列
  const visibleYearKeys = useMemo(
    () => availableYears.filter((y) => groupedMomentsByYear[y]?.length > 0),
    [availableYears, groupedMomentsByYear]
  );
  const datedYears = useMemo(
    () => availableYears.filter((y) => y !== "常驻/多次"),
    [availableYears]
  );
  const newestYear = datedYears[0] || availableYears[0] || "2026";
  const earliestYear = datedYears[datedYears.length - 1] || availableYears[0] || "2013";
  const hasResidentGroup = availableYears.includes("常驻/多次");

  const isAllYearsCollapsed =
    visibleYearKeys.length > 0 && visibleYearKeys.every((y) => collapsedYears.has(y));
  const handleToggleAllYears = () => {
    if (isAllYearsCollapsed) {
      setCollapsedYears(new Set());
    } else {
      setCollapsedYears(new Set(visibleYearKeys));
    }
  };

  return (
    <div className="journey-timeline-card" id="journey-timeline-section">
      {/* 1. 单行紧凑标题与多维交互控制台 */}
      <div className="timeline-header">
        <div className="timeline-controls-bar">
          <div className="timeline-controls-left">
            <div className="timeline-main-title-row">
              <Sparkles size={18} className="timeline-sparkle-icon" />
              <h3>
                时光足迹 <span className="timeline-title-divider">·</span>{" "}
                <span className="timeline-sub-en">JOURNEY TIMELINE</span>
              </h3>
            </div>

            <span className="timeline-dock-sep" />

            {/* 旅人视角切换 */}
            <div className="timeline-segmented-dock" role="group" aria-label="旅人筛选">
              <button
                type="button"
                className={`timeline-seg-btn ${timelineProfile === "all" ? "active" : ""}`}
                onClick={() => setTimelineProfile("all")}
              >
                <span className="seg-dot is-dual" />
                <span>Xiao & Tang</span>
              </button>
              <button
                type="button"
                className={`timeline-seg-btn xiao ${timelineProfile === xiaoId ? "active" : ""}`}
                onClick={() => setTimelineProfile(xiaoId)}
              >
                <span className="seg-dot is-xiao" />
                <span>Xiao</span>
              </button>
              <button
                type="button"
                className={`timeline-seg-btn tang ${timelineProfile === tangId ? "active" : ""}`}
                onClick={() => setTimelineProfile(tangId)}
              >
                <span className="seg-dot is-tang" />
                <span>Tang</span>
              </button>
            </div>

            {visibleYearKeys.length > 1 && (
              <button
                type="button"
                className="timeline-expand-all-btn"
                onClick={handleToggleAllYears}
                title={isAllYearsCollapsed ? "展开全部年份卡片" : "收起全部年份卡片"}
              >
                {isAllYearsCollapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                <span>{isAllYearsCollapsed ? "全部展开" : "全部收起"}</span>
              </button>
            )}
          </div>

          <div className="timeline-controls-right">
            {/* 实时搜索框 */}
            <div className="timeline-search-box">
              <Search size={14} className="timeline-search-icon" />
              <input
                type="text"
                placeholder="检索城市、国家或年份..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="timeline-search-clear"
                  onClick={() => setSearchQuery("")}
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* 时光回溯放映机按钮 */}
            <button
              type="button"
              className={`timeline-play-btn ${isPlaying ? "playing" : ""}`}
              onClick={() => setIsPlaying((p) => !p)}
              title={isPlaying ? "点击暂停自动回溯" : "点击逐年自动回溯足迹时光"}
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{isPlaying ? "暂停放映" : "时光回溯放映"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. 明亮清爽的时光波浪图谱与年份游标 (倒序：2026 -> 2013，常驻独立置于末尾) */}
      <div className="timeline-scrubber-section">
        {/* 当前聚焦年份信息条 */}
        <div className="timeline-spotlight-bar">
          <div className="timeline-spotlight-left">
            <span className="timeline-spotlight-year-badge">
              {currentScrubberYear === "常驻/多次" ? "常驻与多次" : `${currentScrubberYear} 年`}
            </span>
            {currentScrubberData && (
              <span className="timeline-spotlight-metrics">
                到访 <strong>{currentScrubberData.count}</strong> 次 · 跨越{" "}
                <strong>{currentScrubberData.cities.size}</strong> 城 /{" "}
                <strong>{currentScrubberData.countries.size}</strong> 国
              </span>
            )}
          </div>

          <div className="timeline-spotlight-jumps">
            <button
              type="button"
              className={`timeline-jump-pill ${currentScrubberYear === newestYear ? "is-active" : ""}`}
              onClick={() => handleSelectYear(newestYear)}
            >
              ⏮ 最新 ({newestYear})
            </button>
            <button
              type="button"
              className={`timeline-jump-pill ${currentScrubberYear === earliestYear ? "is-active" : ""}`}
              onClick={() => handleSelectYear(earliestYear)}
            >
              启程 ({earliestYear}) ⏭
            </button>
            {hasResidentGroup && (
              <button
                type="button"
                className={`timeline-jump-pill is-resident ${
                  currentScrubberYear === "常驻/多次" ? "is-active" : ""
                }`}
                onClick={() => handleSelectYear("常驻/多次")}
              >
                常驻足迹
              </button>
            )}
          </div>
        </div>

        {/* 波浪曲线衬底 + 立体晶柱刻度槽（常驻不连入波浪线） */}
        <div className="timeline-density-track">
          {/* SVG 连续流光波浪背景层（仅连接 2026 -> 2013） */}
          {yearWaveMetrics.linePath && (
            <svg
              className="timeline-wave-svg"
              viewBox="0 0 1000 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="timelineWaveAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0d9488" stopOpacity="0.18" />
                  <stop offset="60%" stopColor="#0ea5e9" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.0" />
                </linearGradient>
                <linearGradient id="timelineWaveLineGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#0d9488" />
                  <stop offset="50%" stopColor="#0284c7" />
                  <stop offset="100%" stopColor="#f59e0b" />
                </linearGradient>
              </defs>
              <path d={yearWaveMetrics.areaPath} fill="url(#timelineWaveAreaGrad)" />
              <path
                d={yearWaveMetrics.linePath}
                fill="none"
                stroke="url(#timelineWaveLineGrad)"
                strokeWidth="2.2"
                strokeLinecap="round"
                className="timeline-wave-stroke"
              />
            </svg>
          )}

          {availableYears.map((y, idx) => {
            const yearData = yearsSummary.data[y];
            const count = yearData ? yearData.count : 0;
            const heightPercent = yearWaveMetrics.heights[y] || 24;
            const isSelected = scrubberIndex === idx;
            const isResident = y === "常驻/多次";

            return (
              <div
                key={y}
                className={`timeline-year-notch ${isSelected ? "active" : ""} ${
                  isResident ? "is-resident-notch" : ""
                }`}
                onClick={() => handleSelectYear(y)}
                title={`${y === "常驻/多次" ? "常驻与多次" : `${y}年`}：到访 ${count} 次地点（${
                  yearData?.cities.size || 0
                } 城 / ${yearData?.countries.size || 0} 国）`}
              >
                <div className="timeline-notch-bar-wrap">
                  <span className="timeline-notch-count">{count}</span>
                  <div className="timeline-notch-bar" style={{ height: `${heightPercent}%` }}>
                    <span className="timeline-notch-cap" />
                  </div>
                </div>
                <span className="timeline-notch-label">{isResident ? "常驻" : y}</span>
              </div>
            );
          })}
        </div>

        {/* 可拖拽游标滑块 */}
        <div className="timeline-slider-rail-wrap">
          <input
            type="range"
            min={0}
            max={Math.max(0, availableYears.length - 1)}
            value={scrubberIndex}
            onChange={handleScrubberChange}
            className="timeline-scrubber-slider"
          />
        </div>
      </div>

      {/* 3. 编年足迹长卷（倒序排列、单行稳固章头 + 独立展开国家名录画廊、固定3列等宽卡片） */}
      <div className="timeline-stream-container" ref={timelineScrollRef}>
        {filteredMoments.length === 0 ? (
          <div className="timeline-empty-hint">
            <Compass size={28} style={{ opacity: 0.45, marginBottom: 6 }} />
            <p>该筛选条件下暂无匹配的足迹记录</p>
          </div>
        ) : (
          visibleYearKeys.map((year) => {
            const yearMoments = groupedMomentsByYear[year];
            const summary = yearsSummary.data[year];
            const yearCountryPlaces = summary ? Array.from(summary.countryPlacesMap.values()) : [];
            const isYearCollapsed = collapsedYears.has(year);
            const isFlagsExpanded = expandedFlagYears.has(year);
            const MAX_INLINE_FLAGS = 19;
            const visibleFlagPlaces = isFlagsExpanded
              ? yearCountryPlaces
              : yearCountryPlaces.slice(0, MAX_INLINE_FLAGS);
            const hiddenFlagCount = Math.max(0, yearCountryPlaces.length - MAX_INLINE_FLAGS);

            return (
              <div
                key={year}
                className={`timeline-year-group ${isYearCollapsed ? "is-collapsed" : ""}`}
                id={`timeline-year-node-${year}`}
              >
                {/* 年份章头横幅：左侧年份+统计，右侧国旗（超出时直接展开为2~3行纯国旗，不显示多余文字名录） */}
                <div
                  className="timeline-year-milestone"
                  onClick={() => toggleYearCollapse(year)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggleYearCollapse(year);
                    }
                  }}
                >
                  <div className="timeline-year-bar-main">
                    <div className="timeline-milestone-marker">
                      <div className="timeline-milestone-dot">
                        <span className="timeline-milestone-ring" />
                      </div>
                      <span className="timeline-year-text">
                        {year === "常驻/多次" ? "常驻与多次到访" : year}
                      </span>
                      {summary && (
                        <div className="timeline-year-stats">
                          <span>{summary.cities.size} 城</span>
                          <span className="timeline-stat-sep">·</span>
                          <span>{summary.countries.size} 国</span>
                          <span className="timeline-stat-sep">·</span>
                          <strong>{yearMoments.length} 处足迹</strong>
                        </div>
                      )}
                    </div>

                    <div className="timeline-year-right-meta">
                      {/* 国旗勋章带：默认单行展示18枚，点击 +N 后按钮位置固定在首行最右侧原处，其余国旗向下对齐展开 */}
                      {yearCountryPlaces.length > 0 && (
                        <div
                          className={`timeline-year-flags-strip ${isFlagsExpanded ? "is-expanded" : ""}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div
                            className={`timeline-year-flags-grid ${
                              yearCountryPlaces.length > MAX_INLINE_FLAGS ? "is-multi-col" : ""
                            }`}
                          >
                            {visibleFlagPlaces.map((cp, idx) => (
                              <span
                                key={cp.id || idx}
                                className="timeline-year-mini-flag"
                                title={displayCountryName(cp)}
                              >
                                <FlagIcon place={cp} />
                              </span>
                            ))}
                          </div>
                          {yearCountryPlaces.length > MAX_INLINE_FLAGS && (
                            <button
                              type="button"
                              className={`timeline-year-flag-more ${isFlagsExpanded ? "is-active" : ""}`}
                              onClick={(e) => toggleFlagExpand(e, year)}
                              title={
                                isFlagsExpanded
                                  ? "收起国旗"
                                  : `点击展开全部 ${yearCountryPlaces.length} 个国家国旗`
                              }
                            >
                              {isFlagsExpanded ? "收起" : `+${hiddenFlagCount}`}
                            </button>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        className={`timeline-year-collapse-btn ${isYearCollapsed ? "is-collapsed" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleYearCollapse(year);
                        }}
                        title={isYearCollapsed ? `展开 ${year} 年足迹` : `收起 ${year} 年足迹`}
                      >
                        <span>{isYearCollapsed ? "展开" : "收起"}</span>
                        {isYearCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* 3列等宽足迹卡片网格（支持按年份展开/收起，单卡/双卡同样保持 1/3 宽度） */}
                {!isYearCollapsed && (
                  <div className="timeline-moments-grid">
                    {yearMoments.map((moment) => {
                      const hasXiao = moment.profiles.includes(xiaoId);
                      const hasTang = moment.profiles.includes(tangId);
                      const isDual = hasXiao && hasTang;
                      const travelerClass = isDual
                        ? "traveler-dual"
                        : hasXiao
                        ? "traveler-xiao"
                        : "traveler-tang";

                      const isSameDayMulti = (sameDayCounts[moment.date] || 0) > 1;
                      let canReorder = false;

                      if (isSameDayMulti) {
                        const sameDayList = yearMoments.filter((m) => m.date === moment.date);
                        if (sameDayList.length > 1) {
                          canReorder = true;
                        }
                      }

                      const isDraggingThis = draggingMomentId === moment.id;
                      const isDragOverThis = dragOverMomentId === moment.id;
                      const isJustDroppedThis = dropSuccessIds.includes(moment.id);

                      // 计算评分字符串（无论单人或双人，均明确标注姓名，如 ★ Xiao 7.0）
                      let ratingContent = null;
                      const rXiao = moment.ratings[xiaoId];
                      const rTang = moment.ratings[tangId];
                      if (rXiao || rTang) {
                        const parts = [];
                        if (rXiao) parts.push(`Xiao ${rXiao.toFixed(1)}`);
                        if (rTang) parts.push(`Tang ${rTang.toFixed(1)}`);
                        ratingContent = `★ ${parts.join(" · ")}`;
                      }

                      const serialNo = momentSerialMap.get(moment.id) || "001";
                      const coordsStr = formatMomentCoords(moment.cityPlace || moment.countryPlace);
                      const isoWatermark = (
                        isoA2ForPlace(moment.countryPlace) ||
                        moment.countryPlace?.id ||
                        "EXP"
                      )
                        .toString()
                        .toUpperCase()
                        .slice(0, 3);

                      return (
                        <div
                          key={moment.id}
                          className={`timeline-moment-card ${travelerClass} ${
                            canReorder ? "is-reorderable" : ""
                          } ${isDraggingThis ? "is-dragging" : ""} ${
                            isDragOverThis ? "is-drag-over" : ""
                          } ${isJustDroppedThis ? "drop-success" : ""}`}
                          draggable={canReorder}
                          onDragStart={(e) => canReorder && handleDragStart(e, moment)}
                          onDragOver={(e) => canReorder && handleDragOver(e, moment)}
                          onDragLeave={(e) => canReorder && handleDragLeave(e, moment)}
                          onDrop={(e) => canReorder && handleDrop(e, moment)}
                          onDragEnd={handleDragEnd}
                        >
                          {/* 护照印章背景水印字 */}
                          <span className="timeline-card-watermark" aria-hidden="true">
                            {isoWatermark}
                          </span>

                          {isDragOverThis && (
                            <div className="timeline-drag-target-indicator">
                              <ArrowRightLeft size={12} className="timeline-indicator-icon" />
                              <span>调换先后顺序</span>
                            </div>
                          )}

                          {/* 顶部编号与旅人铭牌 */}
                          <div className="timeline-card-header">
                            <div className="timeline-card-header-left">
                              <span className="timeline-serial-tag">NO.{serialNo}</span>
                              <span className="timeline-date-chip">
                                <Clock size={10} /> {moment.date}
                              </span>
                            </div>

                            {isDual ? (
                              <span className="timeline-traveler-badge dual">Xiao & Tang</span>
                            ) : hasXiao ? (
                              <span className="timeline-traveler-badge xiao">Xiao</span>
                            ) : (
                              <span className="timeline-traveler-badge tang">Tang</span>
                            )}
                          </div>

                          {/* 中部核心目的地与经纬度区（不展示个人文字评价） */}
                          <div className="timeline-card-body-main">
                            <div className="timeline-card-place-group">
                              <div className="timeline-card-place">
                                {moment.countryPlace && <FlagIcon place={moment.countryPlace} />}
                                <div className="timeline-card-place-titles">
                                  <div className="timeline-card-city-line">
                                    <span className="timeline-card-city">{moment.cityName}</span>
                                    {moment.countryName && moment.countryName !== moment.cityName && (
                                      <span className="timeline-card-country">{moment.countryName}</span>
                                    )}
                                  </div>
                                  {coordsStr && (
                                    <div className="timeline-card-coords">
                                      <Compass size={10} />
                                      <span>{coordsStr}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* 底部登机牌撕票虚线存根区 */}
                          <div className="timeline-card-actions">
                            <div className="timeline-card-meta">
                              {ratingContent ? (
                                <span className="timeline-rating-badge">{ratingContent}</span>
                              ) : (
                                <span className="timeline-verified-badge">✓ 已点亮足迹</span>
                              )}
                              {Array.from(moment.tags).map((t) => (
                                <span key={t} className="timeline-tag-badge">{t}</span>
                              ))}
                            </div>

                            <div className="timeline-card-btn-group">
                              {isEditor && onEditVisit && moment.visits.length > 0 && (
                                <button
                                  type="button"
                                  className="timeline-locate-btn is-edit"
                                  onClick={() => onEditVisit(moment.visits[0])}
                                >
                                  <Pencil size={11} /> 编辑
                                </button>
                              )}

                              {onSelectPlace && (
                                <button
                                  type="button"
                                  className="timeline-locate-btn"
                                  onClick={() => onSelectPlace(moment.cityPlace || moment.countryPlace)}
                                  title="在上方主地图中定位此地点"
                                >
                                  <MapPin size={11} /> 地图定位 ↗
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 调序成功浮动通知 */}
      {reorderToast && (
        <div className="timeline-reorder-toast">
          <CheckCircle2 size={16} color="#34d399" />
          <span>{reorderToast}</span>
        </div>
      )}
    </div>
  );
}

function projectAceternityGlobePoint(point, rotation, radius = 43) {
  const rad = Math.PI / 180;
  const lat = point.lat * rad;
  const lon = (point.lng + rotation) * rad;
  const x = Math.cos(lat) * Math.sin(lon);
  const y = Math.sin(lat);
  const z = Math.cos(lat) * Math.cos(lon);
  return {
    x: 50 + x * radius,
    y: 50 - y * radius,
    z,
    visible: z > -0.16,
    opacity: Math.max(0.08, Math.min(1, (z + 1) / 1.48)),
  };
}

function aceternityGlobeArcSegments(arc, rotation) {
  let startLng = arc.start.lng;
  let endLng = arc.end.lng;
  const delta = endLng - startLng;
  if (delta > 180) endLng -= 360;
  if (delta < -180) endLng += 360;
  const segments = [];
  let current = [];
  for (let index = 0; index <= 32; index += 1) {
    const t = index / 32;
    const lat = arc.start.lat + (arc.end.lat - arc.start.lat) * t;
    const lng = startLng + (endLng - startLng) * t;
    const lift = Math.sin(Math.PI * t) * 2.8;
    const projected = projectAceternityGlobePoint({ lat, lng }, rotation, 43 + lift);
    if (projected.z > 0.02) {
      current.push(projected);
    } else if (current.length > 1) {
      segments.push(current);
      current = [];
    } else {
      current = [];
    }
  }
  if (current.length > 1) segments.push(current);
  return segments.map((segment) =>
    segment
      .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
      .join(" "),
  );
}

function RoutePlanner({
  activeProfile,
  isEditor,
  isSaving,
  message,
  onDeleteRoute,
  onSaveRoute,
  profiles = [],
  routes = [],
  searchPlaces = [],
  session,
  visits = [],
}) {
  const [open, setOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState(null);
  const [profileId, setProfileId] = useState(profiles[0]?.id || "");
  const [startPlace, setStartPlace] = useState(null);
  const [endPlace, setEndPlace] = useState(null);
  const [traveledAt, setTraveledAt] = useState("");
  const [transportMode, setTransportMode] = useState("flight");
  const plannerRef = useRef(null);
  const preferredProfileId =
    activeProfile && activeProfile !== "all" && profiles.some((profile) => profile.id === activeProfile)
      ? activeProfile
      : profiles[0]?.id || "";

  const placeLookup = useMemo(() => {
    const lookup = new Map();
    searchPlaces.forEach((place) => lookup.set(place.id, place));
    return lookup;
  }, [searchPlaces]);

  const routeSearchPlaces = useMemo(() => {
    if (!profileId) return [];
    const visitedIds = new Set(
      visits
        .filter((visit) => visit.profileId === profileId)
        .map((visit) => canonicalPlaceId(visit.placeId)),
    );
    return searchPlaces
      .filter((place) => {
        const id = canonicalPlaceId(place.id);
        const mapId = canonicalPlaceId(place.mapId || place.id);
        return place.level === "city" && (visitedIds.has(id) || visitedIds.has(mapId));
      })
      .sort((a, b) => displayPlaceName(a).localeCompare(displayPlaceName(b), "zh-CN"));
  }, [profileId, searchPlaces, visits]);

  useEffect(() => {
    if (activeProfile && activeProfile !== "all" && preferredProfileId) {
      setProfileId(preferredProfileId);
    } else if (!profiles.some((profile) => profile.id === profileId) && profiles[0]) {
      setProfileId(profiles[0].id);
    }
  }, [activeProfile, preferredProfileId, profiles]);

  useEffect(() => {
    resetForm();
  }, [activeProfile]);

  useEffect(() => {
    const allowedIds = new Set(routeSearchPlaces.map((place) => canonicalPlaceId(place.id)));
    if (startPlace && !allowedIds.has(canonicalPlaceId(startPlace.id))) setStartPlace(null);
    if (endPlace && !allowedIds.has(canonicalPlaceId(endPlace.id))) setEndPlace(null);
  }, [endPlace, routeSearchPlaces, startPlace]);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      if (plannerRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function resetForm() {
    setEditingRoute(null);
    setStartPlace(null);
    setEndPlace(null);
    setTraveledAt("");
    setTransportMode("flight");
  }

  function startEdit(route) {
    setEditingRoute(route);
    setProfileId(route.profileId || profiles[0]?.id || "");
    setStartPlace(placeLookup.get(route.startPlaceId) || null);
    setEndPlace(placeLookup.get(route.endPlaceId) || null);
    setTraveledAt(route.dateDisplay || route.traveledAt || "");
    setTransportMode(route.transportMode || "flight");
    setOpen(true);
  }

  async function submit(event) {
    event.preventDefault();
    const ok = await onSaveRoute?.({
      id: editingRoute?.id,
      profileId,
      startPlaceId: startPlace?.id,
      endPlaceId: endPlace?.id,
      transportMode,
      traveledAt,
    });
    if (ok) resetForm();
  }

  return (
    <div className={`route-planner ${open ? "open" : ""}`} ref={plannerRef}>
      <button className="route-planner-trigger" onClick={() => setOpen((value) => !value)} type="button">
        <Plus size={15} />
        轨迹
      </button>
      {open && (
        <div className="route-planner-popover">
          <header>
            <div>
              <p className="eyebrow">Routes</p>
              <strong>{editingRoute ? "编辑轨迹" : "添加轨迹"}</strong>
            </div>
            <button aria-label="关闭轨迹面板" onClick={() => setOpen(false)} type="button">
              <X size={16} />
            </button>
          </header>
          <form className="route-form" onSubmit={submit}>
            <select
              disabled={!session || !isEditor}
              onChange={(event) => setProfileId(event.target.value)}
              value={profileId}
            >
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
            <RoutePlacePicker
              disabled={!session || !isEditor}
              label="起点"
              onSelect={setStartPlace}
              places={routeSearchPlaces}
              selected={startPlace}
            />
            <RoutePlacePicker
              disabled={!session || !isEditor}
              label="终点"
              onSelect={setEndPlace}
              places={routeSearchPlaces}
              selected={endPlace}
            />
            <select
              disabled={!session || !isEditor}
              onChange={(event) => setTransportMode(event.target.value)}
              value={transportMode}
            >
              {routeTransportOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <DatePrecisionInput disabled={!session || !isEditor} onChange={setTraveledAt} value={traveledAt} />
            <div className="route-form-actions">
              {editingRoute && (
                <button onClick={resetForm} type="button">
                  取消编辑
                </button>
              )}
              <button disabled={!session || !isEditor || isSaving || !startPlace || !endPlace} type="submit">
                {isSaving ? "保存中..." : editingRoute ? "保存修改" : "保存轨迹"}
              </button>
            </div>
          </form>
          {message && <p className="route-message">{message}</p>}
          <div className="route-list">
            <p>已添加轨迹</p>
            {routes.length === 0 && <small>还没有正式保存的轨迹。</small>}
            {routes.map((route) => {
              const start = placeLookup.get(route.startPlaceId);
              const end = placeLookup.get(route.endPlaceId);
              return (
                <div className="route-list-item" key={route.id}>
                  <span>
                    <strong>
                      {start ? displayPlaceName(start) : route.startPlaceId} → {end ? displayPlaceName(end) : route.endPlaceId}
                    </strong>
                    <small>{routeTransportLabel(route.transportMode)} · {route.dateDisplay || "未填写日期"}</small>
                  </span>
                  <span className="route-list-actions">
                    <button disabled={isSaving} onClick={() => startEdit(route)} type="button">
                      <Pencil size={13} />
                    </button>
                    <button disabled={isSaving} onClick={() => onDeleteRoute?.(route.id)} type="button">
                      <X size={14} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function RoutePlacePicker({ disabled, label, onSelect, places, selected }) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return places
      .filter((place) => placeSearchText(place).includes(needle))
      .sort((a, b) => displayPlaceName(a).localeCompare(displayPlaceName(b), "zh-CN"))
      .slice(0, 60);
  }, [places, query]);

  return (
    <label className="route-place-picker">
      <span>{label}</span>
      <input
        disabled={disabled}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={selected ? displayPlaceName(selected) : `搜索${label}地点`}
        value={query}
      />
      {selected && (
        <em>
          <FlagIcon place={selected} />
          {displayPlaceName(selected)}
        </em>
      )}
      {query.trim() && results.length > 0 && (
        <div className="route-place-results">
          {results.map((place) => (
            <button
              key={place.id}
              onClick={() => {
                onSelect(place);
                setQuery("");
              }}
              type="button"
            >
              <FlagIcon place={place} />
              <span>
                <strong>{displayPlaceName(place)}</strong>
                <small>{displayCountryName({ id: place.countryCode, isoA2: place.isoA2, localName: place.countryName })}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </label>
  );
}

function AceternityStyleGlobeV2({
  activeProfile,
  allCountryPoints = [],
  countryPoints = [],
  isEditor,
  isSaving,
  onDeleteRoute,
  onSaveRoute,
  points,
  profiles,
  routeMessage,
  routes,
  searchPlaces,
  session,
  visits,
}) {
  const [speedIndex, setSpeedIndex] = useState(2);
  const [resetTick, setResetTick] = useState(0);
  const [showAllCountries, setShowAllCountries] = useState(false);
  const [cardRef, isVisualActive] = useInViewport("120px", 96);
  const speed = GLOBE_SPEEDS[speedIndex];
  const displayedCountryPoints = useMemo(() => {
    const source = showAllCountries ? allCountryPoints : countryPoints;
    const hasVisitedAntarctica = source.some((point) => point.id === "ATA" || point.id === "ATA-SOUTH-POLE" || point.flag === "AQ");
    const withoutAntarctica = source.filter((point) => point.id !== "ATA" && point.id !== "ATA-SOUTH-POLE");
    if (hasVisitedAntarctica || showAllCountries) {
      return [...withoutAntarctica, antarcticaGlobePoint()];
    }
    return withoutAntarctica;
  }, [allCountryPoints, countryPoints, showAllCountries]);

  function changeSpeed(direction) {
    setSpeedIndex((value) => Math.max(0, Math.min(GLOBE_SPEEDS.length - 1, value + direction)));
  }

  function resetGlobes() {
    setSpeedIndex(2);
    setResetTick((value) => value + 1);
  }

  return (
    <article
      id="spherical-globe-section"
      className={`journey-card globe-card aceternity-globe-card ${isVisualActive ? "visual-active" : "visual-paused"}`}
      ref={cardRef}
    >
      <div>
        <div>
          <p className="eyebrow">Globe</p>
          <h3>球形足迹</h3>
        </div>
        <div className="globe-card-actions">
          <span>{points.length} 个地点</span>
          <button className="globe-reset-button" type="button" onClick={resetGlobes} aria-label="重置两个球体">
            <RotateCcw size={15} />
          </button>
          <div className="globe-speed-control" aria-label="调整球体转速">
            <button
              aria-label="减慢地球转速"
              disabled={speedIndex === 0}
              onClick={() => changeSpeed(-1)}
              type="button"
            >
              <ChevronLeft size={16} />
            </button>
            <strong>{speed.toFixed(1)}x</strong>
            <button
              aria-label="加快地球转速"
              disabled={speedIndex === GLOBE_SPEEDS.length - 1}
              onClick={() => changeSpeed(1)}
              type="button"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
      <RoutePlanner
        activeProfile={activeProfile}
        isEditor={isEditor}
        isSaving={isSaving}
        message={routeMessage}
        onDeleteRoute={onDeleteRoute}
        onSaveRoute={onSaveRoute}
        profiles={profiles}
        routes={routes}
        searchPlaces={searchPlaces}
        session={session}
        visits={visits}
      />
      <div className="globe-visual-pair">
        <div className="country-globe-stage">
          <SatellitePinGlobe
          active={isVisualActive}
          ariaLabel="国家国旗地球足迹"
          markerMode="flag"
          points={displayedCountryPoints}
          resetTick={resetTick}
          speed={speed}
          />
        </div>
        <SatellitePinGlobe
          active={isVisualActive}
          ariaLabel="城市图钉地球足迹"
          markerMode="pin"
          points={points}
          resetTick={resetTick}
          speed={speed}
        />
      </div>
      <button
        className={`country-globe-toggle ${showAllCountries ? "active" : ""}`}
        onClick={() => setShowAllCountries((value) => !value)}
        type="button"
      >
        {showAllCountries ? "只看去过国家" : "显示全部国家"}
      </button>
    </article>
  );
}

function AceternityStyleGlobe({
  activeProfile,
  arcs,
  countryPoints,
  isEditor,
  isSaving,
  onDeleteRoute,
  onSaveRoute,
  points,
  profiles,
  routeMessage,
  routes,
  searchPlaces,
  session,
  visits,
  worldDots,
}) {
  const [speedIndex, setSpeedIndex] = useState(2);
  const [resetTick, setResetTick] = useState(0);
  const [cardRef, isVisualActive] = useInViewport("320px");
  const speed = GLOBE_SPEEDS[speedIndex];

  function changeSpeed(direction) {
    setSpeedIndex((value) => Math.max(0, Math.min(GLOBE_SPEEDS.length - 1, value + direction)));
  }

  function resetGlobes() {
    setSpeedIndex(2);
    setResetTick((value) => value + 1);
  }

  return (
    <article
      className={`journey-card globe-card aceternity-globe-card ${isVisualActive ? "visual-active" : "visual-paused"}`}
      ref={cardRef}
    >
      <div>
        <div>
          <p className="eyebrow">Globe</p>
          <h3>球形足迹</h3>
        </div>
        <div className="globe-card-actions">
          <span>{points.length} 个地点</span>
          <button className="globe-reset-button" type="button" onClick={resetGlobes} aria-label="重置两个球体">
            <RotateCcw size={15} />
          </button>
          <div className="globe-speed-control" aria-label="调整球体转速">
            <button
              aria-label="减慢地球转速"
              disabled={speedIndex === 0}
              onClick={() => changeSpeed(-1)}
              type="button"
            >
              <ChevronLeft size={16} />
            </button>
            <strong>{speed.toFixed(1)}x</strong>
            <button
              aria-label="加快地球转速"
              disabled={speedIndex === GLOBE_SPEEDS.length - 1}
              onClick={() => changeSpeed(1)}
              type="button"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>
      <RoutePlanner
        isEditor={isEditor}
        isSaving={isSaving}
        message={routeMessage}
        onDeleteRoute={onDeleteRoute}
        onSaveRoute={onSaveRoute}
        profiles={profiles}
        routes={routes}
        searchPlaces={searchPlaces}
        session={session}
        visits={visits}
      />
      <div className="globe-visual-pair">
      <svg
        className="aceternity-globe"
        onPointerCancel={finishDrag}
        onPointerDown={handlePointerDown}
        onPointerUp={finishDrag}
        ref={globeSvgRef}
        role="img"
        style={{ "--globe-zoom": zoom }}
        viewBox="0 0 100 100"
        aria-label="球形地球足迹"
      >
        <defs>
          <radialGradient id="aceternityGlobeSurface" cx="42%" cy="22%" r="82%">
            <stop offset="0%" stopColor="#123a74" />
            <stop offset="38%" stopColor="#061a56" />
            <stop offset="72%" stopColor="#020617" />
            <stop offset="100%" stopColor="#e6f6ff" />
          </radialGradient>
          <radialGradient id="aceternityGlobeShade" cx="50%" cy="22%" r="82%">
            <stop offset="0%" stopColor="#ffffff00" />
            <stop offset="63%" stopColor="#ffffff00" />
            <stop offset="100%" stopColor="#e0f7ffdd" />
          </radialGradient>
          <clipPath id="aceternityGlobeClip">
            <circle cx="50" cy="50" r="42.8" />
          </clipPath>
          <filter id="aceternityPointGlow">
            <feGaussianBlur stdDeviation="1.35" />
          </filter>
        </defs>
        <circle cx="50" cy="50" r="42.8" fill="url(#aceternityGlobeSurface)" />
        <g clipPath="url(#aceternityGlobeClip)">
          {landDots.map((point) => (
            <circle
              cx={point.x}
              cy={point.y}
              fill="#78c8ff"
              key={point.id}
              opacity={point.opacity * 0.45}
              r="0.22"
            />
          ))}
          {routeSegments.map((path, index) => (
            <path
              className="globe-route"
              d={path}
              key={`globe-route-${index}`}
            />
          ))}
          {projectedPoints.map((point, index) => (
            <g className="globe-visit-point" key={point.id}>
              <circle cx={point.x} cy={point.y} fill="#38bdf8" filter="url(#aceternityPointGlow)" opacity="0.2" r="1.32" />
              <circle cx={point.x} cy={point.y} fill="#0284c7" r="0.52" />
              {index % 8 === 0 && <circle className="globe-ring" cx={point.x} cy={point.y} fill="none" r="0.82" />}
            </g>
          ))}
        </g>
        <circle cx="50" cy="50" r="42.8" fill="url(#aceternityGlobeShade)" />
        <circle cx="50" cy="50" r="42.8" fill="none" stroke="#cbeeff" strokeOpacity="0.58" strokeWidth="0.72" />
      </svg>
        <SatellitePinGlobe active={isVisualActive} points={points} resetTick={resetTick} speed={speed} />
      </div>
    </article>
  );
}

function createPinTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.shadowColor = "rgba(0,0,0,0.55)";
  context.shadowBlur = 10;
  context.shadowOffsetY = 4;
  context.font = "64px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("📍", 48, 49);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createFlagTexture(flag, fallbackLabel) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.shadowColor = "rgba(15, 23, 42, 0.28)";
  context.shadowBlur = 12;
  context.shadowOffsetY = 5;
  context.fillStyle = "rgba(255,255,255,0.96)";
  context.beginPath();
  context.arc(64, 64, 41, 0, Math.PI * 2);
  context.fill();
  context.shadowColor = "transparent";
  context.lineWidth = 3;
  context.strokeStyle = "rgba(203, 213, 225, 0.92)";
  context.stroke();
  context.font = "54px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(flag || fallbackLabel?.slice(0, 2) || "•", 64, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createFlagBadgeTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.shadowColor = "rgba(15, 23, 42, 0.28)";
  context.shadowBlur = 12;
  context.shadowOffsetY = 5;
  context.fillStyle = "rgba(255,255,255,0.96)";
  context.beginPath();
  context.arc(64, 64, 42, 0, Math.PI * 2);
  context.fill();
  context.shadowColor = "transparent";
  context.lineWidth = 3;
  context.strokeStyle = "rgba(203, 213, 225, 0.92)";
  context.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function loadTextureFromCandidates(loader, urls, onLoad, onFail) {
  const candidates = Array.from(new Set((urls || []).filter(Boolean)));
  let index = 0;
  const tryNext = () => {
    if (index >= candidates.length) {
      onFail?.();
      return;
    }
    const url = candidates[index];
    index += 1;
    loader.load(url, onLoad, undefined, tryNext);
  };
  tryNext();
}

function latLngToVector3(lat, lng, radius) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function SatellitePinGlobe({ active, ariaLabel = "真实纹理 3D 地球足迹", markerMode = "pin", points = [], resetTick, speed }) {
  const mountRef = useRef(null);
  const cameraRef = useRef(null);
  const controlsRef = useRef(null);
  const activeRef = useRef(active);
  const speedRef = useRef(speed);
  const satelliteZoomRef = useRef(1.08);
  const globeStateRef = useRef(null);
  speedRef.current = speed;

  useEffect(() => {
    activeRef.current = active;
    if (active) {
      globeStateRef.current?.wakeLoop();
    } else {
      globeStateRef.current?.pauseLoop();
    }
  }, [active]);

  useEffect(() => {
    const mount = mountRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!mount || !camera || !controls) return;
    satelliteZoomRef.current = 1.08;
    mount.style.setProperty("--satellite-zoom", "1.08");
    globeStateRef.current?.resetRotation();
    camera.position.set(0, 0, 7);
    controls.target.set(0, 0, 0);
    controls.update();
    globeStateRef.current?.renderScene(true);
  }, [resetTick]);

  // 1. WebGL 地球场景、贴图与交互控制器仅按 markerMode 初始化一次，切换国家点集时不销毁重建球体（彻底杜绝闪蓝球与视角重置）
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    const width = mount.clientWidth || 520;
    const height = mount.clientHeight || width;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(0, 0, 7);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);
    const tooltip = document.createElement("div");
    tooltip.className = "globe-flag-tooltip";
    mount.appendChild(tooltip);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.minDistance = 4.45;
    controls.maxDistance = 9.2;
    controls.autoRotate = false;
    controlsRef.current = controls;
    mount.style.setProperty("--satellite-zoom", satelliteZoomRef.current.toFixed(2));

    const basePath = ASSET_BASE_URL;
    const textureLoader = new THREE.TextureLoader();
    textureLoader.setCrossOrigin("anonymous");

    let earthTexture = null;
    let bumpTexture = null;
    const textureRetryTimers = new Set();

    const globeRoot = new THREE.Group();
    globeRoot.rotation.y = THREE.MathUtils.degToRad(-110);
    scene.add(globeRoot);

    const earthMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color("#0f2440"),
      roughness: 0.72,
      metalness: 0,
    });

    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(2, 96, 96),
      earthMaterial
    );
    globeRoot.add(earth);

    let disposed = false;

    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(2.08, 96, 96),
      new THREE.MeshBasicMaterial({
        color: "#7dd3fc",
        transparent: true,
        opacity: 0,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    atmosphere.visible = false;
    globeRoot.add(atmosphere);

    scene.add(new THREE.AmbientLight("#d8f4ff", 0.9));
    const keyLight = new THREE.DirectionalLight("#ffffff", 2.4);
    keyLight.position.set(4.2, 3.4, 5.6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight("#7dd3fc", 1.4);
    rimLight.position.set(-4, 1.3, -2.5);
    scene.add(rimLight);

    const markerGroup = new THREE.Group();
    globeRoot.add(markerGroup);

    const isFlagMode = markerMode === "flag";
    const pinHeadGeometry = new THREE.SphereGeometry(0.026, 18, 18);
    const pinStemGeometry = new THREE.CylinderGeometry(0.0032, 0.0032, 0.08, 8);
    const flagStemGeometry = new THREE.CylinderGeometry(0.0024, 0.0024, 0.26, 8);
    const flagBadgeTexture = createFlagBadgeTexture();
    const pinHeadMaterial = new THREE.MeshPhongMaterial({
      color: "#f43f72",
      emissive: "#7f1232",
      emissiveIntensity: 0.12,
      shininess: 54,
    });
    const pinStemMaterial = new THREE.MeshPhongMaterial({
      color: "#d6d3d1",
      shininess: 28,
    });

    const flagTextureCache = new Map();
    const flagSpritesRef = { current: [] };
    const disposableMarkerMaterialsRef = { current: [] };

    const worldNormal = new THREE.Vector3();
    const worldSurface = new THREE.Vector3();
    const toCamera = new THREE.Vector3();
    const screenPosition = new THREE.Vector3();

    const hideTooltip = () => {
      tooltip.classList.remove("visible");
    };
    const isPinFacingCamera = (pin) => {
      if (!pin?.userData?.normal || !pin.userData.surfacePosition) return false;
      worldNormal.copy(pin.userData.normal).applyQuaternion(globeRoot.quaternion);
      worldSurface.copy(pin.userData.surfacePosition).applyQuaternion(globeRoot.quaternion);
      toCamera.copy(camera.position).sub(worldSurface).normalize();
      return worldNormal.dot(toCamera) > 0.08;
    };

    let frame = 0;
    let lastFrameTime = 0;
    let isDragging = false;
    const onControlsStart = () => {
      isDragging = true;
    };
    const onControlsEnd = () => {
      isDragging = false;
    };
    controls.addEventListener("start", onControlsStart);
    controls.addEventListener("end", onControlsEnd);

    const renderScene = (force = false) => {
      if (disposed) return;
      // 当动画循环已在跑时，贴图/国旗异步加载无需额外同步 render，交由下一帧 rAF 统一绘制且绝不推进自转
      if (!force && frame) return;
      markerGroup.children.forEach((pin) => {
        const visible = isPinFacingCamera(pin);
        pin.visible = visible;
        if (isFlagMode) {
          pin.children.forEach((child) => {
            if (child.isSprite) child.visible = visible;
          });
        }
      });
      renderer.render(scene, camera);
    };

    const pauseLoop = () => {
      lastFrameTime = 0;
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const animate = (nowMs) => {
      frame = 0;
      if (disposed || !activeRef.current) return;
      const dt = lastFrameTime > 0 ? Math.min(Math.max((nowMs - lastFrameTime) * 0.001, 0), 0.05) : 0;
      lastFrameTime = nowMs;
      if (!isDragging && dt > 0 && speedRef.current > 0) {
        // 按真实时间增量匀速推进地球自转（与鼠标移动、贴图加载、帧率波动、60Hz/120Hz/144Hz 刷新率彻底解耦）
        globeRoot.rotation.y += ((Math.PI * 2) / 60) * (2 * speedRef.current) * dt;
      }
      // 仅用于用户手动拖拽后的平滑阻尼，同样做帧率归一化
      controls.dampingFactor = dt > 0 ? 1 - Math.pow(1 - 0.05, dt * 60) : 0.05;
      controls.update();
      renderScene(true);
      frame = window.requestAnimationFrame(animate);
    };
    const wakeLoop = () => {
      if (disposed || !activeRef.current || frame) return;
      lastFrameTime = 0;
      frame = window.requestAnimationFrame(animate);
    };

    const loadTextureWithRetry = (url, type, maxRetries = 5, attempt = 0) => {
      if (disposed) return;
      textureLoader.load(
        url,
        (loadedTexture) => {
          if (disposed) {
            loadedTexture.dispose();
            return;
          }
          if (type === "map") {
            loadedTexture.colorSpace = THREE.SRGBColorSpace;
            loadedTexture.anisotropy = 16;
            if (earthTexture) earthTexture.dispose();
            earthTexture = loadedTexture;
            earthMaterial.color.set("#ffffff");
            earthMaterial.map = loadedTexture;
            earthMaterial.needsUpdate = true;
            renderScene();
          } else if (type === "bump") {
            loadedTexture.anisotropy = 8;
            if (bumpTexture) bumpTexture.dispose();
            bumpTexture = loadedTexture;
            earthMaterial.bumpMap = loadedTexture;
            earthMaterial.bumpScale = 0.05;
            earthMaterial.needsUpdate = true;
            renderScene();
          }
        },
        undefined,
        (err) => {
          if (disposed) return;
          console.warn(`Globe texture (${type}) load failed on attempt ${attempt + 1}:`, err);
          if (attempt < maxRetries) {
            const tid = window.setTimeout(() => {
              textureRetryTimers.delete(tid);
              if (disposed) return;
              const retryUrl = `${url.split("?")[0]}?retry=${attempt}-${Date.now()}`;
              loadTextureWithRetry(retryUrl, type, maxRetries, attempt + 1);
            }, 1500 * (attempt + 1));
            textureRetryTimers.add(tid);
          }
        }
      );
    };

    loadTextureWithRetry(`${basePath}textures/earth-blue-marble.jpg`, "map");
    loadTextureWithRetry(`${basePath}textures/earth-topology.png`, "bump");

    const handleWheel = (event) => {
      event.preventDefault();
      event.stopPropagation();
      satelliteZoomRef.current = THREE.MathUtils.clamp(
        satelliteZoomRef.current + (event.deltaY < 0 ? 0.06 : -0.06),
        0.72,
        1.28,
      );
      mount.style.setProperty("--satellite-zoom", satelliteZoomRef.current.toFixed(2));
    };
    renderer.domElement.addEventListener("wheel", handleWheel, { passive: false });

    let pointerMoveRafId = 0;
    let latestPointerClientX = 0;
    let latestPointerClientY = 0;
    const runPointerHitTest = () => {
      pointerMoveRafId = 0;
      if (disposed) return;
      const sprites = flagSpritesRef.current;
      if (!isFlagMode || sprites.length === 0) return;
      globeRoot.updateMatrixWorld();
      camera.updateMatrixWorld();
      const rect = renderer.domElement.getBoundingClientRect();
      const pointerX = latestPointerClientX - rect.left;
      const pointerY = latestPointerClientY - rect.top;
      const hitRadius = 18 * satelliteZoomRef.current;
      let closest = null;
      sprites.forEach((sprite) => {
        const pin = sprite.userData.pin;
        if (
          !pin ||
          !pin.visible ||
          !sprite.visible ||
          sprite.material.opacity <= 0.05 ||
          !isPinFacingCamera(pin)
        ) {
          return;
        }
        sprite.getWorldPosition(screenPosition);
        screenPosition.project(camera);
        if (screenPosition.z < -1 || screenPosition.z > 1) return;
        const x = (screenPosition.x * 0.5 + 0.5) * rect.width;
        const y = (-screenPosition.y * 0.5 + 0.5) * rect.height;
        const distance = Math.hypot(pointerX - x, pointerY - y);
        if (distance <= hitRadius && (!closest || distance < closest.distance)) {
          closest = { sprite, distance };
        }
      });
      if (!closest) {
        hideTooltip();
        return;
      }
      const mountRect = mount.getBoundingClientRect();
      tooltip.textContent = closest.sprite.userData.label;
      tooltip.style.left = `${latestPointerClientX - mountRect.left + 14}px`;
      tooltip.style.top = `${latestPointerClientY - mountRect.top + 14}px`;
      tooltip.classList.add("visible");
    };
    const handlePointerMove = (event) => {
      if (!isFlagMode || flagSpritesRef.current.length === 0) return;
      latestPointerClientX = event.clientX;
      latestPointerClientY = event.clientY;
      if (!pointerMoveRafId) {
        pointerMoveRafId = window.requestAnimationFrame(runPointerHitTest);
      }
    };
    const handlePointerLeave = () => {
      if (pointerMoveRafId) {
        window.cancelAnimationFrame(pointerMoveRafId);
        pointerMoveRafId = 0;
      }
      hideTooltip();
    };
    renderer.domElement.addEventListener("pointermove", handlePointerMove, { passive: true });
    renderer.domElement.addEventListener("pointerleave", handlePointerLeave);

    let globeResizeRafId = null;
    const resizeObserver = new ResizeObserver(([entry]) => {
      if (globeResizeRafId) cancelAnimationFrame(globeResizeRafId);
      globeResizeRafId = requestAnimationFrame(() => {
        if (disposed) return;
        const nextWidth = entry.contentRect.width || width;
        const nextHeight = entry.contentRect.height || nextWidth;
        camera.aspect = nextWidth / nextHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(nextWidth, nextHeight);
        renderScene(true);
      });
    });
    resizeObserver.observe(mount);

    globeStateRef.current = {
      isFlagMode,
      markerGroup,
      textureLoader,
      pinHeadGeometry,
      pinStemGeometry,
      flagStemGeometry,
      pinHeadMaterial,
      pinStemMaterial,
      flagBadgeTexture,
      flagTextureCache,
      flagSpritesRef,
      disposableMarkerMaterialsRef,
      hideTooltip,
      renderScene,
      resetRotation: () => {
        globeRoot.rotation.y = THREE.MathUtils.degToRad(-110);
      },
      wakeLoop,
      pauseLoop,
      isDisposed: () => disposed,
    };

    renderScene(true);
    if (activeRef.current) wakeLoop();

    return () => {
      disposed = true;
      pauseLoop();
      controls.removeEventListener("start", onControlsStart);
      controls.removeEventListener("end", onControlsEnd);
      globeStateRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      if (pointerMoveRafId) window.cancelAnimationFrame(pointerMoveRafId);
      if (globeResizeRafId) window.cancelAnimationFrame(globeResizeRafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("wheel", handleWheel);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerleave", handlePointerLeave);
      controls.dispose();
      earth.geometry.dispose();
      earth.material.dispose();
      atmosphere.geometry.dispose();
      atmosphere.material.dispose();
      pinHeadGeometry.dispose();
      pinStemGeometry.dispose();
      flagStemGeometry.dispose();
      pinHeadMaterial.dispose();
      pinStemMaterial.dispose();
      flagBadgeTexture.dispose();
      disposableMarkerMaterialsRef.current.forEach((material) => material.dispose());
      disposableMarkerMaterialsRef.current = [];
      flagTextureCache.forEach((texture) => texture.dispose());
      flagTextureCache.clear();
      textureRetryTimers.forEach((tid) => window.clearTimeout(tid));
      textureRetryTimers.clear();
      if (earthTexture) earthTexture.dispose();
      if (bumpTexture) bumpTexture.dispose();
      renderer.dispose();
      mount.replaceChildren();
    };
  }, [markerMode]);

  // 2. 点集变化（如切换“显示全部国家 / 只看去过国家”）时仅热更新 markerGroup，球体贴图与旋转角度零中断零闪烁
  useEffect(() => {
    const state = globeStateRef.current;
    if (!state || state.isDisposed()) return undefined;

    let cancelled = false;
    const {
      isFlagMode,
      markerGroup,
      textureLoader,
      pinHeadGeometry,
      pinStemGeometry,
      flagStemGeometry,
      pinHeadMaterial,
      pinStemMaterial,
      flagBadgeTexture,
      flagTextureCache,
      flagSpritesRef,
      disposableMarkerMaterialsRef,
      hideTooltip,
      renderScene,
    } = state;

    markerGroup.clear();
    disposableMarkerMaterialsRef.current.forEach((material) => material.dispose());
    disposableMarkerMaterialsRef.current = [];
    flagSpritesRef.current = [];
    hideTooltip();

    const localUp = new THREE.Vector3(0, 1, 0);
    const nextFlagSprites = [];
    const nextMaterials = [];

    points.forEach((point) => {
      const normal = latLngToVector3(point.lat, point.lng, 1).normalize();
      const pin = new THREE.Group();
      pin.quaternion.setFromUnitVectors(localUp, normal);
      pin.userData.normal = normal;
      pin.userData.surfacePosition = normal.clone().multiplyScalar(2);

      if (isFlagMode) {
        const stem = new THREE.Mesh(flagStemGeometry, pinStemMaterial);
        stem.position.set(0, 2.13, 0);
        const cacheKey = (point.flagIconUrls || []).find(Boolean) || point.id || "";
        const cachedTexture = cacheKey ? flagTextureCache.get(cacheKey) : null;

        const badgeMaterial = new THREE.SpriteMaterial({
          depthTest: false,
          depthWrite: false,
          map: flagBadgeTexture,
          opacity: cachedTexture ? 0 : 0.82,
          transparent: true,
        });
        nextMaterials.push(badgeMaterial);
        const badge = new THREE.Sprite(badgeMaterial);
        badge.position.set(0, 2.31, -0.006);
        badge.scale.set(0.18, 0.18, 1);
        badge.renderOrder = 20;

        const flagMaterial = new THREE.SpriteMaterial({
          depthTest: false,
          depthWrite: false,
          map: cachedTexture || null,
          opacity: cachedTexture ? 1 : 0,
          transparent: true,
        });
        nextMaterials.push(flagMaterial);
        const sprite = new THREE.Sprite(flagMaterial);
        sprite.position.set(0, 2.31, 0.012);
        sprite.scale.set(0.18, 0.18, 1);
        sprite.renderOrder = 30;
        sprite.userData.label = point.name || point.country || point.id || "";
        sprite.userData.pin = pin;
        nextFlagSprites.push(sprite);

        if (!cachedTexture) {
          loadTextureFromCandidates(textureLoader, point.flagIconUrls, (texture) => {
            if (state.isDisposed()) {
              texture.dispose();
              return;
            }
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.anisotropy = 16;
            if (cacheKey) {
              const existing = flagTextureCache.get(cacheKey);
              if (existing && existing !== texture) {
                texture.dispose();
                if (!cancelled) {
                  flagMaterial.map = existing;
                  flagMaterial.opacity = 1;
                  flagMaterial.needsUpdate = true;
                  badgeMaterial.opacity = 0;
                  badgeMaterial.needsUpdate = true;
                  renderScene();
                }
                return;
              }
              flagTextureCache.set(cacheKey, texture);
            }
            if (cancelled) return;
            flagMaterial.map = texture;
            flagMaterial.opacity = 1;
            flagMaterial.needsUpdate = true;
            badgeMaterial.opacity = 0;
            badgeMaterial.needsUpdate = true;
            renderScene();
          });
        }
        pin.add(stem, badge, sprite);
      } else {
        const stem = new THREE.Mesh(pinStemGeometry, pinStemMaterial);
        stem.position.set(0, 2.05, 0);
        const head = new THREE.Mesh(pinHeadGeometry, pinHeadMaterial);
        head.position.set(0, 2.11, 0);
        pin.add(stem, head);
      }
      markerGroup.add(pin);
    });

    flagSpritesRef.current = nextFlagSprites;
    disposableMarkerMaterialsRef.current = nextMaterials;
    renderScene();

    return () => {
      cancelled = true;
    };
  }, [markerMode, points]);

  return (
    <div
      aria-label={ariaLabel}
      className={`satellite-globe satellite-globe-mount ${markerMode === "flag" ? "flag-globe" : "pin-globe"}`}
      ref={mountRef}
      role="img"
    />
  );

  const textureOffset = ((rotation % 360) / 360) * -42;
  const pins = useMemo(
    () =>
      points
        .slice(0, 180)
        .map((point) => ({ ...point, ...projectAceternityGlobePoint(point, rotation - 32, 40.5) }))
        .filter((point) => point.z > 0.08)
        .sort((a, b) => a.z - b.z)
        .slice(-18),
    [points, rotation],
  );

  return (
    <svg className="satellite-globe" viewBox="0 0 100 100" role="img" aria-label="遥感风格地球足迹">
      <defs>
        <radialGradient id="satelliteOcean" cx="34%" cy="26%" r="74%">
          <stop offset="0%" stopColor="#244f86" />
          <stop offset="42%" stopColor="#071f46" />
          <stop offset="74%" stopColor="#020817" />
          <stop offset="100%" stopColor="#00030a" />
        </radialGradient>
        <linearGradient id="satelliteLand" x1="0%" x2="100%" y1="0%" y2="100%">
          <stop offset="0%" stopColor="#e2e7cf" />
          <stop offset="36%" stopColor="#8ea15f" />
          <stop offset="72%" stopColor="#694b2f" />
          <stop offset="100%" stopColor="#2f3f2b" />
        </linearGradient>
        <linearGradient id="satelliteIce" x1="0%" x2="100%" y1="0%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#b7d9f1" />
        </linearGradient>
        <radialGradient id="satelliteShade" cx="66%" cy="34%" r="72%">
          <stop offset="0%" stopColor="#00000000" />
          <stop offset="54%" stopColor="#00000018" />
          <stop offset="100%" stopColor="#000000c5" />
        </radialGradient>
        <radialGradient id="satelliteBottomGlow" cx="54%" cy="118%" r="56%">
          <stop offset="0%" stopColor="#eafafff0" />
          <stop offset="42%" stopColor="#b9dcef91" />
          <stop offset="100%" stopColor="#ffffff00" />
        </radialGradient>
        <pattern id="satelliteSpeckles" width="2.6" height="2.6" patternUnits="userSpaceOnUse">
          <circle cx="0.75" cy="0.75" r="0.18" fill="#dff7ff" opacity="0.2" />
        </pattern>
        <clipPath id="satelliteGlobeClip">
          <circle cx="50" cy="50" r="42.5" />
        </clipPath>
        <filter id="satelliteBlur">
          <feGaussianBlur stdDeviation="0.45" />
        </filter>
      </defs>
      <circle cx="50" cy="50" r="42.5" fill="url(#satelliteOcean)" />
      <g clipPath="url(#satelliteGlobeClip)">
        <rect x="6" y="6" width="88" height="88" fill="url(#satelliteSpeckles)" opacity="0.7" />
        <g className="satellite-texture" transform={`translate(${textureOffset.toFixed(2)} 0)`}>
          {[-44, 0, 44].map((offset) => (
            <g key={offset} transform={`translate(${offset} 0)`}>
              <path className="satellite-land" d="M26 20 C34 10 49 12 58 20 C62 27 55 34 45 32 C36 31 29 28 26 20Z" fill="url(#satelliteIce)" opacity="0.82" />
              <path className="satellite-land" d="M14 31 C24 20 39 24 44 35 C42 45 36 48 29 55 C22 50 15 43 14 31Z" fill="url(#satelliteLand)" opacity="0.88" />
              <path className="satellite-land" d="M31 55 C39 57 42 67 37 79 C29 74 25 64 31 55Z" fill="url(#satelliteLand)" opacity="0.76" />
              <path className="satellite-land" d="M51 33 C61 21 78 24 87 37 C92 48 85 59 72 58 C59 56 49 47 51 33Z" fill="url(#satelliteLand)" opacity="0.9" />
              <path className="satellite-land" d="M64 57 C73 58 80 66 79 75 C69 77 62 70 64 57Z" fill="url(#satelliteLand)" opacity="0.72" />
              <path className="satellite-cloud" d="M19 25 C30 20 44 20 54 26 M50 45 C64 37 78 39 91 45 M18 62 C31 57 43 59 55 65" fill="none" stroke="#ffffff" strokeLinecap="round" strokeOpacity="0.23" strokeWidth="1.4" />
            </g>
          ))}
        </g>
        <rect x="0" y="0" width="100" height="100" fill="#ffffff" filter="url(#satelliteBlur)" opacity="0.03" />
        {pins.map((point) => (
          <text
            className="satellite-pin"
            dominantBaseline="central"
            key={point.id}
            opacity={Math.min(1, point.opacity + 0.18)}
            textAnchor="middle"
            x={point.x}
            y={point.y}
          >
            📍
          </text>
        ))}
      </g>
      <circle cx="50" cy="50" r="42.5" fill="url(#satelliteShade)" />
      <circle cx="50" cy="50" r="42.5" fill="url(#satelliteBottomGlow)" />
      <circle cx="50" cy="50" r="42.5" fill="none" stroke="#9bd8ff" strokeOpacity="0.55" strokeWidth="0.58" />
      <path d="M9 18 C29 -6 72 -3 91 23" fill="none" stroke="#93dfff" strokeLinecap="round" strokeOpacity="0.35" strokeWidth="0.55" />
      <path d="M11 83 C30 106 72 105 90 78" fill="none" stroke="#93dfff" strokeLinecap="round" strokeOpacity="0.28" strokeWidth="0.55" />
    </svg>
  );
}

function projectAceternityFlatWorld(point) {
  return {
    x: ((point.lng + 180) / 360) * 800,
    y: ((90 - point.lat) / 180) * 400,
  };
}

function aceternityWorldRoutePath(start, end) {
  const a = projectAceternityFlatWorld(start);
  const b = projectAceternityFlatWorld(end);
  const bx = Math.abs(b.x - a.x) < 0.25 ? b.x + 0.35 : b.x;
  const dx = Math.abs(bx - a.x);
  const distance = Math.hypot(bx - a.x, b.y - a.y);
  const lift = Math.min(95, Math.max(28, distance * 0.19 + dx * 0.05));
  const cx = (a.x + bx) / 2;
  const cy = Math.min(a.y, b.y) - lift;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${bx.toFixed(1)} ${b.y.toFixed(1)}`;
}

function evalCssEaseOut(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // CSS ease-out cubic-bezier(0, 0, 0.58, 1) 牛顿迭代求解
  let u = t;
  for (let i = 0; i < 4; i += 1) {
    const inv = 1 - u;
    const x = 3 * inv * u * u * 0.58 + u * u * u;
    const dx = 3 * 0.58 * u * (2 - 3 * u) + 3 * u * u;
    if (Math.abs(dx) < 1e-6) break;
    u = Math.max(0, Math.min(1, u - (x - t) / dx));
  }
  const inv = 1 - u;
  return 3 * inv * u * u + u * u * u;
}

function AceternityStyleWorldMap({ arcs, points, worldDots }) {
  const [cardRef, isVisualActive] = useInViewport("260px");
  const [view, setView] = useState({ scale: 1.12, x: -48, y: -24 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const canvasRef = useRef(null);
  const dragRef = useRef({ active: false, x: 0, y: 0 });

  // 1. 预渲染静态点阵世界地图至高清离屏 Canvas（3300+ 点阵每帧仅一次 GPU 位图贴图，零 DOM/SVG 重排）
  const staticDotsCanvas = useMemo(() => {
    if (typeof document === "undefined" || worldDots.length === 0) return null;
    const scale = 3;
    const offscreen = document.createElement("canvas");
    offscreen.width = 800 * scale;
    offscreen.height = 400 * scale;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return null;
    ctx.scale(scale, scale);
    ctx.fillStyle = "#a8adb7";
    for (let i = 0; i < worldDots.length; i += 1) {
      const p = projectAceternityFlatWorld(worldDots[i]);
      let fade = 1;
      if (p.y < 16) fade = 0.15 + (p.y / 16) * 0.85;
      else if (p.y > 384) fade = 0.15 + ((400 - p.y) / 16) * 0.85;
      ctx.globalAlpha = 0.82 * Math.max(0.15, Math.min(1, fade));
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.98, 0, Math.PI * 2);
      ctx.fill();
    }
    return offscreen;
  }, [worldDots]);

  // 2. 预渲染单个足迹点柔光贴图（精确还原 r=7, opacity=0.38, feGaussianBlur stdDeviation=2）
  const glowSpriteCanvas = useMemo(() => {
    if (typeof document === "undefined") return null;
    const size = 64;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, "rgba(56, 189, 248, 0.38)");
    grad.addColorStop(0.42, "rgba(56, 189, 248, 0.33)");
    grad.addColorStop(0.62, "rgba(56, 189, 248, 0.18)");
    grad.addColorStop(0.82, "rgba(56, 189, 248, 0.05)");
    grad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }, []);

  // 3. 预计算轨迹贝塞尔曲线几何与延迟相位
  const preparedArcs = useMemo(
    () =>
      arcs.map((arc, index) => {
        const a = projectAceternityFlatWorld(arc.start);
        const b = projectAceternityFlatWorld(arc.end);
        const bx = Math.abs(b.x - a.x) < 0.25 ? b.x + 0.35 : b.x;
        const dx = Math.abs(bx - a.x);
        const distance = Math.hypot(bx - a.x, b.y - a.y);
        const lift = Math.min(95, Math.max(28, distance * 0.19 + dx * 0.05));
        const cx = (a.x + bx) / 2;
        const cy = Math.min(a.y, b.y) - lift;
        return {
          ax: a.x,
          ay: a.y,
          cx,
          cy,
          bx,
          by: b.y,
          delaySec: index * 0.055,
        };
      }),
    [arcs],
  );

  // 4. 预计算城市足迹点坐标
  const projectedPoints = useMemo(
    () =>
      points.slice(0, 170).map((point, index) => {
        const projected = projectAceternityFlatWorld(point);
        return {
          x: projected.x,
          y: projected.y,
          pulse: index % 2 === 0,
        };
      }),
    [points],
  );

  function clampWorldView(next) {
    const scale = Math.max(1, Math.min(5, next.scale));
    const maxX = 800 * (scale - 1);
    const maxY = 400 * (scale - 1);
    return {
      scale,
      x: Math.max(-maxX, Math.min(0, next.x)),
      y: Math.max(-maxY, Math.min(0, next.y)),
    };
  }

  function zoomWorldMap(nextScale, origin = { x: 400, y: 200 }) {
    setView((current) => {
      const scale = Math.max(1, Math.min(5, nextScale));
      if (scale === current.scale) return current;
      const ratio = scale / current.scale;
      return clampWorldView({
        scale,
        x: origin.x - (origin.x - current.x) * ratio,
        y: origin.y - (origin.y - current.y) * ratio,
      });
    });
  }

  function clientToMapCoords(clientX, clientY) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 400, y: 200, fitScale: 1 };
    const fitScale = Math.min(rect.width / 800, rect.height / 400);
    const ox = (rect.width - 800 * fitScale) / 2;
    const oy = (rect.height - 400 * fitScale) / 2;
    return {
      x: (clientX - rect.left - ox) / fitScale,
      y: (clientY - rect.top - oy) / fitScale,
      fitScale,
    };
  }

  useEffect(() => {
    const card = cardRef.current;
    const canvas = canvasRef.current;
    if (!card && !canvas) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const origin = clientToMapCoords(event.clientX, event.clientY);
      zoomWorldMap(viewRef.current.scale * (event.deltaY < 0 ? 1.18 : 0.84), origin);
    };
    card?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      card?.removeEventListener("wheel", onWheel);
    };
  }, []);

  function handleWorldPointerDown(event) {
    if (event.button !== 0) return;
    dragRef.current = { active: true, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handleWorldPointerMove(event) {
    if (!dragRef.current.active) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const fitScale = Math.min(rect.width / 800, rect.height / 400);
    const dx = (event.clientX - dragRef.current.x) / fitScale;
    const dy = (event.clientY - dragRef.current.y) / fitScale;
    dragRef.current = { active: true, x: event.clientX, y: event.clientY };
    setView((current) => clampWorldView({ ...current, x: current.x + dx, y: current.y + dy }));
  }

  function handleWorldPointerUp(event) {
    dragRef.current.active = false;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }

  // 5. 高帧率 Canvas 2D 渲染循环（零 DOM 布局、零样式重算，可视区满帧丝滑，离屏自动完全休眠）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    // 预生成每条弧线的渐变对象，避免 rAF 热循环每帧分配临时对象
    const arcGradients = preparedArcs.map((arc) => {
      const grad = ctx.createLinearGradient(arc.ax, arc.ay, arc.bx, arc.by);
      grad.addColorStop(0, "rgba(255, 255, 255, 0)");
      grad.addColorStop(0.08, "rgba(14, 165, 233, 0.96)");
      grad.addColorStop(0.92, "rgba(14, 165, 233, 0.96)");
      grad.addColorStop(1, "rgba(255, 255, 255, 0)");
      return grad;
    });

    let cssW = 0;
    let cssH = 0;
    let dpr = 1;
    let rafId = 0;
    let disposed = false;

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      const nextW = Math.max(1, Math.round(rect.width || 800));
      const nextH = Math.max(1, Math.round(rect.height || 400));
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextW !== cssW || nextH !== cssH || nextDpr !== dpr) {
        cssW = nextW;
        cssH = nextH;
        dpr = nextDpr;
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
    };

    const drawFrame = (nowMs) => {
      if (disposed) return;
      if (cssW <= 0 || cssH <= 0) resizeCanvas();

      const nowSec = nowMs * 0.001;
      const curView = viewRef.current;
      const fitScale = Math.min(cssW / 800, cssH / 400);
      const ox = (cssW - 800 * fitScale) / 2;
      const oy = (cssH - 400 * fitScale) / 2;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(fitScale, fitScale);
      ctx.translate(curView.x, curView.y);
      ctx.scale(curView.scale, curView.scale);

      // (a) 静态世界点阵（单次 GPU 贴图）
      if (staticDotsCanvas) {
        ctx.drawImage(staticDotsCanvas, 0, 0, 800, 400);
      }

      // (b) 96 条轨迹流动弧线（完全还原 4.2s ease-out、520 虚线描绘与两端淡出渐变）
      ctx.lineCap = "round";
      ctx.lineWidth = 1.35;
      ctx.setLineDash([520, 520]);
      const routeCycle = 4.2;
      for (let i = 0; i < preparedArcs.length; i += 1) {
        const arc = preparedArcs[i];
        const phase = (((nowSec - arc.delaySec) % routeCycle) + routeCycle) % routeCycle;
        const p = phase / routeCycle; // 0..1
        if (p >= 0.82) continue;

        let alpha = 0.95;
        if (p < 0.2) {
          alpha = 0.95 * evalCssEaseOut(p / 0.2);
        } else if (p > 0.72) {
          alpha = 0.95 * (1 - evalCssEaseOut((p - 0.72) / 0.1));
        }
        if (alpha <= 0.01) continue;

        const dashProgress = evalCssEaseOut(p / 0.82);
        ctx.lineDashOffset = 520 * (1 - dashProgress);
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = arcGradients[i];

        ctx.beginPath();
        ctx.moveTo(arc.ax, arc.ay);
        ctx.quadraticCurveTo(arc.cx, arc.cy, arc.bx, arc.by);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // (c) 足迹城市光晕、实体蓝点与扩散波纹（1.45s ease-out）
      const pulseCycle = 1.45;
      const pulseT = evalCssEaseOut((nowSec % pulseCycle) / pulseCycle);
      const pulseRadius = 3 + 7 * pulseT;
      const pulseAlpha = 0.42 * (1 - pulseT);

      if (glowSpriteCanvas) {
        ctx.globalAlpha = 1;
        for (let i = 0; i < projectedPoints.length; i += 1) {
          const pt = projectedPoints[i];
          ctx.drawImage(glowSpriteCanvas, pt.x - 12, pt.y - 12, 24, 24);
        }
      }

      if (pulseAlpha > 0.01) {
        ctx.fillStyle = "#0ea5e9";
        ctx.globalAlpha = pulseAlpha;
        ctx.beginPath();
        for (let i = 0; i < projectedPoints.length; i += 1) {
          const pt = projectedPoints[i];
          if (!pt.pulse) continue;
          ctx.moveTo(pt.x + pulseRadius, pt.y);
          ctx.arc(pt.x, pt.y, pulseRadius, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      ctx.fillStyle = "#0ea5e9";
      ctx.globalAlpha = 1;
      ctx.beginPath();
      for (let i = 0; i < projectedPoints.length; i += 1) {
        const pt = projectedPoints[i];
        ctx.moveTo(pt.x + 3, pt.y);
        ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.restore();
    };

    resizeCanvas();
    const ro = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          resizeCanvas();
          if (!isVisualActive) drawFrame(performance.now());
        })
      : null;
    ro?.observe(canvas);

    if (!isVisualActive) {
      drawFrame(performance.now());
      return () => {
        disposed = true;
        ro?.disconnect();
      };
    }

    const tick = (nowMs) => {
      if (disposed) return;
      drawFrame(nowMs);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [isVisualActive, staticDotsCanvas, glowSpriteCanvas, preparedArcs, projectedPoints]);

  return (
    <article
      id="dot-matrix-section"
      className={`journey-card dot-map-card aceternity-world-card ${isVisualActive ? "visual-active" : "visual-paused"}`}
      ref={cardRef}
    >
      <div>
        <p className="eyebrow">World Map</p>
        <h3>点阵轨迹</h3>
        <span>{arcs.length} 条轨迹</span>
        <div className="world-map-actions" aria-label="调整点阵地图">
          <button onClick={() => zoomWorldMap(view.scale * 1.22)} type="button">+</button>
          <button onClick={() => zoomWorldMap(view.scale / 1.22)} type="button">−</button>
          <button onClick={() => setView({ scale: 1.12, x: -48, y: -24 })} type="button" aria-label="复位点阵地图">
            <RotateCcw size={14} />
          </button>
        </div>
      </div>
      <canvas
        aria-label="点阵世界地图轨迹"
        className="aceternity-world-map"
        onPointerCancel={handleWorldPointerUp}
        onPointerDown={handleWorldPointerDown}
        onPointerMove={handleWorldPointerMove}
        onPointerUp={handleWorldPointerUp}
        ref={canvasRef}
        role="img"
      />
    </article>
  );
}

function SphericalJourneyGlobe({ points }) {
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setRotation((value) => (value + 1.1) % 360);
    }, 80);
    return () => window.clearInterval(timer);
  }, []);

  const projected = useMemo(() => {
    const rad = Math.PI / 180;
    return points.slice(0, 170).map((point) => {
      const lat = point.lat * rad;
      const lon = (point.lng + rotation) * rad;
      const x = Math.cos(lat) * Math.sin(lon);
      const y = Math.sin(lat);
      const z = Math.cos(lat) * Math.cos(lon);
      return {
        ...point,
        visible: z > -0.18,
        x: 50 + x * 38,
        y: 50 - y * 38,
        opacity: Math.max(0.18, Math.min(1, (z + 1) / 1.55)),
        size: 0.82 + Math.max(0, z) * 1.35,
      };
    });
  }, [points, rotation]);

  return (
    <article className="journey-card globe-card">
      <div>
        <p className="eyebrow">Globe</p>
        <h3>球形足迹</h3>
        <span>{points.length} 个地点</span>
      </div>
      <svg className="journey-globe" viewBox="0 0 100 100" role="img" aria-label="球形地球足迹">
        <defs>
          <radialGradient id="globeSurface" cx="34%" cy="24%" r="72%">
            <stop offset="0%" stopColor="#7dd3fc" />
            <stop offset="45%" stopColor="#155e75" />
            <stop offset="100%" stopColor="#082f49" />
          </radialGradient>
          <filter id="softGlow">
            <feGaussianBlur stdDeviation="1.7" />
          </filter>
        </defs>
        <circle cx="50" cy="50" r="40.5" fill="url(#globeSurface)" />
        <circle cx="50" cy="50" r="42" fill="none" stroke="#bae6fd" strokeOpacity="0.35" />
        {[18, 30, 42, 58, 70, 82].map((cy) => (
          <ellipse
            cx="50"
            cy={cy}
            key={cy}
            rx={Math.sqrt(Math.max(0, 40 * 40 - (cy - 50) * (cy - 50)))}
            ry="3.8"
            fill="none"
            stroke="#e0f2fe"
            strokeOpacity="0.14"
            strokeWidth="0.45"
          />
        ))}
        {[-45, -20, 20, 45].map((angle) => (
          <ellipse
            cx="50"
            cy="50"
            key={angle}
            rx="11"
            ry="40"
            fill="none"
            stroke="#e0f2fe"
            strokeOpacity="0.16"
            strokeWidth="0.45"
            transform={`rotate(${angle} 50 50)`}
          />
        ))}
        {projected.filter((point) => point.visible).map((point) => (
          <g key={point.id}>
            <circle
              cx={point.x}
              cy={point.y}
              r={point.size + 1.7}
              fill="#f97316"
              filter="url(#softGlow)"
              opacity={point.opacity * 0.32}
            />
            <circle
              cx={point.x}
              cy={point.y}
              r={point.size}
              fill="#fff7ed"
              opacity={point.opacity}
            />
          </g>
        ))}
      </svg>
    </article>
  );
}

function projectFlatWorld(point) {
  return {
    x: ((point.lng + 180) / 360) * 1000,
    y: ((84 - point.lat) / 142) * 500,
  };
}

function arcPath(start, end) {
  const a = projectFlatWorld(start);
  const b = projectFlatWorld(end);
  const dx = b.x - a.x;
  const distance = Math.hypot(dx, b.y - a.y);
  const lift = Math.min(130, Math.max(30, distance * 0.2));
  const cx = (a.x + b.x) / 2;
  const cy = Math.min(a.y, b.y) - lift;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

function DotWorldJourneyMap({ arcs, points, worldDots }) {
  return (
    <article className="journey-card dot-map-card">
      <div>
        <p className="eyebrow">World Dots</p>
        <h3>点阵轨迹</h3>
        <span>{arcs.length} 条轨迹</span>
      </div>
      <svg className="dot-world-map" viewBox="0 0 1000 500" role="img" aria-label="点阵世界地图轨迹">
        <defs>
          <linearGradient id="routeGradient" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#f97316" />
          </linearGradient>
        </defs>
        <rect width="1000" height="500" rx="20" fill="#f8fafc" />
        {worldDots.map((dot) => {
          const projected = projectFlatWorld(dot);
          return (
            <circle
              cx={projected.x}
              cy={projected.y}
              fill="#cbd5e1"
              key={dot.id}
              opacity="0.58"
              r="1.15"
            />
          );
        })}
        {arcs.map((arc, index) => (
          <path
            d={arcPath(arc.start, arc.end)}
            fill="none"
            key={arc.id}
            opacity={0.18 + (index % 4) * 0.08}
            stroke="url(#routeGradient)"
            strokeDasharray="7 10"
            strokeLinecap="round"
            strokeWidth="1.6"
          />
        ))}
        {points.slice(0, 180).map((point) => {
          const projected = projectFlatWorld(point);
          return (
            <g key={point.id}>
              <circle cx={projected.x} cy={projected.y} fill="#f97316" opacity="0.22" r="6" />
              <circle cx={projected.x} cy={projected.y} fill="#0f766e" r="2.5" />
            </g>
          );
        })}
      </svg>
    </article>
  );
}

function Metric({ detail, icon, label, popover, popoverVariant, value }) {
  return (
    <article className={`metric${popoverVariant === "list" ? " metric-list-popover-host" : ""}`}>
      <span>{icon}</span>
      <div>
        <p>{label}</p>
        <strong>{value}</strong>
        {detail && <small>{detail}</small>}
      </div>
      {popover && popover}
    </article>
  );
}

function ComparisonMetric({ icon, label, popover, rows }) {
  return (
    <article className="metric comparison-metric">
      <span>{icon}</span>
      <div>
        <p>{label}</p>
        <div className="metric-comparison-rows">
          {rows.map((row) => (
            <strong key={row.label}>
              <span>{row.label}</span>
              <em>{row.value}</em>
              {row.detail && <small>{row.detail}</small>}
            </strong>
          ))}
        </div>
      </div>
      {popover && popover}
    </article>
  );
}

function ComparisonDiffPopover({ diff, leftLabel, rightLabel, type }) {
  const renderItems = (items) => {
    if (!items.length) return <small>无</small>;
    return (
      <div className={type === "country" ? "diff-flag-list" : "diff-text-list"}>
        {items.map((place) =>
          type === "country" ? (
            <span key={place.id} title={displayPlaceName(place)}>
              <FlagIcon place={place} />
            </span>
          ) : (
            <span key={place.id}>{displayPlaceName(place)}</span>
          ),
        )}
      </div>
    );
  };

  return (
    <div className="comparison-diff-popover">
      <strong>{leftLabel} 多去</strong>
      {renderItems(diff.leftOnly)}
      <strong>{rightLabel} 多去</strong>
      {renderItems(diff.rightOnly)}
    </div>
  );
}

// 单人视图下，悬停省州 / 城市统计卡片时展示已去清单（样式与双人对比的「多去」浮窗一致）
function VisitedPlacesPopover({ groups }) {
  const visibleGroups = groups.filter((group) => group.items.length > 0);
  if (visibleGroups.length === 0) return null;
  return (
    <div className="comparison-diff-popover">
      {visibleGroups.map((group) => (
        <React.Fragment key={group.title}>
          <strong>
            {group.title} {group.items.length}
          </strong>
          <div className="diff-text-list">
            {group.items.map((place) => (
              <span key={place.mapId || place.id}>{displayPlaceName(place)}</span>
            ))}
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

function countryTooltipLatLng(feature) {
  const props = feature?.properties || {};
  const id = props.id || props.countryCode;
  if (COUNTRY_LABEL_CENTERS[id]) return L.latLng(COUNTRY_LABEL_CENTERS[id]);
  const [lon, lat] = props.center || [];
  if (Number.isFinite(lon) && Number.isFinite(lat)) return L.latLng(lat, lon);
  return null;
}

function countryFeatureLabel(feature) {
  const props = feature?.properties || {};
  return countryNameZh(
    props.id || props.countryCode,
    props.isoA2,
    props.localName || props.name,
  );
}

function MapView({
  activeLevel,
  activeProfile,
  countryPlaces,
  displayPlaces,
  mapStatus,
  mapTheme,
  mapThemes,
  placeLookup,
  profiles,
  regionPlaces,
  selectedPlaceId,
  setMapThemeId,
  setSelectedPlaceId,
  onCountryOpen,
  visitedByLevel,
  visitedByCountry,
  visitedCityVisits,
  visitedPlaces,
  onPlaceFocus,
  mapTileSource,
  mapFocusTarget,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const lastLevelRef = useRef(null);
  const [activeVisitPreview, setActiveVisitPreview] = useState(null);

  useEffect(() => {
    if (!mapFocusTarget || !mapRef.current) return;
    const { lat, lng, zoom = 6, place } = mapFocusTarget;
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const map = mapRef.current;
      map.invalidateSize();
      map.flyTo([lat, lng], zoom, {
        animate: true,
        duration: 0.8,
      });
      const timer = setTimeout(() => {
        if (mapRef.current) {
          mapRef.current.invalidateSize();
        }
      }, 850);
      if (place) {
        const cityMapId = resolveMapIdForLevel(place.mapId || place.id, "city", placeLookup);
        const visitInfo =
          visitedCityVisits?.get(cityMapId) ||
          visitedCityVisits?.get(canonicalPlaceId(place.id)) ||
          [];
        setActiveVisitPreview({ place, visits: visitInfo });
      }
      return () => clearTimeout(timer);
    }
  }, [mapFocusTarget, placeLookup, visitedCityVisits]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [18, 20],
      zoom: 2,
      minZoom: 1,
      maxZoom: 12,
      scrollWheelZoom: true,
      worldCopyJump: true,
      zoomControl: false,
    });
    map.setMaxBounds([
      [-64, -540],
      [84, 540],
    ]);
    L.control.zoom({ position: "bottomleft" }).addTo(map);
    map.on("click", () => setActiveVisitPreview(null));
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || countryPlaces.length === 0) return;

    if (layerRef.current) {
      layerRef.current.remove();
    }

    const layer = L.featureGroup().addTo(map);
    const countryLayer = L.geoJSON(
      {
        type: "FeatureCollection",
        features: placesToMapFeatures(countryPlaces, activeLevel === "country"),
      },
      {
        style: (feature) => {
          const id = feature.properties.id;
          const visitInfo = visitedByCountry.get(id);
          const tone = visitTone(visitInfo, profiles, mapTheme, activeProfile);
          const isSelected = selectedPlaceId === id;
          const isSubLevelCountryBase = activeLevel !== "country" && id === "CHN" && visitInfo;
          return {
            color: isSelected
              ? mapTheme.selectedStroke
              : tone
                ? tone.stroke
                : mapTheme.emptyStroke,
            weight: isSelected ? 1.5 : 0.65,
            opacity: 0.95,
            fillColor: tone
              ? isSubLevelCountryBase
                ? mapTheme.countryBaseFill || mapTheme.visitedFill
                : tone.fill
              : mapTheme.emptyFill,
            fillOpacity: tone ? (isSubLevelCountryBase ? 0.45 : 0.92) : 1,
          };
        },
        onEachFeature: (feature, leafletLayer) => {
          leafletLayer.bindTooltip(countryFeatureLabel(feature), {
            sticky: true,
          });
          leafletLayer.on("click", () => {
            setSelectedPlaceId(feature.properties.id);
            onCountryOpen(feature.properties.id);
          });
        },
      },
    ).addTo(layer);

    if (activeLevel !== "country" && displayPlaces.length > 0) {
      L.geoJSON(
        {
          type: "FeatureCollection",
          features: displayPlaces.map(placeToFeature),
        },
        {
          style: (feature) => {
            const id = feature.properties.id;
            const visitInfo = visitedByLevel.get(id);
            const tone = visitTone(visitInfo, profiles, mapTheme, activeProfile);
            const isSelected = selectedPlaceId === id;
            return {
              color: isSelected
                ? mapTheme.selectedStroke
                : tone
                  ? tone.stroke
                  : mapTheme.emptyStroke || "#9aacbd",
              weight: isSelected ? 1.4 : activeLevel === "city" ? 0.5 : 0.7,
              opacity: 0.9,
              fillColor: tone ? tone.fill : (mapTheme.emptyFill || "#ffffff"),
              fillOpacity: tone ? 0.9 : 0.88,
            };
          },
          onEachFeature: (feature, leafletLayer) => {
            leafletLayer.bindTooltip(feature.properties.localName || feature.properties.name, {
              sticky: true,
            });
            leafletLayer.on("click", () => setSelectedPlaceId(feature.properties.id));
          },
        },
      ).addTo(layer);
    }

    if (activeLevel === "city" && regionPlaces.length > 0) {
      L.geoJSON(
        {
          type: "FeatureCollection",
          features: regionPlaces.map(placeToFeature),
        },
        {
          interactive: false,
          style: {
            color: "#536579",
            weight: 1.25,
            opacity: 0.9,
            fillOpacity: 0,
          },
        },
      ).addTo(layer);
    }

    const markerPlaces =
      activeLevel === "city"
        ? visitedPlaces.filter((place) => place.level === "city")
        : visitedPlaces.filter((place) => place.level === "city");
    const markerOffsets = activeLevel === "country" ? WORLD_WRAP_OFFSETS : [0];
    for (const city of markerPlaces) {
      const id = city.mapId || city.id;
      const cityMapId = resolveMapIdForLevel(id, "city", placeLookup);
      const visitInfo =
        visitedCityVisits.get(cityMapId) ||
        visitedCityVisits.get(canonicalPlaceId(city.id)) ||
        [];
      const markerInfo = {
        count: visitInfo.length,
        profileIds: new Set(visitInfo.map((visit) => visit.profileId)),
      };
      const tone = visitTone(markerInfo, profiles, mapTheme, activeProfile);
      const [lon, lat] = city.center;
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      for (const offset of markerOffsets) {
        L.circleMarker([lat, lon + offset], {
          radius: activeLevel === "city" ? 5 : 3.5,
          color: mapTheme.markerStroke,
          weight: 1.5,
          fillColor: tone ? tone.marker : mapTheme.emptyStroke,
          fillOpacity: visitInfo.length > 0 ? 0.9 : 0.45,
          bubblingMouseEvents: false,
        })
          .bindTooltip(city.localName, { sticky: true })
          .on("click", (event) => {
            L.DomEvent.stopPropagation(event);
            onPlaceFocus?.(canonicalPlaceId(city.mapId || city.id));
            setActiveVisitPreview({ place: city, visits: visitInfo });
          })
          .addTo(layer);
      }
    }

    layerRef.current = layer;

    const bounds =
      activeLevel === "country"
        ? L.latLngBounds(WORLD_BOUNDS)
        : L.latLngBounds(CHINA_BOUNDS);
    if (bounds.isValid() && lastLevelRef.current !== activeLevel) {
      resetMapViewport(map, activeLevel);
      lastLevelRef.current = activeLevel;
    }
  }, [
    activeLevel,
    activeProfile,
    displayPlaces,
    placeLookup,
    profiles,
    countryPlaces,
    regionPlaces,
    selectedPlaceId,
    setSelectedPlaceId,
    onCountryOpen,
    onPlaceFocus,
    mapTheme,
    visitedByLevel,
    visitedByCountry,
    visitedCityVisits,
    visitedPlaces,
  ]);

  return (
    <div
      className="map-surface"
      onClick={(event) => {
        if (event.target === event.currentTarget) setActiveVisitPreview(null);
      }}
      style={{ "--map-bg": mapTheme.background }}
    >
      <div className="map-head">
        <div>
          <p className="eyebrow">Layer</p>
          <h2>{placeLevels.find((level) => level.id === activeLevel)?.label}层级</h2>
        </div>
      </div>
      <div className="leaflet-map" ref={containerRef} />
      <button
        aria-label="复原地图视角"
        className="map-reset-button"
        onClick={() => resetMapViewport(mapRef.current, activeLevel)}
        title="复原地图视角"
        type="button"
      >
        <RotateCcw size={18} />
      </button>
      {activeVisitPreview && (
        <VisitPhotoOverlay
          onClose={() => setActiveVisitPreview(null)}
          place={activeVisitPreview.place}
          profiles={profiles}
          visits={activeVisitPreview.visits}
        />
      )}
    </div>
  );
}

function MapThemePicker({ activeThemeId, onChange, themes, variant = "map" }) {
  return (
    <div
      className={`map-theme-picker${variant === "nav" ? " nav-theme-picker" : ""}`}
      aria-label="地图配色方案"
    >
      {themes.map((theme) => (
        <button
          aria-label={`切换到${theme.label}配色`}
          className={activeThemeId === theme.id ? "active" : ""}
          key={theme.id}
          onClick={() => onChange(theme.id)}
          title={theme.label}
          type="button"
        >
          <span
            style={{
              "--swatch-a": theme.swatches[0],
              "--swatch-b": theme.swatches[1],
            }}
          />
        </button>
      ))}
    </div>
  );
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderVisitPopup(place, visits = [], profiles = []) {
  const profileNames = new Map(profiles.map((profile) => [profile.id, profile.name]));
  const photos = visits.flatMap((visit) =>
    (visit.photos || []).map((photo) => ({
      ...photo,
      visitedAt: visit.visitedAt,
    })),
  );
  const visitRows = visits.length
    ? visits
        .map((visit) => {
          const rating = Number(visit.rating) || 0;
          return `<li><strong>${escapeHtml(profileNames.get(visit.profileId) || "足迹")}</strong><span>${escapeHtml(displayVisitDate(visit) || "未填写日期")}</span><span>${escapeHtml(visit.type || "旅行")}</span><em>${rating ? `${rating}/10 ★` : "未评分"}</em></li>`;
        })
        .join("")
    : "<li><strong>暂无记录</strong><span>这个点位还没有足迹详情</span></li>";
  const photoBlock = photos.length
    ? `<div class="popup-photo-strip">${photos
        .map(
          (photo, index) =>
            `<figure><img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.name || displayPlaceName(place))}" loading="lazy" /><figcaption>${index + 1}/${photos.length}</figcaption></figure>`,
        )
        .join("")}</div>`
    : `<div class="popup-empty-photo"><strong>暂无照片</strong><span>可以在足迹编辑里上传这座城市的照片。</span></div>`;

  return `
    <article class="visit-popup-card">
      <header>
        <strong>${escapeHtml(displayPlaceName(place))}</strong>
        <span>${escapeHtml(displayCountryName({ id: place.countryCode, isoA2: place.isoA2, localName: place.countryName }))}</span>
      </header>
      <ul>${visitRows}</ul>
      ${photoBlock}
    </article>
  `;
}

function VisitPhotoOverlay({ onClose, place, profiles = [], visits = [] }) {
  const overlayRef = useRef(null);
  useEffect(() => {
    const handlePointerDown = (event) => {
      if (!overlayRef.current || overlayRef.current.contains(event.target)) return;
      onClose?.();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [onClose]);

  if (!place) return null;
  const profileNames = new Map(profiles.map((profile) => [profile.id, profile.name]));
  const photos = visits.flatMap((visit) =>
    (visit.photos || []).map((photo) => ({
      ...photo,
      profileName: profileNames.get(visit.profileId),
      visitedAt: visit.visitedAt,
    })),
  );

  return (
    <aside className="visit-photo-overlay" onClick={(event) => event.stopPropagation()} ref={overlayRef}>
      <header>
        <div>
          <strong>{displayPlaceName(place)}</strong>
          <span>
            {displayCountryName({
              id: place.countryCode,
              isoA2: place.isoA2,
              localName: place.countryName,
            })}
          </span>
        </div>
        <button aria-label="关闭照片预览" className="icon-button" onClick={onClose} type="button">
          <X size={17} />
        </button>
      </header>
      <ul className="visit-photo-meta">
        {visits.length > 0 ? (
          visits.map((visit) => {
            const rating = Number(visit.rating) || 0;
            return (
              <li key={visit.id}>
                <strong>{profileNames.get(visit.profileId) || "足迹"}</strong>
                <span>{displayVisitDate(visit) || "未填写日期"}</span>
                <span>{visit.type || "旅行"}</span>
                <em>{rating ? `${rating}/10 ★` : "未评分"}</em>
              </li>
            );
          })
        ) : (
          <li>
            <strong>暂无记录</strong>
            <span>这个点位还没有足迹详情</span>
          </li>
        )}
      </ul>
      {photos.length > 0 ? (
        <div className="visit-photo-carousel">
          {photos.map((photo, index) => (
            <figure key={`${photo.id || photo.url}-${index}`}>
              <img
                alt={photo.name || displayPlaceName(place)}
                loading="lazy"
                src={photo.url}
              />
              <figcaption>{index + 1}/{photos.length}</figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div className="visit-photo-empty">
          <strong>暂无照片</strong>
          <span>可以在足迹编辑里上传这座城市的照片。</span>
        </div>
      )}
    </aside>
  );
}

function QuickAddDock({
  activeProfile,
  addPlace,
  authMessage,
  isEditor,
  isSaving,
  onEditVisit,
  onSignIn,
  onSignOut,
  profiles,
  searchPlaces,
  session,
  visitedPlaceIds,
  visits,
  allVisits,
  onDeleteVisit,
  focusRequest,
  onFocusConsumed,
  recentInteractions = [],
  onSelectProfile,
}) {
  return (
    <aside className="quick-add-dock" aria-label="快速添加足迹">
      <div className="dock-handle">
        <Plus size={18} />
      </div>
      <PlaceSearchPanel
        activeProfile={activeProfile}
        addPlace={addPlace}
        authMessage={authMessage}
        isEditor={isEditor}
        isSaving={isSaving}
        onEditVisit={onEditVisit}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
        places={searchPlaces}
        profiles={profiles}
        session={session}
        title="添加足迹"
        visitedPlaceIds={visitedPlaceIds}
        visits={visits}
        allVisits={allVisits}
        onDeleteVisit={onDeleteVisit}
        focusRequest={focusRequest}
        onFocusConsumed={onFocusConsumed}
        recentInteractions={recentInteractions}
        onSelectProfile={onSelectProfile}
      />
    </aside>
  );
}

function FlagIcon({ place }) {
  const iso = isoA2ForPlace(place);
  const [stage, setStage] = useState(0);

  useEffect(() => {
    setStage(0);
  }, [iso]);

  if (!iso || iso.length !== 2) {
    return <span className="flag fallback-flag">{place?.flag || "◇"}</span>;
  }
  if (stage >= 2) {
    return <span className="flag fallback-flag">{flagEmoji(iso)}</span>;
  }
  const lowerIso = iso.toLowerCase();
  const src =
    stage === 0
      ? `https://cdn.jsdelivr.net/gh/lipis/flag-icons/flags/4x3/${lowerIso}.svg`
      : `https://flagcdn.com/w40/${lowerIso}.png`;

  return (
    <span className="flag">
      <img
        alt=""
        decoding="async"
        onError={() => setStage((prev) => prev + 1)}
        src={src}
      />
    </span>
  );
}

function CountryModal({
  activeProfile,
  addPlace,
  authMessage,
  cityPlaces,
  country,
  countryPlaces,
  isEditor,
  isSaving,
  onClose,
  onDeleteVisit,
  onEditVisit,
  placeLookup,
  profiles,
  regionPlaces,
  session,
  visits,
  visitedByLevel,
  visitedPlaceIds,
  mapTileSource,
  recentInteractions,
}) {
  const [modalMapLevel, setModalMapLevel] = useState(country.id === "CHN" ? "region" : "city");
  const [showMapLabels, setShowMapLabels] = useState(true);
  const [showLockedPlaces, setShowLockedPlaces] = useState(false);
  const [focusedModalPlaceRequest, setFocusedModalPlaceRequest] = useState(null);
  const [mapFocusCityRequest, setMapFocusCityRequest] = useState(null);
  const visitedRegions = new Set();
  const visitedCities = new Set();
  for (const visit of visits) {
    const regionId = resolveMapIdForLevel(visit.placeId, "region", placeLookup);
    const cityId = resolveMapIdForLevel(visit.placeId, "city", placeLookup);
    if (regionId && regionId !== country.id) visitedRegions.add(regionId);
    if (cityId) visitedCities.add(cityId);
  }
  const regionTotal = country.id === "CHN"
    ? countryPlaces.filter((place) => place.level === "region").length
    : 0;
  const cityTotal = country.id === "CHN" ? cityPlaces.length : null;
  const grouped = useMemo(
    () =>
      buildCountryGroups(visits, placeLookup, country, {
        cityPlaces,
        regionPlaces,
        showLockedPlaces,
      }),
    [cityPlaces, country, placeLookup, regionPlaces, showLockedPlaces, visits],
  );
  const [expandedGroups, setExpandedGroups] = useState(new Set());
  const modalVisitedPlaceIds = useMemo(
    () => new Set(visits.map((visit) => canonicalPlaceId(visit.placeId))),
    [visits],
  );
  const modalVisitedPlaces = useMemo(
    () => countryPlaces.filter((place) => modalVisitedPlaceIds.has(canonicalPlaceId(place.id))),
    [countryPlaces, modalVisitedPlaceIds],
  );
  const handleModalPlaceFocus = useCallback((placeId) => {
    setFocusedModalPlaceRequest({ placeId, token: Date.now() });
  }, []);
  const handleLocateCityOnMap = useCallback((placeId) => {
    if (!placeId) return;
    setMapFocusCityRequest({ placeId, token: Date.now() });
    setFocusedModalPlaceRequest({ placeId, token: Date.now() });
  }, []);
  const modalVisitedByLevel = useMemo(() => {
    const result = new Map();
    const add = (id, profileId) => {
      if (!id) return;
      const current = result.get(id) || { count: 0, profileIds: new Set() };
      current.count += 1;
      if (profileId) current.profileIds.add(profileId);
      result.set(id, current);
    };
    for (const visit of visits) {
      add(country.id, visit.profileId);
      const regionId = resolveMapIdForLevel(visit.placeId, "region", placeLookup);
      const cityId = resolveMapIdForLevel(visit.placeId, "city", placeLookup);
      if (regionId && regionId !== country.id) add(regionId, visit.profileId);
      if (cityId) add(cityId, visit.profileId);
    }
    return result;
  }, [country.id, placeLookup, visits]);

  const modalVisitedCityVisits = useMemo(() => {
    const result = new Map();
    for (const visit of visits) {
      const cityId = resolveMapIdForLevel(visit.placeId, "city", placeLookup);
      if (!cityId) continue;
      const current = result.get(cityId) ?? [];
      current.push(visit);
      result.set(cityId, current);
    }
    return result;
  }, [placeLookup, visits]);

  useEffect(() => {
    setModalMapLevel(country.id === "CHN" ? "region" : "city");
  }, [country.id]);

  useEffect(() => {
    setExpandedGroups(new Set());
  }, [country.id]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  function toggleGroup(groupId) {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  function toggleAllGroups(targetGroups = grouped) {
    const targetIds = targetGroups.map((group) => group.id);
    setExpandedGroups((current) => {
      const allTargetOpen = targetIds.length > 0 && targetIds.every((id) => current.has(id));
      if (allTargetOpen) {
        const next = new Set(current);
        targetIds.forEach((id) => next.delete(id));
        return next;
      }
      return new Set([...current, ...targetIds]);
    });
  }

  const regionProgress = regionTotal ? Math.min(100, (visitedRegions.size / regionTotal) * 100) : 0;
  const cityProgress = cityTotal ? Math.min(100, (visitedCities.size / cityTotal) * 100) : 0;

  const comparisonMode = activeProfile === "all" && profiles.length >= 2;
  const comparisonGroupOrder = useMemo(() => {
    if (!comparisonMode) return null;
    return buildCountryGroups(visits, placeLookup, country, {
      cityPlaces,
      regionPlaces,
      showLockedPlaces,
    }).map((group) => group.id);
  }, [cityPlaces, comparisonMode, country, placeLookup, regionPlaces, showLockedPlaces, visits]);

  function summarizeCountryVisits(targetVisits) {
    const targetRegions = new Set();
    const targetCities = new Set();
    for (const visit of targetVisits) {
      const regionId = resolveMapIdForLevel(visit.placeId, "region", placeLookup);
      const cityId = resolveMapIdForLevel(visit.placeId, "city", placeLookup);
      if (regionId && regionId !== country.id) targetRegions.add(regionId);
      if (cityId) targetCities.add(cityId);
    }
    const targetGrouped = buildCountryGroups(targetVisits, placeLookup, country, {
      cityPlaces,
      groupOrder: comparisonGroupOrder,
      regionPlaces,
      showLockedPlaces,
    });
    const targetRegionProgress = regionTotal ? Math.min(100, (targetRegions.size / regionTotal) * 100) : 0;
    const targetCityProgress = cityTotal ? Math.min(100, (targetCities.size / cityTotal) * 100) : 0;
    return {
      grouped: targetGrouped,
      regionProgress: targetRegionProgress,
      cityProgress: targetCityProgress,
      visitCount: targetVisits.length,
      visitedCities: targetCities,
      visitedRegions: targetRegions,
    };
  }

  const profileModalSummaries = useMemo(
    () =>
      profiles.slice(0, 2).map((profile) => ({
        profile,
        ...summarizeCountryVisits(visits.filter((visit) => visit.profileId === profile.id)),
      })),
    [cityPlaces, comparisonGroupOrder, country, placeLookup, profiles, regionPlaces, showLockedPlaces, visits],
  );

  const activeProfileObj = useMemo(
    () => profiles.find((item) => item.id === activeProfile) || null,
    [activeProfile, profiles],
  );

  const countryDisplayName = displayPlaceName(country);
  const countryEnglishName = country.name && country.name !== countryDisplayName ? country.name : "";
  const rawContinent =
    country.continent === "Americas"
      ? SOUTH_AMERICA_CODES.has(country.id)
        ? "South America"
        : "North America"
      : country.continent;
  const continentLabel = CONTINENT_LABELS[rawContinent] || rawContinent || "";
  const continentColor = CONTINENT_ACCENTS[continentLabel] || "#059669";

  function resolvePanelTone(profile) {
    const targetId = profile?.id || (activeProfile !== "all" ? activeProfile : null);
    const firstId = profiles[0]?.id || "person-a";
    const secondId = profiles[1]?.id || "person-b";
    if (targetId === firstId) return "tone-xiao";
    if (targetId === secondId) return "tone-tang";
    return "tone-emerald";
  }

  function renderSummaryPanel(summary = null, profile = null) {
    const targetGroups = summary?.grouped || grouped;
    const targetVisitedRegions = summary?.visitedRegions || visitedRegions;
    const targetVisitedCities = summary?.visitedCities || visitedCities;
    const targetRegionProgress = summary?.regionProgress ?? regionProgress;
    const targetCityProgress = summary?.cityProgress ?? cityProgress;
    const targetVisitCount = summary?.visitCount ?? visits.length;
    const allGroupsOpen = targetGroups.length > 0 && targetGroups.every((group) => expandedGroups.has(group.id));
    const toneClass = resolvePanelTone(profile);
    const isUnlocked = targetVisitCount > 0 || targetVisitedCities.size > 0;

    return (
      <aside
        className={`modal-summary ${toneClass}${comparisonMode ? " comparison-profile-summary" : ""}`}
      >
        {profile && (
          <div className="modal-profile-title">
            <span className="modal-profile-identity">
              <span className="modal-profile-dot" aria-hidden="true" />
              <span className="modal-profile-name">{profile.name}</span>
            </span>
            <span className={`modal-profile-badge${isUnlocked ? "" : " muted"}`}>
              {targetVisitedCities.size > 0
                ? `${targetVisitedCities.size} 城`
                : isUnlocked
                  ? "已到访"
                  : "待解锁"}
            </span>
          </div>
        )}
        <div className="modal-stat-cards">
          {regionTotal > 0 ? (
            <>
              <article className="modal-stat-card">
                <div className="modal-stat-head">
                  <p>州 / 省 / 行政区</p>
                  <span className="modal-stat-pct">{targetRegionProgress.toFixed(1)}%</span>
                </div>
                <strong>
                  {targetVisitedRegions.size}
                  <span> / {regionTotal}</span>
                </strong>
                <div className="modal-progress">
                  <span style={{ width: `${targetRegionProgress}%` }} />
                </div>
                <small>已点亮 {targetVisitedRegions.size} 省 / 自治区</small>
              </article>
              <article className="modal-stat-card">
                <div className="modal-stat-head">
                  <p>解锁城市</p>
                  {cityTotal && <span className="modal-stat-pct">{targetCityProgress.toFixed(1)}%</span>}
                </div>
                <strong>
                  {targetVisitedCities.size}
                  {cityTotal && <span> / {cityTotal}</span>}
                </strong>
                {cityTotal && (
                  <div className="modal-progress">
                    <span style={{ width: `${targetCityProgress}%` }} />
                  </div>
                )}
                <small>共解锁 {targetVisitedCities.size} 座城市</small>
              </article>
            </>
          ) : (
            <>
              <article className="modal-stat-card">
                <div className="modal-stat-head">
                  <p>解锁城市</p>
                  <span className={`modal-stat-pct${isUnlocked ? "" : " muted"}`}>
                    {isUnlocked ? "已点亮" : "待探索"}
                  </span>
                </div>
                <strong>
                  {targetVisitedCities.size}
                  <span> 座</span>
                </strong>
                <div className="modal-progress">
                  <span style={{ width: `${isUnlocked ? 100 : 0}%` }} />
                </div>
                <small>
                  {targetVisitCount > 0
                    ? `共记录 ${targetVisitCount} 条足迹${targetGroups.length > 0 ? ` · ${targetGroups.length} 个片区` : ""}`
                    : "暂未留下足迹记录"}
                </small>
              </article>
            </>
          )}
        </div>
        <div className="modal-summary-title">
          <h3>足迹记录</h3>
          <div className="modal-summary-actions">
            {country.id === "CHN" && (
              <button
                className={showLockedPlaces ? "active" : ""}
                onClick={() => setShowLockedPlaces((value) => !value)}
                type="button"
              >
                {showLockedPlaces ? "隐藏未解锁" : "显示未解锁"}
              </button>
            )}
            {targetGroups.length > 0 && (
              <button onClick={() => toggleAllGroups(targetGroups)} type="button">
                {allGroupsOpen ? "全部收起" : "全部展开"}
              </button>
            )}
          </div>
        </div>
        {targetGroups.length === 0 && (
          <div className="modal-empty-state">
            <Compass size={22} aria-hidden="true" />
            <p>尚未解锁该国城市</p>
          </div>
        )}
        <div className="modal-group-list">
          {targetGroups.map((group) => {
            const isOpen = expandedGroups.has(group.id);
            const hasVisited = group.count > 0;
            return (
              <div
                className={`admin-group modal-group${isOpen ? " is-open" : ""}${hasVisited ? "" : " is-locked-group"}`}
                key={group.id}
              >
                <button
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(group.id)}
                  type="button"
                >
                  <span className="modal-group-label">
                    <span className={`modal-group-dot${hasVisited ? " active" : ""}`} aria-hidden="true" />
                    <strong>{group.name}</strong>
                  </span>
                  <span className="modal-group-meta">
                    <span className="modal-group-count">
                      {group.total ? `${group.count} / ${group.total}` : `${group.count} 城`}
                    </span>
                    <ChevronDown className="modal-group-chevron" size={15} aria-hidden="true" />
                  </span>
                </button>
                {isOpen && (
                  <div className="modal-city-list">
                    {group.cities.map((city) =>
                      city.visited ? (
                        <button
                          className="modal-city-chip visited"
                          key={city.id || city.name}
                          onClick={() => handleLocateCityOnMap(city.id)}
                          title={`在地图中定位 ${city.name}`}
                          type="button"
                        >
                          {city.name}
                        </button>
                      ) : (
                        <span className="modal-city-chip locked" key={city.id || city.name}>
                          {city.name}
                        </span>
                      ),
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="presentation"
    >
      <section className="country-modal" role="dialog" aria-modal="true" aria-label={countryDisplayName}>
        <header className="modal-head">
          <div className="modal-head-main">
            <div className="modal-head-flag">
              <FlagIcon place={country} />
            </div>
            <div className="modal-head-text">
              <div className="modal-head-title-row">
                <h2>{countryDisplayName}</h2>
                {continentLabel && (
                  <span
                    className="modal-continent-pill"
                    style={{ "--continent-color": continentColor }}
                  >
                    {continentLabel}
                  </span>
                )}
                <span className={`modal-status-pill${visits.length > 0 ? " unlocked" : ""}`}>
                  {visitedCities.size > 0
                    ? `共解锁 ${visitedCities.size} 城`
                    : visits.length > 0
                      ? "已点亮"
                      : "待解锁"}
                </span>
              </div>
              {countryEnglishName && <span className="modal-head-subtitle">{countryEnglishName}</span>}
            </div>
          </div>
          <button aria-label="关闭" className="icon-button modal-close-button" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </header>

        <div className={comparisonMode ? "modal-grid comparison-modal-grid" : "modal-grid"}>
          {comparisonMode ? (
            renderSummaryPanel(profileModalSummaries[0], profileModalSummaries[0]?.profile)
          ) : (
            <PlaceSearchPanel
              activeProfile={activeProfile}
              addPlace={addPlace}
              authMessage={authMessage}
              compact
              isEditor={isEditor}
              isSaving={isSaving}
              onEditVisit={onEditVisit}
              onDeleteVisit={onDeleteVisit}
              places={countryPlaces}
              profiles={profiles}
              session={session}
              title={`添加 ${country.localName || country.name} 的地点`}
              visitedPlaceIds={modalVisitedPlaceIds}
              visits={visits}
              focusRequest={focusedModalPlaceRequest}
              onFocusConsumed={() => setFocusedModalPlaceRequest(null)}
              recentInteractions={recentInteractions}
            />
          )}
          <div className="modal-map-wrap">
            <div className="modal-map-toolbar">
              {country.id === "CHN" && (
                <>
                  <button
                    className={modalMapLevel === "region" ? "active" : ""}
                    onClick={() => setModalMapLevel("region")}
                    type="button"
                  >
                    省级
                  </button>
                  <button
                    className={modalMapLevel === "city" ? "active" : ""}
                    onClick={() => setModalMapLevel("city")}
                    type="button"
                  >
                    市级
                  </button>
                  <span className="modal-map-toolbar-divider" aria-hidden="true" />
                </>
              )}
              <button
                className={showMapLabels ? "active" : ""}
                onClick={() => setShowMapLabels((value) => !value)}
                type="button"
              >
                注记
              </button>
            </div>
            <MiniCountryMap
              activeProfile={activeProfile}
              cityPlaces={cityPlaces}
              country={country}
              detailLevel={modalMapLevel}
              focusCityRequest={mapFocusCityRequest}
              placeLookup={placeLookup}
              profiles={profiles}
              regionPlaces={regionPlaces}
              showLabels={showMapLabels}
              visitedByLevel={modalVisitedByLevel}
              visitedCityVisits={modalVisitedCityVisits}
              visitedPlaces={modalVisitedPlaces}
              onPlaceFocus={handleModalPlaceFocus}
              mapTileSource={mapTileSource}
            />
          </div>
          {comparisonMode
            ? renderSummaryPanel(profileModalSummaries[1], profileModalSummaries[1]?.profile)
            : renderSummaryPanel(null, activeProfileObj)}
        </div>
      </section>
    </div>
  );
}

function buildCountryGroups(visits, placeLookup, country, options = {}) {
  const { cityPlaces = [], groupOrder = null, regionPlaces = [], showLockedPlaces = false } = options;
  const orderIndex = groupOrder
    ? new Map(groupOrder.map((id, index) => [id, index]))
    : null;
  const compareGroups = (a, b) => {
    if (orderIndex) {
      const aOrder = orderIndex.has(a.id) ? orderIndex.get(a.id) : Number.MAX_SAFE_INTEGER;
      const bOrder = orderIndex.has(b.id) ? orderIndex.get(b.id) : Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
    }
    return b.count - a.count || a.name.localeCompare(b.name, "zh-CN");
  };
  const groups = new Map();
  const countryId = country?.id;

  if (countryId === "CHN") {
    const { chinaRegions, citiesByRegionId } = buildChinaRegionCityIndex(regionPlaces, cityPlaces);

    for (const visit of visits) {
      const city = resolvePlaceForLevel(visit.placeId, "city", placeLookup);
      const region = resolvePlaceForLevel(visit.placeId, "region", placeLookup);
      if (!region || region.id === countryId) continue;
      if (!groups.has(region.id)) {
        const allCities = citiesByRegionId.get(region.id) ?? [];
        groups.set(region.id, {
          id: region.id,
          name: displayPlaceName(region),
          total: allCities.length || 1,
          allCities,
          visitedCities: new Map(),
        });
      }
      const group = groups.get(region.id);
      const cityPlace = city && city.level === "city" ? city : null;
      const cityId = cityPlace?.id || visit.placeId;
      group.visitedCities.set(cityId, {
        id: cityId,
        name: displayPlaceName(cityPlace || findPlace(visit.placeId, placeLookup)),
        visited: true,
      });
    }

    if (showLockedPlaces) {
      for (const region of chinaRegions) {
        if (!groups.has(region.id)) {
          const allCities = citiesByRegionId.get(region.id) ?? [];
          groups.set(region.id, {
            id: region.id,
            name: displayPlaceName(region),
            total: allCities.length || 1,
            allCities,
            visitedCities: new Map(),
          });
        }
      }
    }

    return Array.from(groups.values())
      .map((group) => {
        const visitedCityIds = new Set(group.visitedCities.keys());
        const lockedCities = showLockedPlaces
          ? (group.allCities.length ? group.allCities : [{ id: group.id, localName: group.name }])
              .filter((city) => !visitedCityIds.has(city.id))
              .map((city) => ({ id: city.id, name: displayPlaceName(city), visited: false }))
          : [];
        const cities = [
          ...Array.from(group.visitedCities.values()),
          ...lockedCities,
        ].sort((a, b) => Number(b.visited) - Number(a.visited) || a.name.localeCompare(b.name, "zh-CN"));
        return {
          id: group.id,
          name: group.name,
          count: group.visitedCities.size,
          total: group.total,
          cities,
        };
      })
      .filter((group) => showLockedPlaces || group.count > 0)
      .sort(compareGroups);
  }

  for (const visit of visits) {
    const place = findPlace(visit.placeId, placeLookup);
    const region = resolvePlaceForLevel(visit.placeId, "region", placeLookup);
    const key = region?.id || place?.province || countryId || "other";
    const city = resolvePlaceForLevel(visit.placeId, "city", placeLookup);
    const cityName = displayPlaceName(city || place);
    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        name: region?.id === countryId
          ? displayCountryName(country)
          : region?.localName || place?.province || displayCountryName(country) || "其他地点",
        visitedCities: new Map(),
      });
    }
    const group = groups.get(key);
    const cityId = city?.id || visit.placeId;
    if (cityName) group.visitedCities.set(cityId, { id: cityId, name: cityName, visited: true });
  }
  return Array.from(groups.values())
    .map((group) => ({
      id: group.id,
      name: group.name,
      count: group.visitedCities.size,
      total: null,
      cities: Array.from(group.visitedCities.values()).sort((a, b) => a.name.localeCompare(b.name, "zh-CN")),
    }))
    .sort(compareGroups);
}

function shortMiniRegionLabel(label, detailLevel = "region") {
  const raw = String(label || "").trim();
  if (!raw) return "";
  if (detailLevel === "region") {
    return raw
      .replace("维吾尔自治区", "")
      .replace("回族自治区", "")
      .replace("壮族自治区", "")
      .replace("特别行政区", "")
      .replace("自治区", "")
      .replace(/[省市]$/, "");
  }
  const ethnicPattern =
    "(?:土家族|苗族|侗族|布依族|哈尼族|彝族|傣族|景颇族|藏族|羌族|蒙古族|回族|白族|朝鲜族|壮族|瑶族|黎族|哈萨克|柯尔克孜|傈僳族|维吾尔|满族|东乡族|撒拉族)+";
  const cleaned = raw
    .replace(new RegExp(`${ethnicPattern}自治[州县]?$`), "")
    .replace(/自治[州县]$/, "")
    .replace(/(地区|林区|盟|市)$/, "");
  return cleaned || raw;
}

function shiftRingLon(ring, delta) {
  return ring.map(([lon, lat]) => [lon + delta, lat]);
}

function unwrapPolygonAntimeridian(polygonCoords) {
  const outer = polygonCoords?.[0];
  if (!Array.isArray(outer) || outer.length === 0) return polygonCoords;
  let lonSum = 0;
  for (const pt of outer) lonSum += pt[0];
  const avgLon = lonSum / outer.length;
  if (avgLon < 0) {
    return polygonCoords.map((ring) => shiftRingLon(ring, 360));
  }
  return polygonCoords;
}

function unwrapFeatureForMiniMap(feature, countryId) {
  if (!feature?.geometry || !ANTIMERIDIAN_UNWRAP_COUNTRIES.has(countryId)) return feature;
  const { type, coordinates } = feature.geometry;
  if (type === "Polygon") {
    return {
      ...feature,
      geometry: { type, coordinates: unwrapPolygonAntimeridian(coordinates) },
    };
  }
  if (type === "MultiPolygon") {
    return {
      ...feature,
      geometry: { type, coordinates: coordinates.map(unwrapPolygonAntimeridian) },
    };
  }
  return feature;
}

function computePrincipalBoundsFromGeometry(geometry) {
  if (!geometry) return null;
  const polys =
    geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates
        : [];
  if (polys.length === 0) return null;

  let fullMinLon = Infinity;
  let fullMaxLon = -Infinity;
  let fullMinLat = Infinity;
  let fullMaxLat = -Infinity;

  const stats = [];
  for (const poly of polys) {
    const ring = poly?.[0];
    if (!Array.isArray(ring) || ring.length < 3) continue;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let shoelace = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [lon, lat] = ring[i];
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      shoelace += (ring[j][0] + lon) * (lat - ring[j][1]);
    }
    if (minLon < fullMinLon) fullMinLon = minLon;
    if (maxLon > fullMaxLon) fullMaxLon = maxLon;
    if (minLat < fullMinLat) fullMinLat = minLat;
    if (maxLat > fullMaxLat) fullMaxLat = maxLat;

    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const area = Math.abs(shoelace / 2) * Math.max(0.15, Math.cos(midLatRad));
    stats.push({ minLon, maxLon, minLat, maxLat, area });
  }
  if (stats.length === 0) return null;

  const fullLonSpan = fullMaxLon - fullMinLon;
  const fullLatSpan = fullMaxLat - fullMinLat;
  if (stats.length === 1 || (fullLonSpan <= 24 && fullLatSpan <= 18)) {
    return L.latLngBounds(
      [fullMinLat, fullMinLon],
      [fullMaxLat, fullMaxLon],
    );
  }

  stats.sort((a, b) => b.area - a.area);
  const primary = stats[0];
  let cMinLon = primary.minLon;
  let cMaxLon = primary.maxLon;
  let cMinLat = primary.minLat;
  let cMaxLat = primary.maxLat;

  for (let i = 1; i < stats.length; i += 1) {
    const item = stats[i];
    const lonGap = Math.max(0, item.minLon - cMaxLon, cMinLon - item.maxLon);
    const latGap = Math.max(0, item.minLat - cMaxLat, cMinLat - item.maxLat);
    const dist = Math.hypot(lonGap, latGap);
    const isClose = dist <= 6.5;
    const isMajorCluster = item.area >= primary.area * 0.08 && dist <= 16;
    if (isClose || isMajorCluster) {
      cMinLon = Math.min(cMinLon, item.minLon);
      cMaxLon = Math.max(cMaxLon, item.maxLon);
      cMinLat = Math.min(cMinLat, item.minLat);
      cMaxLat = Math.max(cMaxLat, item.maxLat);
    }
  }

  return L.latLngBounds([cMinLat, cMinLon], [cMaxLat, cMaxLon]);
}

function getPrincipalCountryBounds(country, layer) {
  if (!country) return null;
  if (COUNTRY_PRINCIPAL_BOUNDS[country.id]) {
    return L.latLngBounds(COUNTRY_PRINCIPAL_BOUNDS[country.id]);
  }
  const computed = computePrincipalBoundsFromGeometry(country.geometry);
  if (computed?.isValid?.()) return computed;
  const layerBounds = layer?.getBounds?.();
  if (layerBounds?.isValid?.()) return layerBounds;
  return null;
}

function fitMiniCountryMap(map, country, layer, options = {}) {
  if (!map || !country) return;
  if (!map._mapPane || !map._container) return;
  const { animate = false } = options;
  try {
    const bounds = getPrincipalCountryBounds(country, layer);
    if (bounds?.isValid?.()) {
      map.fitBounds(bounds, {
        paddingTopLeft: [26, 54],
        paddingBottomRight: [26, 48],
        maxZoom: 9.5,
        animate,
        duration: animate ? 0.45 : undefined,
      });
    } else if (country.center) {
      map.setView([country.center[1], country.center[0]], 5, { animate });
    }
  } catch (err) {
    console.warn("fitMiniCountryMap error:", err);
  }
}

function createSubpixelMarker(latLng, options) {
  const marker = L.marker(latLng, options);
  // 与 L.SVG._updateTransform() 保持同一浮点像素坐标，避免缩放过程中 .round() 造成的 1px 抖动与错位
  marker.update = function updateSubpixel() {
    if (this._icon && this._map) {
      const pos = this._map.project(this._latlng).subtract(this._map.getPixelOrigin());
      L.DomUtil.setPosition(this._icon, pos);
      this._zIndex = Math.round(pos.y) + this.options.zIndexOffset;
      this._resetZIndex();
    }
    return this;
  };
  return marker;
}

function installSyncedMiniMapZoom(map, renderer) {
  let rafId = null;
  let animState = null;
  let inMoveSequence = false;
  const origStop = map._stop.bind(map);

  const syncRendererSharpness = () => {
    if (!renderer || !renderer._map || !renderer._container || !map._mapPane) return;
    if (!Number.isFinite(renderer._zoom)) return;
    const scale = map.getZoomScale(map.getZoom(), renderer._zoom);
    // 在大跨度缩放（如复位视角或 flyTo）中段即时重投影，防止 SVG 裁切出方框或描边/圆点模糊放大
    if (scale < 0.68 || scale > 1.9) {
      renderer._reset();
    }
  };

  map.on("zoom", syncRendererSharpness);

  map._stop = function syncedStop() {
    const hadZoomAnim = Boolean(animState);
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    animState = null;
    origStop();
    if (hadZoomAnim) {
      queueMicrotask(() => {
        if (!animState && !map._flyToFrame && map._mapPane && inMoveSequence) {
          inMoveSequence = false;
          map._moveEnd(true);
        }
      });
    }
    return this;
  };

  map._tryAnimatedZoom = function syncedTryAnimatedZoom(targetCenter, targetZoom, options = {}) {
    if (!this._mapPane || options.animate === false) return false;
    const startZoom = this.getZoom();
    const clampedTargetZoom = this._limitZoom(targetZoom);
    if (Math.abs(clampedTargetZoom - startZoom) < 1e-4) return false;

    const startCenter = this.getCenter();
    const targetLatLng = L.latLng(targetCenter);
    const scaleTotal = this.getZoomScale(clampedTargetZoom, startZoom);
    const p0 = this.project(startCenter, startZoom);
    const p1 = this.project(targetLatLng, startZoom);
    // 严格保持缩放锚点（鼠标指针或视野中心）在屏幕像素坐标静止不动
    const fixedPoint =
      Math.abs(scaleTotal - 1) > 1e-6
        ? p1.multiplyBy(scaleTotal).subtract(p0).divideBy(scaleTotal - 1)
        : null;

    const zoomDeltaAbs = Math.abs(clampedTargetZoom - startZoom);
    const durationMs =
      typeof options.duration === "number" && options.duration > 0
        ? options.duration * 1000
        : Math.min(340, Math.max(185, 195 + zoomDeltaAbs * 35));

    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }

    const state = {
      startTime: performance.now(),
      durationMs,
      startZoom,
      targetZoom: clampedTargetZoom,
      targetLatLng,
      p0,
      p1,
      fixedPoint,
    };
    animState = state;

    if (!inMoveSequence) {
      inMoveSequence = true;
      this._moveStart(true, options.noMoveStart || false);
    }

    const step = (now) => {
      if (animState !== state || !this._mapPane) return;
      const elapsed = now - state.startTime;
      const rawT = Math.min(1, Math.max(0, elapsed / state.durationMs));
      const eased = 1 - Math.pow(1 - rawT, 3);

      if (rawT < 1) {
        const curZoom = state.startZoom + (state.targetZoom - state.startZoom) * eased;
        let curCenter;
        if (state.fixedPoint) {
          const curScale = this.getZoomScale(curZoom, state.startZoom);
          const curP = state.fixedPoint.add(
            state.p0.subtract(state.fixedPoint).divideBy(curScale),
          );
          curCenter = this.unproject(curP, state.startZoom);
        } else {
          const curP = state.p0.add(state.p1.subtract(state.p0).multiplyBy(eased));
          curCenter = this.unproject(curP, state.startZoom);
        }

        // 在同一 rAF 帧内同步更新 SVG 矢量变换与全部注记坐标，杜绝双 CSS Transition 时序漂移
        this._move(curCenter, curZoom, { flyTo: true });
        rafId = window.requestAnimationFrame(step);
      } else {
        rafId = null;
        animState = null;
        inMoveSequence = false;
        const zoomAlreadyMatched = this._zoom === state.targetZoom;
        this._move(state.targetLatLng, state.targetZoom);
        if (zoomAlreadyMatched) {
          this.fire("zoom");
        }
        this._moveEnd(true);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return true;
  };

  map._getTargetZoom = () => (animState ? animState.targetZoom : map.getZoom());

  return () => {
    map.off("zoom", syncRendererSharpness);
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    animState = null;
    inMoveSequence = false;
  };
}

function MiniCountryMap({
  activeProfile,
  cityPlaces,
  country,
  detailLevel,
  focusCityRequest,
  placeLookup,
  profiles,
  regionPlaces,
  showLabels,
  visitedByLevel,
  visitedCityVisits,
  visitedPlaces,
  onPlaceFocus,
  mapTileSource,
}) {
  const miniRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const pulseLayerRef = useRef(null);
  const lastFitCountryRef = useRef(null);
  const [activeVisitPreview, setActiveVisitPreview] = useState(null);

  useEffect(() => {
    if (!miniRef.current || mapRef.current) return;
    const container = miniRef.current;
    const renderer = L.svg({ padding: 0.65 });
    const map = L.map(container, {
      attributionControl: false,
      dragging: true,
      scrollWheelZoom: true,
      zoomControl: false,
      zoomSnap: 0.1,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 90,
      minZoom: 1,
      maxZoom: 12,
      renderer,
    });
    const cleanupSyncedZoom = installSyncedMiniMapZoom(map, renderer);
    map.on("click", () => setActiveVisitPreview(null));
    mapRef.current = map;

    let resizeObserver = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (mapRef.current && mapRef.current._mapPane && mapRef.current._container) {
          mapRef.current.invalidateSize({ animate: false });
        }
      });
      resizeObserver.observe(container);
    }

    return () => {
      resizeObserver?.disconnect();
      cleanupSyncedZoom();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !country) return;
    if (layerRef.current) layerRef.current.remove();

    const layer = L.featureGroup().addTo(map);
    const { citiesByRegionId } = buildChinaRegionCityIndex(regionPlaces, cityPlaces);
    const noCityRegions = regionPlaces.filter(
      (place) =>
        place.countryCode === "CHN" &&
        (citiesByRegionId.get(place.id)?.length || 0) === 0,
    );
    const boundaryPlaces =
      country.id === "CHN"
        ? detailLevel === "city"
          ? [...cityPlaces, ...noCityRegions]
          : regionPlaces
        : country.geometry
          ? [country]
          : [];

    const principalBounds = getPrincipalCountryBounds(country, null);

    if (boundaryPlaces.length > 0) {
      const permanentLabelSpecs = [];
      const computeFeatureStyle = (feature) => {
        const id = feature.properties.id;
        const visitInfo = visitedByLevel.get(id);
        const countryVisited = country.id !== "CHN" && visitedByLevel.get(country.id);
        const tone = visitTone(visitInfo || countryVisited, profiles, {
          visitedFill: "#5fd38d",
          visitedStroke: "#159352",
          markerFill: "#0f3d24",
        }, activeProfile);
        return {
          color: tone ? tone.stroke : "#b7c7d8",
          weight: tone ? 1.25 : 0.75,
          fillColor: tone ? tone.fill : "#f8fafc",
          fillOpacity: tone ? 0.78 : 0.92,
        };
      };

      const features = boundaryPlaces.map((place) =>
        unwrapFeatureForMiniMap(placeToFeature(place), country.id),
      );

      const boundaryLayer = L.geoJSON(
        {
          type: "FeatureCollection",
          features,
        },
        {
          noClip: true,
          onEachFeature: (feature, leafletLayer) => {
            const id = feature.properties.id;
            const shouldLabel = visitedByLevel.get(id) || (country.id !== "CHN" && id === country.id);
            const isCountryFeature = feature.properties.level === "country";
            const fullLabel = isCountryFeature
              ? countryFeatureLabel(feature)
              : feature.properties.localName || feature.properties.name;

            leafletLayer.on({
              mouseover: () => {
                const base = computeFeatureStyle(feature);
                leafletLayer.setStyle({
                  weight: Math.max(base.weight + 0.9, 1.8),
                  fillOpacity: Math.min(0.96, base.fillOpacity + 0.14),
                });
              },
              mouseout: () => {
                boundaryLayer.resetStyle(leafletLayer);
              },
            });

            if (showLabels && shouldLabel) {
              if (!isCountryFeature) {
                const compactLabel =
                  country.id === "CHN"
                    ? shortMiniRegionLabel(fullLabel, detailLevel)
                    : fullLabel;
                permanentLabelSpecs.push({ feature, leafletLayer, label: compactLabel });
                leafletLayer.bindTooltip(fullLabel, {
                  className: "mini-map-hover-label",
                  sticky: true,
                });
              }
              return;
            }
            leafletLayer.bindTooltip(fullLabel, {
              className: "mini-map-hover-label",
              sticky: true,
            });
          },
          style: computeFeatureStyle,
        },
      );
      boundaryLayer.addTo(layer);

      // 使用亚像素固定锚点 Marker 渲染省/市常驻注记：与矢量底图在同一 rAF 帧内同步更新，杜绝缩放滞后与错位
      const cityCollisionItems = [];
      for (const { feature, leafletLayer, label } of permanentLabelSpecs) {
        const id = feature?.properties?.id;
        const overrideCenter =
          country.id === "CHN" && detailLevel === "region"
            ? CHINA_REGION_LABEL_CENTERS[id]
            : null;
        const [lon, lat] = feature?.properties?.center || [];
        const latLng = overrideCenter
          ? L.latLng(overrideCenter[0], overrideCenter[1])
          : Number.isFinite(lon) && Number.isFinite(lat)
            ? L.latLng(lat, lon)
            : leafletLayer._map && typeof leafletLayer.getCenter === "function"
              ? leafletLayer.getCenter()
              : leafletLayer.getBounds?.()?.getCenter?.();
        if (!latLng) continue;
        const marker = createSubpixelMarker(latLng, {
          interactive: false,
          keyboard: false,
          pane: "tooltipPane",
          icon: L.divIcon({
            className: `mini-map-fixed-label mini-map-sub-label${detailLevel === "city" ? " is-city-level" : ""}`,
            html: `<span>${escapeHtml(label)}</span>`,
            iconAnchor: [0, 0],
            iconSize: [0, 0],
          }),
        }).addTo(layer);
        if (country.id === "CHN" && detailLevel === "city") {
          cityCollisionItems.push({ marker, latLng, label });
        }
      }

      const updateCityLabelCollisions = () => {
        if (!cityCollisionItems.length || !map._mapPane) return;
        const placed = [];
        for (const item of cityCollisionItems) {
          const el = item.marker.getElement?.();
          const labelEl = el?.firstElementChild || el;
          if (!labelEl) continue;
          const pt = map.latLngToContainerPoint(item.latLng);
          const halfW = Math.max(18, item.label.length * 5.6 + 5);
          const halfH = 8.5;
          const box = [pt.x - halfW, pt.y - halfH, pt.x + halfW, pt.y + halfH];
          const collides = placed.some(
            (b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]),
          );
          if (collides) {
            labelEl.style.opacity = "0";
          } else {
            labelEl.style.opacity = "1";
            placed.push(box);
          }
        }
      };

      if (cityCollisionItems.length > 0) {
        map.on("zoomend", updateCityLabelCollisions);
        layer.on("remove", () => {
          map.off("zoomend", updateCityLabelCollisions);
        });
        window.requestAnimationFrame(updateCityLabelCollisions);
      }

      if (country.id !== "CHN" && showLabels) {
        const feature = placeToFeature(country);
        let latLng = countryTooltipLatLng(feature);
        if (latLng && ANTIMERIDIAN_UNWRAP_COUNTRIES.has(country.id) && latLng.lng < 0) {
          latLng = L.latLng(latLng.lat, latLng.lng + 360);
        }
        if (principalBounds?.isValid?.() && (!latLng || !principalBounds.contains(latLng))) {
          latLng = principalBounds.getCenter();
        }
        if (latLng) {
          createSubpixelMarker(latLng, {
            interactive: false,
            keyboard: false,
            pane: "tooltipPane",
            icon: L.divIcon({
              className: "mini-map-fixed-label mini-map-country-label",
              html: `<span>${escapeHtml(countryFeatureLabel(feature))}</span>`,
              iconAnchor: [0, 0],
              iconSize: [0, 0],
            }),
          }).addTo(layer);
        }
      }
    }

    if (country.id === "CHN" && detailLevel === "city" && regionPlaces.length > 0) {
      L.geoJSON(
        {
          type: "FeatureCollection",
          features: regionPlaces.map(placeToFeature),
        },
        {
          interactive: false,
          noClip: true,
          style: {
            color: "#64748b",
            weight: 1.15,
            opacity: 0.72,
            fillOpacity: 0,
          },
        },
      ).addTo(layer);
    }

    for (const place of visitedPlaces.filter((item) => item.level === "city")) {
      const [rawLon, lat] = place.center || [];
      if (!Number.isFinite(rawLon) || !Number.isFinite(lat)) continue;
      const lon =
        ANTIMERIDIAN_UNWRAP_COUNTRIES.has(country.id) && rawLon < 0
          ? rawLon + 360
          : rawLon;
      const visitInfo = visitedCityVisits?.get(place.mapId || place.id) ?? visitedCityVisits?.get(place.id) ?? [];
      const markerInfo = {
        count: visitInfo.length,
        profileIds: new Set(visitInfo.map((visit) => visit.profileId)),
      };
      const tone = visitTone(markerInfo, profiles, {
        visitedFill: "#5fd38d",
        visitedStroke: "#159352",
        markerFill: "#0f3d24",
      }, activeProfile);
      const marker = L.circleMarker([lat, lon], {
        radius: 4.5,
        color: "#ffffff",
        weight: 1.6,
        fillColor: tone ? tone.marker : "#0f3d24",
        fillOpacity: 0.96,
        bubblingMouseEvents: false,
      })
        .bindTooltip(place.localName || place.name, {
          className: "mini-map-hover-label",
          permanent: false,
          sticky: true,
        })
        .on("mouseover", function () {
          this.setRadius(6.5);
        })
        .on("mouseout", function () {
          this.setRadius(4.5);
        })
        .on("click", (event) => {
          L.DomEvent.stopPropagation(event);
          onPlaceFocus?.(canonicalPlaceId(place.mapId || place.id));
          setActiveVisitPreview({ place, visits: visitInfo });
        })
        .addTo(layer);
      marker.bringToFront?.();
    }

    layerRef.current = layer;
    const timer = window.setTimeout(() => {
      if (!mapRef.current || !map || !map._mapPane || !map._container) return;
      try {
        map.invalidateSize({ animate: false });
        const fitKey = country.id;
        if (lastFitCountryRef.current === fitKey) return;
        fitMiniCountryMap(map, country, layer, { animate: false });
        lastFitCountryRef.current = fitKey;
      } catch (err) {
        console.warn("MiniCountryMap fit error:", err);
      }
    }, 50);

    return () => {
      window.clearTimeout(timer);
    };
  }, [activeProfile, cityPlaces, country, detailLevel, onPlaceFocus, profiles, regionPlaces, showLabels, visitedByLevel, visitedCityVisits, visitedPlaces]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map._mapPane || !focusCityRequest?.placeId) return;
    const targetPlace =
      findPlace(focusCityRequest.placeId, placeLookup) ||
      visitedPlaces.find((item) => item.id === focusCityRequest.placeId || item.mapId === focusCityRequest.placeId);
    const [rawLon, lat] = targetPlace?.center || [];
    if (!Number.isFinite(rawLon) || !Number.isFinite(lat)) return;
    const lon =
      ANTIMERIDIAN_UNWRAP_COUNTRIES.has(country.id) && rawLon < 0
        ? rawLon + 360
        : rawLon;

    if (pulseLayerRef.current) {
      pulseLayerRef.current.remove();
      pulseLayerRef.current = null;
    }

    const targetZoom = Math.max(map.getZoom(), country.id === "CHN" ? 6.0 : 5.8);
    map.flyTo([lat, lon], Math.min(targetZoom, 8.5), { duration: 0.55 });

    const pulseMarker = createSubpixelMarker([lat, lon], {
      interactive: false,
      keyboard: false,
      pane: "tooltipPane",
      icon: L.divIcon({
        className: "mini-map-focus-pulse",
        html: '<span class="pulse-ring"></span><span class="pulse-core"></span>',
        iconAnchor: [0, 0],
        iconSize: [0, 0],
      }),
    }).addTo(map);
    pulseLayerRef.current = pulseMarker;

    const clearTimer = window.setTimeout(() => {
      if (pulseLayerRef.current === pulseMarker) {
        pulseMarker.remove();
        pulseLayerRef.current = null;
      }
    }, 2200);

    return () => {
      window.clearTimeout(clearTimer);
    };
  }, [country.id, focusCityRequest, placeLookup, visitedPlaces]);

  const showDualLegend = activeProfile === "all" && profiles.length >= 2;
  const activeSingleTone =
    activeProfile === (profiles[0]?.id || "person-a")
      ? PROFILE_TONES[0]
      : activeProfile === (profiles[1]?.id || "person-b")
        ? PROFILE_TONES[1]
        : { fill: "#5fd38d", stroke: "#159352" };

  return (
    <div
      className="mini-country-map-shell"
      onClick={(event) => {
        if (event.target === event.currentTarget) setActiveVisitPreview(null);
      }}
    >
      <div className="mini-country-map" ref={miniRef} />
      <div className="mini-map-controls" role="group" aria-label="地图缩放控制">
        <button
          aria-label="放大"
          onClick={() => {
            const map = mapRef.current;
            if (!map) return;
            const baseZoom =
              typeof map._getTargetZoom === "function" ? map._getTargetZoom() : map.getZoom();
            map.setZoom(baseZoom + 0.6);
          }}
          title="放大"
          type="button"
        >
          <Plus size={15} />
        </button>
        <button
          aria-label="缩小"
          onClick={() => {
            const map = mapRef.current;
            if (!map) return;
            const baseZoom =
              typeof map._getTargetZoom === "function" ? map._getTargetZoom() : map.getZoom();
            map.setZoom(baseZoom - 0.6);
          }}
          title="缩小"
          type="button"
        >
          <Minus size={15} />
        </button>
        <span className="mini-map-controls-divider" aria-hidden="true" />
        <button
          aria-label="恢复初始视野"
          onClick={() => {
            if (mapRef.current && mapRef.current._mapPane) {
              fitMiniCountryMap(mapRef.current, country, layerRef.current, { animate: true });
            }
          }}
          title="恢复初始视野"
          type="button"
        >
          <RotateCcw size={14} />
        </button>
      </div>
      <div className="mini-map-legend" aria-hidden="true">
        {showDualLegend ? (
          <>
            <span>
              <i style={{ background: PROFILE_TONES[0].fill, borderColor: PROFILE_TONES[0].stroke }} />
              {profiles[0]?.name || "Xiao"}
            </span>
            <span>
              <i style={{ background: PROFILE_TONES[1].fill, borderColor: PROFILE_TONES[1].stroke }} />
              {profiles[1]?.name || "Tang"}
            </span>
            <span>
              <i style={{ background: "#5fd38d", borderColor: "#159352" }} />
              共同解锁
            </span>
          </>
        ) : (
          <>
            <span>
              <i style={{ background: activeSingleTone.fill, borderColor: activeSingleTone.stroke }} />
              已解锁
            </span>
            <span>
              <i style={{ background: "#f8fafc", borderColor: "#b7c7d8" }} />
              未解锁
            </span>
          </>
        )}
      </div>
      {activeVisitPreview && (
        <VisitPhotoOverlay
          onClose={() => setActiveVisitPreview(null)}
          place={activeVisitPreview.place}
          profiles={profiles}
          visits={activeVisitPreview.visits}
        />
      )}
    </div>
  );
}

function CountryPanel({
  addPlace,
  authMessage,
  country,
  countryPlaces,
  isEditor,
  isSaving,
  profiles,
  selectedVisits,
  session,
  visits,
  visitedPlaceIds,
}) {
  const provinceCount = new Set(
    visits
      .map((visit) => countryPlaces.find((place) => place.id === visit.placeId)?.parentId)
      .filter(Boolean),
  ).size;
  const cityCount = new Set(visits.map((visit) => visit.placeId)).size;
  const regionTotal = country.id === "CHN"
    ? countryPlaces.filter((place) => place.level === "region").length
    : 0;

  return (
    <aside className="country-panel">
      <div className="country-panel-head">
        <div>
          <p className="eyebrow">Selected Country</p>
          <h2>{displayPlaceName(country)}</h2>
        </div>
        <X size={18} aria-hidden="true" />
      </div>

      <div className="country-metrics">
        <span>
          <strong>{regionTotal ? provinceCount : "-"}</strong>
          {regionTotal ? ` / ${regionTotal} 省级单位` : "省级统计暂仅支持中国"}
        </span>
        <span>
          <strong>{cityCount}</strong>
          解锁城市/地点
        </span>
      </div>

      <div className="country-records">
        <h3>当前选区记录</h3>
        <p className="empty">点击地图上的国家会打开完整添加弹窗。</p>
        {selectedVisits.length === 0 && <p className="empty">还没有符合当前筛选的足迹。</p>}
        {selectedVisits.slice(0, 6).map((visit) => (
          <p key={visit.id}>
            <span>{displayVisitDate(visit) || "未填写日期"}</span>
            {visit.type}
          </p>
        ))}
      </div>
    </aside>
  );
}

function PlaceSearchPanel({
  activeProfile,
  addPlace,
  authMessage,
  compact = false,
  isEditor,
  isSaving,
  onEditVisit,
  places,
  profiles,
  session,
  title,
  visitedPlaceIds,
  visits,
  allVisits,
  focusRequest,
  onFocusConsumed,
  onDeleteVisit,
  onSignIn,
  onSignOut,
  recentInteractions = [],
  onSelectProfile,
}) {
  const [query, setQuery] = useState("");
  const [profileId, setProfileId] = useState(activeProfile || "all");
  const [visitedAt, setVisitedAt] = useState("");
  const [type, setType] = useState("旅行");
  const [highlightedKey, setHighlightedKey] = useState(null);
  const addedItemRefs = useRef(new Map());
  const addedListRef = useRef(null);

  useEffect(() => {
    if (activeProfile) {
      setProfileId(activeProfile);
    }
  }, [activeProfile]);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return places
      .filter((place) => placeSearchText(place).includes(needle))
      .sort((a, b) => {
        const aName = displayPlaceName(a).toLowerCase();
        const bName = displayPlaceName(b).toLowerCase();
        const aExact = aName === needle || (a.name || "").toLowerCase() === needle;
        const bExact = bName === needle || (b.name || "").toLowerCase() === needle;
        if (aExact !== bExact) return aExact ? -1 : 1;
        const aStarts = aName.startsWith(needle) || (a.name || "").toLowerCase().startsWith(needle);
        const bStarts = bName.startsWith(needle) || (b.name || "").toLowerCase().startsWith(needle);
        if (aStarts !== bStarts) return aStarts ? -1 : 1;
        return displayPlaceName(a).localeCompare(displayPlaceName(b), "zh-CN");
      })
      .slice(0, 80);
  }, [places, query]);

  const effectiveAllVisits = allVisits || visits || [];

  const addedPlaces = useMemo(() => {
    const byPlace = new Map();
    effectiveAllVisits.forEach((visit) => {
      const canonicalId = canonicalPlaceId(visit.placeId);
      const place = places.find((item) => item.id === canonicalId || item.id === visit.placeId);
      if (!place) return;

      const placeKey = canonicalPlaceId(place.mapId || place.id);
      if (!byPlace.has(placeKey)) {
        byPlace.set(placeKey, { place, visits: [] });
      }
      byPlace.get(placeKey).visits.push(visit);
    });

    const currentProfile = profileId || activeProfile || "all";
    const xiaoId = "person-a";
    const tangId = "person-b";

    const filtered = Array.from(byPlace.values()).filter((item) => {
      const hasXiao = item.visits.some((v) => v.profileId === xiaoId);
      const hasTang = item.visits.some((v) => v.profileId === tangId);

      if (currentProfile === "all") {
        // 当选择“Xiao & Tang”的时候，显示两人的全部足迹记录（Xiao 或 Tang 去过的均计入，每个地区只展示一次）
        return hasXiao || hasTang;
      }
      if (currentProfile === xiaoId) {
        // "当选择“xiao”的时候，下面就显示xiao去过的地方"
        return hasXiao;
      }
      if (currentProfile === tangId) {
        // "当选择“tang”的时候，下面就显示tang去过的地方"
        return hasTang;
      }
      return hasXiao || hasTang;
    });

    filtered.sort((a, b) => {
      // 1. 最新修改/编辑的时间戳（真实数据驱动，跨设备、刷新后100%一致生效）
      const aLatestModified = a.visits
        .map((v) => v.updatedAt || v.createdAt || v.visitedAt || "")
        .sort()
        .pop() || "";
      const bLatestModified = b.visits
        .map((v) => v.updatedAt || v.createdAt || v.visitedAt || "")
        .sort()
        .pop() || "";

      if (aLatestModified !== bLatestModified) {
        return bLatestModified.localeCompare(aLatestModified);
      }

      // 2. 本地交互缓存辅助（当时间戳完全相同时）
      const aKey = canonicalPlaceId(a.place.mapId || a.place.id);
      const bKey = canonicalPlaceId(b.place.mapId || b.place.id);
      const aIdx = recentInteractions ? recentInteractions.indexOf(aKey) : -1;
      const bIdx = recentInteractions ? recentInteractions.indexOf(bKey) : -1;

      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
      if (aIdx !== -1) return -1;
      if (bIdx !== -1) return 1;

      // 3. 到访时间兜底
      const aLatestVisited = a.visits.map((v) => v.visitedAt || "").sort().pop() || "";
      const bLatestVisited = b.visits.map((v) => v.visitedAt || "").sort().pop() || "";
      return bLatestVisited.localeCompare(aLatestVisited);
    });

    return filtered;
  }, [effectiveAllVisits, places, profileId, activeProfile, recentInteractions]);

  const scrollToPlace = useCallback((targetKey, highlight = true) => {
    if (!targetKey) return;
    if (highlight) {
      setHighlightedKey(targetKey);
    }
    const node = addedItemRefs.current.get(targetKey);
    const list = addedListRef.current;
    if (node && list) {
      const listRect = list.getBoundingClientRect();
      const nodeRect = node.getBoundingClientRect();
      const targetScrollTop = list.scrollTop + (nodeRect.top - listRect.top) - 36;
      list.scrollTo({ top: Math.max(0, targetScrollTop), behavior: "smooth" });
    }
  }, []);

  useEffect(() => {
    const targetId = typeof focusRequest === "string" ? focusRequest : focusRequest?.placeId;
    if (!targetId) return;
    const cKey = canonicalPlaceId(targetId);
    window.setTimeout(() => {
      scrollToPlace(cKey, true);
      onFocusConsumed?.();
    }, 50);
  }, [focusRequest, onFocusConsumed, scrollToPlace]);

  useEffect(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      setHighlightedKey(null);
      return;
    }

    let targetKey = null;

    // 1. Direct place name match in addedPlaces (exact match on displayPlaceName, name, or localName)
    const exactMatch = addedPlaces.find((item) => {
      const p = item.place;
      const dName = displayPlaceName(p).toLowerCase();
      const name = (p.name || "").toLowerCase();
      const lName = (p.localName || "").toLowerCase();
      return dName === needle || name === needle || lName === needle;
    });

    if (exactMatch) {
      targetKey = canonicalPlaceId(exactMatch.place.mapId || exactMatch.place.id);
    } else {
      // 2. First result from search results that exists in addedPlaces
      for (const res of results) {
        const cKey = canonicalPlaceId(res.mapId || res.id);
        if (addedPlaces.some((item) => canonicalPlaceId(item.place.mapId || item.place.id) === cKey)) {
          targetKey = cKey;
          break;
        }
      }
    }

    // 3. Fallback: prefix match in addedPlaces
    if (!targetKey) {
      const prefixMatch = addedPlaces.find((item) => {
        const p = item.place;
        const dName = displayPlaceName(p).toLowerCase();
        const name = (p.name || "").toLowerCase();
        const lName = (p.localName || "").toLowerCase();
        return dName.startsWith(needle) || name.startsWith(needle) || lName.startsWith(needle);
      });
      if (prefixMatch) {
        targetKey = canonicalPlaceId(prefixMatch.place.mapId || prefixMatch.place.id);
      } else {
        // 4. Substring match in addedPlaces
        const subMatch = addedPlaces.find((item) => {
          const p = item.place;
          const dName = displayPlaceName(p).toLowerCase();
          const name = (p.name || "").toLowerCase();
          const lName = (p.localName || "").toLowerCase();
          return dName.includes(needle) || name.includes(needle) || lName.includes(needle);
        });
        if (subMatch) {
          targetKey = canonicalPlaceId(subMatch.place.mapId || subMatch.place.id);
        } else {
          // 5. Full search text match (province, country, aliases)
          const fullMatch = addedPlaces.find((item) => placeSearchText(item.place).includes(needle));
          if (fullMatch) {
            targetKey = canonicalPlaceId(fullMatch.place.mapId || fullMatch.place.id);
          }
        }
      }
    }

    if (targetKey) {
      const timer = window.setTimeout(() => {
        scrollToPlace(targetKey, true);
      }, 60);
      return () => window.clearTimeout(timer);
    } else {
      setHighlightedKey(null);
    }
  }, [query, results, addedPlaces, scrollToPlace]);

  async function handleAdd(place) {
    const canonicalId = canonicalPlaceId(place.mapId || place.id);
    const existingXiao = effectiveAllVisits.find(
      (v) => v.profileId === "person-a" && canonicalPlaceId(v.placeId) === canonicalId,
    );
    const existingTang = effectiveAllVisits.find(
      (v) => v.profileId === "person-b" && canonicalPlaceId(v.placeId) === canonicalId,
    );

    if (profileId === "all") {
      if (existingXiao && existingTang && !visitedAt) {
        scrollToPlace(canonicalId, true);
        onEditVisit?.(place);
        return;
      }
      const ok = await addPlace(place, { profileId: "all", type, visitedAt });
      if (ok) setQuery("");
      return;
    }

    if (profileId === "person-a") {
      if (existingXiao && !visitedAt) {
        scrollToPlace(canonicalId, true);
        onEditVisit?.(place);
        return;
      }
      const ok = await addPlace(place, { profileId: "person-a", type, visitedAt });
      if (ok) setQuery("");
      return;
    }

    if (profileId === "person-b") {
      if (existingTang && !visitedAt) {
        scrollToPlace(canonicalId, true);
        onEditVisit?.(place);
        return;
      }
      const ok = await addPlace(place, { profileId: "person-b", type, visitedAt });
      if (ok) setQuery("");
      return;
    }
  }

  function isPlaceVisited(place) {
    const canonicalId = canonicalPlaceId(place.mapId || place.id);
    const hasXiao = effectiveAllVisits.some(
      (v) => v.profileId === "person-a" && canonicalPlaceId(v.placeId) === canonicalId,
    );
    const hasTang = effectiveAllVisits.some(
      (v) => v.profileId === "person-b" && canonicalPlaceId(v.placeId) === canonicalId,
    );
    if (profileId === "all") return hasXiao && hasTang;
    if (profileId === "person-a") return hasXiao;
    if (profileId === "person-b") return hasTang;
    return hasXiao || hasTang;
  }

  function handleDeletePlace(item) {
    const currentProfile = profileId || activeProfile || "all";
    if (currentProfile === "person-a") {
      const v = item.visits.find((vis) => vis.profileId === "person-a");
      if (v) onDeleteVisit?.(v.id);
    } else if (currentProfile === "person-b") {
      const v = item.visits.find((vis) => vis.profileId === "person-b");
      if (v) onDeleteVisit?.(v.id);
    } else {
      if (
        window.confirm(
          `确认删除 ${displayPlaceName(item.place)} 的足迹记录吗？（将同时删除两人在该地点的足迹）`,
        )
      ) {
        item.visits.forEach((vis) => onDeleteVisit?.(vis.id));
      }
    }
  }

  return (
    <div className={compact ? "place-search compact" : "place-search"}>
      <div className="place-search-title">
        <h3>{title}</h3>
      </div>
      <div className="mini-form">
        <select
          className="profile-select-box"
          disabled={!session || !isEditor}
          onChange={(event) => {
            const val = event.target.value;
            setProfileId(val);
            onSelectProfile?.(val);
          }}
          value={profileId}
        >
          <option value="all">
            {profiles.length >= 2 ? `${profiles[0].name} & ${profiles[1].name}` : "Xiao & Tang"}
          </option>
          {profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
        <div className="added-count-box" title={`当前已标记 ${addedPlaces.length} 个足迹地点`}>
          已添加：<strong>{addedPlaces.length}</strong>
        </div>
        <DatePrecisionInput
          disabled={!session || !isEditor}
          onChange={setVisitedAt}
          value={visitedAt}
        />
      </div>
      <label className="search-field">
        <Search size={16} />
        <input
          disabled={!session || !isEditor}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索国家、城市或省份"
          value={query}
        />
      </label>
      <div className="search-results">
        {query.trim() && results.length === 0 && (
          <p className="empty">没有找到匹配地点。</p>
        )}
        {results.map((place) => (
          <button
            disabled={!session || !isEditor || isSaving}
            key={place.id}
            onClick={() => handleAdd(place)}
            type="button"
          >
            <FlagIcon place={place} />
            <span>
              <strong>{displayPlaceName(place)}</strong>
              <small>
                {displayCountryName({ id: place.countryCode, isoA2: place.isoA2, localName: place.countryName })}
                {place.province ? ` · ${place.province}` : ""}
              </small>
            </span>
            <em>{isPlaceVisited(place) ? "已去过" : "+"}</em>
          </button>
        ))}
      </div>
      {authMessage && session && <p className="dock-message">{authMessage}</p>}
      <div className="added-list" ref={addedListRef}>
        <p>
          {profileId === "all"
            ? "去过的地方"
            : profileId === "person-a"
            ? "Xiao 去过的地方"
            : "Tang 去过的地方"}
        </p>
        {addedPlaces.length === 0 && <small>尚未标记地点。</small>}
        {addedPlaces.map((item) => {
          const { place, visits: placeVisits } = item;
          const key = canonicalPlaceId(place.mapId || place.id);
          const isHighlighted = highlightedKey === key;
          return (
            <div
              className={isHighlighted ? "is-highlighted" : undefined}
              key={place.id}
              ref={(node) => {
                if (node) addedItemRefs.current.set(key, node);
                else addedItemRefs.current.delete(key);
              }}
            >
              <FlagIcon place={place} />
              <span>
                <strong>{displayPlaceName(place)}</strong>
                <small>
                  {displayCountryName({ id: place.countryCode, isoA2: place.isoA2, localName: place.countryName })}
                </small>
              </span>
              <span className="visit-actions">
                {onEditVisit && (
                  <button
                    aria-label={`编辑 ${displayPlaceName(place)}`}
                    disabled={isSaving}
                    onClick={() => onEditVisit?.(place)}
                    title="编辑"
                    type="button"
                  >
                    <Pencil size={14} />
                  </button>
                )}
                {onDeleteVisit && (
                  <button
                    aria-label={`删除 ${displayPlaceName(place)}`}
                    disabled={isSaving}
                    onClick={() => handleDeletePlace(item)}
                    title="删除"
                    type="button"
                  >
                    <X size={15} />
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AuthDialog({ authMessage, isEditor, onClose, onSignIn, onSignOut, session }) {
  return (
    <div className="modal-backdrop auth-dialog-backdrop" role="dialog" aria-label="Supabase 登录">
      <section className="auth-dialog">
        <header>
          <div>
            <p className="eyebrow">Supabase</p>
            <h2>{session ? "编辑账号" : "登录编辑账号"}</h2>
          </div>
          <button aria-label="关闭" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </header>
        <AuthMiniPanel
          authMessage={authMessage}
          isEditor={isEditor}
          onSignIn={onSignIn}
          onSignOut={onSignOut}
          session={session}
        />
      </section>
    </div>
  );
}

function AuthMiniPanel({ authMessage, isEditor, onSignIn, onSignOut, session }) {
  if (!onSignIn) return null;
  if (session) {
    return (
      <div className="auth-mini signed-in">
        <span>{isEditor ? "编辑账号已连接" : "账号无编辑权限"}</span>
        <small>{session.user.email}</small>
        <button onClick={onSignOut} type="button">退出</button>
      </div>
    );
  }
  return (
    <form className="auth-mini" onSubmit={onSignIn}>
      <input name="email" placeholder="Supabase 邮箱" required type="email" />
      <input name="password" placeholder="密码" required type="password" />
      <button type="submit">
        <LogIn size={15} />
        登录
      </button>
      {authMessage && <small>{authMessage}</small>}
    </form>
  );
}

function DecimalStarSelector({ rating, onChange, onSlide, isEditable = false }) {
  const roundedRating = Math.max(0, Math.min(10, Number(rating) || 0));
  const [tempRating, setTempRating] = useState(roundedRating);

  useEffect(() => {
    setTempRating(roundedRating);
  }, [roundedRating]);

  if (!isEditable) {
    const starSize = 14;
    const starGap = 2;
    const itemWidth = starSize + starGap;
    const containerWidth = roundedRating * itemWidth;
    return (
      <div
        className="decimal-star-display-container"
        style={{ width: `${containerWidth}px` }}
        title={`${roundedRating.toFixed(1)}/10`}
      >
        <div className="decimal-star-display-inner" style={{ gap: `${starGap}px` }}>
          {Array.from({ length: 10 }).map((_, i) => (
            <Star key={i} size={starSize} fill="var(--prophet-gold)" color="var(--prophet-gold)" style={{ flexShrink: 0 }} />
          ))}
        </div>
      </div>
    );
  }

  const starSize = 18;
  const starGap = 2;
  const itemWidth = starSize + starGap;
  const activeWidth = tempRating * itemWidth;
  return (
    <div className="decimal-star-rater" style={{ height: `${starSize}px`, width: `${10 * itemWidth}px` }}>
      <div className="star-rater-bg" style={{ gap: `${starGap}px` }}>
        {Array.from({ length: 10 }).map((_, i) => (
          <Star key={i} size={starSize} color="#cbd5e1" style={{ flexShrink: 0 }} />
        ))}
      </div>
      <div className="star-rater-fg" style={{ width: `${activeWidth}px`, gap: `${starGap}px` }}>
        {Array.from({ length: 10 }).map((_, i) => (
          <Star key={i} size={starSize} fill="var(--prophet-gold)" color="var(--prophet-gold)" style={{ flexShrink: 0 }} />
        ))}
      </div>
      <input
        type="range"
        min="0"
        max="10"
        step="0.5"
        value={tempRating}
        onChange={(e) => {
          const val = Number(e.target.value);
          setTempRating(val);
          onSlide?.(val);
        }}
        onMouseUp={(e) => onChange(Number(e.target.value))}
        onTouchEnd={(e) => onChange(Number(e.target.value))}
        className="star-rater-input"
        aria-label="滑动评分"
      />
    </div>
  );
}

function VisitDatesEditor({ dates, setDates }) {
  const [editingIndex, setEditingIndex] = useState(null);

  const handleAddDate = () => {
    setDates((prev) => {
      const next = [...prev.filter(Boolean), ""];
      setEditingIndex(next.length - 1);
      return next;
    });
  };

  const handleRemoveDate = (idxToRemove) => {
    setDates((prev) => sortVisitDates(prev.filter((_, i) => i !== idxToRemove)));
    setEditingIndex(null);
  };

  const handleDateChange = (idx, val) => {
    setDates((prev) => {
      const next = [...prev];
      next[idx] = val;
      return next;
    });
  };

  const handleConfirmDate = () => {
    setDates((prev) => sortVisitDates(prev.filter(Boolean)));
    setEditingIndex(null);
  };

  return (
    <div className="dates-manager">
      <div className="dates-header-row">
        <span className="dates-label-title">到访时间（支持记录多次）</span>
        <button
          type="button"
          className="add-date-btn-inline"
          onClick={handleAddDate}
        >
          <Plus size={13} /> 添加时间
        </button>
      </div>

      <div className="dates-inputs-list">
        {dates.map((dateVal, idx) => {
          const isEditing = editingIndex === idx || !dateVal;

          if (isEditing) {
            return (
              <div key={idx} className="date-input-row date-editing-row">
                <DatePrecisionInput
                  value={dateVal || ""}
                  onChange={(val) => handleDateChange(idx, val)}
                />
                <button
                  type="button"
                  className="date-confirm-btn"
                  title="完成此时间编辑"
                  onClick={handleConfirmDate}
                >
                  <Check size={14} />
                </button>
                <button
                  type="button"
                  className="date-remove-btn"
                  title="删除此次时间"
                  onClick={() => handleRemoveDate(idx)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          }

          return (
            <div key={idx} className="date-display-row">
              <span className="date-display-text">{dateVal}</span>
              <div className="date-display-actions">
                <button
                  type="button"
                  className="date-action-btn edit-btn"
                  title="修改时间"
                  onClick={() => setEditingIndex(idx)}
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  className="date-action-btn delete-btn"
                  title="删除时间"
                  onClick={() => handleRemoveDate(idx)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          );
        })}

        {dates.length === 0 && (
          <div className="dates-empty-hint">暂未记录到访时间，点击右上角“+ 添加时间”</div>
        )}
      </div>
    </div>
  );
}

function VisitEditDialog({
  authMessage,
  isSaving,
  onClose,
  onDeleteVisit,
  onSaveDualVisit,
  place,
  visits = [],
  profiles = [],
}) {
  const canonicalId = canonicalPlaceId(place?.mapId || place?.id);
  const xiaoProfile = profiles.find((p) => p.id === "person-a") || profiles[0] || { id: "person-a", name: "Xiao" };
  const tangProfile = profiles.find((p) => p.id === "person-b") || profiles[1] || { id: "person-b", name: "Tang" };

  const initialXiaoVisit = useMemo(
    () => visits.find((v) => v.profileId === xiaoProfile.id && canonicalPlaceId(v.placeId) === canonicalId),
    [visits, xiaoProfile.id, canonicalId]
  );

  const initialTangVisit = useMemo(
    () => visits.find((v) => v.profileId === tangProfile.id && canonicalPlaceId(v.placeId) === canonicalId),
    [visits, tangProfile.id, canonicalId]
  );

  // Xiao State
  const [xiaoEnabled, setXiaoEnabled] = useState(Boolean(initialXiaoVisit));
  const [xiaoDates, setXiaoDates] = useState(() => {
    if (initialXiaoVisit?.visitDates?.length) return sortVisitDates(initialXiaoVisit.visitDates.filter(Boolean));
    if (initialXiaoVisit?.dateDisplay) return sortVisitDates([initialXiaoVisit.dateDisplay]);
    if (initialXiaoVisit?.visitedAt) return sortVisitDates([initialXiaoVisit.visitedAt]);
    return [];
  });
  const [xiaoType, setXiaoType] = useState(initialXiaoVisit?.type || "旅行");
  const [xiaoRating, setXiaoRating] = useState(initialXiaoVisit?.rating || 0);
  const [xiaoComment, setXiaoComment] = useState(initialXiaoVisit?.comment || "");
  const [xiaoNote, setXiaoNote] = useState(initialXiaoVisit?.note || "");

  // Tang State
  const [tangEnabled, setTangEnabled] = useState(Boolean(initialTangVisit));
  const [tangDates, setTangDates] = useState(() => {
    if (initialTangVisit?.visitDates?.length) return sortVisitDates(initialTangVisit.visitDates.filter(Boolean));
    if (initialTangVisit?.dateDisplay) return sortVisitDates([initialTangVisit.dateDisplay]);
    if (initialTangVisit?.visitedAt) return sortVisitDates([initialTangVisit.visitedAt]);
    return [];
  });
  const [tangType, setTangType] = useState(initialTangVisit?.type || "旅行");
  const [tangRating, setTangRating] = useState(initialTangVisit?.rating || 0);
  const [tangComment, setTangComment] = useState(initialTangVisit?.comment || "");
  const [tangNote, setTangNote] = useState(initialTangVisit?.note || "");

  useEffect(() => {
    setXiaoEnabled(Boolean(initialXiaoVisit));
    setXiaoDates(
      initialXiaoVisit?.visitDates?.length
        ? sortVisitDates(initialXiaoVisit.visitDates.filter(Boolean))
        : initialXiaoVisit?.dateDisplay
        ? sortVisitDates([initialXiaoVisit.dateDisplay])
        : initialXiaoVisit?.visitedAt
        ? sortVisitDates([initialXiaoVisit.visitedAt])
        : []
    );
    setXiaoType(initialXiaoVisit?.type || "旅行");
    setXiaoRating(initialXiaoVisit?.rating || 0);
    setXiaoComment(initialXiaoVisit?.comment || "");
    setXiaoNote(initialXiaoVisit?.note || "");
  }, [initialXiaoVisit]);

  useEffect(() => {
    setTangEnabled(Boolean(initialTangVisit));
    setTangDates(
      initialTangVisit?.visitDates?.length
        ? sortVisitDates(initialTangVisit.visitDates.filter(Boolean))
        : initialTangVisit?.dateDisplay
        ? sortVisitDates([initialTangVisit.dateDisplay])
        : initialTangVisit?.visitedAt
        ? sortVisitDates([initialTangVisit.visitedAt])
        : []
    );
    setTangType(initialTangVisit?.type || "旅行");
    setTangRating(initialTangVisit?.rating || 0);
    setTangComment(initialTangVisit?.comment || "");
    setTangNote(initialTangVisit?.note || "");
  }, [initialTangVisit]);

  async function handleSubmit(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const files = getPhotoFilesFromForm(formElement);

    const sortedXiaoDates = sortVisitDates(xiaoDates);
    const sortedTangDates = sortVisitDates(tangDates);

    const ok = await onSaveDualVisit({
      placeId: place.id,
      xiaoData: {
        enabled: xiaoEnabled,
        dates: sortedXiaoDates,
        type: xiaoType,
        rating: xiaoRating,
        comment: xiaoComment,
        note: xiaoNote,
      },
      tangData: {
        enabled: tangEnabled,
        dates: sortedTangDates,
        type: tangType,
        rating: tangRating,
        comment: tangComment,
        note: tangNote,
      },
      files,
    });
    if (ok) onClose();
  }

  return (
    <div className="edit-dialog-backdrop" role="presentation">
      <form className="visit-edit-dialog visit-edit-dialog-dual" onSubmit={handleSubmit}>
        <div className="visit-edit-head">
          <div>
            <p className="eyebrow">双人足迹编辑 · 双栏同步</p>
            <h3>{displayPlaceName(place)}</h3>
            <span>
              {displayCountryName({ id: place?.countryCode, isoA2: place?.isoA2, localName: place?.countryName })}
              {place?.province ? ` · ${place.province}` : ""}
            </span>
          </div>
          <button aria-label="关闭" className="icon-button" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </div>

        <div className="visit-edit-dual-columns">
          {/* 左栏：Xiao 的记录 */}
          <div className={`dual-column xiao ${xiaoEnabled ? "active" : "inactive"}`}>
            <div className="column-header">
              <span className="profile-badge xiao">Xiao 的足迹</span>
              <span className={`status-tag ${xiaoEnabled ? "visited" : "unvisited"}`}>
                {xiaoEnabled ? "已标记去过" : "未去过"}
              </span>
            </div>

            {!xiaoEnabled ? (
              <div className="column-empty-card">
                <p>Xiao 尚未标记去过该地点</p>
                <button
                  type="button"
                  className="toggle-enable-btn"
                  onClick={() => setXiaoEnabled(true)}
                >
                  <Plus size={15} /> 标记 Xiao 去过
                </button>
              </div>
            ) : (
              <div className="column-form-fields">
                <VisitDatesEditor dates={xiaoDates} setDates={setXiaoDates} />

                <div className="rating-row" style={{ display: "flex", alignItems: "center", gap: "10px", padding: "4px 0" }}>
                  <span style={{ fontSize: "0.88rem", fontWeight: "700", color: "#475569" }}>评分</span>
                  <DecimalStarSelector rating={xiaoRating} onChange={setXiaoRating} isEditable={true} />
                  <span style={{ fontSize: "0.95rem", fontFamily: "var(--prophet-code)", fontWeight: "800", color: "var(--prophet-gold)" }}>
                    {xiaoRating ? `${Number(xiaoRating).toFixed(1)}` : "未评分"}
                  </span>
                </div>

                <label>
                  <span>一句话点评</span>
                  <input
                    type="text"
                    placeholder="写下一句话点评（可选）"
                    value={xiaoComment}
                    onChange={(e) => setXiaoComment(e.target.value)}
                    maxLength={120}
                  />
                </label>

                <div className="column-footer-actions">
                  <button
                    type="button"
                    className="column-delete-btn"
                    onClick={() => {
                      if (window.confirm("确定取消标记 Xiao 在该地点的足迹吗？")) {
                        setXiaoEnabled(false);
                      }
                    }}
                  >
                    <Trash2 size={13} /> 取消标记 Xiao 去过
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 右栏：Tang 的记录 */}
          <div className={`dual-column tang ${tangEnabled ? "active" : "inactive"}`}>
            <div className="column-header">
              <span className="profile-badge tang">Tang 的足迹</span>
              <span className={`status-tag ${tangEnabled ? "visited" : "unvisited"}`}>
                {tangEnabled ? "已标记去过" : "未去过"}
              </span>
            </div>

            {!tangEnabled ? (
              <div className="column-empty-card">
                <p>Tang 尚未标记去过该地点</p>
                <button
                  type="button"
                  className="toggle-enable-btn"
                  onClick={() => setTangEnabled(true)}
                >
                  <Plus size={15} /> 标记 Tang 去过
                </button>
              </div>
            ) : (
              <div className="column-form-fields">
                <VisitDatesEditor dates={tangDates} setDates={setTangDates} />

                <div className="rating-row" style={{ display: "flex", alignItems: "center", gap: "10px", padding: "4px 0" }}>
                  <span style={{ fontSize: "0.88rem", fontWeight: "700", color: "#475569" }}>评分</span>
                  <DecimalStarSelector rating={tangRating} onChange={setTangRating} isEditable={true} />
                  <span style={{ fontSize: "0.95rem", fontFamily: "var(--prophet-code)", fontWeight: "800", color: "var(--prophet-gold)" }}>
                    {tangRating ? `${Number(tangRating).toFixed(1)}` : "未评分"}
                  </span>
                </div>

                <label>
                  <span>一句话点评</span>
                  <input
                    type="text"
                    placeholder="写下一句话点评（可选）"
                    value={tangComment}
                    onChange={(e) => setTangComment(e.target.value)}
                    maxLength={120}
                  />
                </label>

                <div className="column-footer-actions">
                  <button
                    type="button"
                    className="column-delete-btn"
                    onClick={() => {
                      if (window.confirm("确定取消标记 Tang 在该地点的足迹吗？")) {
                        setTangEnabled(false);
                      }
                    }}
                  >
                    <Trash2 size={13} /> 取消标记 Tang 去过
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <label style={{ marginTop: "10px" }}>
          <span>上传照片</span>
          <input accept="image/*" multiple name="photo" type="file" />
        </label>

        {authMessage && <p className="dock-message">{authMessage}</p>}

        <div className="visit-edit-actions" style={{ marginTop: "8px" }}>
          <button className="secondary-action" disabled={isSaving} onClick={onClose} type="button">
            取消
          </button>
          <button className="primary-action" disabled={isSaving} type="submit">
            {isSaving ? "正在保存..." : "保存全部修改"}
          </button>
        </div>
      </form>
    </div>
  );
}

function DetailPanel({ placeLookup, profiles, selectedPlaceId, visits }) {
  const place = placeLookup.get(selectedPlaceId);
  if (!place) return null;

  return (
    <aside className="detail-panel">
      <p className="eyebrow">Selected</p>
      <h2>{place.localName}</h2>
      <p className="place-path">{formatPath(place.id, placeLookup)}</p>
      <div className="detail-stats">
        <span>{visits.length} 次记录</span>
        <span>{place.level}</span>
      </div>
      <div className="visit-stack">
        {visits.length === 0 && <p className="empty">还没有符合当前筛选的足迹。</p>}
        {visits.map((visit) => (
          <article className="visit-item" key={visit.id}>
            <div>
              <strong>{profiles.find((profile) => profile.id === visit.profileId)?.name}</strong>
              <span>{displayVisitDate(visit) || "未填写日期"}</span>
            </div>
            <p>{visit.note}</p>
            <small>{visit.type}</small>
            {visit.photos.length > 0 && (
              <img alt={visit.photos[0].name} src={visit.photos[0].url} />
            )}
          </article>
        ))}
      </div>
    </aside>
  );
}

function VisitList({ placeLookup, profiles, visits }) {
  return (
    <section className="list-view">
      <div className="section-title">
        <p className="eyebrow">Records</p>
        <h2>足迹列表</h2>
      </div>
      <div className="table">
        <div className="table-row table-head">
          <span>人物</span>
          <span>地点</span>
          <span>日期</span>
          <span>类型</span>
          <span>备注</span>
        </div>
        {visits.map((visit) => (
          <div className="table-row" key={visit.id}>
            <span>{profiles.find((profile) => profile.id === visit.profileId)?.name}</span>
            <span>{formatPath(visit.placeId, placeLookup)}</span>
            <span>{displayVisitDate(visit) || "未填写日期"}</span>
            <span>{visit.type}</span>
            <span>{visit.note}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function CountryGalleryCard({ country }) {
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [wasHovered, setWasHovered] = useState(false);
  const images = country.images || [];
  const basePath = ASSET_BASE_URL;

  function handlePhotoLeave() {
    if (!wasHovered || images.length <= 1) return;
    setActiveImageIndex((current) => (current + 1) % images.length);
    setWasHovered(false);
  }

  return (
    <article className={`country-gallery-card ${country.isVisited ? "" : "locked"}`}>
      <div
        className="country-gallery-photo-frame"
        onMouseEnter={() => setWasHovered(true)}
        onMouseLeave={handlePhotoLeave}
      >
        {images.map((src, index) => (
          <img
            alt={`${country.name} ${index + 1}`}
            className={index === activeImageIndex ? "active" : ""}
            decoding="async"
            draggable={false}
            key={src}
            loading="lazy"
            src={`${basePath}${src}`}
            onError={handleImageLoadError}
          />
        ))}
      </div>
      <div className="country-gallery-card-copy">
        <strong className={country.name.length >= 9 ? "long-name" : ""}>
          <span>{country.name}</span>
          <FlagIcon place={country.place} />
        </strong>
        <small>{country.subtitle}</small>
      </div>
    </article>
  );
}

function CountryGallery({ continentSummary = [], countryPlaces = [] }) {
  const [showLockedCountries, setShowLockedCountries] = useState(false);
  const { visitedGroups, lockedGroups, visitedCount, lockedCount } = useMemo(() => {
    const visitedIds = new Set();
    const visitedByContinent = new Map();

    function toGalleryCountry(country, isVisited) {
      const galleryKey = countryGalleryKey(country);
      const images = galleryKey ? countryGalleryImages[galleryKey] : null;
      if (!images?.length) return null;
      return {
        ...country,
        isVisited,
        galleryKey,
        images,
        subtitle: countryGallerySubtitle(country, galleryKey),
      };
    }

    continentSummary.forEach((continent) => {
      const countries = (continent.countries || [])
        .map((country) => {
          if (country.id) visitedIds.add(country.id);
          return toGalleryCountry(country, true);
        })
        .filter(Boolean);
      if (countries.length) {
        visitedByContinent.set(continent.label, countries);
      }
    });

    const lockedByContinent = new Map();
    countryPlaces.forEach((place) => {
      if (!place?.id || place.id === "ATA" || visitedIds.has(place.id)) return;
      const label = continentLabelForCountry(place);
      const country = {
        id: place.id,
        name: displayCountryName(place),
        place,
        visits: 0,
      };
      const galleryCountry = toGalleryCountry(country, false);
      if (!galleryCountry) return;
      const bucket = lockedByContinent.get(label) || [];
      bucket.push(galleryCountry);
      lockedByContinent.set(label, bucket);
    });

    lockedByContinent.forEach((countries) => {
      countries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    });

    const orderedLabels = [];
    continentSummary.forEach((continent) => {
      if (!orderedLabels.includes(continent.label)) orderedLabels.push(continent.label);
    });
    countryPlaces.forEach((place) => {
      const label = continentLabelForCountry(place);
      if (!orderedLabels.includes(label)) orderedLabels.push(label);
    });

    const buildGroups = (sourceMap) =>
      orderedLabels
        .map((label) => {
          const countries = sourceMap.get(label) || [];
          if (!countries.length) return null;
          const sourceContinent = continentSummary.find((continent) => continent.label === label) || {};
          return {
            ...sourceContinent,
            label,
            englishLabel: CONTINENT_ENGLISH_LABELS[label] || label,
            countries,
          };
        })
        .filter(Boolean);

    const unlockedGroups = buildGroups(visitedByContinent);
    const hiddenGroups = buildGroups(lockedByContinent);

    return {
      visitedGroups: unlockedGroups,
      lockedGroups: hiddenGroups,
      visitedCount: unlockedGroups.reduce((sum, continent) => sum + continent.countries.length, 0),
      lockedCount: hiddenGroups.reduce((sum, continent) => sum + continent.countries.length, 0),
    };
  }, [continentSummary, countryPlaces]);

  if (!visitedGroups.length && !lockedGroups.length) return null;

  return (
    <section className="country-gallery-section" id="country-gallery-section" aria-label="国家图鉴">
      <div className="country-gallery-title">
        <h2>
          国家图鉴·<span className="major-title-en">Unlocked Countries</span>·<span className="major-title-number">{visitedCount}</span>
        </h2>
        {lockedCount > 0 ? (
          <button
            className={`country-gallery-toggle ${showLockedCountries ? "active" : ""}`}
            onClick={() => setShowLockedCountries((current) => !current)}
            type="button"
          >
            {showLockedCountries ? "隐藏未解锁" : "显示未解锁"}
            <span>{lockedCount}</span>
          </button>
        ) : null}
      </div>
      <div className="country-gallery-stack">
        {visitedGroups.map((continent) => (
          <article className="country-gallery-continent" key={continent.label}>
            <div className="country-gallery-continent-heading">
              <h3>
                {continent.label} · {continent.englishLabel} · {continent.countries.length}
              </h3>
            </div>
            <div className="country-gallery-grid">
              {continent.countries.map((country) => (
                <CountryGalleryCard country={country} key={`${country.id}-${country.galleryKey}`} />
              ))}
            </div>
          </article>
        ))}
      </div>
      {showLockedCountries && lockedGroups.length > 0 ? (
        <div className="country-gallery-locked-block">
          <div className="country-gallery-title locked-title">
            <h2>
              未解锁国家·<span className="major-title-en">Locked Countries</span>·<span className="major-title-number">{lockedCount}</span>
            </h2>
          </div>
          <div className="country-gallery-stack">
            {lockedGroups.map((continent) => (
              <article className="country-gallery-continent" key={`locked-${continent.label}`}>
                <div className="country-gallery-continent-heading">
                  <h3>
                    {continent.label} · {continent.englishLabel} · {continent.countries.length}
                  </h3>
                </div>
                <div className="country-gallery-grid">
                  {continent.countries.map((country) => (
                    <CountryGalleryCard country={country} key={`locked-${country.id}-${country.galleryKey}`} />
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function TravelOverview({ activeProfile, continentSummary, profileSummaries = [], placeLookup }) {
  const defaultContinents = ["亚洲", "欧洲", "北美洲", "南美洲", "非洲", "大洋洲", "南极洲"];
  const [expandedCountries, setExpandedCountries] = useState(new Set());

  const citiesByRegionId = useMemo(() => {
    const map = new Map();
    if (!placeLookup) return map;
    for (const place of placeLookup.values()) {
      if (place.level === "city" && place.countryCode === "CHN" && place.parentId) {
        if (!map.has(place.parentId)) {
          map.set(place.parentId, []);
        }
        map.get(place.parentId).push(place);
      }
    }
    return map;
  }, [placeLookup]);

  function renderContinentTitle(label) {
    const imagePath = CONTINENT_ICON_IMAGES[label];
    return (
      <span className="continent-title">
        {label}
        <span className="continent-icon" aria-hidden="true">
          {imagePath ? (
            <img
              alt=""
              src={`${ASSET_BASE_URL}${imagePath}`}
            />
          ) : (
            <svg viewBox="0 0 64 50" focusable="false">
              <path d={CONTINENT_SHAPES[label] || "M10 18 L24 8 L38 18 L24 30 Z"} />
            </svg>
          )}
        </span>
      </span>
    );
  }

  function normalizeSummary(summary) {
    const existing = new Set(summary.map((item) => item.label));
    return [
      ...summary,
      ...defaultContinents
        .filter((label) => !existing.has(label))
        .map((label) => ({ label, count: 0, cityCount: 0, countryCount: 0, countryTotal: label === "南极洲" ? 0 : 0, countries: [] })),
    ].sort((a, b) => {
      const aHasVisits = (a.cityCount || 0) > 0 || (a.countryCount || 0) > 0;
      const bHasVisits = (b.cityCount || 0) > 0 || (b.countryCount || 0) > 0;
      if (aHasVisits !== bHasVisits) return aHasVisits ? -1 : 1;
      return defaultContinents.indexOf(a.label) - defaultContinents.indexOf(b.label);
    });
  }

  function toggleCountry(countryId) {
    setExpandedCountries((current) => {
      const next = new Set(current);
      if (next.has(countryId)) next.delete(countryId);
      else next.add(countryId);
      return next;
    });
  }

  function alignIds(leftItems, rightItems, weightGetter = (item) => item?.visits || 0) {
    const leftMap = new Map(leftItems.map((item) => [item.id, item]));
    const rightMap = new Map(rightItems.map((item) => [item.id, item]));
    const leftIds = new Set(leftMap.keys());
    const rightIds = new Set(rightMap.keys());
    const sorter = (a, b) => {
      const weight =
        (weightGetter(leftMap.get(b)) + weightGetter(rightMap.get(b))) -
        (weightGetter(leftMap.get(a)) + weightGetter(rightMap.get(a)));
      if (weight !== 0) return weight;
      const aName = leftMap.get(a)?.name || rightMap.get(a)?.name || a;
      const bName = leftMap.get(b)?.name || rightMap.get(b)?.name || b;
      return aName.localeCompare(bName, "zh-CN");
    };
    const common = Array.from(leftIds).filter((id) => rightIds.has(id)).sort(sorter);
    const leftOnly = Array.from(leftIds).filter((id) => !rightIds.has(id)).sort(sorter);
    const rightOnly = Array.from(rightIds).filter((id) => !leftIds.has(id)).sort(sorter);
    return [...common, ...leftOnly, ...rightOnly];
  }

  function detailOrderForPair(leftCountry, rightCountry) {
    if (!leftCountry && !rightCountry) return null;
    return alignIds(leftCountry?.detailGroups || [], rightCountry?.detailGroups || [], (group) => group?.cities?.length || 0);
  }

  function renderContinentBody(
    continent,
    countryOrder = null,
    detailOrders = new Map(),
    detailMeta = new Map(),
    countryMeta = new Map(),
    sideIndex = null,
    chipMeta = new Map(),
  ) {
    const countryById = new Map(continent.countries.map((country) => [country.id, country]));
    const countries = countryOrder
      ? countryOrder.map((countryId) => countryById.get(countryId) || {
          id: countryId,
          placeholder: true,
        })
      : continent.countries;

    return (
      <div className="continent-body">
        {countries.length === 0 && <p className="empty">尚未标记地点。</p>}
        {countries.map((country) => {
          if (country.placeholder) {
            return (
              <div className="country-summary country-summary-placeholder" key={country.id} aria-hidden="true">
                <div className="country-summary-main">
                  <span />
                  <span>{countryMeta.get(country.id)?.name || " "}</span>
                </div>
              </div>
            );
          }
          const expanded = expandedCountries.has(country.id);
          const rawDetailGroups = country.detailGroups.length > 0
            ? country.detailGroups
            : [
                {
                  id: country.id + "-cities",
                  name: "城市 / 地点",
                  cities: Array.from(country.cityNames).sort((a, b) => a.localeCompare(b, "zh-CN")),
                },
              ].filter((group) => group.cities.length > 0);
          const detailOrder = detailOrders.get(country.id);
          const groupMeta = detailMeta.get(country.id) || new Map();
          const detailGroups = detailOrder
            ? detailOrder
                .map((groupId) => rawDetailGroups.find((group) => group.id === groupId) || {
                  id: groupId,
                  name: groupMeta.get(groupId)?.name || "",
                  cities: [],
                  placeholder: true,
                })
            : rawDetailGroups;
          const regionLabel = country.regions.size
            ? country.regions.size + " " + (country.id === "CHN" ? "省份" : "省州") + "，"
            : "";
          return (
            <div
              className="country-summary"
              key={country.id}
              style={{ "--country-dot": countryDotColor(country.id) }}
            >
              <button
                aria-expanded={expanded}
                aria-label={(expanded ? "收起" : "展开") + country.name}
                className="country-summary-main"
                onClick={() => toggleCountry(country.id)}
                type="button"
              >
                <span className="country-dot" aria-hidden="true" />
                <span className="country-name-wrap">
                  <FlagIcon place={country.place} />
                  <strong>{country.name}</strong>
                </span>
                <span className="country-count">
                  {regionLabel}
                  {country.cities.size || country.visits} 城市 / 地点
                </span>
                <span className="country-chevron" aria-hidden="true">
                  {expanded ? <ChevronDown size={22} /> : <ChevronRight size={22} />}
                </span>
              </button>
              {expanded && detailGroups.length > 0 && (
                <div className="country-summary-detail">
                  {detailGroups.map((group) => (
                    <div
                      className={[
                        "country-detail-group",
                        group.placeholder ? "detail-placeholder" : "",
                        country.regions.size > 0 ? "aligned-detail-group" : "",
                      ].filter(Boolean).join(" ")}
                      key={group.id}
                      style={{ "--detail-rows": groupMeta.get(group.id)?.rows || Math.max(1, Math.ceil(group.cities.length / 6)) }}
                    >
                      {country.regions.size > 0 && (
                        <div className="country-detail-head">
                          <strong>{group.name}</strong>
                          <span>
                            {country.id === "CHN" ? (
                              (() => {
                                const total = citiesByRegionId.get(group.id)?.length || 0;
                                const visited = group.cities.length;
                                const pct = total > 0 ? ((visited / total) * 100).toFixed(1) : "0.0";
                                return `${visited} / ${total} 城市, ${pct}%`;
                              })()
                            ) : (
                              `${group.cities.length} 城市 / 地点`
                            )}
                          </span>
                        </div>
                      )}
                      <div className="city-chip-list">
                        {group.cities.map((cityName) => {
                          const chipState = chipMeta.get(`${country.id}::${group.id}::${cityName}`);
                          const chipClass = [
                            "city-chip",
                            sideIndex === 0 && chipState === "left-only" ? "chip-left-only" : "",
                            sideIndex === 1 && chipState === "right-only" ? "chip-right-only" : "",
                            chipState === "shared" ? "chip-shared" : "",
                          ].filter(Boolean).join(" ");
                          return (
                            <span className={chipClass} key={cityName}>
                              {cityName}
                              <MapPin size={15} />
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  if (activeProfile === "all" && profileSummaries.length >= 2) {
    const normalized = profileSummaries.map((item) => ({ ...item, summary: normalizeSummary(item.summary) }));
    const labels = defaultContinents
      .filter((label) => normalized.some((item) => item.summary.some((continent) => continent.label === label)))
      .sort((a, b) => {
        const aHasVisits = normalized.some(({ summary }) => {
          const continent = summary.find((item) => item.label === a);
          return (continent?.cityCount || continent?.count || continent?.countryCount || 0) > 0;
        });
        const bHasVisits = normalized.some(({ summary }) => {
          const continent = summary.find((item) => item.label === b);
          return (continent?.cityCount || continent?.count || continent?.countryCount || 0) > 0;
        });
        if (aHasVisits !== bHasVisits) return aHasVisits ? -1 : 1;
        return defaultContinents.indexOf(a) - defaultContinents.indexOf(b);
      });
    return (
      <section className="overview-section comparison-overview" id="overview-section" aria-label="足迹对比总览">
        <div className="section-title overview-title">
          <h2>
            统计数据·<span className="major-title-en">Overview</span>
          </h2>
        </div>
        <div className="comparison-head">
          {normalized.slice(0, 2).map(({ profile }, idx) => (
            <div key={profile.id} className={`comparison-profile-card profile-theme-${idx}`}>
              <div className="profile-card-glow" />
              <div className="profile-card-content">
                <div className="profile-avatar">
                  <User size={18} />
                </div>
                <div className="profile-info">
                  <strong className="profile-name">{profile.name}</strong>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="comparison-continent-stack">
          {labels.map((label) => {
            const pairedContinents = normalized.slice(0, 2).map(({ summary }) =>
              summary.find((item) => item.label === label) || { label, cityCount: 0, countryCount: 0, countryTotal: label === "南极洲" ? 0 : 0, countries: [] },
            );
            const countryOrder = alignIds(pairedContinents[0].countries, pairedContinents[1].countries);
            const leftCountryMap = new Map(pairedContinents[0].countries.map((country) => [country.id, country]));
            const rightCountryMap = new Map(pairedContinents[1].countries.map((country) => [country.id, country]));
            const countryMeta = new Map(
              countryOrder.map((countryId) => {
                const country = leftCountryMap.get(countryId) || rightCountryMap.get(countryId);
                return [countryId, { name: country?.name || "" }];
              }),
            );
            const detailOrders = new Map(
              countryOrder.map((countryId) => [
                countryId,
                detailOrderForPair(leftCountryMap.get(countryId), rightCountryMap.get(countryId)),
              ]),
            );
            const detailMeta = new Map(
              countryOrder.map((countryId) => {
                const groupOrder = detailOrders.get(countryId) || [];
                const leftGroups = new Map((leftCountryMap.get(countryId)?.detailGroups || []).map((group) => [group.id, group]));
                const rightGroups = new Map((rightCountryMap.get(countryId)?.detailGroups || []).map((group) => [group.id, group]));
                return [
                  countryId,
                  new Map(
                    groupOrder.map((groupId) => {
                      const group = leftGroups.get(groupId) || rightGroups.get(groupId);
                      const maxCities = Math.max(
                        leftGroups.get(groupId)?.cities?.length || 0,
                        rightGroups.get(groupId)?.cities?.length || 0,
                      );
                      return [
                        groupId,
                        {
                          name: group?.name || "",
                          rows: Math.max(1, Math.ceil(maxCities / 6)),
                        },
                      ];
                    }),
                  ),
                ];
              }),
            );
            const chipMeta = new Map();
            for (const countryId of countryOrder) {
              const groupOrder = detailOrders.get(countryId) || [];
              const leftGroups = new Map((leftCountryMap.get(countryId)?.detailGroups || []).map((group) => [group.id, group]));
              const rightGroups = new Map((rightCountryMap.get(countryId)?.detailGroups || []).map((group) => [group.id, group]));
              for (const groupId of groupOrder) {
                const leftCities = new Set(leftGroups.get(groupId)?.cities || []);
                const rightCities = new Set(rightGroups.get(groupId)?.cities || []);
                for (const cityName of new Set([...leftCities, ...rightCities])) {
                  const key = `${countryId}::${groupId}::${cityName}`;
                  if (leftCities.has(cityName) && rightCities.has(cityName)) chipMeta.set(key, "shared");
                  else if (leftCities.has(cityName)) chipMeta.set(key, "left-only");
                  else if (rightCities.has(cityName)) chipMeta.set(key, "right-only");
                }
              }
            }
            return (
              <article className="comparison-continent-row" key={label} style={{ "--continent-accent": CONTINENT_ACCENTS[label] || "#2563eb" }}>
                <header>
                  <h3>{renderContinentTitle(label)}</h3>
                </header>
                <div className="comparison-columns">
                  {normalized.slice(0, 2).map(({ profile }, index) => {
                    const continent = pairedContinents[index];
                    return (
                      <div className="comparison-column" key={profile.id}>
                        <div className="continent-mini-stat">
                          <strong>{continent.countryCount || 0}/{continent.countryTotal || 0} 国家</strong>
                          <span>{continent.cityCount || continent.count || 0} 城市</span>
                        </div>
                        {renderContinentBody(continent, countryOrder, detailOrders, detailMeta, countryMeta, index, chipMeta)}
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  const items = normalizeSummary(continentSummary);
  return (
    <section className="overview-section" id="overview-section" aria-label="足迹总览">
      <div className="section-title overview-title">
        <h2>
          统计数据·<span className="major-title-en">Overview</span>
        </h2>
      </div>
      <div className="continent-stack">
        {items.map((continent) => (
          <article
            className="continent-block"
            key={continent.label}
            style={{ "--continent-accent": CONTINENT_ACCENTS[continent.label] || "#2563eb" }}
          >
            <header>
              <h3>{renderContinentTitle(continent.label)}</h3>
              <div className="continent-stat">
                <strong>{continent.countryCount || 0}/{continent.countryTotal || 0} 国家</strong>
                <span>{continent.cityCount || continent.count || 0} 城市</span>
              </div>
            </header>
            {renderContinentBody(continent)}
          </article>
        ))}
      </div>
    </section>
  );
}

function AdminForm({
  addVisit,
  authMessage,
  isEditor,
  isSaving,
  onSignIn,
  onSignOut,
  placeLookup,
  profiles,
  session,
}) {
  if (!session) {
    return (
      <section className="admin-view">
        <div className="section-title">
          <p className="eyebrow">Editor Login</p>
          <h2>登录后编辑足迹</h2>
        </div>
        <form className="editor-form auth-form" onSubmit={onSignIn}>
          <label>
            Supabase 邮箱
            <input name="email" required type="email" />
          </label>
          <label>
            密码
            <input name="password" required type="password" />
          </label>
          <button className="primary-action" type="submit">
            <ShieldCheck size={18} />
            登录
          </button>
          {authMessage && <p className="form-message wide">{authMessage}</p>}
        </form>
      </section>
    );
  }

  if (!isEditor) {
    return (
      <section className="admin-view">
        <div className="section-title">
          <p className="eyebrow">Editor Permission</p>
          <h2>当前账号没有编辑权限</h2>
        </div>
        <p className="form-message">
          已登录 {session.user.email}，但它不在 app_editors 表里。
        </p>
        <button className="primary-action inline-action" onClick={onSignOut} type="button">
          退出登录
        </button>
      </section>
    );
  }

  return (
    <section className="admin-view">
      <div className="section-title">
        <p className="eyebrow">Editor Account</p>
        <h2>编辑账号已连接</h2>
        <p className="editor-account">已登录 {session.user.email}</p>
      </div>
      <p className="form-message">
        回到地图页，把鼠标移到最左侧即可展开添加面板；点击某个国家后，右侧国家面板也可以只搜索该国家内的地点。
      </p>
      <button className="primary-action inline-action" onClick={onSignOut} type="button">
        退出登录
      </button>
    </section>
  );
}

const CHINA_REGION_GROUPS = {
  "上海": "华东", "江苏": "华东", "浙江": "华东", "安徽": "华东", "福建": "华东", "江西": "华东", "山东": "华东",
  "北京": "华北", "天津": "华北", "河北": "华北", "山西": "华北", "内蒙古": "华北",
  "河南": "华中", "湖北": "华中", "湖南": "华中",
  "广东": "华南", "广西": "华南", "海南": "华南",
  "重庆": "西南", "四川": "西南", "贵州": "西南", "云南": "西南", "西藏": "西南",
  "陕西": "西北", "甘肃": "西北", "青海": "西北", "宁夏": "西北", "新疆": "西北",
  "辽宁": "东北", "吉林": "东北", "黑龙江": "东北",
  "香港": "港澳台", "澳门": "港澳台", "台湾": "港澳台"
};

const CHINA_REGION_ENGLISH = {
  "华东": "East China",
  "华北": "North China",
  "华中": "Central China",
  "华南": "South China",
  "西南": "Southwest China",
  "西北": "Northwest China",
  "东北": "Northeast China",
  "港澳台": "Hong Kong, Macao & Taiwan"
};

const CHINA_REGION_ORDER = ["华北", "东北", "华东", "华中", "华南", "西南", "西北", "港澳台"];

function getProvinceShortName(place) {
  if (!place) return "";
  const name = place.localName || place.name || "";
  return name
    .replace("特别行政区", "")
    .replace("壮族自治区", "")
    .replace("回族自治区", "")
    .replace("维吾尔自治区", "")
    .replace("内蒙古自治区", "内蒙古")
    .replace("自治区", "")
    .replace("省", "")
    .replace("市", "");
}

function formatProvinceDisplayName(place) {
  if (!place) return "";
  const local = place.localName || "";
  const english = place.name || "";
  let chn = local;
  if (local.endsWith("特别行政区")) {
    chn = local.replace("特别行政区", "");
  } else if (local.endsWith("自治区")) {
    if (local === "内蒙古自治区") chn = "内蒙古";
    else if (local === "西藏自治区") chn = "西藏";
    else if (local === "新疆维吾尔自治区") chn = "新疆";
    else if (local === "广西壮族自治区") chn = "广西";
    else if (local === "宁夏回族自治区") chn = "宁夏";
  }
  return `${chn} · ${english}`;
}

function ProvinceGalleryCard({ province }) {
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [wasHovered, setWasHovered] = useState(false);
  const images = province.images || [];
  const basePath = ASSET_BASE_URL;

  function handlePhotoLeave() {
    if (!wasHovered || images.length <= 1) return;
    setActiveImageIndex((current) => (current + 1) % images.length);
    setWasHovered(false);
  }

  return (
    <article className={`country-gallery-card ${province.isVisited ? "" : "locked"}`}>
      <div
        className="country-gallery-photo-frame"
        onMouseEnter={() => setWasHovered(true)}
        onMouseLeave={handlePhotoLeave}
      >
        {images.map((src, index) => (
          <img
            alt={`${province.name} ${index + 1}`}
            className={index === activeImageIndex ? "active" : ""}
            decoding="async"
            draggable={false}
            key={src}
            loading="lazy"
            src={`${basePath}${src}`}
            onError={handleImageLoadError}
          />
        ))}
      </div>
      <div className="country-gallery-card-copy">
        <strong className="province-name" style={{ fontSize: "0.86rem", whiteSpace: "normal", display: "block", textAlign: "center" }}>
          <span>{province.name}</span>
        </strong>
      </div>
    </article>
  );
}

function ProvinceGallery({ regionPlaces = [], filteredVisits = [], placeLookup }) {
  const [showLockedProvinces, setShowLockedProvinces] = useState(false);

  const { visitedProvinces, lockedProvinces, visitedCount, lockedCount } = useMemo(() => {
    const visitedRegionIds = new Set();
    for (const visit of filteredVisits) {
      const regionId = resolveMapIdForLevel(visit.placeId, "region", placeLookup);
      if (regionId) visitedRegionIds.add(regionId);
    }

    const galleryProvinces = regionPlaces
      .map((place) => {
        const isChina = place.parentId === "CHN" || place.countryCode === "CHN" || place.id.startsWith("CHN-") || ["CN-HK", "CN-MO", "CN-TW"].includes(place.id);
        if (!isChina) return null;

        const shortName = getProvinceShortName(place);
        const images = provinceGalleryImages[shortName] || [];
        if (!images.length) return null;

        const isVisited = visitedRegionIds.has(place.id);
        return {
          id: place.id,
          name: formatProvinceDisplayName(place),
          place,
          isVisited,
          images,
          shortName
        };
      })
      .filter(Boolean);

    const visited = galleryProvinces.filter(p => p.isVisited);
    const locked = galleryProvinces.filter(p => !p.isVisited);

    const priority = ["北京", "上海", "重庆", "天津"];
    const sortProvinces = (list) => {
      list.sort((a, b) => {
        const idxA = priority.indexOf(a.shortName);
        const idxB = priority.indexOf(b.shortName);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        if (idxA !== -1) return -1;
        if (idxB !== -1) return 1;
        return a.shortName.localeCompare(b.shortName, "zh-CN");
      });
    };

    sortProvinces(visited);
    sortProvinces(locked);

    return {
      visitedProvinces: visited,
      lockedProvinces: locked,
      visitedCount: visited.length,
      lockedCount: locked.length,
    };
  }, [regionPlaces, filteredVisits, placeLookup]);

  if (!visitedProvinces.length && !lockedProvinces.length) return null;

  return (
    <section className="country-gallery-section" id="province-gallery-section" aria-label="省份图鉴" style={{ borderTop: "1px dashed #dbe4ee", paddingTop: "40px", marginTop: "40px" }}>
      <div className="country-gallery-title">
        <h2>
          省份图鉴·<span className="major-title-en">Unlocked Provinces</span>·<span className="major-title-number">{visitedCount}</span>
        </h2>
        {lockedCount > 0 ? (
          <button
            className={`country-gallery-toggle ${showLockedProvinces ? "active" : ""}`}
            onClick={() => setShowLockedProvinces((current) => !current)}
            type="button"
          >
            {showLockedProvinces ? "隐藏未解锁" : "显示未解锁"}
            <span>{lockedCount}</span>
          </button>
        ) : null}
      </div>
      
      <div className="country-gallery-grid" style={{ marginTop: "24px" }}>
        {visitedProvinces.map((prov) => (
          <ProvinceGalleryCard province={prov} key={prov.id} />
        ))}
      </div>
      {showLockedProvinces && lockedProvinces.length > 0 ? (
        <div className="country-gallery-locked-block" style={{ marginTop: "40px" }}>
          <div className="country-gallery-title locked-title">
            <h2>
              未解锁省份·<span className="major-title-en">Locked Provinces</span>·<span className="major-title-number">{lockedCount}</span>
            </h2>
          </div>
          <div className="country-gallery-grid" style={{ marginTop: "24px" }}>
            {lockedProvinces.map((prov) => (
              <ProvinceGalleryCard province={prov} key={`locked-${prov.id}`} />
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

// -------------------------------------------------------------
// 旅行记录 (Travel Notes) 模块实现


function TravelNotesSection({ isEditor, session, activeProfile, profiles, mapTileSource, setMapTileSource }) {
  const canEdit = Boolean(session && isEditor);
  const [notes, setNotes] = useState(() => {
    let deletedIds = [];
    try {
      deletedIds = JSON.parse(localStorage.getItem("deleted_default_notes") || "[]");
    } catch (e) {
      console.error(e);
    }
    const initial = defaultTravelNotes.filter((n) => !deletedIds.includes(n.id));
    try {
      const order = JSON.parse(localStorage.getItem("travel_notes_order") || "[]");
      if (order.length > 0) {
        return initial.sort((a, b) => {
          const idxA = order.indexOf(a.id);
          const idxB = order.indexOf(b.id);
          if (idxA === -1 && idxB === -1) return 0;
          if (idxA === -1) return 1;
          if (idxB === -1) return -1;
          return idxA - idxB;
        });
      }
    } catch (e) {
      console.error(e);
    }
    return initial;
  });
  const [notesLoading, setNotesLoading] = useState(false);
  
  const saveCloudSettings = async (updatedDeletedIds, updatedOrder) => {
    try {
      if (session && isEditor) {
        const dbRecord = {
          id: "settings_config",
          city: "__SETTINGS__",
          cover_image: "",
          cover_image_position: { x: 50, y: 50 },
          start_date: null,
          end_date: null,
          rating: 0,
          summary: JSON.stringify({
            deletedNotes: updatedDeletedIds,
            noteOrder: updatedOrder
          }),
          center: [0, 0],
          addresses: [],
          created_by: session?.user?.id ?? null,
        };
        await supabase.from("travel_notes").upsert(dbRecord, { onConflict: "id" });
      }
    } catch (err) {
      console.warn("Failed to save travel notes settings to cloud:", err);
    }
  };

  // 默认显示行数配置 (每行3篇，默认3行=9篇)
  const [defaultRows, setDefaultRows] = useState(() => {
    try {
      const saved = localStorage.getItem("travel_notes_default_rows");
      const num = parseInt(saved, 10);
      return !isNaN(num) && num > 0 ? num : 3;
    } catch (e) {
      return 3;
    }
  });
  const [isShowingAllNotes, setIsShowingAllNotes] = useState(false);
  const [isRowsSettingsOpen, setIsRowsSettingsOpen] = useState(false);
  const [tempRows, setTempRows] = useState(defaultRows);
  const [rowsSavedMsg, setRowsSavedMsg] = useState("");

  // 回收站功能 (存储已删除的笔记对象)
  const [recycledNotes, setRecycledNotes] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("travel_recycled_notes") || "[]");
    } catch (e) {
      return [];
    }
  });
  const [isRecycleBinOpen, setIsRecycleBinOpen] = useState(false);
  const [isQuestionBankStatsOpen, setIsQuestionBankStatsOpen] = useState(false);

  useEffect(() => {
    if (isRowsSettingsOpen) {
      setTempRows(defaultRows);
      setRowsSavedMsg("");
    }
  }, [isRowsSettingsOpen, defaultRows]);

  const handleSaveRows = () => {
    const validRows = Math.max(1, parseInt(tempRows, 10) || 3);
    setDefaultRows(validRows);
    try {
      localStorage.setItem("travel_notes_default_rows", String(validRows));
    } catch (e) {
      console.error("Failed to save default rows:", e);
    }
    setRowsSavedMsg("已保存并即刻生效！");
    setTimeout(() => setRowsSavedMsg(""), 2000);
  };

  const handleRestoreNote = async (noteToRestore) => {
    const nextRecycled = recycledNotes.filter((n) => n.id !== noteToRestore.id);
    setRecycledNotes(nextRecycled);
    try {
      localStorage.setItem("travel_recycled_notes", JSON.stringify(nextRecycled));
    } catch (err) {
      console.error("Failed to update recycled notes on restore:", err);
    }

    const isDefault = defaultTravelNotes.some((n) => n.id === noteToRestore.id) || ["note-1", "note-2", "note-3", "note-4", "note-5"].includes(noteToRestore.id);
    if (isDefault) {
      let deletedIds = [];
      try {
        deletedIds = JSON.parse(localStorage.getItem("deleted_default_notes") || "[]");
        deletedIds = deletedIds.filter((did) => did !== noteToRestore.id);
        localStorage.setItem("deleted_default_notes", JSON.stringify(deletedIds));
      } catch (err) {
        console.error(err);
      }
      let order = [];
      try {
        order = JSON.parse(localStorage.getItem("travel_notes_order") || "[]");
        if (!order.includes(noteToRestore.id)) {
          order.unshift(noteToRestore.id);
          localStorage.setItem("travel_notes_order", JSON.stringify(order));
        }
      } catch (err) {
        console.error(err);
      }
      await saveCloudSettings(deletedIds, order);
    } else {
      if (session) {
        try {
          const dbRecord = {
            id: noteToRestore.id,
            city: noteToRestore.city,
            cover_image: noteToRestore.coverImage || "",
            cover_image_position: {
              ...(noteToRestore.coverImagePosition || { x: 50, y: 50 }),
              author: noteToRestore.author || "Xiao",
            },
            start_date: noteToRestore.startDate || null,
            end_date: noteToRestore.endDate || null,
            rating: noteToRestore.rating || 0,
            summary: noteToRestore.summary || "",
            center: noteToRestore.center || [0, 0],
            addresses: noteToRestore.addresses || [],
            created_by: session?.user?.id ?? null,
          };
          await supabase.from("travel_notes").upsert(dbRecord, { onConflict: "id" });
        } catch (err) {
          console.warn("Failed to restore to Supabase:", err);
        }
      }
    }

    setNotes((prev) => {
      if (prev.some((n) => n.id === noteToRestore.id)) return prev;
      return [noteToRestore, ...prev];
    });
  };

  const handlePurgeNote = (id) => {
    if (!confirm("确定要彻底删除该记录吗？此操作无法撤销。")) return;
    const nextRecycled = recycledNotes.filter((n) => n.id !== id);
    setRecycledNotes(nextRecycled);
    try {
      localStorage.setItem("travel_recycled_notes", JSON.stringify(nextRecycled));
    } catch (err) {
      console.error(err);
    }
  };

  const handleClearAllRecycled = () => {
    if (!confirm("确定要清空回收站中的所有记录吗？此操作无法撤销。")) return;
    setRecycledNotes([]);
    try {
      localStorage.setItem("travel_recycled_notes", "[]");
    } catch (err) {
      console.error(err);
    }
  };

  const [expandedNoteId, setExpandedNoteId] = useState(null);
  const [editingNote, setEditingNote] = useState(null);
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [activeDayFilter, setActiveDayFilter] = useState(null);
  const pendingZoomAddress = useRef(null);
  const isExpanding = useRef(false);
  const mapInstances = useRef({});

  const [activeZoomPhoto, setActiveZoomPhoto] = useState(null);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setActiveZoomPhoto(null);
      }
    };
    if (activeZoomPhoto) {
      window.addEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [activeZoomPhoto]);

  const [draggedCardId, setDraggedCardId] = useState(null);
  const [dragOverCardId, setDragOverCardId] = useState(null);

  const handleCardDragStart = (e, noteId) => {
    if (!session) return;
    setDraggedCardId(noteId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleCardDragOver = (e, noteId) => {
    if (!session || draggedCardId === null) return;
    if (draggedCardId !== noteId) {
      e.preventDefault();
      setDragOverCardId(noteId);
    }
  };

  const handleCardDragLeave = () => {
    setDragOverCardId(null);
  };

  const handleCardDrop = (e, targetNoteId) => {
    if (!canEdit || draggedCardId === null || draggedCardId === targetNoteId) return;
    e.preventDefault();
    const list = [...notes];
    const draggedIndex = list.findIndex((n) => n.id === draggedCardId);
    const targetIndex = list.findIndex((n) => n.id === targetNoteId);
    if (draggedIndex > -1 && targetIndex > -1) {
      const [moved] = list.splice(draggedIndex, 1);
      list.splice(targetIndex, 0, moved);
      setNotes(list);
      const order = list.map((n) => n.id);
      try {
        localStorage.setItem("travel_notes_order", JSON.stringify(order));
      } catch (err) {
        console.error(err);
      }
      let deletedIds = [];
      try {
        deletedIds = JSON.parse(localStorage.getItem("deleted_default_notes") || "[]");
      } catch (err) {
        console.error(err);
      }
      saveCloudSettings(deletedIds, order);
    }

    setDraggedCardId(null);
    setDragOverCardId(null);
  };

  const handleCardDragEnd = () => {
    setDraggedCardId(null);
    setDragOverCardId(null);
  };

  // 从 Supabase 云端加载旅行记录（仅在已登录的编辑者电脑上静默同步更新）
  useEffect(() => {
    const loadNotes = async () => {
      try {
        const { data, error } = await withTimeout(supabase
          .from("travel_notes")
          .select("*")
          .order("created_at", { ascending: false }), 3500);
        if (error) {
          console.warn("Supabase travel_notes load failed:", error.message);
          return;
        }
        if (data) {
          let deletedIds = [];
          let order = [];
          try {
            deletedIds = JSON.parse(localStorage.getItem("deleted_default_notes") || "[]");
            order = JSON.parse(localStorage.getItem("travel_notes_order") || "[]");
          } catch (e) {
            console.error(e);
          }

          const settingsRow = data.find((row) => row.id === "settings_config");
          if (settingsRow) {
            try {
              const cloudConfig = JSON.parse(settingsRow.summary);
              if (cloudConfig.deletedNotes) {
                deletedIds = cloudConfig.deletedNotes;
                localStorage.setItem("deleted_default_notes", JSON.stringify(deletedIds));
              }
              if (cloudConfig.noteOrder) {
                order = cloudConfig.noteOrder;
                localStorage.setItem("travel_notes_order", JSON.stringify(order));
              }
            } catch (e) {
              console.error("Failed to parse cloud travel settings:", e);
            }
          }

          const dbNotes = data
            .filter(
              (row) =>
                row.id !== "settings_config" &&
                row.id !== "ratings_settings_config" &&
                !String(row.id || "").startsWith("config_") &&
                !String(row.id || "").endsWith("_config") &&
                !(row.city || "").startsWith("__"),
            )
            .map((row) => ({
              id: row.id,
              city: row.city,
              coverImage: row.cover_image,
              startDate: row.start_date,
              endDate: row.end_date,
              rating: row.rating,
              summary: row.summary,
              center: row.center,
              addresses: row.addresses,
              coverImagePosition: row.cover_image_position || { x: 50, y: 50 },
              author: row.cover_image_position?.author || "Xiao",
            }));

          const merged = dbNotes.filter((n) => !deletedIds.includes(n.id));

          const classicIds = ["note-1", "note-2", "note-3", "note-4", "note-5"];
          defaultTravelNotes.forEach((defNote) => {
            if (classicIds.includes(defNote.id)) {
              if (!deletedIds.includes(defNote.id)) {
                if (!merged.some((n) => n.id === defNote.id || n.city === defNote.city)) {
                  merged.push(defNote);
                }
              }
            }
          });

          if (order.length > 0) {
            merged.sort((a, b) => {
              const idxA = order.indexOf(a.id);
              const idxB = order.indexOf(b.id);
              if (idxA === -1 && idxB === -1) return 0;
              if (idxA === -1) return 1;
              if (idxB === -1) return -1;
              return idxA - idxB;
            });
          }
          setNotes(merged);
        }
      } catch (e) {
        console.warn("Error loading travel notes from Supabase:", e);
      } finally {
        setNotesLoading(false);
      }
    };
    loadNotes();
  }, [session]);

  // 当切换卡片时重置天数过滤和挂起的地点，并管理展开过渡状态
  useEffect(() => {
    setActiveDayFilter(null);
    pendingZoomAddress.current = null;
    if (expandedNoteId) {
      isExpanding.current = true;
      const timer = setTimeout(() => {
        isExpanding.current = false;
      }, 450);
      return () => clearTimeout(timer);
    } else {
      isExpanding.current = false;
    }
  }, [expandedNoteId]);

  // 当展开卡片时，根据地点是国内还是国外，自动切换默认地图图源
  useEffect(() => {
    if (!expandedNoteId) return;
    const note = notes.find((n) => n.id === expandedNoteId);
    if (!note) return;
    
    const domestic = isNoteDomestic(note);
    if (domestic) {
      // 国内：如果当前使用的是国外专用的 Esri，则默认切换到天地图
      if (mapTileSource === "direct") {
        setMapTileSource("tianditu");
      }
    } else {
      // 国外：如果当前使用的是国内专用的天地图或高德，则强切换到 Esri (direct)
      if (mapTileSource === "tianditu" || mapTileSource === "amap") {
        setMapTileSource("direct");
      }
    }
  }, [expandedNoteId, notes, mapTileSource, setMapTileSource]);

  // 清理非当前展开笔记的 Leaflet 实例（以及卸载时清理全部实例）
  const destroyAllNoteMaps = useCallback((keepNoteId = null) => {
    Object.keys(mapInstances.current).forEach((key) => {
      if (keepNoteId && key === keepNoteId) return;
      try {
        mapInstances.current[key].remove();
      } catch (e) {
        console.error(e);
      }
      delete mapInstances.current[key];
    });
  }, []);

  useEffect(() => () => destroyAllNoteMaps(null), [destroyAllNoteMaps]);

  // 反应式初始化/重绘地图
  useEffect(() => {
    if (expandedNoteId) {
      destroyAllNoteMaps(expandedNoteId);
      const note = notes.find((n) => n.id === expandedNoteId);
      if (note) {
        const timer = setTimeout(() => {
          initMap(note.id, note.center, note.addresses, activeDayFilter);
        }, 400);
        return () => clearTimeout(timer);
      }
    } else {
      destroyAllNoteMaps(null);
    }
  }, [expandedNoteId, activeDayFilter, notes, mapTileSource, destroyAllNoteMaps]);

  // 当展开卡片时，平滑滚动至其顶部
  useEffect(() => {
    if (expandedNoteId) {
      setTimeout(() => {
        const el = document.getElementById(`travel-note-card-${expandedNoteId}`);
        if (el) {
          const offset = 100;
          const top = el.getBoundingClientRect().top + window.scrollY - offset;
          window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        }
      }, 100);
    }
  }, [expandedNoteId]);

  // 处理 Leaflet 地图初始化
  const initMap = (noteId, center, addresses, dayFilter) => {
    const containerId = `note-map-${noteId}`;
    const container = document.getElementById(containerId);
    if (!container) return;

    let map = mapInstances.current[noteId];
    const configs = getTileLayersConfigs(mapTileSource, "street");

    if (!map) {
      map = L.map(containerId, { zoomControl: true }).setView(center || [48.8566, 2.3522], 12);
      map._tileLayers = configs.map((cfg) => {
        return L.tileLayer(cfg.url, {
          attribution: cfg.attribution,
          subdomains: cfg.subdomains || "abc"
        }).addTo(map);
      });
      mapInstances.current[noteId] = map;
    } else {
      if (map._tileLayers) {
        map._tileLayers.forEach((layer) => layer.remove());
      }
      map._tileLayers = configs.map((cfg) => {
        return L.tileLayer(cfg.url, {
          attribution: cfg.attribution,
          subdomains: cfg.subdomains || "abc"
        }).addTo(map);
      });
      map.eachLayer((layer) => {
        if (layer instanceof L.Marker || layer instanceof L.Polyline) {
          map.removeLayer(layer);
        }
      });
    }

    // 按天生成和管理轨迹与标记
    const dayColors = {
      1: "#3b82f6", // Blue
      2: "#ec4899", // Pink
      3: "#10b981", // Emerald
      4: "#f59e0b", // Amber
      5: "#8b5cf6", // Purple
      6: "#ef4444", // Red
      7: "#06b6d4"  // Cyan
    };
    const getDayColor = (d) => dayColors[d] || "#64748b";

    const uniqueDays = [...new Set(addresses.map((a) => a.day || 1))].sort((a, b) => a - b);
    uniqueDays.forEach((dayNum) => {
      // 如果开启了天数过滤，且不属于这一天，则直接跳过该路线和地点的绘制
      if (dayFilter !== null && dayFilter !== dayNum) return;

      const hasFiniteCoords = (a) =>
        a?.coordinates &&
        Number.isFinite(Number(a.coordinates.lat)) &&
        Number.isFinite(Number(a.coordinates.lng)) &&
        !(Number(a.coordinates.lat) === 0 && Number(a.coordinates.lng) === 0);
      const dayAddrs = addresses.filter((a) => (a.day || 1) === dayNum && hasFiniteCoords(a));
      
      // 绘制连线
      if (dayAddrs.length >= 2) {
        const latlngs = dayAddrs.map((a) => {
          const coords = adjustCoords(a.coordinates, mapTileSource);
          return [coords.lat, coords.lng];
        });
        const polyline = L.polyline(latlngs, {
          color: getDayColor(dayNum),
          weight: 4,
          opacity: 0.85,
          dashArray: "6, 8"
        }).addTo(map);

        polyline.bindTooltip(`Day ${dayNum}`, {
          permanent: false,
          direction: "center",
          className: "day-route-tooltip"
        });
      }

      // 绘制带天数专属颜色和序号的 Marker
      dayAddrs.forEach((addr, idx) => {
        const customIcon = L.divIcon({
          className: "custom-numbered-marker-wrapper",
          html: `<div class="custom-numbered-marker" style="background-color: ${getDayColor(dayNum)}; box-shadow: 0 0 0 3px ${getDayColor(dayNum)}33;">${idx + 1}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        const coords = adjustCoords(addr.coordinates, mapTileSource);
        L.marker([coords.lat, coords.lng], { icon: customIcon })
          .addTo(map)
          .bindPopup(`<strong style="font-family: var(--prophet-serif); font-size: 0.88rem;">Day ${dayNum} - 第 ${idx + 1} 站: ${escapeHtml(addr.name || "")}</strong>`);
      });
    });

    // 检查是否有挂起的具体打卡点需要聚焦，如果有则直接聚焦
    // zoomToAddress 内部已经包含 invalidateSize + rAF 的精确时序，这里直接调用
    if (pendingZoomAddress.current) {
      const addr = pendingZoomAddress.current;
      pendingZoomAddress.current = null;
      zoomToAddress(noteId, addr);
    } else {
      // 缩放到当前过滤后的最佳视野范围
      // 先强制刷新容器尺寸，再用 rAF 等一帧，确保投影矩阵正确
      map.invalidateSize({ animate: false });
      requestAnimationFrame(() => {
        const filterPoints = addresses.filter((a) => {
          const isDayMatch = dayFilter === null || (a.day || 1) === dayFilter;
          return (
            isDayMatch &&
            a?.coordinates &&
            Number.isFinite(Number(a.coordinates.lat)) &&
            Number.isFinite(Number(a.coordinates.lng)) &&
            !(Number(a.coordinates.lat) === 0 && Number(a.coordinates.lng) === 0)
          );
        });

        if (filterPoints.length > 0) {
          const bounds = L.latLngBounds(filterPoints.map((a) => {
            const coords = adjustCoords(a.coordinates, mapTileSource);
            return [coords.lat, coords.lng];
          }));
          // 使用非对称 Padding：给右上角图例留出 120px，其余方向只需 50px 保证路线区域缩放到最饱满且合理的大小
          map.fitBounds(bounds, {
            paddingTopLeft: [50, 50],
            paddingBottomRight: [120, 50],
            animate: true,
            duration: 1.0
          });
        }
      });
    }

    mapInstances.current[noteId] = map;
  };

  const zoomToAddress = (noteId, addr) => {
    const map = mapInstances.current[noteId];
    if (map && addr && addr.coordinates) {
      const coords = adjustCoords(addr.coordinates, mapTileSource);
      const { lat, lng } = coords;
      // Step 1: force Leaflet to recalculate container dimensions
      map.invalidateSize({ animate: false });
      // Step 2: wait two animation frames so the projection matrix is fully updated
      // before calling setView — this fixes the "point not in center" bug
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          map.setView([lat, lng], 16, { animate: true, duration: 0.8 });
          // Step 3: open the popup after the pan completes
          setTimeout(() => {
            map.eachLayer((layer) => {
              if (layer instanceof L.Marker) {
                const latlng = layer.getLatLng();
                if (Math.abs(latlng.lat - lat) < 0.0001 && Math.abs(latlng.lng - lng) < 0.0001) {
                  layer.bindPopup(`<strong style="font-family: var(--prophet-serif); font-size: 0.88rem;">Day ${addr.day || 1} - ${escapeHtml(addr.name || "")}</strong>`).openPopup();
                }
              }
            });
          }, 900);
        });
      });
    }
  };

  const handleLinkClick = (noteId, addr) => {
    const targetDay = addr.day || 1;
    if (activeDayFilter !== targetDay) {
      // 先设置挂起地点，再切换天数，initMap 完成重绘后会读取并聚焦
      pendingZoomAddress.current = addr;
      setActiveDayFilter(targetDay);
    } else {
      // 同一天：直接聚焦，不需要 pending（避免残留影响后续操作）
      pendingZoomAddress.current = null;
      zoomToAddress(noteId, addr);
    }
  };

  const handleDayRouteClick = (noteId, dayNum) => {
    // 无论哪种情况，点击路线定位时都清除挂起地点，防止残留 pendingZoomAddress 干扰 fitBounds
    pendingZoomAddress.current = null;
    if (activeDayFilter === dayNum) {
      // 如果已经筛选了该天，手动触发镜头重置/定位
      const map = mapInstances.current[noteId];
      const note = notes.find((n) => n.id === noteId);
      if (map && note) {
        const dayAddrs = note.addresses.filter(
          (a) =>
            (a.day || 1) === dayNum &&
            a?.coordinates &&
            Number.isFinite(Number(a.coordinates.lat)) &&
            Number.isFinite(Number(a.coordinates.lng)) &&
            !(Number(a.coordinates.lat) === 0 && Number(a.coordinates.lng) === 0),
        );
        if (dayAddrs.length > 0) {
          map.invalidateSize({ animate: false });
          requestAnimationFrame(() => {
            const bounds = L.latLngBounds(dayAddrs.map((a) => {
              const coords = adjustCoords(a.coordinates, mapTileSource);
              return [coords.lat, coords.lng];
            }));
            map.fitBounds(bounds, { paddingTopLeft: [50, 50], paddingBottomRight: [120, 50], animate: true, duration: 1.0 });
          });
        }
      }
    } else {
      setActiveDayFilter(dayNum);
    }
  };

  const handleDelete = async (id, e) => {
    e.stopPropagation();
    if (!confirm("确定要删除这篇旅行记录吗？删除后可在右下角回收站中找回。")) return;

    const noteToDelete = notes.find((n) => n.id === id);
    if (noteToDelete) {
      const recycledItem = {
        ...noteToDelete,
        deletedAt: new Date().toLocaleString("zh-CN", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }),
      };
      const nextRecycled = [recycledItem, ...recycledNotes.filter((n) => n.id !== id)];
      setRecycledNotes(nextRecycled);
      try {
        localStorage.setItem("travel_recycled_notes", JSON.stringify(nextRecycled));
      } catch (err) {
        console.error("Failed to save recycled note:", err);
      }
    }
    
    const isDefault = defaultTravelNotes.some((n) => n.id === id) || ["note-1", "note-2", "note-3", "note-4", "note-5"].includes(id);
    if (isDefault) {
      let deletedIds = [];
      try {
        deletedIds = JSON.parse(localStorage.getItem("deleted_default_notes") || "[]");
        if (!deletedIds.includes(id)) {
          deletedIds.push(id);
          localStorage.setItem("deleted_default_notes", JSON.stringify(deletedIds));
        }
      } catch (err) {
        console.error("Failed to save deleted default note ID:", err);
      }
      
      let order = [];
      try {
        order = JSON.parse(localStorage.getItem("travel_notes_order") || "[]");
      } catch (err) {
        console.error(err);
      }
      await saveCloudSettings(deletedIds, order);
      
      // Try to delete it from Supabase as well in case it was modified and saved to the cloud,
      // but do not block or throw error if it fails (e.g. if not logged in or doesn't exist).
      try {
        if (session && isEditor) {
          await supabase.from("travel_notes").delete().eq("id", id);
        }
      } catch (err) {
        console.warn("Failed to delete default note from Supabase (safe to ignore):", err);
      }
    } else {
      const { error } = await supabase.from("travel_notes").delete().eq("id", id);
      if (error) {
        alert("删除失败：" + error.message);
        return;
      }
      
      // Remove from order list and save settings
      try {
        let order = JSON.parse(localStorage.getItem("travel_notes_order") || "[]");
        if (order.includes(id)) {
          order = order.filter((oid) => oid !== id);
          localStorage.setItem("travel_notes_order", JSON.stringify(order));
        }
        let deletedIds = [];
        try {
          deletedIds = JSON.parse(localStorage.getItem("deleted_default_notes") || "[]");
        } catch (err) {
          console.error(err);
        }
        await saveCloudSettings(deletedIds, order);
      } catch (err) {
        console.error("Failed to update order on delete:", err);
      }
    }
    setNotes((prev) => prev.filter((n) => n.id !== id));
    if (expandedNoteId === id) setExpandedNoteId(null);
  };

  const handleEdit = (note, e) => {
    e.stopPropagation();
    setEditingNote(JSON.parse(JSON.stringify(note)));
  };

  const handleSaveNote = async (savedNote) => {
    // 辅助：Base64 转 Blob (使用 Fetch API 异步解析，完全避免 CPU 密集型循环以防止大图和多图造成的内存崩溃)
    const base64ToBlob = async (base64Str) => {
      try {
        const res = await fetch(base64Str);
        return await res.blob();
      } catch (e) {
        // Fallback for environment constraints
        const block = base64Str.split(';');
        const mime = block[0].split(':')[1] || 'image/jpeg';
        const realData = block.length > 1 ? block[1].split(',')[1] : base64Str;
        const byteString = atob(realData);
        const ab = new ArrayBuffer(byteString.length);
        const ia = new Uint8Array(ab);
        for (let i = 0; i < byteString.length; i++) {
          ia[i] = byteString.charCodeAt(i);
        }
        return new Blob([ab], { type: mime });
      }
    };

    // 辅助：上传 Base64 到 Supabase Storage 并返回公开 URL
    const uploadBase64 = async (base64Str, prefix) => {
      if (!base64Str || !base64Str.startsWith("data:")) return base64Str;
      try {
        const mime = base64Str.split(';')[0].split(':')[1];
        const ext = mime.split('/')[1] || 'jpg';
        const blob = await base64ToBlob(base64Str);
        const fileName = `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}.${ext}`;
        const storagePath = `travel_notes/${fileName}`;
        
        const { error: uploadError } = await supabase.storage
          .from(PHOTO_BUCKET)
          .upload(storagePath, blob, {
            contentType: mime,
            upsert: true,
          });
        if (uploadError) throw uploadError;
        
        const { data } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(storagePath);
        return data.publicUrl;
      } catch (e) {
        console.error("Upload base64 photo failed:", e);
        throw new Error("保存图片到云存储失败: " + e.message);
      }
    };

    try {
      const uploadPromises = [];

      // 1. 上传封面图（如果是 base64）
      let finalCover = savedNote.coverImage;
      if (finalCover && finalCover.startsWith("data:")) {
        uploadPromises.push(
          uploadBase64(finalCover, "cover").then((url) => {
            finalCover = url;
          })
        );
      }

      // 2. 收集所有足迹点配图的上传任务以并发执行
      const finalAddresses = savedNote.addresses.map((addr) => {
        const finalPhotos = [];
        // 如果没有 photos 属性，利用已有的 image 字段创建 fallback photo
        const addrPhotos = addr.photos || (addr.image ? [{ id: `ph-init-${Date.now()}`, dataUrl: addr.image, ratio: "4:3" }] : []);
        
        addrPhotos.forEach((photo) => {
          const photoObj = {
            id: photo.id,
            url: photo.url || null,
            ratio: photo.ratio || "4:3"
          };
          finalPhotos.push(photoObj);

          const finalPhotoUrl = photo.dataUrl || photo.url;
          if (finalPhotoUrl && finalPhotoUrl.startsWith("data:")) {
            const task = uploadBase64(finalPhotoUrl, `addr-photo-${addr.id}-${photo.id}`)
              .then((uploadedUrl) => {
                photoObj.url = uploadedUrl;
              });
            uploadPromises.push(task);
          } else {
            photoObj.url = finalPhotoUrl;
          }
        });

        return {
          ...addr,
          photos: finalPhotos,
          image: null // 稍后在 Promise.all 之后填充
        };
      });

      // 并发上传所有图片
      await Promise.all(uploadPromises);

      // 后置处理：为了保持向后兼容，将 photos 的第一张图的 url 挂载到 image 上
      finalAddresses.forEach((addr) => {
        addr.image = addr.photos.length > 0 ? addr.photos[0].url : null;
      });

      const noteToSave = {
        ...savedNote,
        coverImage: finalCover,
        addresses: finalAddresses,
        coverImagePosition: {
          ...(savedNote.coverImagePosition || { x: 50, y: 50 }),
          author: savedNote.author || "Xiao"
        }
      };

      // 3. 转换字段名：前端 camelCase → 数据库 snake_case
      const dbRecord = {
        id: noteToSave.id,
        city: noteToSave.city,
        cover_image: noteToSave.coverImage,
        cover_image_position: noteToSave.coverImagePosition || { x: 50, y: 50 },
        start_date: noteToSave.startDate,
        end_date: noteToSave.endDate,
        rating: noteToSave.rating,
        summary: noteToSave.summary,
        center: noteToSave.center,
        addresses: noteToSave.addresses,
        created_by: session?.user?.id ?? null,
      };

      // 4. 保存到数据库
      const { error } = await supabase
        .from("travel_notes")
        .upsert(dbRecord, { onConflict: "id" });
      if (error) {
        throw error;
      }

      // 更新本地状态并同步云端顺序
      let nextNotes = [];
      if (notes.some((n) => n.id === noteToSave.id)) {
        setNotes((prev) => {
          const res = prev.map((n) => (n.id === noteToSave.id ? noteToSave : n));
          nextNotes = res;
          return res;
        });
      } else {
        setNotes((prev) => {
          const res = [noteToSave, ...prev];
          nextNotes = res;
          return res;
        });
      }

      setTimeout(() => {
        if (nextNotes.length > 0) {
          const order = nextNotes.map((n) => n.id);
          try {
            localStorage.setItem("travel_notes_order", JSON.stringify(order));
          } catch (err) {
            console.error(err);
          }
          let deletedIds = [];
          try {
            deletedIds = JSON.parse(localStorage.getItem("deleted_default_notes") || "[]");
          } catch (err) {
            console.error(err);
          }
          saveCloudSettings(deletedIds, order);
        }
      }, 50);

      setEditingNote(null);
      setIsAddingNote(false);
      return true;
    } catch (error) {
      alert("保存失败：" + error.message);
      return false;
    }
  };

  // 格式化段落文本中的超链接地址
  const renderTextWithLinks = (noteId, text, addresses) => {
    if (!text || !addresses || addresses.length === 0) return text;
    
    // 过滤空名称并按长度降序排序，避免空正则或部分匹配冲突
    const validAddrs = addresses.filter((a) => typeof a?.name === "string" && a.name.trim().length > 0);
    if (validAddrs.length === 0) return text;
    const sorted = [...validAddrs].sort((a, b) => b.name.length - a.name.length);
    const escapedNames = sorted.map((a) => a.name.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&"));
    const regex = new RegExp(`(${escapedNames.join("|")})`, "g");
    
    const parts = text.split(regex);
    return parts.map((part, index) => {
      const match = sorted.find((a) => a.name === part);
      if (match) {
        return (
          <button
            key={index}
            className="address-link-anchor"
            onClick={() => handleLinkClick(noteId, match)}
            type="button"
          >
            {part}
          </button>
        );
      }
      return part;
    });
  };

  return (
    <section className="country-gallery-section" id="travel-notes-section" aria-label="旅行记录" style={{ borderTop: "1px dashed #dbe4ee", paddingTop: "40px", marginTop: "40px" }}>
      <div className="country-gallery-title">
        <h2>
          旅行记录·<span className="major-title-en">Travel Notes</span>·<span className="major-title-number">{notes.length}</span>
        </h2>
        <div className="travel-notes-header-actions" style={{ gridColumn: 3, justifySelf: "end", display: "inline-flex", alignItems: "center", gap: "10px" }}>
          {notes.length > 0 && (
            <button
              className={`country-gallery-toggle notes-view-all-toggle ${isShowingAllNotes ? "active" : ""}`}
              onClick={() => setIsShowingAllNotes((prev) => !prev)}
              type="button"
              style={{
                padding: "8px 18px",
                borderRadius: "999px",
                border: "1px solid #d0d7de",
                background: isShowingAllNotes ? "#0f172a" : "#ffffff",
                color: isShowingAllNotes ? "#ffffff" : "#334155",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontWeight: "600",
                fontSize: "0.92rem",
                cursor: "pointer",
                boxShadow: "0 2px 6px rgba(0,0,0,0.04)",
                transition: "all 0.2s ease",
              }}
            >
              {isShowingAllNotes ? (
                <>
                  <ChevronUp size={16} /> 收起
                </>
              ) : (
                <>
                  <ChevronDown size={16} /> 查看全部
                </>
              )}
            </button>
          )}
          {canEdit && (
            <button
              className="country-gallery-toggle active"
              onClick={() => setIsAddingNote(true)}
              type="button"
              style={{ padding: "8px 18px", borderRadius: "999px", background: "linear-gradient(135deg, #c69b55, #b8863b)", color: "#fff", display: "inline-flex", alignItems: "center", gap: "6px", border: "none", fontWeight: "600", fontSize: "0.92rem", cursor: "pointer", boxShadow: "0 2px 6px rgba(184,134,59,0.3)" }}
            >
              <Plus size={16} /> 写新记录
            </button>
          )}
        </div>
      </div>

      <div className="travel-notes-grid">
        {(isShowingAllNotes ? notes : notes.slice(0, defaultRows * 3)).map((note) => {
          const isExpanded = expandedNoteId === note.id;
          return (
            <div
              id={`travel-note-card-${note.id}`}
              key={note.id}
              className={`travel-note-card ${isExpanded ? "expanded" : ""} ${draggedCardId === note.id ? "dragging" : ""} ${dragOverCardId === note.id ? "drag-over" : ""}`}
              draggable={canEdit && !isExpanded}
              onDragStart={(e) => handleCardDragStart(e, note.id)}
              onDragOver={(e) => handleCardDragOver(e, note.id)}
              onDragLeave={handleCardDragLeave}
              onDrop={(e) => handleCardDrop(e, note.id)}
              onDragEnd={handleCardDragEnd}
              onClick={() => {
                if (!isExpanded) {
                  setExpandedNoteId(note.id);
                }
              }}
            >
              <div 
                className="note-card-banner"
                onClick={(e) => {
                  if (isExpanded) {
                    e.stopPropagation();
                    setExpandedNoteId(null);
                  }
                }}
                style={{ cursor: isExpanded ? "pointer" : "default" }}
                title={isExpanded ? "点击收起此旅行记录" : undefined}
              >
                <img src={note.coverImage} alt={note.city}
                  style={note.coverImagePosition ? { objectPosition: `${note.coverImagePosition.x}% ${note.coverImagePosition.y}%` } : undefined} />
                <div className="note-card-meta">
                  <span className="note-meta-date">
                    <Calendar size={12} /> {note.startDate} 至 {note.endDate}
                  </span>
                  <span className="note-meta-rating">
                    <Star size={12} fill="var(--prophet-gold)" color="var(--prophet-gold)" /> {note.rating}/10
                  </span>
                </div>
                {canEdit && (
                  <div className="note-card-actions">
                    <button onClick={(e) => handleEdit(note, e)} type="button" title="编辑">
                      <Pencil size={14} />
                    </button>
                    <button onClick={(e) => handleDelete(note.id, e)} type="button" title="删除">
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
              
              <div className="note-card-body">
                <h3>{note.city}</h3>
                <p className="note-card-summary">{note.summary}</p>
                {(() => {
                  const stats = getNoteStats(note);
                  return (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "12px", borderTop: "1px dashed rgba(200, 200, 200, 0.2)", paddingTop: "8px" }}>
                      <span className="note-card-stats">
                        📷 {stats.photoCount} Photos &nbsp;·&nbsp; ✍️ {stats.wordCount} Words
                      </span>
                      <span className="note-card-author">Author: {note.author || note.coverImagePosition?.author || "Xiao"}</span>
                    </div>
                  );
                })()}

                {isExpanded && (
                  <div className="expanded-note-layout">
                    {/* 地图列 */}
                    <div className="note-map-wrapper">
                      <div style={{ position: "relative" }}>
                        <div id={`note-map-${note.id}`} className="note-map-container" />
                        <button
                          onClick={() => {
                            // 重置时清除挂起地点，防止切换后 initMap 被劫持为单点聚焦
                            pendingZoomAddress.current = null;
                            if (activeDayFilter === null) {
                              const map = mapInstances.current[note.id];
                              const valid = note.addresses.filter(
                                (a) =>
                                  a?.coordinates &&
                                  Number.isFinite(Number(a.coordinates.lat)) &&
                                  Number.isFinite(Number(a.coordinates.lng)) &&
                                  !(Number(a.coordinates.lat) === 0 && Number(a.coordinates.lng) === 0),
                              );
                              if (map && valid.length > 0) {
                                map.invalidateSize({ animate: false });
                                requestAnimationFrame(() => {
                                  const bounds = L.latLngBounds(valid.map((a) => {
                                    const coords = adjustCoords(a.coordinates, mapTileSource);
                                    return [coords.lat, coords.lng];
                                  }));
                                  map.fitBounds(bounds, { paddingTopLeft: [50, 50], paddingBottomRight: [120, 50], animate: true, duration: 1.0 });
                                });
                              }
                            } else {
                              setActiveDayFilter(null);
                            }
                          }}
                          className="map-reset-view-btn"
                          type="button"
                          title="显示全部路线"
                        >
                          <RotateCcw size={14} />
                        </button>
                        <div className="map-legend">
                          {(() => {
                            const days = [...new Set(note.addresses.map((a) => a.day || 1))].sort((a, b) => a - b);
                            const dayColors = {
                              1: "#3b82f6", 2: "#ec4899", 3: "#10b981", 4: "#f59e0b", 5: "#8b5cf6", 6: "#ef4444", 7: "#06b6d4"
                            };
                            return days.map((d) => (
                              <div
                                key={d}
                                className={`legend-item ${activeDayFilter === d ? "active" : ""}`}
                                onClick={() => setActiveDayFilter(d)}
                                title={`点击筛选 Day ${d}`}
                              >
                                <span className="legend-line" style={{ backgroundColor: dayColors[d] || "#64748b" }} />
                                Day {d}
                              </div>
                            ));
                          })()}
                        </div>
                      </div>
                      <div className="map-instruction">
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <MapIcon size={14} /> 点击右侧攻略中的地址，地图将自动飞跃定位
                        </div>
                        {(() => {
                          const domestic = isNoteDomestic(note);
                          return (
                            <div className="map-source-switch-container">
                              <span className="switch-label">地图选择：</span>
                              <button
                                onClick={() => setMapTileSource("direct")}
                                className={`map-source-switch-btn ${mapTileSource === "direct" ? "active" : ""}`}
                                disabled={domestic}
                                type="button"
                                title={domestic ? "国内行程默认使用中文地图，无需使用原生地图" : "全球高清街道图，显示英文与本地语言"}
                              >
                                Esri地图
                              </button>
                              <button
                                onClick={() => setMapTileSource("amap")}
                                className={`map-source-switch-btn ${mapTileSource === "amap" ? "active" : ""}`}
                                disabled={!domestic}
                                type="button"
                                title={!domestic ? "国外高比例尺下无街道详情，仅限国内行程使用" : "高精中文地图，带有火星坐标纠错"}
                              >
                                高德地图
                              </button>
                              <button
                                onClick={() => setMapTileSource("tianditu")}
                                className={`map-source-switch-btn ${mapTileSource === "tianditu" ? "active" : ""}`}
                                disabled={!domestic}
                                type="button"
                                title={!domestic ? "国家地理信息服务平台，国外缩放度受限，仅限国内行程使用" : "天地图官方数据，全球中文标注，无偏展示"}
                              >
                                天地图
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {/* 内容列 */}
                    <div className="note-article-wrapper">
                      <div className="note-article-content">
                        {(() => {
                          const days = [...new Set(note.addresses.map((a) => a.day || 1))].sort((a, b) => a - b);
                          return days.map((dayNum) => {
                            const dayAddrs = note.addresses.filter((a) => (a.day || 1) === dayNum);
                            return (
                              <div key={`day-group-${dayNum}`} className="day-notes-group">
                                <button
                                  onClick={() => handleDayRouteClick(note.id, dayNum)}
                                  className="day-group-header-btn"
                                  type="button"
                                >
                                  <span><Calendar size={14} style={{ marginRight: "6px", verticalAlign: "middle" }} /> Day {dayNum} 路线定位</span>
                                  <span style={{ fontSize: "0.8rem", opacity: 0.8 }}>点击缩放此路线 ({dayAddrs.length} 个地点)</span>
                                </button>
                                <div className="day-group-addresses">
                                  {dayAddrs.map((addr) => (
                                    <div key={addr.id} className="address-note-block">
                                      <div className="address-title">
                                        <MapPin size={14} color="#c69b55" />
                                        <button
                                          onClick={() => handleLinkClick(note.id, addr)}
                                          className="address-name-btn"
                                          type="button"
                                        >
                                          {addr.name}
                                        </button>
                                      </div>
                                      <p className="address-text">
                                        {renderTextWithLinks(note.id, addr.text, note.addresses)}
                                      </p>
                                      {renderAddressPhotos(addr, note.addresses.findIndex(a => a.id === addr.id), false, null, (url) => setActiveZoomPhoto(url))}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          });
                        })()}
                      </div>
                      <div className="note-article-footer">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedNoteId(null);
                          }}
                          className="close-expanded-btn-bottom"
                          type="button"
                        >
                          收起记录
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {(isAddingNote || editingNote) && (
        <TravelNoteEditDialog
          note={editingNote || { id: `note-${Date.now()}`, city: "", coverImage: "", coverImagePosition: { x: 50, y: 50 }, startDate: "", endDate: "", rating: 10, summary: "", center: [48.8566, 2.3522], addresses: [] }}
          onClose={() => {
            setIsAddingNote(false);
            setEditingNote(null);
          }}
          onSave={handleSaveNote}
        />
      )}

      {activeZoomPhoto && (
        <div className="lightbox-overlay" onClick={() => setActiveZoomPhoto(null)}>
          <button className="lightbox-close" onClick={() => setActiveZoomPhoto(null)}>✕</button>
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <img src={activeZoomPhoto} alt="Enlarged view" />
          </div>
        </div>
      )}

      {/* 底部隐藏按钮：图寻题库全景分布 (在三个按钮最左侧, right: 150px) */}
      <button
        aria-label="实景图寻与 360° 街景题库全景分布与统计"
        className="hidden-question-bank-trigger"
        onClick={() => {
          setIsQuestionBankStatsOpen((prev) => !prev);
          setIsRecycleBinOpen(false);
          setIsRowsSettingsOpen(false);
        }}
        title="实景图寻与 360° 街景题库全景分布 (7,100+ 题)"
        type="button"
      >
        <Database size={17} />
      </button>

      {/* 底部隐藏按钮：回收站 (right: 104px) */}
      <button
        aria-label="旅行记录回收站"
        className="hidden-recycle-bin-trigger"
        onClick={() => {
          setIsRecycleBinOpen((prev) => !prev);
          setIsRowsSettingsOpen(false);
          setIsQuestionBankStatsOpen(false);
        }}
        title="旅行记录回收站"
        type="button"
      >
        <Trash2 size={17} />
      </button>

      {/* 底部隐藏按钮：默认行数 (中间, right: 58px) */}
      <button
        aria-label="旅行记录默认显示行数"
        className="hidden-notes-rows-trigger"
        onClick={() => {
          setIsRowsSettingsOpen((prev) => !prev);
          setIsRecycleBinOpen(false);
          setIsQuestionBankStatsOpen(false);
        }}
        title="设置旅行记录显示行数"
        type="button"
      >
        <Layers3 size={17} />
      </button>

      {/* 图寻题库详细数据全景分布弹窗（按需挂载，避免首屏加载 8MB 题库） */}
      {isQuestionBankStatsOpen && (
        <Suspense fallback={null}>
          <QuestionBankStatsPopover
            isOpen={isQuestionBankStatsOpen}
            onClose={() => setIsQuestionBankStatsOpen(false)}
          />
        </Suspense>
      )}

      {/* 默认行数弹窗 */}
      {isRowsSettingsOpen && (
        <div className="notes-rows-popover" role="dialog" aria-label="旅行记录默认显示行数">
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <p className="eyebrow" style={{ margin: 0, fontSize: "0.75rem", color: "#64748b", textTransform: "uppercase" }}>Layout</p>
              <strong style={{ fontSize: "1.05rem", color: "#0f172a" }}>旅行记录默认行数</strong>
            </div>
            <button
              aria-label="关闭"
              onClick={() => setIsRowsSettingsOpen(false)}
              type="button"
              style={{ display: "grid", placeItems: "center", width: "30px", height: "30px", border: "1px solid #d7e0ea", borderRadius: "8px", background: "#fff", cursor: "pointer" }}
            >
              <X size={16} />
            </button>
          </header>

          <p style={{ margin: 0, fontSize: "0.86rem", color: "#475569", lineHeight: 1.5 }}>
            设置旅行记录卡片默认展示的行数（每行 3 篇，当前设置将默认展示 <strong style={{ color: "#0f172a" }}>{tempRows * 3}</strong> 篇）：
          </p>

          <div className="notes-rows-stepper-wrap">
            <div className="notes-rows-stepper">
              <input
                type="number"
                min="1"
                max="50"
                value={tempRows}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (!isNaN(val)) setTempRows(Math.max(1, val));
                }}
                className="notes-rows-input"
              />
              <div className="notes-rows-btn-group">
                <button
                  type="button"
                  className="notes-rows-step-btn"
                  title="增加一行 (+1)"
                  onClick={() => setTempRows((prev) => prev + 1)}
                >
                  <ChevronUp size={14} />
                </button>
                <button
                  type="button"
                  className="notes-rows-step-btn"
                  title="减少一行 (-1)"
                  onClick={() => setTempRows((prev) => Math.max(1, prev - 1))}
                  disabled={tempRows <= 1}
                >
                  <ChevronDown size={14} />
                </button>
              </div>
            </div>
            <span style={{ fontSize: "0.9rem", color: "#64748b", fontWeight: "600" }}>行</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button
              type="button"
              onClick={handleSaveRows}
              style={{
                flex: 1,
                padding: "9px 16px",
                borderRadius: "8px",
                border: "none",
                background: "linear-gradient(135deg, #c69b55, #b8863b)",
                color: "#fff",
                fontWeight: "700",
                fontSize: "0.92rem",
                cursor: "pointer",
                boxShadow: "0 4px 12px rgba(184,134,59,0.25)"
              }}
            >
              保存并生效
            </button>
          </div>
          {rowsSavedMsg && (
            <p style={{ margin: 0, fontSize: "0.82rem", color: "#16a34a", fontWeight: "700" }}>
              ✓ {rowsSavedMsg}
            </p>
          )}
        </div>
      )}

      {/* 回收站弹窗 */}
      {isRecycleBinOpen && (
        <div className="notes-recycle-bin-popover" role="dialog" aria-label="旅行记录回收站">
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <p className="eyebrow" style={{ margin: 0, fontSize: "0.75rem", color: "#64748b", textTransform: "uppercase" }}>Recycle Bin</p>
              <strong style={{ fontSize: "1.05rem", color: "#0f172a" }}>旅行记录回收站 ({recycledNotes.length})</strong>
            </div>
            <button
              aria-label="关闭"
              onClick={() => setIsRecycleBinOpen(false)}
              type="button"
              style={{ display: "grid", placeItems: "center", width: "30px", height: "30px", border: "1px solid #d7e0ea", borderRadius: "8px", background: "#fff", cursor: "pointer" }}
            >
              <X size={16} />
            </button>
          </header>

          {recycledNotes.length === 0 ? (
            <div className="recycle-bin-empty">
              <Trash2 size={36} opacity={0.3} />
              <p style={{ margin: 0, fontSize: "0.88rem" }}>回收站是空的，没有被删除的旅行记录</p>
            </div>
          ) : (
            <>
              <div className="recycle-bin-list">
                {recycledNotes.map((item) => (
                  <div key={item.id} className="recycle-bin-item">
                    {item.coverImage ? (
                      <img src={item.coverImage} alt={item.city} className="recycle-item-thumb" />
                    ) : (
                      <div className="recycle-item-thumb" style={{ display: "grid", placeItems: "center", color: "#94a3b8" }}>
                        <MapIcon size={20} />
                      </div>
                    )}
                    <div className="recycle-item-info">
                      <strong>{item.city || "未命名记录"}</strong>
                      <small>
                        {item.startDate ? `${item.startDate} ~ ${item.endDate || ""}` : "未指定日期"} · {item.addresses?.length || 0} 个足迹点
                      </small>
                      <span className="recycle-deleted-time">删除于：{item.deletedAt || "近期"}</span>
                    </div>
                    <div className="recycle-item-actions">
                      <button
                        type="button"
                        className="recycle-restore-btn"
                        title="恢复这篇记录到网页"
                        onClick={() => handleRestoreNote(item)}
                      >
                        <RotateCcw size={13} /> 恢复
                      </button>
                      <button
                        type="button"
                        className="recycle-purge-btn"
                        title="彻底删除"
                        onClick={() => handlePurgeNote(item.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: "6px", borderTop: "1px solid #e2e8f0" }}>
                <button
                  type="button"
                  onClick={handleClearAllRecycled}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#94a3b8",
                    fontSize: "0.82rem",
                    cursor: "pointer",
                    textDecoration: "underline"
                  }}
                >
                  清空回收站
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

// -------------------------------------------------------------
// 评分展示与交互系统模块实现 (Travel Ratings Section)
// -------------------------------------------------------------
function getRatingTierClass(rating) {
  const r = Number(rating) || 0;
  if (r >= 10) return "tier-10";
  if (r >= 9) return "tier-9";
  if (r >= 8) return "tier-8";
  if (r >= 7) return "tier-7";
  if (r >= 6) return "tier-6";
  if (r >= 4) return "tier-4";
  return "tier-lt4";
}

function TravelRatingsSection({
  isEditor,
  session,
  activeProfile,
  profiles,
  visits,
  onUpdateVisitRatings,
  placeLookup,
}) {
  const [ratingsConfig, setRatingsConfig] = useState(() => {
    let saved = null;
    try {
      saved = localStorage.getItem("travel_ratings_config");
    } catch {
      return { upgraded: [], merged: {} };
    }
    if (!saved) return { upgraded: [], merged: {} };
    try {
      const parsed = JSON.parse(saved);
      // Migrate old format (profile-indexed) to new shared format
      const upgraded = Array.isArray(parsed.upgraded)
        ? parsed.upgraded
        : Array.from(new Set(Object.values(parsed.upgraded || {}).flat()));
      
      const merged = {};
      if (parsed.merged && typeof parsed.merged === "object" && !Array.isArray(parsed.merged)) {
        Object.values(parsed.merged).forEach((item) => {
          if (item && typeof item === "object" && !Array.isArray(item)) {
            Object.entries(item).forEach(([countryCode, cityIds]) => {
              merged[countryCode] = Array.from(new Set([...(merged[countryCode] || []), ...cityIds]));
            });
          }
        });
        Object.entries(parsed.merged).forEach(([key, val]) => {
          if (Array.isArray(val)) {
            merged[key] = Array.from(new Set([...(merged[key] || []), ...val]));
          }
        });
      }
      return { upgraded, merged };
    } catch (e) {
      return { upgraded: [], merged: {} };
    }
  });

  const [expandedProfiles, setExpandedProfiles] = useState({});
  const [contextMenu, setContextMenu] = useState(null);
  const [mergeTarget, setMergeTarget] = useState(null);
  const [selectedCities, setSelectedCities] = useState({});
  const [editableColumns, setEditableColumns] = useState({});
  const [frozenOrders, setFrozenOrders] = useState({});
  const [slidingRatings, setSlidingRatings] = useState({});
  const [editingComments, setEditingComments] = useState({});
  const [customTieBreakers, setCustomTieBreakers] = useState(() => {
    try {
      const saved = localStorage.getItem("travel_ratings_tiebreakers");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [draggedRatingId, setDraggedRatingId] = useState(null);
  const [dragOverRatingId, setDragOverRatingId] = useState(null);

  const saveCloudRatingsSettings = async (nextRatingsConfig, nextCustomTieBreakers) => {
    try {
      const configToSave = nextRatingsConfig || ratingsConfig;
      const tieBreakersToSave = nextCustomTieBreakers || customTieBreakers;

      if (configToSave) {
        localStorage.setItem("travel_ratings_config", JSON.stringify(configToSave));
      }
      if (tieBreakersToSave) {
        localStorage.setItem("travel_ratings_tiebreakers", JSON.stringify(tieBreakersToSave));
      }

      if (session && isEditor) {
        const dbRecord = {
          id: "ratings_settings_config",
          city: "__RATINGS_SETTINGS__",
          cover_image: "",
          cover_image_position: { x: 50, y: 50 },
          start_date: null,
          end_date: null,
          rating: 0,
          summary: JSON.stringify({
            ratingsConfig: configToSave,
            customTieBreakers: tieBreakersToSave,
          }),
          center: [0, 0],
          addresses: [],
          created_by: session?.user?.id ?? null,
        };
        const { error } = await supabase.from("travel_notes").upsert(dbRecord, { onConflict: "id" });
        if (error) {
          console.warn("Failed to save ratings settings to cloud:", error.message);
        }
      }
    } catch (err) {
      console.warn("Failed to save ratings settings to cloud:", err);
    }
  };

  useEffect(() => {
    const loadRatingsSettings = async () => {
      try {
        const { data, error } = await supabase
          .from("travel_notes")
          .select("summary")
          .eq("id", "ratings_settings_config")
          .maybeSingle();

        if (error) {
          console.warn("Failed to load cloud ratings settings:", error.message);
          return;
        }

        const localSavedConfig = localStorage.getItem("travel_ratings_config");
        const localSavedTie = localStorage.getItem("travel_ratings_tiebreakers");
        let localTieBreakers = {};
        try {
          if (localSavedTie) localTieBreakers = JSON.parse(localSavedTie);
        } catch {}

        if (data && data.summary) {
          try {
            const parsed = JSON.parse(data.summary);
            if (parsed.ratingsConfig) {
              setRatingsConfig(parsed.ratingsConfig);
              localStorage.setItem("travel_ratings_config", JSON.stringify(parsed.ratingsConfig));
            }

            const cloudTie = parsed.customTieBreakers;
            const hasCloudTie = cloudTie && typeof cloudTie === "object" && Object.keys(cloudTie).length > 0;
            const hasLocalTie = localTieBreakers && typeof localTieBreakers === "object" && Object.keys(localTieBreakers).length > 0;

            if (hasCloudTie) {
              setCustomTieBreakers(cloudTie);
              localStorage.setItem("travel_ratings_tiebreakers", JSON.stringify(cloudTie));
            } else if (hasLocalTie) {
              setCustomTieBreakers(localTieBreakers);
              saveCloudRatingsSettings(parsed.ratingsConfig || ratingsConfig, localTieBreakers);
            }
          } catch (e) {
            console.error("Failed to parse cloud ratings settings:", e);
          }
        } else if (session && isEditor) {
          if (localSavedConfig || localSavedTie) {
            const parsedConfig = localSavedConfig ? JSON.parse(localSavedConfig) : { upgraded: [], merged: {} };
            saveCloudRatingsSettings(parsedConfig, localTieBreakers);
          }
        }
      } catch (e) {
        console.warn("Error fetching ratings settings:", e);
      }
    };
    loadRatingsSettings();
  }, [session]);

  useEffect(() => {
    function handleOutsideClick() {
      if (contextMenu) setContextMenu(null);
    }
    window.addEventListener("click", handleOutsideClick);
    return () => window.removeEventListener("click", handleOutsideClick);
  }, [contextMenu]);

  function getProfileRatingItems(profileId) {
    const profileVisits = visits.filter((v) => v.profileId === profileId);

    const cityGroups = {};
    profileVisits.forEach((visit) => {
      const cityPlace = resolvePlaceForLevel(visit.placeId, "city", placeLookup) || findPlace(visit.placeId, placeLookup);
      const countryPlace = resolvePlaceForLevel(visit.placeId, "country", placeLookup);
      if (!cityPlace || !countryPlace) return;

      const cityId = cityPlace.id;
      if (!cityGroups[cityId]) {
        cityGroups[cityId] = {
          city: cityPlace,
          country: countryPlace,
          visits: [],
        };
      }
      cityGroups[cityId].visits.push(visit);
    });

    const upgradedList = ratingsConfig.upgraded || [];
    const mergedMap = ratingsConfig.merged || {};

    const ratingItems = [];

    const countryGroups = {};
    Object.values(cityGroups).forEach((group) => {
      const countryCode = group.country.id;
      if (!countryGroups[countryCode]) {
        countryGroups[countryCode] = {
          country: group.country,
          cityGroups: [],
        };
      }
      countryGroups[countryCode].cityGroups.push(group);
    });

    Object.keys(countryGroups).forEach((countryCode) => {
      const group = countryGroups[countryCode];
      const country = group.country;
      const isUpgraded = upgradedList.includes(countryCode);
      const mergedCityIds = mergedMap[countryCode] || [];
      const hasMerges = mergedCityIds.length > 0;

      if (isUpgraded) {
        const allVisits = group.cityGroups.flatMap((g) => g.visits);
        const firstRating = allVisits[0]?.rating || 0;
        const firstComment = allVisits.find((v) => v.comment && v.comment.trim())?.comment || "";
        ratingItems.push({
          type: "upgraded",
          id: `upgraded-${profileId}-${countryCode}`,
          countryCode,
          country,
          label: displayCountryName(country),
          rating: firstRating,
          comment: firstComment,
          visits: allVisits,
        });
      } else if (hasMerges) {
        const mergedGroups = [];
        const unmergedGroups = [];

        group.cityGroups.forEach((cg) => {
          if (mergedCityIds.includes(cg.city.id)) {
            mergedGroups.push(cg);
          } else {
            unmergedGroups.push(cg);
          }
        });

        if (mergedGroups.length > 0) {
          const allVisits = mergedGroups.flatMap((g) => g.visits);
          const firstRating = allVisits[0]?.rating || 0;
          const firstComment = allVisits.find((v) => v.comment && v.comment.trim())?.comment || "";
          ratingItems.push({
            type: "merged",
            id: `merged-${profileId}-${countryCode}`,
            countryCode,
            country,
            label: displayCountryName(country),
            rating: firstRating,
            comment: firstComment,
            visits: allVisits,
            mergedCityIds,
          });
        }

        unmergedGroups.forEach((cg) => {
          const firstRating = cg.visits[0]?.rating || 0;
          const firstComment = cg.visits.find((v) => v.comment && v.comment.trim())?.comment || "";
          ratingItems.push({
            type: "city",
            id: `city-${profileId}-${cg.city.id}`,
            countryCode,
            country,
            city: cg.city,
            label: `${displayCountryName(country)} · ${displayPlaceName(cg.city)}`,
            rating: firstRating,
            comment: firstComment,
            visits: cg.visits,
          });
        });
      } else {
        group.cityGroups.forEach((cg) => {
          const firstRating = cg.visits[0]?.rating || 0;
          const firstComment = cg.visits.find((v) => v.comment && v.comment.trim())?.comment || "";
          ratingItems.push({
            type: "city",
            id: `city-${profileId}-${cg.city.id}`,
            countryCode,
            country,
            city: cg.city,
            label: `${displayCountryName(country)} · ${displayPlaceName(cg.city)}`,
            rating: firstRating,
            comment: firstComment,
            visits: cg.visits,
          });
        });
      }
    });

    const frozenList = frozenOrders[profileId];
    const tieBreakerList = customTieBreakers[profileId];
    if (frozenList) {
      ratingItems.sort((a, b) => {
        const idxA = frozenList.indexOf(a.id);
        const idxB = frozenList.indexOf(b.id);
        if (idxA === -1 && idxB === -1) return b.rating - a.rating;
        if (idxA === -1) return 1;
        if (idxB === -1) return -1;
        return idxA - idxB;
      });
    } else {
      ratingItems.sort((a, b) => {
        if (b.rating !== a.rating) {
          return b.rating - a.rating;
        }
        if (tieBreakerList) {
          const idxA = tieBreakerList.indexOf(a.id);
          const idxB = tieBreakerList.indexOf(b.id);
          if (idxA !== -1 && idxB !== -1) {
            return idxA - idxB;
          }
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
        }
        return 0;
      });
    }
    return ratingItems;
  }

  function toggleEditColumn(profileId) {
    setEditableColumns((prev) => {
      const isNowEditing = !prev[profileId];
      if (isNowEditing) {
        const currentItems = getProfileRatingItems(profileId);
        setFrozenOrders((prevFrozen) => ({
          ...prevFrozen,
          [profileId]: currentItems.map((item) => item.id),
        }));
      } else {
        setFrozenOrders((prevFrozen) => {
          const updated = { ...prevFrozen };
          delete updated[profileId];
          return updated;
        });
        setSlidingRatings((prevSliding) => {
          const updated = { ...prevSliding };
          const currentItems = getProfileRatingItems(profileId);
          currentItems.forEach((item) => {
            delete updated[item.id];
          });
          return updated;
        });
        setEditingComments((prevComments) => {
          const updated = { ...prevComments };
          const currentItems = getProfileRatingItems(profileId);
          currentItems.forEach((item) => {
            delete updated[item.id];
          });
          return updated;
        });
      }
      return {
        ...prev,
        [profileId]: isNowEditing,
      };
    });
  }

  function handleRatingDragStart(e, itemId) {
    setDraggedRatingId(itemId);
    e.dataTransfer.effectAllowed = "move";
  }

  function handleRatingDragOver(e, item, profileId) {
    e.preventDefault();
    if (draggedRatingId && draggedRatingId !== item.id) {
      const items = getProfileRatingItems(profileId);
      const draggedItem = items.find((i) => i.id === draggedRatingId);
      if (draggedItem && draggedItem.rating === item.rating) {
        setDragOverRatingId(item.id);
      }
    }
  }

  function handleRatingDragLeave() {
    setDragOverRatingId(null);
  }

  function handleRatingDrop(e, targetId, profileId) {
    e.preventDefault();
    setDragOverRatingId(null);
    if (!draggedRatingId || draggedRatingId === targetId) return;

    const items = getProfileRatingItems(profileId);
    const draggedItem = items.find((i) => i.id === draggedRatingId);
    const targetItem = items.find((i) => i.id === targetId);

    if (!draggedItem || !targetItem) return;
    if (draggedItem.rating !== targetItem.rating) return;

    const currentOrder = items.map((i) => i.id);
    const dragIdx = currentOrder.indexOf(draggedRatingId);
    const targetIdx = currentOrder.indexOf(targetId);

    if (dragIdx !== -1 && targetIdx !== -1) {
      const newOrder = [...currentOrder];
      newOrder.splice(dragIdx, 1);
      newOrder.splice(targetIdx, 0, draggedRatingId);

      setFrozenOrders((prev) => ({
        ...prev,
        [profileId]: newOrder,
      }));

      const updatedTieBreakers = {
        ...customTieBreakers,
        [profileId]: newOrder,
      };
      setCustomTieBreakers(updatedTieBreakers);
      try {
        localStorage.setItem("travel_ratings_tiebreakers", JSON.stringify(updatedTieBreakers));
      } catch (err) {
        console.warn("Failed to save tiebreakers to localStorage:", err);
      }
      saveCloudRatingsSettings(ratingsConfig, updatedTieBreakers);
    }
  }

  function handleUpgradeToCountry(countryCode) {
    const updated = {
      ...ratingsConfig,
      upgraded: Array.from(new Set([...(ratingsConfig.upgraded || []), countryCode])),
    };
    setRatingsConfig(updated);
    try {
      localStorage.setItem("travel_ratings_config", JSON.stringify(updated));
    } catch (err) {
      console.warn(err);
    }
    saveCloudRatingsSettings(updated, customTieBreakers);
  }

  function handleOpenMergeModal(profileId, countryCode, clickedCity, allCityGroups) {
    const otherCities = allCityGroups
      .map((cg) => cg.city)
      .filter((city) => city.id !== clickedCity.id);

    const initialCheckboxes = { [clickedCity.id]: true };
    otherCities.forEach((city) => {
      initialCheckboxes[city.id] = true;
    });

    setSelectedCities(initialCheckboxes);
    setMergeTarget({
      profileId,
      countryCode,
      clickedCity,
      otherCities,
      allCityGroups,
    });
  }

  function handleConfirmMerge() {
    if (!mergeTarget) return;
    const { countryCode, clickedCity, allCityGroups } = mergeTarget;
    const targetCityIds = Object.keys(selectedCities).filter((id) => selectedCities[id]);

    const updated = {
      ...ratingsConfig,
      merged: {
        ...(ratingsConfig.merged || {}),
        [countryCode]: targetCityIds,
      },
    };
    setRatingsConfig(updated);
    try {
      localStorage.setItem("travel_ratings_config", JSON.stringify(updated));
    } catch (err) {
      console.warn(err);
    }
    saveCloudRatingsSettings(updated, customTieBreakers);

    const visitsToSync = allCityGroups
      .filter((cg) => targetCityIds.includes(cg.city.id))
      .flatMap((cg) => cg.visits);

    const clickedCityRating = allCityGroups.find((cg) => cg.city.id === clickedCity.id)?.visits[0]?.rating || 10;
    
    onUpdateVisitRatings(visitsToSync.map((v) => v.id), clickedCityRating);
    setMergeTarget(null);
  }

  function handleRestore(countryCode) {
    const upgradedList = ratingsConfig.upgraded || [];
    const mergedMap = ratingsConfig.merged || {};

    const nextUpgraded = upgradedList.filter((c) => c !== countryCode);
    const nextMerged = { ...mergedMap };
    delete nextMerged[countryCode];

    const updated = {
      upgraded: nextUpgraded,
      merged: nextMerged,
    };
    setRatingsConfig(updated);
    try {
      localStorage.setItem("travel_ratings_config", JSON.stringify(updated));
    } catch (err) {
      console.warn(err);
    }
    saveCloudRatingsSettings(updated, customTieBreakers);
  }

  async function handleRatingChange(item, newRating) {
    const visitIds = item.visits.map((v) => v.id);
    const currentComment = editingComments[item.id] !== undefined ? editingComments[item.id] : (item.comment || "");
    await onUpdateVisitRatings(visitIds, newRating, currentComment);
  }

  async function handleCommentChange(item, newComment) {
    const visitIds = item.visits.map((v) => v.id);
    const currentVal = slidingRatings[item.id] !== undefined ? slidingRatings[item.id] : item.rating;
    await onUpdateVisitRatings(visitIds, currentVal, newComment);
  }

  const ratingItemsByProfile = useMemo(() => {
    const results = {};
    profiles.forEach((p) => {
      results[p.id] = getProfileRatingItems(p.id);
    });
    return results;
  }, [visits, ratingsConfig, frozenOrders, customTieBreakers, placeLookup]);

  const activeProfiles =
    activeProfile === "all"
      ? profiles.slice(0, 2)
      : profiles.filter((p) => p.id === activeProfile);

  return (
    <section
      className="country-gallery-section"
      id="travel-ratings-section"
      aria-label="评分"
      style={{ borderTop: "1px dashed #dbe4ee", paddingTop: "40px", marginTop: "40px" }}
    >
      <div className="country-gallery-title">
        <h2>
          评分·<span className="major-title-en">Ratings</span>
        </h2>
      </div>

      <div className={`ratings-grid ${activeProfile === "all" ? "dual-column" : "single-column"}`}>
        {activeProfiles.map((profile, idx) => {
          const ratingItems = ratingItemsByProfile[profile.id] || [];
          const totalCount = ratingItems.length;
          const isExpanded = !!expandedProfiles[profile.id];
          const shouldTruncate = totalCount > 15 && !isExpanded;

          let renderedItems = [];
          if (shouldTruncate) {
            renderedItems = [
              ...ratingItems.slice(0, 10),
              { type: "ellipsis", id: `ellipsis-${profile.id}`, middleCount: totalCount - 15 },
              ...ratingItems.slice(totalCount - 5),
            ];
          } else {
            renderedItems = ratingItems;
          }

          return (
            <div key={profile.id} className="ratings-column">
              <div className={`ratings-column-header profile-theme-${idx}`}>
                <div className="ratings-column-avatar">
                  <User size={16} />
                </div>
                <h3>{profile.name}</h3>
                {session && isEditor && (
                  <button
                    className={`ratings-column-edit-btn ${editableColumns[profile.id] ? "active" : ""}`}
                    onClick={() => toggleEditColumn(profile.id)}
                    type="button"
                    title={editableColumns[profile.id] ? "退出编辑评分" : "编辑评分"}
                  >
                    <Pencil size={14} />
                  </button>
                )}
              </div>

              {totalCount === 0 ? (
                <div className="ratings-empty">暂无足迹记录</div>
              ) : (
                <div className="ratings-list">
                  {renderedItems.map((item) => {
                    if (item.type === "ellipsis") {
                      return (
                        <button
                          key={item.id}
                          className="ratings-ellipsis-btn"
                          onClick={() =>
                            setExpandedProfiles((prev) => ({
                              ...prev,
                              [profile.id]: true,
                            }))
                          }
                          type="button"
                        >
                          展开其余 {item.middleCount} 个城市/国家
                        </button>
                      );
                    }

                    const rank = ratingItems.indexOf(item) + 1;
                    const canEditRow = session && isEditor;
                    const isColumnEditable = session && isEditor && !!editableColumns[profile.id];
                    const hasTie = isColumnEditable && ratingItems.some((other) => other.id !== item.id && other.rating === item.rating);
                    const currentVal = slidingRatings[item.id] !== undefined ? slidingRatings[item.id] : item.rating;
                    const currentComment = editingComments[item.id] !== undefined ? editingComments[item.id] : (item.comment || "");
                    const tierClass = getRatingTierClass(currentVal);

                    return (
                      <div
                        key={item.id}
                        className={`ratings-row ${tierClass} ${dragOverRatingId === item.id ? "drag-over" : ""} ${isColumnEditable ? "editing-row" : ""}`}
                        onDragOver={(e) => handleRatingDragOver(e, item, profile.id)}
                        onDragLeave={handleRatingDragLeave}
                        onDrop={(e) => handleRatingDrop(e, item.id, profile.id)}
                        onContextMenu={(e) => {
                          if (canEditRow) {
                            e.preventDefault();
                            e.stopPropagation();
                            const profileVisits = visits.filter((v) => v.profileId === profile.id);
                            const cityGroupsMap = {};
                            profileVisits.forEach((visit) => {
                              const cityPlace = resolvePlaceForLevel(visit.placeId, "city", placeLookup) || findPlace(visit.placeId, placeLookup);
                              const countryPlace = resolvePlaceForLevel(visit.placeId, "country", placeLookup);
                              if (cityPlace && countryPlace) {
                                cityGroupsMap[cityPlace.id] = { city: cityPlace, country: countryPlace, visits: [] };
                              }
                            });
                            profileVisits.forEach((visit) => {
                              const cityPlace = resolvePlaceForLevel(visit.placeId, "city", placeLookup) || findPlace(visit.placeId, placeLookup);
                              if (cityPlace && cityGroupsMap[cityPlace.id]) {
                                cityGroupsMap[cityPlace.id].visits.push(visit);
                              }
                            });
                            const allCitiesInCountry = Object.values(cityGroupsMap).filter(
                              (g) => g.country.id === item.countryCode
                            );

                            setContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              item,
                              profileId: profile.id,
                              allCitiesInCountry,
                            });
                          }
                        }}
                      >
                        <div className="ratings-row-main">
                          <div
                            className={`ratings-row-left ${hasTie ? "draggable-handle" : ""}`}
                            draggable={hasTie}
                            onDragStart={(e) => {
                              if (hasTie) {
                                handleRatingDragStart(e, item.id);
                              } else {
                                e.preventDefault();
                              }
                            }}
                          >
                            <span className={`ratings-rank ${rank <= 3 ? "top-rank" : ""}`}>
                              #{rank}
                            </span>
                            <FlagIcon place={item.country} />
                            <span className="ratings-label-text">{item.label}</span>
                          </div>

                          <div className="ratings-row-right" draggable={false} onDragStart={(e) => e.preventDefault()}>
                            <DecimalStarSelector
                              rating={currentVal}
                              isEditable={isColumnEditable}
                              onSlide={(val) => setSlidingRatings((prev) => ({ ...prev, [item.id]: val }))}
                              onChange={(val) => handleRatingChange(item, val)}
                            />
                            <div className={`ratings-score-wrapper ${isColumnEditable ? "editable" : ""}`}>
                              <span className="ratings-score-value">
                                {currentVal > 0 ? Number(currentVal).toFixed(1) : "未评分"}
                              </span>
                              {isColumnEditable && (
                                <div className="ratings-score-adjust-btns">
                                  <button
                                    className="ratings-score-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const newVal = Math.min(10, Math.max(0, Number((currentVal + 0.5).toFixed(1))));
                                      setSlidingRatings((prev) => ({ ...prev, [item.id]: newVal }));
                                      handleRatingChange(item, newVal);
                                    }}
                                    type="button"
                                    title="增加 0.5 分"
                                  >
                                    <ChevronUp size={12} />
                                  </button>
                                  <button
                                    className="ratings-score-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const newVal = Math.min(10, Math.max(0, Number((currentVal - 0.5).toFixed(1))));
                                      setSlidingRatings((prev) => ({ ...prev, [item.id]: newVal }));
                                      handleRatingChange(item, newVal);
                                    }}
                                    type="button"
                                    title="减少 0.5 分"
                                  >
                                    <ChevronDown size={12} />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {!isColumnEditable && item.comment && (
                          <div className="ratings-row-comment">
                            <Quote size={12} className="ratings-comment-quote-icon" />
                            <span className="ratings-comment-content">{item.comment}</span>
                          </div>
                        )}

                        {isColumnEditable && (
                          <div className="ratings-row-comment-edit">
                            <Quote size={12} className="ratings-comment-edit-icon" />
                            <input
                              type="text"
                              className="ratings-comment-input"
                              placeholder="写下一句话点评（可选）..."
                              value={currentComment}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditingComments((prev) => ({ ...prev, [item.id]: val }));
                              }}
                              onBlur={(e) => {
                                handleCommentChange(item, e.target.value);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.target.blur();
                                }
                              }}
                              maxLength={120}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {isExpanded && totalCount > 15 && (
                    <button
                      className="ratings-ellipsis-btn collapse"
                      onClick={() =>
                        setExpandedProfiles((prev) => ({
                          ...prev,
                          [profile.id]: false,
                        }))
                      }
                      type="button"
                    >
                      收起列表
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {contextMenu && (
        <div
          className="ratings-ctx-menu"
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.item.type === "city" ? (
            <>
              <button
                onClick={() => {
                  handleUpgradeToCountry(contextMenu.item.countryCode);
                  setContextMenu(null);
                }}
                type="button"
              >
                城市升级为国家
              </button>
              {contextMenu.allCitiesInCountry.length > 1 && (
                <button
                  onClick={() => {
                    handleOpenMergeModal(
                      contextMenu.profileId,
                      contextMenu.item.countryCode,
                      contextMenu.item.city,
                      contextMenu.allCitiesInCountry
                    );
                    setContextMenu(null);
                  }}
                  type="button"
                >
                  融合其他城市
                </button>
              )}
            </>
          ) : (
            <button
              onClick={() => {
                handleRestore(contextMenu.item.countryCode);
                setContextMenu(null);
              }}
              type="button"
            >
              复原为城市显示
            </button>
          )}
        </div>
      )}

      {mergeTarget && (
        <div className="merge-dialog-overlay" onClick={() => setMergeTarget(null)}>
          <div className="merge-dialog-content" onClick={(e) => e.stopPropagation()}>
            <h3>融合其他城市</h3>
            <p>
              将以 <strong>{displayCountryName(mergeTarget.clickedCity)}</strong> 国进行显示。请选择要进行融合的城市：
            </p>
            <div className="merge-cities-list">
              <label className="merge-city-checkbox disabled">
                <input type="checkbox" checked disabled />
                <span>{displayPlaceName(mergeTarget.clickedCity)} (当前城市)</span>
              </label>
              {mergeTarget.otherCities.map((city) => (
                <label key={city.id} className="merge-city-checkbox">
                  <input
                    type="checkbox"
                    checked={!!selectedCities[city.id]}
                    onChange={(e) =>
                      setSelectedCities((prev) => ({
                        ...prev,
                        [city.id]: e.target.checked,
                      }))
                    }
                  />
                  <span>{displayPlaceName(city)}</span>
                </label>
              ))}
            </div>
            <div className="merge-dialog-actions">
              <button className="btn-cancel" onClick={() => setMergeTarget(null)} type="button">
                取消
              </button>
              <button className="btn-confirm" onClick={handleConfirmMerge} type="button">
                确认融合并升级
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}


// -------------------------------------------------------------
// 添加/编辑旅行记录弹窗组件（双栏布局 + 内嵌地图 v2）
// -------------------------------------------------------------
function StarRating({ value, onChange }) {
  return (
    <div className="star-rating-row" style={{ display: "flex", alignItems: "center", gap: "10px" }}>
      <DecimalStarSelector rating={value} onChange={onChange} isEditable={true} />
      <span className="star-rating-label" style={{ fontSize: "1rem", fontFamily: "var(--prophet-code)", fontWeight: "800", color: "var(--prophet-gold)" }}>
        {Number(value).toFixed(1)} / 10
      </span>
    </div>
  );
}

// 封面图拖拽定位器
// 卡片 banner 高 200px，宽跟随卡片，约 ~340px → 约 17:10 比例
// 我们在编辑器里用 400px × 235px 作为裁剪框
const CROP_W = 400, CROP_H = 235; // 和卡片实际比例匹配

function CoverImagePositioner({ src, position, onChange }) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);
  const dragRef = useRef(null);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });

  // position: {x: 0-100, y: 0-100} (matches object-position)
  const { x, y } = position;

  const onImgLoad = (e) => {
    setImgSize({ w: e.target.naturalWidth, h: e.target.naturalHeight });
  };

  // compute the rendered image size inside the CROP_W×CROP_H box using cover
  const getRenderedSize = () => {
    const { w, h } = imgSize;
    if (!w || !h) return { rw: CROP_W, rh: CROP_H };
    const scaleX = CROP_W / w, scaleY = CROP_H / h;
    const scale = Math.max(scaleX, scaleY);
    return { rw: w * scale, rh: h * scale };
  };

  const { rw, rh } = getRenderedSize();
  // object-position in pixels
  const imgOffsetX = -((x / 100) * (rw - CROP_W));
  const imgOffsetY = -((y / 100) * (rh - CROP_H));

  const activeListenersRef = useRef(null);
  useEffect(() => {
    return () => {
      if (activeListenersRef.current) {
        window.removeEventListener("mousemove", activeListenersRef.current.onMove);
        window.removeEventListener("mouseup", activeListenersRef.current.onUp);
        activeListenersRef.current = null;
      }
    };
  }, []);

  const onMouseDown = (e) => {
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startY: e.clientY, startPx: x, startPy: y };
    const onMove = (ev) => {
      if (!dragRef.current) return;
      const dx = ev.clientX - dragRef.current.startX;
      const dy = ev.clientY - dragRef.current.startY;
      const maxDx = rw - CROP_W, maxDy = rh - CROP_H;
      const newPx = maxDx > 0 ? Math.max(0, Math.min(100, dragRef.current.startPx - (dx / maxDx * 100))) : 50;
      const newPy = maxDy > 0 ? Math.max(0, Math.min(100, dragRef.current.startPy - (dy / maxDy * 100))) : 50;
      onChange({ x: Math.round(newPx), y: Math.round(newPy) });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      activeListenersRef.current = null;
    };
    if (activeListenersRef.current) {
      window.removeEventListener("mousemove", activeListenersRef.current.onMove);
      window.removeEventListener("mouseup", activeListenersRef.current.onUp);
    }
    activeListenersRef.current = { onMove, onUp };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div className="cover-positioner-wrap">
      <div
        ref={containerRef}
        className="cover-positioner-box"
        style={{ width: CROP_W, height: CROP_H }}
        onMouseDown={onMouseDown}
        title="拖拽图片，调整卡片上的显示区域"
      >
        <img
          ref={imgRef}
          src={src}
          alt="封面"
          onLoad={onImgLoad}
          draggable={false}
          style={{
            position: "absolute",
            width: rw || "100%",
            height: rh || "100%",
            left: imgOffsetX,
            top: imgOffsetY,
            userSelect: "none",
            cursor: "grab",
          }}
        />
        {/* 4角标记 */}
        <div className="cover-crop-corner tl" />
        <div className="cover-crop-corner tr" />
        <div className="cover-crop-corner bl" />
        <div className="cover-crop-corner br" />
        <div className="cover-crop-label">卡片显示区域（可拖拽调整）</div>
      </div>
      <div className="cover-positioner-hint">↔ 左右拖拽 &nbsp;·&nbsp; ↕ 上下拖拽，调整图片在卡片上的显示位置</div>
    </div>
  );
}

function TravelNoteEditDialog({ note, onClose, onSave }) {
  const [editingNote, setEditingNote] = useState(() => {
    const cloned = JSON.parse(JSON.stringify(note));
    return {
      ...cloned,
      author: cloned.author || cloned.coverImagePosition?.author || "Xiao",
      coverImagePosition: cloned.coverImagePosition || { x: 50, y: 50 },
      // Initialize address.photos list. If the address has a single image but no photos, convert it.
      addresses: (cloned.addresses || []).map((a) => ({
        ...a,
        photos: a.photos || (a.image ? [{ id: `ph-init-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`, url: a.image, ratio: "4:3" }] : [])
      }))
    };
  });
  const [searchingIndex, setSearchingIndex] = useState(null);
  const [mapPickingIdx, setMapPickingIdx] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState(null);

  const [draggedPhotoId, setDraggedPhotoId] = useState(null);
  const [dragOverPhotoId, setDragOverPhotoId] = useState(null);

  const draggedPhotoRef = useRef(null);

  const handlePhotoDragStart = (addrIdx, photo) => {
    draggedPhotoRef.current = { addrIdx, photo };
    setDraggedPhotoId(photo.id);
  };

  const handlePhotoDragOver = (e, addrIdx, targetPhoto) => {
    const dragged = draggedPhotoRef.current;
    if (dragged && dragged.addrIdx === addrIdx && dragged.photo.ratio === targetPhoto.ratio) {
      e.preventDefault();
      if (dragOverPhotoId !== targetPhoto.id) {
        setDragOverPhotoId(targetPhoto.id);
      }
    }
  };

  const handlePhotoDragLeave = () => {
    setDragOverPhotoId(null);
  };

  const handlePhotoDragEnd = () => {
    draggedPhotoRef.current = null;
    setDraggedPhotoId(null);
    setDragOverPhotoId(null);
  };

  const handlePhotoDrop = (addrIdx, targetPhoto) => {
    const dragged = draggedPhotoRef.current;
    if (dragged && dragged.addrIdx === addrIdx && dragged.photo.ratio === targetPhoto.ratio) {
      if (dragged.photo.id === targetPhoto.id) {
        setDraggedPhotoId(null);
        setDragOverPhotoId(null);
        return;
      }
      setEditingNote((prev) => {
        const updatedAddrs = [...prev.addresses];
        const photos = [...(updatedAddrs[addrIdx].photos || [])];
        const draggedIndex = photos.findIndex((p) => p.id === dragged.photo.id);
        const targetIndex = photos.findIndex((p) => p.id === targetPhoto.id);
        if (draggedIndex > -1 && targetIndex > -1) {
          const [moved] = photos.splice(draggedIndex, 1);
          photos.splice(targetIndex, 0, moved);
        }
        updatedAddrs[addrIdx] = {
          ...updatedAddrs[addrIdx],
          photos
        };
        return { ...prev, addresses: updatedAddrs };
      });
    }
    draggedPhotoRef.current = null;
    setDraggedPhotoId(null);
    setDragOverPhotoId(null);
  };

  const hasNewImages = useMemo(() => {
    if (editingNote.coverImage && editingNote.coverImage.startsWith("data:")) {
      return true;
    }
    return (editingNote.addresses || []).some((addr) =>
      (addr.photos || []).some((photo) =>
        (photo.dataUrl && photo.dataUrl.startsWith("data:")) ||
        (photo.url && photo.url.startsWith("data:"))
      )
    );
  }, [editingNote]);

  // 地图 refs
  const editMapRef = useRef(null);
  const editMapInstance = useRef(null);
  const editMarkersRef = useRef({});
  const editTileRef = useRef(null);
  const mapPickingIdxRef = useRef(null);
  const handleUpdateRef = useRef(null);

  const adjustHeight = (el) => {
    if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; }
  };

  const handleFieldChange = (field, val) => {
    setEditingNote((prev) => ({ ...prev, [field]: val }));
  };

  const handleUpdateAddressField = (idx, field, val) => {
    setEditingNote((prev) => {
      const updated = [...prev.addresses];
      updated[idx] = { ...updated[idx], [field]: val };
      return { ...prev, addresses: updated };
    });
  };

  useEffect(() => { handleUpdateRef.current = handleUpdateAddressField; });
  useEffect(() => { mapPickingIdxRef.current = mapPickingIdx; }, [mapPickingIdx]);

  // ── Drag and Drop Reordering ──
  const handleDragStart = (e, index) => {
    setDraggedIdx(index);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
  };

  const handleDrop = (e, targetIndex) => {
    e.preventDefault();
    if (draggedIdx === null || draggedIdx === targetIndex) return;
    setEditingNote((prev) => {
      const addresses = [...prev.addresses];
      const [movedItem] = addresses.splice(draggedIdx, 1);
      addresses.splice(targetIndex, 0, movedItem);
      return { ...prev, addresses };
    });
    setDraggedIdx(null);
  };

  const moveAddress = (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= editingNote.addresses.length) return;
    setEditingNote((prev) => {
      const addresses = [...prev.addresses];
      const [movedItem] = addresses.splice(index, 1);
      addresses.splice(targetIndex, 0, movedItem);
      return { ...prev, addresses };
    });
  };

  const handleAddAddress = () => {
    setEditingNote((prev) => ({
      ...prev,
      addresses: [
        ...prev.addresses,
        { id: `addr-${Date.now()}-${prev.addresses.length}`, day: 1, name: "", coordinates: { lat: 0, lng: 0 }, text: "", photos: [] }
      ]
    }));
  };

  const handleRemoveAddress = (idx) => {
    setEditingNote((prev) => ({ ...prev, addresses: prev.addresses.filter((_, i) => i !== idx) }));
    if (mapPickingIdx === idx) setMapPickingIdx(null);
  };

  const processImageUpload = (file, callback) => {
    if (!file) return;
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDim = 1200; // 保留更高分辨率以支持裁剪
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) { height = Math.round(height * maxDim / width); width = maxDim; }
          else { width = Math.round(width * maxDim / height); height = maxDim; }
        }
        canvas.width = width; canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        
        // Determine whether landscape (4:3) or portrait (3:4)
        const ratio = width >= height ? "4:3" : "3:4";
        callback(canvas.toDataURL("image/jpeg", 0.85), ratio);
      };
    };
  };

  // Add multiple photos
  const handleAddPhotos = (idx, files) => {
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      processImageUpload(file, (dataUrl, ratio) => {
        setEditingNote((prev) => {
          const updatedAddrs = [...prev.addresses];
          const currentPhotos = [...(updatedAddrs[idx].photos || [])];
          currentPhotos.push({
            id: `ph-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
            dataUrl,
            ratio
          });
          updatedAddrs[idx] = {
            ...updatedAddrs[idx],
            photos: currentPhotos
          };
          return { ...prev, addresses: updatedAddrs };
        });
      });
    });
  };

  // renderAddressPhotos has been moved to global scope

  const handleRemovePhoto = (addrIdx, photoId) => {
    setEditingNote((prev) => {
      const updatedAddrs = [...prev.addresses];
      const currentPhotos = (updatedAddrs[addrIdx].photos || []).filter((p) => p.id !== photoId);
      updatedAddrs[addrIdx] = {
        ...updatedAddrs[addrIdx],
        photos: currentPhotos
      };
      return { ...prev, addresses: updatedAddrs };
    });
  };

  // ── Day 下拉框：根据日期范围生成选项 ──
  const dayOptions = useMemo(() => {
    const { startDate, endDate } = editingNote;
    if (startDate && endDate) {
      const start = new Date(startDate);
      const end = new Date(endDate);
      const diff = Math.max(1, Math.round((end - start) / 86400000) + 1);
      const opts = [];
      for (let i = 0; i < diff; i++) {
        const d = new Date(start);
        d.setDate(d.getDate() + i);
        const label = `第${i+1}天 · ${d.getMonth()+1}月${d.getDate()}日`;
        opts.push({ value: i + 1, label });
      }
      return opts;
    }
    return Array.from({ length: 10 }, (_, i) => ({ value: i + 1, label: `第${i+1}天` }));
  }, [editingNote.startDate, editingNote.endDate]);

  const handleGeocodeSearch = async (idx, name) => {
    if (!name) { alert("请先填写地点名称后再尝试查询！"); return; }
    setSearchingIndex(idx);
    try {
      let lat, lng;
      const cityCtx = editingNote?.city?.trim() || "";
      const q = cityCtx && !name.includes(cityCtx) ? `${cityCtx} ${name}` : name;

      try {
        const r = await fetch(`https://api.tianditu.gov.cn/geocoder?ds=${encodeURIComponent(JSON.stringify({ keyWord: q }))}&tk=${TIANDITU_KEY}`);
        const d = await r.json();
        if (d?.status === "0" && d.location) { lat = parseFloat(d.location.lat); lng = parseFloat(d.location.lon); }
      } catch (e) { console.warn("TianDiTu failed:", e); }

      if (lat === undefined) {
        try {
          const r = await fetch(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&singleLine=${encodeURIComponent(q)}&maxLocations=1`);
          const d = await r.json();
          if (d?.candidates?.length > 0) { lat = parseFloat(d.candidates[0].location.y); lng = parseFloat(d.candidates[0].location.x); }
        } catch (e) { console.warn("Esri failed:", e); }
      }

      if (lat === undefined) {
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1`);
          const d = await r.json();
          if (d?.length > 0) { lat = parseFloat(d[0].lat); lng = parseFloat(d[0].lon); }
        } catch (e) { console.warn("Nominatim failed:", e); }
      }

      if (lat !== undefined && lng !== undefined) {
        handleUpdateAddressField(idx, "coordinates", { lat, lng });
        if (idx === 0) setEditingNote((prev) => ({ ...prev, center: [lat, lng] }));
      } else {
        alert("未查找到坐标，可点击「地图选点」在地图上手动标注位置。");
      }
    } catch (e) {
      console.error(e);
      alert("解析失败，请使用地图选点功能手动标注。");
    } finally {
      setSearchingIndex(null);
    }
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!editingNote.city) { alert("请填写旅行记录标题/城市名称！"); return; }
    if (editingNote.addresses.length > 0 && !editingNote.center) {
      const first = editingNote.addresses[0].coordinates;
      editingNote.center = [first.lat, first.lng];
    }
    setIsSaving(true);
    try {
      const ok = await onSave(editingNote);
      if (!ok) {
        setIsSaving(false);
      }
    } catch (err) {
      alert("保存失败：" + err.message);
      setIsSaving(false);
    }
  };

  // ── 初始化编辑器地图 ──────────────────────────────────────────
  useEffect(() => {
    if (!editMapRef.current || editMapInstance.current) return;

    const map = L.map(editMapRef.current, { center: [30, 110], zoom: 4, zoomControl: true });

    const esriLayer = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      { attribution: "© OpenStreetMap contributors", maxZoom: 19 }
    );
    esriLayer.addTo(map);
    editTileRef.current = { type: "esri", base: esriLayer, label: null };

    map.on("click", (e) => {
      const idx = mapPickingIdxRef.current;
      if (idx === null) return;
      const { lat, lng } = e.latlng;
      handleUpdateRef.current?.(idx, "coordinates", { lat, lng });
      setMapPickingIdx(null);
    });

    editMapInstance.current = map;
    return () => {
      map.remove();
      editMapInstance.current = null;
      editMarkersRef.current = {};
      editTileRef.current = null;
    };
  }, []);

  // ── 根据坐标自动切换地图底图 ──────────────────────────────────
  useEffect(() => {
    const map = editMapInstance.current;
    if (!map) return;

    const isDomestic = isNoteDomestic(editingNote);
    const current = editTileRef.current;
    if (!current) return;

    if (isDomestic && current.type !== "tdt") {
      if (current.base) map.removeLayer(current.base);
      if (current.label) map.removeLayer(current.label);
      const tdtBase = L.tileLayer(
        `https://t{s}.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${TIANDITU_KEY}`,
        { subdomains: "01234567", maxZoom: 18, attribution: "© 天地图" }
      ).addTo(map);
      const tdtLabel = L.tileLayer(
        `https://t{s}.tianditu.gov.cn/cva_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cva&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${TIANDITU_KEY}`,
        { subdomains: "01234567", maxZoom: 18 }
      ).addTo(map);
      editTileRef.current = { type: "tdt", base: tdtBase, label: tdtLabel };
    } else if (!isDomestic && current.type !== "esri") {
      if (current.base) map.removeLayer(current.base);
      if (current.label) map.removeLayer(current.label);
      const esriLayer = L.tileLayer(
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        { attribution: "© OpenStreetMap contributors", maxZoom: 19 }
      ).addTo(map);
      editTileRef.current = { type: "esri", base: esriLayer, label: null };
    }
  }, [editingNote.addresses, editingNote.center]);

  // ── 同步地图标记 ──────────────────────────────────────────────
  useEffect(() => {
    const map = editMapInstance.current;
    if (!map) return;

    Object.values(editMarkersRef.current).forEach((m) => map.removeLayer(m));
    editMarkersRef.current = {};
    const validCoords = [];

    editingNote.addresses.forEach((addr, idx) => {
      const { lat, lng } = addr.coordinates || {};
      if (Math.abs(lat || 0) < 0.001 && Math.abs(lng || 0) < 0.001) return;

      const isPicking = mapPickingIdx === idx;
      const icon = L.divIcon({
        className: "",
        html: `<div style="width:28px;height:28px;background:${isPicking ? "#3b82f6" : "#c69b55"};border:2.5px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:12px;box-shadow:0 2px 8px rgba(0,0,0,.35);cursor:grab;">${idx + 1}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const marker = L.marker([lat, lng], { draggable: true, icon });
      marker.bindTooltip(escapeHtml(addr.name || `足迹点 #${idx + 1}`), { direction: "top", offset: [0, -14] });
      marker.on("dragend", (ev) => {
        const pos = ev.target.getLatLng();
        handleUpdateRef.current?.(idx, "coordinates", { lat: pos.lat, lng: pos.lng });
      });
      marker.addTo(map);
      editMarkersRef.current[idx] = marker;
      validCoords.push([lat, lng]);
    });

    if (validCoords.length === 1) map.setView(validCoords[0], 13);
    else if (validCoords.length > 1) map.fitBounds(validCoords, { padding: [32, 32] });
  }, [editingNote.addresses, mapPickingIdx]);

  useEffect(() => {
    const map = editMapInstance.current;
    if (!map) return;
    map.getContainer().style.cursor = mapPickingIdx !== null ? "crosshair" : "";
  }, [mapPickingIdx]);

  return (
    <div className="travel-edit-dialog-overlay">
      <div className="travel-edit-dialog-wide" onClick={(e) => e.stopPropagation()}>

        {/* ── 顶部标题栏（全新精美设计） ── */}
        <div className="tned-header">
          <div className="tned-header-title">
            <div className="tned-header-badge">
              <span className="tned-badge-icon">✈️</span>
              <span className="tned-badge-text">Travel Map Editor</span>
            </div>
            <h2>旅行记录编辑器</h2>
            {editingNote.city && <p className="tned-subtitle">当前编辑城市：{editingNote.city}</p>}
          </div>
          <button onClick={onClose} className="tned-close-btn" type="button" disabled={isSaving}>
            <X size={20} />
          </button>
        </div>

        {/* ── 主体 ── */}
        <div className="tned-body">

          {/* ── 左栏：表单 ── */}
          <form onSubmit={handleFormSubmit} className="tned-left">

            {/* 基本信息 */}
            <div className="tned-section">
              <div className="tned-section-label">
                <span className="tned-section-lbl-icon">📝</span> 基本信息
              </div>

              <div className="form-row">
                <div className="form-group" style={{ flex: 1 }}>
                  <label>旅行记录标题 / 城市 *</label>
                  <input type="text" value={editingNote.city}
                    onChange={(e) => handleFieldChange("city", e.target.value)}
                    placeholder="例如：武汉" required />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label>作者</label>
                  <select
                    value={editingNote.author || "Xiao"}
                    onChange={(e) => handleFieldChange("author", e.target.value)}
                    className="author-select"
                  >
                    <option value="Xiao">Xiao</option>
                    <option value="Tang">Tang</option>
                  </select>
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>开始日期</label>
                  <input type="date" value={editingNote.startDate}
                    onChange={(e) => handleFieldChange("startDate", e.target.value)} />
                </div>
                <div className="form-group">
                  <label>截止日期</label>
                  <input type="date" value={editingNote.endDate}
                    onChange={(e) => handleFieldChange("endDate", e.target.value)} />
                </div>
              </div>

              <div className="form-group">
                <label>评分</label>
                <StarRating
                  value={editingNote.rating || 10}
                  onChange={(v) => handleFieldChange("rating", v)}
                />
              </div>

              <div className="form-group">
                <label>简短概览描述</label>
                <textarea value={editingNote.summary}
                  onChange={(e) => { handleFieldChange("summary", e.target.value); adjustHeight(e.target); }}
                  ref={adjustHeight} placeholder="一两句话描述这次旅行..." rows={2} />
              </div>
            </div>

            {/* 封面图 */}
            <div className="tned-section">
              <div className="tned-section-label">
                <span className="tned-section-lbl-icon">🖼️</span> 卡片封面图
              </div>
              <div className="form-group">
                <label>选择图片（上传后可拖拽调整裁剪位置）</label>
                <label className="file-upload-btn">
                  📷 选择图片
                  <input type="file" accept="image/*" style={{ display: "none" }}
                    onChange={(e) => {
                      processImageUpload(e.target.files[0], (d) => {
                        handleFieldChange("coverImage", d);
                        handleFieldChange("coverImagePosition", { x: 50, y: 50 });
                      });
                    }} />
                </label>
              </div>
              {editingNote.coverImage ? (
                <CoverImagePositioner
                  src={editingNote.coverImage}
                  position={editingNote.coverImagePosition || { x: 50, y: 50 }}
                  onChange={(pos) => handleFieldChange("coverImagePosition", pos)}
                />
              ) : (
                <div className="tned-empty-hint" style={{ marginTop: 8 }}>
                  暂未上传封面图。上传后可拖拽调整图片在卡片上的显示位置。
                </div>
              )}
            </div>

            {/* 足迹点列表 */}
            <div className="tned-section">
              <div className="tned-section-label tned-section-row">
                <span>
                  <span className="tned-section-lbl-icon">📍</span> 足迹点轨迹列表
                </span>
                <button onClick={handleAddAddress} className="add-address-btn" type="button">+ 新增足迹点</button>
              </div>

              {editingNote.addresses.length === 0 && (
                <div className="tned-empty-hint">
                  暂无足迹点。点击上方「+ 新增足迹点」，或在右侧地图上点击「地图选点」直接标注。
                </div>
              )}

              {editingNote.addresses.map((addr, idx) => (
                <div
                  key={addr.id}
                  className={`address-edit-card ${mapPickingIdx === idx ? "addr-card-picking" : ""}`}
                  onDragOver={(e) => handleDragOver(e, idx)}
                  onDrop={(e) => handleDrop(e, idx)}
                >
                  <div className="address-card-header">
                    <div className="address-card-header-left">
                      <span
                        className="drag-handle"
                        draggable
                        onDragStart={(e) => handleDragStart(e, idx)}
                        onDragEnd={() => setDraggedIdx(null)}
                        title="按住拖拽排序"
                      >
                        ⠿
                      </span>
                      <span className="addr-card-num">📍 足迹点 #{idx + 1}</span>
                    </div>
                    <div className="address-card-actions">
                      <button
                        type="button"
                        className="reorder-btn"
                        disabled={idx === 0}
                        onClick={() => moveAddress(idx, -1)}
                        title="上移"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="reorder-btn"
                        disabled={idx === editingNote.addresses.length - 1}
                        onClick={() => moveAddress(idx, 1)}
                        title="下移"
                      >
                        ↓
                      </button>
                      <button onClick={() => handleRemoveAddress(idx)} className="remove-address-btn" type="button">删除</button>
                    </div>
                  </div>

                  {/* 天数 + 地点名称 */}
                  <div className="form-row">
                    <div className="form-group" style={{ flex: "0 0 130px" }}>
                      <label>Day</label>
                      <select value={addr.day || 1}
                        onChange={(e) => handleUpdateAddressField(idx, "day", parseInt(e.target.value) || 1)}
                        className="day-select">
                        {dayOptions.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group" style={{ flex: 1 }}>
                      <label>地点名称</label>
                      <input type="text" value={addr.name}
                        onChange={(e) => handleUpdateAddressField(idx, "name", e.target.value)}
                        placeholder="例如：光谷广场" />
                    </div>
                  </div>

                  {/* 坐标 + 操作按钮 */}
                  <div className="addr-coords-block">
                    <div className="addr-coords-inputs">
                      <div className="form-group">
                        <label>纬度 (Lat)</label>
                        <input type="number" step="any" value={addr.coordinates.lat}
                          onChange={(e) => handleUpdateAddressField(idx, "coordinates", { ...addr.coordinates, lat: parseFloat(e.target.value) || 0 })} />
                      </div>
                      <div className="form-group">
                        <label>经度 (Lng)</label>
                        <input type="number" step="any" value={addr.coordinates.lng}
                          onChange={(e) => handleUpdateAddressField(idx, "coordinates", { ...addr.coordinates, lng: parseFloat(e.target.value) || 0 })} />
                      </div>
                    </div>
                    <div className="addr-action-btns">
                      <button onClick={() => handleGeocodeSearch(idx, addr.name)} className="coords-lookup-btn"
                        type="button" disabled={searchingIndex === idx}>
                        {searchingIndex === idx ? "解析中…" : "🔍 解析坐标"}
                      </button>
                      <button
                        onClick={() => setMapPickingIdx(mapPickingIdx === idx ? null : idx)}
                        className={`map-pick-btn ${mapPickingIdx === idx ? "active" : ""}`}
                        type="button">
                        {mapPickingIdx === idx ? "✕ 取消" : "📍 地图选点"}
                      </button>
                    </div>
                  </div>

                  {/* 攻略文字 */}
                  <div className="form-group">
                    <label>攻略 / 旅行日记</label>
                    <textarea value={addr.text}
                      onChange={(e) => { handleUpdateAddressField(idx, "text", e.target.value); adjustHeight(e.target); }}
                      ref={adjustHeight} placeholder="在这里记录足迹点的攻略和旅行日记..." rows={3} />
                  </div>

                  {/* 多图配图上传 */}
                  <div className="form-group">
                    <label style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>点位配图（可添加多张）</span>
                      {addr.photos && addr.photos.length > 0 && (
                        <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
                          已添加 {addr.photos.length} 张图片
                        </span>
                      )}
                    </label>
                    <label className="file-upload-btn file-upload-btn-sm" style={{ alignSelf: "flex-start", marginTop: 4 }}>
                      🖼 添加图片
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        style={{ display: "none" }}
                        onChange={(e) => handleAddPhotos(idx, e.target.files)}
                      />
                    </label>

                    {renderAddressPhotos(
                      addr,
                      idx,
                      true,
                      handleRemovePhoto,
                      null,
                      handlePhotoDragStart,
                      handlePhotoDragOver,
                      handlePhotoDrop,
                      draggedPhotoId,
                      dragOverPhotoId,
                      handlePhotoDragEnd,
                      handlePhotoDragLeave
                    )}
                  </div>

                </div>
              ))}

              {editingNote.addresses.length > 0 && (
                <button onClick={handleAddAddress} className="add-address-btn add-address-btn-bottom" type="button">
                  + 继续新增足迹点
                </button>
              )}
            </div>

            <div className="dialog-footer">
              <button onClick={onClose} className="cancel-btn" type="button" disabled={isSaving}>取消</button>
              <button type="submit" className="save-btn" disabled={isSaving}>
                {isSaving ? (hasNewImages ? "正在上传图片并保存..." : "正在保存...") : "保存旅行记录"}
              </button>
            </div>
          </form>

          {/* ── 右栏：地图 ── */}
          <div className="tned-right">
            {mapPickingIdx !== null && (
              <div className="tned-pick-banner">
                <span>📍 请在地图上点击，为「足迹点 #{mapPickingIdx + 1}{editingNote.addresses[mapPickingIdx]?.name ? " · " + editingNote.addresses[mapPickingIdx].name : ""}」标注位置</span>
                <button onClick={() => setMapPickingIdx(null)} type="button">取消</button>
              </div>
            )}
            <div ref={editMapRef} className="tned-map-container" />
            <div className="tned-map-hint">
              🖱️ 拖拽编号标记可微调坐标 &nbsp;·&nbsp; 国内城市自动切换天地图 &nbsp;·&nbsp; 点击「地图选点」手动标注
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

const renderAddressPhotos = (
  addr,
  idx,
  isEditMode = false,
  onRemovePhoto = null,
  onPhotoClick = null,
  onPhotoDragStart = null,
  onPhotoDragOver = null,
  onPhotoDrop = null,
  draggedPhotoId = null,
  dragOverPhotoId = null,
  onPhotoDragEnd = null,
  onPhotoDragLeave = null
) => {
  if (!addr.photos || addr.photos.length === 0) {
    if (!isEditMode && addr.image) {
      return (
        <div className="address-image-container">
          <img src={addr.image} alt={addr.name} onClick={() => { if (onPhotoClick) onPhotoClick(addr.image); else window.open(addr.image, "_blank"); }} style={{ cursor: "zoom-in" }} />
        </div>
      );
    }
    return null;
  }

  const landscapes = addr.photos.filter(p => (p.ratio || "4:3") === "4:3");
  const portraits = addr.photos.filter(p => p.ratio === "3:4");

  if (landscapes.length === 1 && portraits.length === 1) {
    // 规则 1：当仅有一个 4:3 和一个 3:4 时，并排占满一行
    const phL = landscapes[0];
    const phP = portraits[0];
    return (
      <div className="address-photos-wrapper" style={{ marginTop: isEditMode ? 8 : 0 }}>
        <div className="footpoint-photo-grid layout-mixed-one-each">
          <div 
            className={`footpoint-photo-item item-4-3 ${phL.id === draggedPhotoId ? "dragging" : ""} ${phL.id === dragOverPhotoId ? "drag-over" : ""}`}
            draggable={isEditMode}
            onDragStart={isEditMode && onPhotoDragStart ? (e) => onPhotoDragStart(idx, phL) : undefined}
            onDragOver={isEditMode && onPhotoDragOver ? (e) => onPhotoDragOver(e, idx, phL) : undefined}
            onDrop={isEditMode && onPhotoDrop ? (e) => onPhotoDrop(idx, phL) : undefined}
            onDragEnd={isEditMode && onPhotoDragEnd ? onPhotoDragEnd : undefined}
            onDragLeave={isEditMode && onPhotoDragLeave ? onPhotoDragLeave : undefined}
          >
            <img src={phL.url || phL.dataUrl} alt="" onClick={!isEditMode ? () => { if (onPhotoClick) onPhotoClick(phL.url || phL.dataUrl); else window.open(phL.url || phL.dataUrl, "_blank"); } : undefined} style={{ cursor: !isEditMode ? "zoom-in" : "grab" }} />
            {isEditMode && onRemovePhoto && (
              <button type="button" className="photo-remove-btn" onClick={() => onRemovePhoto(idx, phL.id)}>✕</button>
            )}
          </div>
          <div 
            className={`footpoint-photo-item item-3-4 ${phP.id === draggedPhotoId ? "dragging" : ""} ${phP.id === dragOverPhotoId ? "drag-over" : ""}`}
            draggable={isEditMode}
            onDragStart={isEditMode && onPhotoDragStart ? (e) => onPhotoDragStart(idx, phP) : undefined}
            onDragOver={isEditMode && onPhotoDragOver ? (e) => onPhotoDragOver(e, idx, phP) : undefined}
            onDrop={isEditMode && onPhotoDrop ? (e) => onPhotoDrop(idx, phP) : undefined}
            onDragEnd={isEditMode && onPhotoDragEnd ? onPhotoDragEnd : undefined}
            onDragLeave={isEditMode && onPhotoDragLeave ? onPhotoDragLeave : undefined}
          >
            <img src={phP.url || phP.dataUrl} alt="" onClick={!isEditMode ? () => { if (onPhotoClick) onPhotoClick(phP.url || phP.dataUrl); else window.open(phP.url || phP.dataUrl, "_blank"); } : undefined} style={{ cursor: !isEditMode ? "zoom-in" : "grab" }} />
            {isEditMode && onRemovePhoto && (
              <button type="button" className="photo-remove-btn" onClick={() => onRemovePhoto(idx, phP.id)}>✕</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 规则 2：如果最后只剩下两个 3:4，占满横向
  const isPortraitStretch = (portraits.length % 3 === 2);

  return (
    <div className="address-photos-wrapper" style={{ marginTop: isEditMode ? 8 : 0 }}>
      {landscapes.length > 0 && (
        <div className="footpoint-photo-grid layout-landscape">
          {landscapes.map((ph, pIdx) => (
            <div 
              key={ph.id || `l-${pIdx}`} 
              className={`footpoint-photo-item ${ph.id === draggedPhotoId ? "dragging" : ""} ${ph.id === dragOverPhotoId ? "drag-over" : ""}`}
              draggable={isEditMode}
              onDragStart={isEditMode && onPhotoDragStart ? (e) => onPhotoDragStart(idx, ph) : undefined}
              onDragOver={isEditMode && onPhotoDragOver ? (e) => onPhotoDragOver(e, idx, ph) : undefined}
              onDrop={isEditMode && onPhotoDrop ? (e) => onPhotoDrop(idx, ph) : undefined}
              onDragEnd={isEditMode && onPhotoDragEnd ? onPhotoDragEnd : undefined}
              onDragLeave={isEditMode && onPhotoDragLeave ? onPhotoDragLeave : undefined}
            >
              <img src={ph.url || ph.dataUrl} alt="" onClick={!isEditMode ? () => { if (onPhotoClick) onPhotoClick(ph.url || ph.dataUrl); else window.open(ph.url || ph.dataUrl, "_blank"); } : undefined} style={{ cursor: !isEditMode ? "zoom-in" : "grab" }} />
              {isEditMode && onRemovePhoto && (
                <button type="button" className="photo-remove-btn" onClick={() => onRemovePhoto(idx, ph.id)}>✕</button>
              )}
            </div>
          ))}
        </div>
      )}
      {portraits.length > 0 && (
        <div className="footpoint-photo-grid layout-portrait" style={{ marginTop: landscapes.length > 0 ? "10px" : "0" }}>
          {portraits.map((ph, pIdx) => {
            const isLastTwo = isPortraitStretch && (pIdx >= portraits.length - 2);
            return (
              <div 
                key={ph.id || `p-${pIdx}`} 
                className={`footpoint-photo-item ${isLastTwo ? "portrait-stretch-50" : ""} ${ph.id === draggedPhotoId ? "dragging" : ""} ${ph.id === dragOverPhotoId ? "drag-over" : ""}`}
                draggable={isEditMode}
                onDragStart={isEditMode && onPhotoDragStart ? (e) => onPhotoDragStart(idx, ph) : undefined}
                onDragOver={isEditMode && onPhotoDragOver ? (e) => onPhotoDragOver(e, idx, ph) : undefined}
                onDrop={isEditMode && onPhotoDrop ? (e) => onPhotoDrop(idx, ph) : undefined}
                onDragEnd={isEditMode && onPhotoDragEnd ? onPhotoDragEnd : undefined}
                onDragLeave={isEditMode && onPhotoDragLeave ? onPhotoDragLeave : undefined}
              >
                <img src={ph.url || ph.dataUrl} alt="" onClick={!isEditMode ? () => { if (onPhotoClick) onPhotoClick(ph.url || ph.dataUrl); else window.open(ph.url || ph.dataUrl, "_blank"); } : undefined} style={{ cursor: !isEditMode ? "zoom-in" : "grab" }} />
                {isEditMode && onRemovePhoto && (
                  <button type="button" className="photo-remove-btn" onClick={() => onRemovePhoto(idx, ph.id)}>✕</button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const getNoteStats = (note) => {
  let photoCount = 0;
  let wordCount = 0;
  
  (note.addresses || []).forEach((addr) => {
    if (addr.photos && addr.photos.length > 0) {
      photoCount += addr.photos.length;
    } else if (addr.image) {
      photoCount += 1;
    }
    
    const text = addr.text || "";
    if (text.trim()) {
      const cnMatches = text.match(/[\u4e00-\u9fa5]/g);
      const cnCount = cnMatches ? cnMatches.length : 0;
      
      const nonCnText = text.replace(/[\u4e00-\u9fa5]/g, " ");
      const enWords = nonCnText.trim().split(/\s+/).filter(w => w.length > 0);
      const enCount = enWords.length;
      
      wordCount += (cnCount + enCount);
    }
  });
  
  return { photoCount, wordCount };
};

export default App;
