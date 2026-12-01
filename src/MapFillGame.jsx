import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Play,
  RotateCcw,
  Flag,
  Trophy,
  Clock,
  Check,
  Sparkles,
  ZoomIn,
  ZoomOut,
  Compass,
  MapPin,
  X,
  ChevronRight,
  ChevronDown,
  ListFilter,
  Search,
  AlertCircle,
  Share2,
  User,
  Calendar,
  Zap,
  Award,
  CheckCircle2,
  Globe2,
  Home,
  Eye,
  AlertTriangle,
  Map as MapIcon,
} from "lucide-react";
import chinaGameData from "./data/chinaPrefecturesGameData.json";
import worldGameData from "./data/worldCountriesGameData.json";
import provinceGameData from "./data/chinaProvincesGameData.json";
import { supabase } from "./lib/supabase";

// 七大地理大区排序与色彩 (中国地图)
const CHINA_REGION_CONFIG = [
  { name: "全部", key: "all" },
  { name: "华东", key: "华东", color: "#2563eb" },
  { name: "华北", key: "华北", color: "#059669" },
  { name: "华中", key: "华中", color: "#d97706" },
  { name: "华南", key: "华南", color: "#dc2626" },
  { name: "西南", key: "西南", color: "#7c3aed" },
  { name: "西北", key: "西北", color: "#0891b2" },
  { name: "东北", key: "东北", color: "#4f46e5" },
];

// 六大洲分类 (全球地图)
const WORLD_CONTINENT_CONFIG = [
  { name: "全部", key: "all" },
  { name: "亚洲", key: "亚洲", color: "#e11d48" },
  { name: "欧洲", key: "欧洲", color: "#2563eb" },
  { name: "非洲", key: "非洲", color: "#d97706" },
  { name: "北美洲", key: "北美洲", color: "#059669" },
  { name: "南美洲", key: "南美洲", color: "#7c3aed" },
  { name: "大洋洲", key: "大洋洲", color: "#0891b2" },
];

// 初始高光荣誉榜设为空数组（杜绝任何测试假数据）
const INITIAL_CHINA_LEADERBOARD = [];
const INITIAL_PROVINCE_LEADERBOARD = [];
const INITIAL_WORLD_LEADERBOARD = [];

// 判定是否属于旧的测试/虚拟记录（彻底剔除测试假数据）
const MOCK_IDS = new Set([
  "record-1",
  "record-2",
  "record-3",
  "record-4",
  "record-5",
  "world-rec-1",
  "world-rec-2",
  "world-rec-3",
  "world-rec-4",
  "world-rec-5",
]);
const MOCK_NAMES = new Set([
  "Tang & Xiao",
  "华夏游侠",
  "地理博主阿杰",
  "行者无疆",
  "山海漫步",
  "GlobeTrotter",
  "联合国巡礼者",
  "Atlas Walker",
  "五洲远航",
  "极地星辰",
  "test",
  "test-player",
  "test-deleted",
]);

function isMockRecord(entry) {
  if (!entry) return true;
  const id = String(entry.id || "");
  if (MOCK_IDS.has(id)) return true;
  if (
    id.startsWith("test-") ||
    id.startsWith("record-") ||
    id.startsWith("world-rec-") ||
    id.startsWith("province-rec-") ||
    id.includes("test")
  ) {
    return true;
  }
  const name = String(entry.playerName || entry.player_name || "").trim();
  if (MOCK_NAMES.has(name) || name.toLowerCase().startsWith("test")) {
    return true;
  }
  return false;
}

// 评级称号计算函数
function getRatingTitle(count, mode = "china") {
  if (mode === "province") {
    if (count >= 34) return "🏆 九州一统 · 华夏活地图";
    if (count >= 30) return "🎖️ 神级巡抚 · 行走大英豪";
    if (count >= 24) return "🌟 华夏探险家 · 博闻强识";
    if (count >= 15) return "🧭 进阶旅人 · 见多识广";
    if (count >= 6) return "🎒 启程行者 · 渐入佳境";
    return "🌱 初出茅庐 · 继续探索";
  } else if (mode === "world" || mode === true) {
    if (count >= 197) return "🏆 万国通鉴 · 全球地理大师";
    if (count >= 160) return "🎖️ 神级巡礼 · 行走联合国";
    if (count >= 120) return "🌟 环球探险家 · 渊博学识";
    if (count >= 60) return "🧭 进阶行者 · 见多识广";
    if (count >= 25) return "🎒 启程旅人 · 渐入佳境";
    return "🌱 初识世界 · 继续探索";
  } else {
    if (count >= 389) return "🏆 九州至尊 · 华夏活地图";
    if (count >= 300) return "🎖️ 神级巡抚 · 行走大英豪";
    if (count >= 200) return "🌟 华夏探险家 · 博闻强识";
    if (count >= 100) return "🧭 进阶旅人 · 见多识广";
    if (count >= 40) return "🎒 启程行者 · 渐入佳境";
    return "🌱 初出茅庐 · 继续探索";
  }
}

// 全局排行榜去重与清洗（以云端真实战绩为唯一准则，消除跨设备/本地旧缓存不同步产生的重复项）
function deduplicateLeaderboard(list = []) {
  if (!Array.isArray(list)) return [];
  const seenNormIds = new Set();
  const seenFingerprints = new Set();
  const result = [];

  for (const item of list) {
    if (!item || isMockRecord(item)) continue;
    const score = Number(item.score);
    if (!Number.isFinite(score) || score <= 0) continue;

    // 统一去除前缀后的基础 ID（例如 mapfill-china-rec-1792416724294 与 rec-1792416724294 归一化为同一种 ID）
    const rawId = String(item.id || "");
    const normId = rawId.replace(/^mapfill-(china|world|province)-/, "").trim();

    // 玩家特征指纹：玩家名 + 分数 + 用时秒数
    const normName = String(item.playerName || item.player_name || "")
      .trim()
      .toLowerCase();
    const elapsed = Math.round(Number(item.elapsedSeconds ?? item.best_dist ?? 0));
    const fingerprint = `${normName}_${score}_${elapsed}`;
    // 日期指纹（同一玩家同一天同一分钟同分数）
    const dateMinute = String(item.date || "").slice(0, 16);
    const dateFingerprint = normName && dateMinute ? `${normName}_${score}_${dateMinute}` : null;

    if (normId && seenNormIds.has(normId)) continue;
    if (fingerprint && seenFingerprints.has(fingerprint)) continue;
    if (dateFingerprint && seenFingerprints.has(dateFingerprint)) continue;

    if (normId) seenNormIds.add(normId);
    if (fingerprint) seenFingerprints.add(fingerprint);
    if (dateFingerprint) seenFingerprints.add(dateFingerprint);

    const isWorld = item.mode === "world";
    const isProv = item.mode === "province";
    result.push({
      ...item,
      id: rawId.startsWith("mapfill-") ? rawId : `mapfill-${item.mode || "china"}-${rawId}`,
      playerName: String(item.playerName || item.player_name || "").trim() || "旅行探险家",
      score,
      total: item.total || (isWorld ? 197 : (isProv ? 34 : 389)),
      elapsedSeconds: elapsed,
      apm: Math.round(Number(item.apm ?? item.avg_dist ?? 0)),
      date: item.date || new Date().toISOString(),
      title: item.title || getRatingTitle(score, item.mode),
      mode: item.mode || "china",
    });
  }

  // 严格按得分降序，同分按用时升序排序
  result.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (a.elapsedSeconds || 0) - (b.elapsedSeconds || 0);
  });

  return result;
}

// 从 Supabase 云端拉取地图填充排行榜（各设备统一从云端获取完全一致的数据）
let dedicatedMapFillTableUnavailable = false;

async function fetchCloudMapFillLeaderboards(mode = "china") {
  if (!supabase) return null;
  const isWorld = mode === "world";
  const isProv = mode === "province";
  const defaultTotal = isWorld ? 197 : (isProv ? 34 : 389);

  // 1. 尝试单独的 map_fill_leaderboards 专属表（若尚未建表返回 404/PGRST205 则缓存标记避免重复请求）
  if (!dedicatedMapFillTableUnavailable) {
    try {
      const { data: dedicated, error: dErr, status } = await supabase
        .from("map_fill_leaderboards")
        .select("*")
        .eq("mode", mode)
        .gt("score", 0)
        .order("score", { ascending: false })
        .order("elapsed_seconds", { ascending: true })
        .order("date", { ascending: false })
        .limit(2000);

      if (dErr && (status === 404 || dErr.code === "PGRST205" || dErr.code === "42P01")) {
        dedicatedMapFillTableUnavailable = true;
      }

      if (!dErr && Array.isArray(dedicated) && dedicated.length > 0) {
        const formatted = dedicated
          .filter((r) => !isMockRecord({ id: r.id, playerName: r.player_name }))
          .map((r) => ({
            id: r.id,
            playerName: r.player_name,
            score: r.score,
            total: r.total || defaultTotal,
            elapsedSeconds: r.elapsed_seconds,
            apm: r.apm,
            title: r.title || getRatingTitle(r.score, mode),
            date: r.date,
            mode: r.mode,
          }));
        return deduplicateLeaderboard(formatted);
      }
    } catch (e) {
      // 继续尝试通用表
    }
  }

  // 2. 兼容使用 travel_guess_leaderboards 表跨设备同步 (仅筛选 mapfill 前缀，避免拉取 6000 条图寻记录)
  try {
    const prefix = `mapfill-${mode}-`;
    const { data, error } = await supabase
      .from("travel_guess_leaderboards")
      .select("*")
      .like("id", `${prefix}%`)
      .gt("score", 0)
      .order("score", { ascending: false })
      .order("best_dist", { ascending: true })
      .order("date", { ascending: false })
      .limit(2000);

    if (error || !Array.isArray(data)) return null;

    const list = [];
    for (const row of data) {
      if (!row.id || !row.id.startsWith(prefix)) continue;
      if (isMockRecord({ id: row.id, playerName: row.player_name })) continue;

      const historyMeta =
        Array.isArray(row.history) && row.history[0] ? row.history[0] : {};
      list.push({
        id: row.id,
        playerName: row.player_name,
        score: row.score,
        total: historyMeta.total || defaultTotal,
        elapsedSeconds: Math.round(row.best_dist || 0),
        apm: Math.round(row.avg_dist || 0),
        title: historyMeta.title || getRatingTitle(row.score, mode),
        date: row.date,
        mode: mode,
      });
    }
    return deduplicateLeaderboard(list);
  } catch (e) {
    console.warn("fetchCloudMapFillLeaderboards error:", e);
    return null;
  }
}

// 上传战绩到 Supabase 云端
async function uploadMapFillRecordToCloud(record, mode = "china") {
  if (!supabase || !record) return;
  const isWorld = mode === "world";
  const isProv = mode === "province";
  const defaultTotal = isWorld ? 197 : (isProv ? 34 : 389);
  const rowId =
    record.id && record.id.startsWith("mapfill-")
      ? record.id
      : `mapfill-${mode}-${record.id || Date.now()}`;

  // 1. 尝试写入专属表
  try {
    const payload = {
      id: rowId,
      mode: mode,
      player_name: (record.playerName || "").trim() || "旅行探险家",
      score: record.score,
      total: record.total || defaultTotal,
      elapsed_seconds: record.elapsedSeconds || 0,
      apm: record.apm || 0,
      title: record.title || getRatingTitle(record.score, mode),
      date: record.date || new Date().toISOString(),
    };
    const { error: dErr } = await supabase
      .from("map_fill_leaderboards")
      .upsert(payload);
    if (!dErr) return;
  } catch (e) {
    // 回退到通用表
  }

  // 2. 兼容写入 travel_guess_leaderboards
  try {
    const category = isWorld ? "global" : (isProv ? "province" : "domestic");
    const payload = {
      id: rowId,
      category: category,
      player_name: (record.playerName || "").trim() || "旅行探险家",
      score: record.score,
      date: record.date || new Date().toISOString(),
      best_dist: record.elapsedSeconds || 0,
      avg_dist: record.apm || 0,
      history: [
        {
          game: "mapfill",
          mode: mode,
          total: record.total || defaultTotal,
          title: record.title || getRatingTitle(record.score, mode),
        },
      ],
    };
    const { error: insErr } = await supabase
      .from("travel_guess_leaderboards")
      .upsert(payload);
    if (insErr) {
      console.warn("uploadMapFillRecordToCloud fallback insert err:", insErr);
    }
  } catch (e) {
    console.warn("uploadMapFillRecordToCloud error:", e);
  }
}

function MapFillGame() {
  // 模式选择：全球地图 ('world') / 中国地图 ('china') / 省级地图 ('province')
  const [activeMapMode, setActiveMapMode] = useState("world");
  const isWorldMode = activeMapMode === "world";
  const isProvinceMode = activeMapMode === "province";
  const isChinaPrefectureMode = activeMapMode === "china";

  // 当前激活的数据源 (中国 389 单元 / 全球 197 国 / 省级 34 单元)
  const currentData = isWorldMode
    ? worldGameData
    : isProvinceMode
    ? provinceGameData
    : chinaGameData;
  const { metadata, items, aliasMap } = currentData;
  const totalCount = metadata.totalCount || items.length;

  // 玩家昵称
  const [playerName, setPlayerName] = useState(() => {
    try {
      return (
        localStorage.getItem("map_fill_player_name") ||
        localStorage.getItem("geoguessr_player_name") ||
        "旅行探险家"
      );
    } catch {
      return "旅行探险家";
    }
  });

  // 中国地图排行榜（以云端真实战绩为准，本地缓存自动清洗去重）
  const [chinaLeaderboard, setChinaLeaderboard] = useState(() => {
    try {
      const saved = localStorage.getItem("china_map_fill_leaderboard");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const clean = deduplicateLeaderboard(parsed);
          try {
            localStorage.setItem("china_map_fill_leaderboard", JSON.stringify(clean));
          } catch (e) {}
          return clean;
        }
      }
    } catch (e) {
      console.warn("Failed to load china map fill leaderboard:", e);
    }
    return INITIAL_CHINA_LEADERBOARD;
  });

  // 省级地图排行榜（以云端真实战绩为准，本地缓存自动清洗去重）
  const [provinceLeaderboard, setProvinceLeaderboard] = useState(() => {
    try {
      const saved = localStorage.getItem("province_map_fill_leaderboard");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const clean = deduplicateLeaderboard(parsed);
          try {
            localStorage.setItem("province_map_fill_leaderboard", JSON.stringify(clean));
          } catch (e) {}
          return clean;
        }
      }
    } catch (e) {
      console.warn("Failed to load province map fill leaderboard:", e);
    }
    return INITIAL_PROVINCE_LEADERBOARD;
  });

  // 全球地图排行榜（以云端真实战绩为准，本地缓存自动清洗去重）
  const [worldLeaderboard, setWorldLeaderboard] = useState(() => {
    try {
      const saved = localStorage.getItem("world_map_fill_leaderboard");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const clean = deduplicateLeaderboard(parsed);
          try {
            localStorage.setItem("world_map_fill_leaderboard", JSON.stringify(clean));
          } catch (e) {}
          return clean;
        }
      }
    } catch (e) {
      console.warn("Failed to load world map fill leaderboard:", e);
    }
    return INITIAL_WORLD_LEADERBOARD;
  });

  const leaderboard = isWorldMode
    ? worldLeaderboard
    : isProvinceMode
    ? provinceLeaderboard
    : chinaLeaderboard;

  // 核心游戏状态：'idle' (初始主界面/欢迎页) | 'playing' (答题中) | 'surrendered' (交卷揭晓) | 'completed' (完美通关)
  const [gameState, setGameState] = useState("idle");
  const [guessedIds, setGuessedIds] = useState(new Set());
  const [inputVal, setInputVal] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [lastGuessedCity, setLastGuessedCity] = useState(null);
  const [toast, setToast] = useState(null);

  // 界面状态
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false);
  const [activeRegionTab, setActiveRegionTab] = useState("all");
  const [hoveredCity, setHoveredCity] = useState(null);
  const [showResultModal, setShowResultModal] = useState(false);
  const [surrenderModalOpen, setSurrenderModalOpen] = useState(false);
  const [latestRecordInfo, setLatestRecordInfo] = useState(null);

  // SVG 地图平移与缩放 (Pan & Zoom)
  const [zoom, setZoom] = useState({ scale: 1, x: 0, y: 0 });
  const zoomRef = useRef({ scale: 1, x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, startX: 0, startY: 0 });

  const mapSvgContainerRef = useRef(null);
  const svgRef = useRef(null);
  const svgGroupRef = useRef(null);
  const inputRef = useRef(null);
  const timerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const focusTimerRef = useRef(null);
  const syncStateTimerRef = useRef(null);
  const activeDragCleanupRef = useRef(null);
  const pinchStateRef = useRef(null);
  const isComposingRef = useRef(false);

  const chinaBoardRef = useRef(chinaLeaderboard);
  const provinceBoardRef = useRef(provinceLeaderboard);
  const worldBoardRef = useRef(worldLeaderboard);
  chinaBoardRef.current = chinaLeaderboard;
  provinceBoardRef.current = provinceLeaderboard;
  worldBoardRef.current = worldLeaderboard;

  // 组件卸载清理所有定时器与活跃拖拽监听
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      if (syncStateTimerRef.current) clearTimeout(syncStateTimerRef.current);
      if (activeDragCleanupRef.current) {
        activeDragCleanupRef.current();
        activeDragCleanupRef.current = null;
      }
    };
  }, []);

  // 同步 zoom 到 ref 并更新 DOM 节点属性
  useEffect(() => {
    zoomRef.current = zoom;
    if (svgGroupRef.current) {
      svgGroupRef.current.setAttribute(
        "transform",
        `translate(${zoom.x}, ${zoom.y}) scale(${zoom.scale})`
      );
    }
  }, [zoom]);

  // 修改玩家名（输入中允许清空与空格，失焦时归整默认值）
  const handlePlayerNameChange = (newName) => {
    setPlayerName(newName);
    const trimmed = (newName || "").trim();
    if (trimmed) {
      try {
        localStorage.setItem("map_fill_player_name", trimmed);
      } catch (e) {
        console.warn(e);
      }
    }
  };

  const handlePlayerNameBlur = () => {
    const trimmed = (playerName || "").trim() || "旅行探险家";
    if (trimmed !== playerName) setPlayerName(trimmed);
    try {
      localStorage.setItem("map_fill_player_name", trimmed);
    } catch (e) {
      console.warn(e);
    }
  };

  // 预计算别名条目用于检测前缀冲突（如 几内亚 -> 几内亚比绍, 印度 -> 印度尼西亚, 嘉义 -> 嘉义县）
  const aliasEntries = useMemo(() => Object.entries(aliasMap || {}), [aliasMap]);

  // 快速查找 Map
  const cityById = useMemo(() => {
    const map = new Map();
    items.forEach((item) => map.set(item.id, item));
    return map;
  }, [items]);

  // 按省份和区域对中国城市进行归类分组
  const regionGrouped = useMemo(() => {
    if (isWorldMode || isProvinceMode) return {};
    const regions = {};
    CHINA_REGION_CONFIG.slice(1).forEach((r) => {
      regions[r.name] = { count: 0, guessed: 0, provinces: {} };
    });

    chinaGameData.items.forEach((item) => {
      const reg = item.region || "其他";
      const prov = item.province || "其他";
      if (!regions[reg]) {
        regions[reg] = { count: 0, guessed: 0, provinces: {} };
      }
      regions[reg].count++;
      if (isChinaPrefectureMode && guessedIds.has(item.id)) {
        regions[reg].guessed++;
      }

      if (!regions[reg].provinces[prov]) {
        regions[reg].provinces[prov] = [];
      }
      regions[reg].provinces[prov].push(item);
    });

    return regions;
  }, [isWorldMode, isProvinceMode, isChinaPrefectureMode, guessedIds]);

  // 按区域对中国 34 个省份进行归类分组
  const provinceGrouped = useMemo(() => {
    if (!isProvinceMode) return {};
    const regions = {};
    CHINA_REGION_CONFIG.slice(1).forEach((r) => {
      regions[r.name] = { count: 0, guessed: 0, items: [] };
    });

    provinceGameData.items.forEach((item) => {
      const reg = item.region || "其他";
      if (!regions[reg]) {
        regions[reg] = { count: 0, guessed: 0, items: [] };
      }
      regions[reg].count++;
      if (isProvinceMode && guessedIds.has(item.id)) {
        regions[reg].guessed++;
      }
      regions[reg].items.push(item);
    });

    return regions;
  }, [isProvinceMode, guessedIds]);

  // 按大洲对世界国家进行归类分组
  const worldGrouped = useMemo(() => {
    if (!isWorldMode) return {};
    const continents = {};
    WORLD_CONTINENT_CONFIG.slice(1).forEach((c) => {
      continents[c.name] = { count: 0, guessed: 0, items: [] };
    });

    worldGameData.items.forEach((item) => {
      const cont = item.continent || "其他";
      if (!continents[cont]) {
        continents[cont] = { count: 0, guessed: 0, items: [] };
      }
      continents[cont].count++;
      if (isWorldMode && guessedIds.has(item.id)) {
        continents[cont].guessed++;
      }
      continents[cont].items.push(item);
    });

    return continents;
  }, [isWorldMode, guessedIds]);

  // 浮动轻提示
  const showToast = useCallback((msg, type = "info") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ msg, type });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 2200);
  }, []);

  // 计时器控制
  useEffect(() => {
    if (gameState === "playing") {
      timerRef.current = setInterval(() => {
        setElapsedSeconds((sec) => sec + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [gameState]);

  // 初始化从云端拉取真实权威排行榜（以云端为绝对准则，各设备展示完全统一，不回传本地残留数据）
  useEffect(() => {
    let isMounted = true;
    async function syncCloudLeaderboards() {
      // 1. 同步中国地图排行榜
      const cloudChina = await fetchCloudMapFillLeaderboards("china");
      if (isMounted && Array.isArray(cloudChina)) {
        const clean = deduplicateLeaderboard(cloudChina);
        setChinaLeaderboard(clean);
        try {
          localStorage.setItem(
            "china_map_fill_leaderboard",
            JSON.stringify(clean)
          );
        } catch (e) {
          console.warn(e);
        }
      }

      // 2. 同步省级地图排行榜
      const cloudProvince = await fetchCloudMapFillLeaderboards("province");
      if (isMounted && Array.isArray(cloudProvince)) {
        const clean = deduplicateLeaderboard(cloudProvince);
        setProvinceLeaderboard(clean);
        try {
          localStorage.setItem(
            "province_map_fill_leaderboard",
            JSON.stringify(clean)
          );
        } catch (e) {
          console.warn(e);
        }
      }

      // 3. 同步世界地图排行榜
      const cloudWorld = await fetchCloudMapFillLeaderboards("world");
      if (isMounted && Array.isArray(cloudWorld)) {
        const clean = deduplicateLeaderboard(cloudWorld);
        setWorldLeaderboard(clean);
        try {
          localStorage.setItem(
            "world_map_fill_leaderboard",
            JSON.stringify(clean)
          );
        } catch (e) {
          console.warn(e);
        }
      }
    }

    syncCloudLeaderboards();
    return () => {
      isMounted = false;
    };
  }, []);

  // 打开排行榜弹窗时重新拉取最新云端排行（保证各设备所见绝对统一）
  useEffect(() => {
    if (!isLeaderboardOpen) return;
    let isMounted = true;
    const mode = activeMapMode;
    fetchCloudMapFillLeaderboards(mode).then((cloudData) => {
      if (isMounted && Array.isArray(cloudData)) {
        const clean = deduplicateLeaderboard(cloudData);
        if (mode === "world") {
          setWorldLeaderboard(clean);
          try {
            localStorage.setItem(
              "world_map_fill_leaderboard",
              JSON.stringify(clean)
            );
          } catch (e) {}
        } else if (mode === "province") {
          setProvinceLeaderboard(clean);
          try {
            localStorage.setItem(
              "province_map_fill_leaderboard",
              JSON.stringify(clean)
            );
          } catch (e) {}
        } else {
          setChinaLeaderboard(clean);
          try {
            localStorage.setItem(
              "china_map_fill_leaderboard",
              JSON.stringify(clean)
            );
          } catch (e) {}
        }
      }
    });
    return () => {
      isMounted = false;
    };
  }, [isLeaderboardOpen, activeMapMode]);

  // 保存成绩至荣誉排行榜（本地即时乐观更新 + 实时持久化至 Supabase 云端跨设备共享）
  const recordToLeaderboard = useCallback(
    (count, seconds) => {
      if (count <= 0) return;
      const minutes = Math.max(seconds / 60, 0.1);
      const apm = Math.round(count / minutes);
      const mode = activeMapMode;
      const newEntry = {
        id: `mapfill-${mode}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        playerName: (playerName || "").trim() || "旅行探险家",
        score: count,
        total: totalCount,
        elapsedSeconds: seconds,
        apm,
        date: new Date().toISOString(),
        title: getRatingTitle(count, mode),
        mode,
      };

      // 即时计算本地排位以供战报弹窗展示（通过 ref 读取最新榜单避免闭包过期）
      const currentBoard =
        mode === "world"
          ? worldBoardRef.current
          : mode === "province"
          ? provinceBoardRef.current
          : chinaBoardRef.current;
      const initialClean = deduplicateLeaderboard([newEntry, ...currentBoard]);
      const initialRank = initialClean.findIndex((r) => r.id === newEntry.id) + 1;
      setLatestRecordInfo({
        id: newEntry.id,
        rank: initialRank > 0 ? initialRank : 1,
        total: initialClean.length,
        score: count,
        mode,
      });

      if (mode === "world") {
        setWorldLeaderboard((prev) => {
          const clean = deduplicateLeaderboard([newEntry, ...prev]);
          try {
            localStorage.setItem(
              "world_map_fill_leaderboard",
              JSON.stringify(clean)
            );
          } catch (e) {
            console.warn("Failed to persist world leaderboard:", e);
          }
          return clean;
        });
      } else if (mode === "province") {
        setProvinceLeaderboard((prev) => {
          const clean = deduplicateLeaderboard([newEntry, ...prev]);
          try {
            localStorage.setItem(
              "province_map_fill_leaderboard",
              JSON.stringify(clean)
            );
          } catch (e) {
            console.warn("Failed to persist province leaderboard:", e);
          }
          return clean;
        });
      } else {
        setChinaLeaderboard((prev) => {
          const clean = deduplicateLeaderboard([newEntry, ...prev]);
          try {
            localStorage.setItem(
              "china_map_fill_leaderboard",
              JSON.stringify(clean)
            );
          } catch (e) {
            console.warn("Failed to persist china leaderboard:", e);
          }
          return clean;
        });
      }

      // 实时上传至 Supabase 云端数据库，完成后拉取权威列表保持各端 100% 同步
      uploadMapFillRecordToCloud(newEntry, mode)
        .then(() => fetchCloudMapFillLeaderboards(mode))
        .then((latestCloud) => {
          if (Array.isArray(latestCloud)) {
            const clean = deduplicateLeaderboard(latestCloud);
            const cloudRank = clean.findIndex((r) => r.id === newEntry.id) + 1;
            if (cloudRank > 0) {
              setLatestRecordInfo({
                id: newEntry.id,
                rank: cloudRank,
                total: clean.length,
                score: count,
                mode,
              });
            }
            if (mode === "world") {
              setWorldLeaderboard(clean);
              try {
                localStorage.setItem(
                  "world_map_fill_leaderboard",
                  JSON.stringify(clean)
                );
              } catch (e) {}
            } else if (mode === "province") {
              setProvinceLeaderboard(clean);
              try {
                localStorage.setItem(
                  "province_map_fill_leaderboard",
                  JSON.stringify(clean)
                );
              } catch (e) {}
            } else {
              setChinaLeaderboard(clean);
              try {
                localStorage.setItem(
                  "china_map_fill_leaderboard",
                  JSON.stringify(clean)
                );
              } catch (e) {}
            }
          }
        })
        .catch((err) => {
          console.warn("Async uploadMapFillRecordToCloud sync failed:", err);
        });
    },
    [playerName, totalCount, activeMapMode]
  );

  // 切换地图模式 (中国地图 / 全球地图)
  const handleSwitchMode = (mode) => {
    if (mode === activeMapMode) return;
    if (gameState === "playing" && guessedIds.size > 0) {
      if (!window.confirm("当前挑战正在进行中，切换地图模式将重置当前局进度，确认切换吗？")) {
        return;
      }
    }
    setActiveMapMode(mode);
    setGameState("idle");
    setGuessedIds(new Set());
    setElapsedSeconds(0);
    setInputVal("");
    setLastGuessedCity(null);
    setShowResultModal(false);
    setSurrenderModalOpen(false);
    setLatestRecordInfo(null);
    setActiveRegionTab("all");
    setHoveredCity(null);
    handleResetZoom();
  };

  // 开始新挑战 (从主界面或重开进入答题界面，支持恢复未完成对局)
  const handleStartGame = () => {
    const unitLabel = isWorldMode ? "国家" : (isProvinceMode ? "省份" : "行政区");
    try {
      const activeKey = `map_fill_active_session_${activeMapMode}`;
      const saved = localStorage.getItem(activeKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.guessedIds) && parsed.guessedIds.length > 0) {
          const shouldResume = window.confirm(
            `检测到您有一局进行中的挑战（已点亮 ${parsed.guessedIds.length} 个${unitLabel}）！\n点击【确定】继续挑战当前对局，\n点击【取消】重新开始新一局。`
          );
          if (shouldResume) {
            setGuessedIds(new Set(parsed.guessedIds));
            setElapsedSeconds(parsed.elapsedSeconds || 0);
            setInputVal("");
            setGameState("playing");
            setShowResultModal(false);
            setZoom({ scale: 1, x: 0, y: 0 });
            if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
            focusTimerRef.current = setTimeout(() => {
              if (inputRef.current) inputRef.current.focus();
            }, 120);
            return;
          }
        }
      }
    } catch (e) {
      console.warn("Check active session error:", e);
    }

    try {
      localStorage.removeItem(`map_fill_active_session_${activeMapMode}`);
    } catch (e) {}

    setGuessedIds(new Set());
    setElapsedSeconds(0);
    setInputVal("");
    setLastGuessedCity(null);
    setGameState("playing");
    setShowResultModal(false);
    setSurrenderModalOpen(false);
    setZoom({ scale: 1, x: 0, y: 0 });
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    focusTimerRef.current = setTimeout(() => {
      if (inputRef.current) inputRef.current.focus();
    }, 120);
  };

  // 返回主界面 (退出当前挑战，保护玩家答题成果)
  const handleReturnToLobby = () => {
    const unitLabel = isWorldMode ? "国家" : (isProvinceMode ? "省份" : "行政区");
    if (gameState === "playing") {
      if (guessedIds.size > 0) {
        const shouldSave = window.confirm(
          `当前挑战已答对 ${guessedIds.size} 个${unitLabel}！\n点击【确定】保存当前战绩并结算上榜，\n点击【取消】留在当前对局继续答题。`
        );
        if (shouldSave) {
          recordToLeaderboard(guessedIds.size, elapsedSeconds);
          try {
            localStorage.removeItem(`map_fill_active_session_${activeMapMode}`);
          } catch (e) {}
        } else {
          return;
        }
      } else {
        if (!window.confirm("当前挑战正在进行中，确定要退出并返回主界面吗？")) {
          return;
        }
      }
    }
    setGameState("idle");
    setGuessedIds(new Set());
    setElapsedSeconds(0);
    setInputVal("");
    setLastGuessedCity(null);
    setShowResultModal(false);
    setZoom({ scale: 1, x: 0, y: 0 });
  };

  // 结束挑战并交卷揭晓（打开地图中心精致确认浮窗，告别网页顶栏原始弹框）
  const handleSurrender = () => {
    if (gameState !== "playing") return;
    setSurrenderModalOpen(true);
  };

  // 执行最终交卷与复盘揭晓
  const executeSurrender = () => {
    const unitLabel = isWorldMode ? "国家" : (isProvinceMode ? "省份" : "行政区");
    setGameState("surrendered");
    setShowResultModal(true);
    recordToLeaderboard(guessedIds.size, elapsedSeconds);
    try {
      localStorage.removeItem(`map_fill_active_session_${activeMapMode}`);
    } catch (e) {}
    showToast(
      `已揭晓全图未填${unitLabel}，可在地图中自由复盘探索！`,
      "warning"
    );
  };

  // 重新开始当前局
  const handleRestart = () => {
    if (window.confirm("确定要重新开始一局吗？当前进度将重置。")) {
      try {
        localStorage.removeItem(`map_fill_active_session_${activeMapMode}`);
      } catch (e) {}
      handleStartGame();
    }
  };

  // 判断当前输入是否存在更长的尚未填出的地名别名（防止 几内亚/几内亚比绍、印度/印度尼西亚、嘉义/嘉义县 等前缀截断）
  const hasLongerUnguessedExtension = useCallback(
    (normalizedInput, matchedId) => {
      if (!normalizedInput) return false;
      for (const [alias, targetId] of aliasEntries) {
        if (
          targetId !== matchedId &&
          !guessedIds.has(targetId) &&
          alias.length > normalizedInput.length &&
          alias.startsWith(normalizedInput)
        ) {
          return true;
        }
      }
      return false;
    },
    [aliasEntries, guessedIds]
  );

  // 执行命中判定（allowAmbiguous = true 表示用户主动按回车确认较短前缀地名）
  const evaluateInputMatch = useCallback(
    (rawVal, allowAmbiguous = false) => {
      if (gameState !== "playing") return false;
      const trimmed = (rawVal || "").trim().toLowerCase();
      if (!trimmed) return false;

      const matchedId = aliasMap[trimmed];
      if (!matchedId) return false;

      // 若还有以当前词为前缀的更长未填地名且用户未按回车确认，暂不清空输入框，继续等待输入
      if (!allowAmbiguous && hasLongerUnguessedExtension(trimmed, matchedId)) {
        return false;
      }

      if (guessedIds.has(matchedId)) {
        const item = cityById.get(matchedId);
        showToast(`「${item ? item.fullName || item.name : matchedId}」之前已经填过啦！`, "warning");
        setInputVal("");
        return true;
      }

      // 命中新行政区 / 省份 / 国家！
      const targetItem = cityById.get(matchedId);
      const nextSet = new Set(guessedIds);
      nextSet.add(matchedId);
      setGuessedIds(nextSet);
      setLastGuessedCity(targetItem);
      setInputVal(""); // 极速清空输入框，支持无阻打字连击

      // 实时防丢缓存，防止意外刷新或浏览器关闭导致进度丢失
      try {
        const session = {
          mode: activeMapMode,
          guessedIds: Array.from(nextSet),
          elapsedSeconds,
          savedAt: Date.now(),
        };
        localStorage.setItem(`map_fill_active_session_${activeMapMode}`, JSON.stringify(session));
      } catch (err) {}

      showToast(
        isWorldMode
          ? `🎯 成功点亮：${targetItem.name} (${targetItem.continent})`
          : isProvinceMode
          ? `🎯 成功点亮：${targetItem.fullName} (${targetItem.region} · 简称:${targetItem.abbr})`
          : `🎯 成功点亮：${targetItem.name} (${targetItem.province})`,
        "success"
      );

      // 达成 100% 完美通关
      if (nextSet.size === totalCount) {
        setGameState("completed");
        setShowResultModal(true);
        recordToLeaderboard(totalCount, elapsedSeconds);
        try {
          localStorage.removeItem(`map_fill_active_session_${activeMapMode}`);
        } catch (e) {}
        showToast(
          isWorldMode
            ? "🎉 恭喜！你已完整点亮全球全部 197 个国家与地区！"
            : isProvinceMode
            ? "🎉 恭喜！你已完整点亮中国全部 34 个省级行政区！"
            : "🎉 恭喜！你已完整点亮中国全部 389 个行政区！",
          "success"
        );
      }
      return true;
    },
    [
      gameState,
      aliasMap,
      hasLongerUnguessedExtension,
      guessedIds,
      cityById,
      showToast,
      activeMapMode,
      elapsedSeconds,
      isWorldMode,
      isProvinceMode,
      totalCount,
      recordToLeaderboard,
    ]
  );

  // 当前输入是否恰好命中一个短前缀地名（按回车即可直接点亮，或继续输入完整长地名）
  const pendingAmbiguousMatch = useMemo(() => {
    if (gameState !== "playing") return null;
    const trimmed = (inputVal || "").trim().toLowerCase();
    if (!trimmed) return null;
    const matchedId = aliasMap[trimmed];
    if (!matchedId || guessedIds.has(matchedId)) return null;
    if (!hasLongerUnguessedExtension(trimmed, matchedId)) return null;
    return cityById.get(matchedId) || null;
  }, [gameState, inputVal, aliasMap, guessedIds, hasLongerUnguessedExtension, cityById]);

  // 输入监听与命中判定（无歧义时 0 延迟秒清；存在更长前缀词时保留输入，支持继续打字或回车提交）
  const handleInputChange = (e) => {
    const val = e.target.value;
    setInputVal(val);
    if (isComposingRef.current) return;
    evaluateInputMatch(val, false);
  };

  const handleInputKeyDown = (e) => {
    if (e.key === "Enter" && !isComposingRef.current) {
      e.preventDefault();
      evaluateInputMatch(inputVal, true);
    }
  };

  // =========================================================================
  // 精准以鼠标光标为中心的等比丝滑缩放引擎 (Zoom to Mouse Position + 触屏双指缩放)
  // =========================================================================
  useEffect(() => {
    const container = mapSvgContainerRef.current;
    if (!container) return undefined;

    const onWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();

      const svg = svgRef.current;
      if (!svg) return;

      const ctm = svg.getScreenCTM();
      if (!ctm) return;

      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const svgP = pt.matrixTransform(ctm.inverse());

      // 计算平滑指数缩放倍率：支持鼠标滚轮与高精度触控板
      const zoomDelta = -e.deltaY * 0.0022;
      const zoomFactor = Math.min(Math.max(Math.exp(zoomDelta), 0.72), 1.38);

      const current = zoomRef.current;
      const newScale = Math.min(Math.max(current.scale * zoomFactor, 0.6), 12);

      // 以光标在 SVG 用户视口坐标系中的实际几何点为锚点
      const newX = svgP.x - (svgP.x - current.x) * (newScale / current.scale);
      const newY = svgP.y - (svgP.y - current.y) * (newScale / current.scale);

      zoomRef.current = { scale: newScale, x: newX, y: newY };

      // 120 FPS 绕过 React 直接硬件加速更新
      if (svgGroupRef.current) {
        svgGroupRef.current.setAttribute(
          "transform",
          `translate(${newX}, ${newY}) scale(${newScale})`
        );
      }

      if (syncStateTimerRef.current) clearTimeout(syncStateTimerRef.current);
      syncStateTimerRef.current = setTimeout(() => {
        setZoom({ scale: newScale, x: newX, y: newY });
      }, 80);
    };

    // 双指触控缩放 (Mobile Pinch-to-Zoom)
    const onTouchStart = (e) => {
      if (e.touches.length === 2) {
        const [t1, t2] = e.touches;
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        pinchStateRef.current = {
          startDist: Math.max(dist, 1),
          startMidX: midX,
          startMidY: midY,
          startTransform: { ...zoomRef.current },
        };
      }
    };

    const onTouchMove = (e) => {
      if (e.touches.length !== 2 || !pinchStateRef.current) return;
      e.preventDefault();
      const svg = svgRef.current;
      if (!svg) return;
      const ctm = svg.getScreenCTM();
      if (!ctm) return;

      const [t1, t2] = e.touches;
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;

      const { startDist, startMidX, startMidY, startTransform } = pinchStateRef.current;
      const ptStart = svg.createSVGPoint();
      ptStart.x = startMidX;
      ptStart.y = startMidY;
      const svgStart = ptStart.matrixTransform(ctm.inverse());

      const ptCur = svg.createSVGPoint();
      ptCur.x = midX;
      ptCur.y = midY;
      const svgCur = ptCur.matrixTransform(ctm.inverse());

      const ratio = dist / startDist;
      const newScale = Math.min(Math.max(startTransform.scale * ratio, 0.6), 12);
      const scaleChange = newScale / startTransform.scale;
      const newX = svgCur.x - (svgStart.x - startTransform.x) * scaleChange;
      const newY = svgCur.y - (svgStart.y - startTransform.y) * scaleChange;

      zoomRef.current = { scale: newScale, x: newX, y: newY };
      if (svgGroupRef.current) {
        svgGroupRef.current.setAttribute(
          "transform",
          `translate(${newX}, ${newY}) scale(${newScale})`
        );
      }
    };

    const onTouchEnd = (e) => {
      if (e.touches.length < 2 && pinchStateRef.current) {
        pinchStateRef.current = null;
        setZoom({ ...zoomRef.current });
      }
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("touchstart", onTouchStart, { passive: true });
    container.addEventListener("touchmove", onTouchMove, { passive: false });
    container.addEventListener("touchend", onTouchEnd, { passive: true });
    container.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("touchstart", onTouchStart);
      container.removeEventListener("touchmove", onTouchMove);
      container.removeEventListener("touchend", onTouchEnd);
      container.removeEventListener("touchcancel", onTouchEnd);
      if (syncStateTimerRef.current) clearTimeout(syncStateTimerRef.current);
    };
  }, [gameState]);

  // =========================================================================
  // 120 FPS 极速跟手拖拽漫游引擎 (Direct DOM Pan - 同时兼容鼠标与触屏单指拖拽)
  // =========================================================================
  const handlePointerDown = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest(".map-fill-view-tools")) return;
    if (pinchStateRef.current) return;
    const svg = svgRef.current;
    if (!svg) return;

    const ctm = svg.getScreenCTM();
    if (!ctm) return;

    if (activeDragCleanupRef.current) {
      activeDragCleanupRef.current();
      activeDragCleanupRef.current = null;
    }

    const activePointerId = e.pointerId;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const startSvgP = pt.matrixTransform(ctm.inverse());
    const startTransform = { ...zoomRef.current };

    isDraggingRef.current = true;
    setIsDragging(true);

    const handleWindowPointerMove = (moveEvent) => {
      if (!isDraggingRef.current || moveEvent.pointerId !== activePointerId || pinchStateRef.current) return;
      const curPt = svg.createSVGPoint();
      curPt.x = moveEvent.clientX;
      curPt.y = moveEvent.clientY;
      const curCtm = svg.getScreenCTM();
      if (!curCtm) return;
      const curSvgP = curPt.matrixTransform(curCtm.inverse());

      const dx = curSvgP.x - startSvgP.x;
      const dy = curSvgP.y - startSvgP.y;

      const nextX = startTransform.x + dx;
      const nextY = startTransform.y + dy;

      zoomRef.current.x = nextX;
      zoomRef.current.y = nextY;

      if (svgGroupRef.current) {
        svgGroupRef.current.setAttribute(
          "transform",
          `translate(${nextX}, ${nextY}) scale(${zoomRef.current.scale})`
        );
      }
    };

    const cleanupDrag = () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        setIsDragging(false);
        setZoom({ ...zoomRef.current });
      }
      window.removeEventListener("pointermove", handleWindowPointerMove);
      window.removeEventListener("pointerup", handleWindowPointerUp);
      window.removeEventListener("pointercancel", handleWindowPointerUp);
    };

    const handleWindowPointerUp = (upEvent) => {
      if (upEvent && upEvent.pointerId !== activePointerId) return;
      cleanupDrag();
      activeDragCleanupRef.current = null;
    };

    activeDragCleanupRef.current = cleanupDrag;
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerUp);
  };

  // 工具栏缩放按钮：以视口中心为基准
  const handleZoomIn = () => {
    if (syncStateTimerRef.current) clearTimeout(syncStateTimerRef.current);
    const current = zoomRef.current;
    const newScale = Math.min(current.scale * 1.3, 12);
    const cx = isWorldMode ? 400 : (isProvinceMode ? 145 : 400);
    const cy = isWorldMode ? 273.5 : (isProvinceMode ? 179.5 : 240);
    const newX = cx - (cx - current.x) * (newScale / current.scale);
    const newY = cy - (cy - current.y) * (newScale / current.scale);

    zoomRef.current = { scale: newScale, x: newX, y: newY };
    if (svgGroupRef.current) {
      svgGroupRef.current.setAttribute(
        "transform",
        `translate(${newX}, ${newY}) scale(${newScale})`
      );
    }
    setZoom({ scale: newScale, x: newX, y: newY });
  };

  const handleZoomOut = () => {
    if (syncStateTimerRef.current) clearTimeout(syncStateTimerRef.current);
    const current = zoomRef.current;
    const newScale = Math.max(current.scale * 0.76, 0.6);
    const cx = isWorldMode ? 400 : (isProvinceMode ? 145 : 400);
    const cy = isWorldMode ? 273.5 : (isProvinceMode ? 179.5 : 240);
    const newX = cx - (cx - current.x) * (newScale / current.scale);
    const newY = cy - (cy - current.y) * (newScale / current.scale);

    zoomRef.current = { scale: newScale, x: newX, y: newY };
    if (svgGroupRef.current) {
      svgGroupRef.current.setAttribute(
        "transform",
        `translate(${newX}, ${newY}) scale(${newScale})`
      );
    }
    setZoom({ scale: newScale, x: newX, y: newY });
  };

  const handleResetZoom = () => {
    if (syncStateTimerRef.current) clearTimeout(syncStateTimerRef.current);
    zoomRef.current = { scale: 1, x: 0, y: 0 };
    if (svgGroupRef.current) {
      svgGroupRef.current.setAttribute("transform", "translate(0, 0) scale(1)");
    }
    setZoom({ scale: 1, x: 0, y: 0 });
  };

  // 聚焦到指定城市 / 省份 / 国家
  const handleFocusCity = (item) => {
    if (!item || !item.bbox) return;
    if (syncStateTimerRef.current) clearTimeout(syncStateTimerRef.current);
    const defaultCx = isWorldMode ? 400 : (isProvinceMode ? 145 : 400);
    const defaultCy = isWorldMode ? 273.5 : (isProvinceMode ? 179.5 : 240);

    let targetScale = 3.5;
    if (isWorldMode) {
      const w = Math.max(item.bbox.maxX - item.bbox.minX, 4);
      const h = Math.max(item.bbox.maxY - item.bbox.minY, 4);
      const maxSpan = Math.max(w, h);
      if (maxSpan < 12) targetScale = 6.5;
      else if (maxSpan < 35) targetScale = 4.2;
      else if (maxSpan > 150) targetScale = 1.6;
      else targetScale = 2.8;
    } else if (isProvinceMode) {
      const w = Math.max(item.bbox.maxX - item.bbox.minX, 4);
      const h = Math.max(item.bbox.maxY - item.bbox.minY, 4);
      const maxSpan = Math.max(w, h);
      if (maxSpan < 30) targetScale = 4.5;
      else if (maxSpan < 80) targetScale = 2.8;
      else targetScale = 1.6;
    }

    const offsetX = defaultCx - item.bbox.cx * targetScale;
    const offsetY = defaultCy - item.bbox.cy * targetScale;
    zoomRef.current = { scale: targetScale, x: offsetX, y: offsetY };
    if (svgGroupRef.current) {
      svgGroupRef.current.setAttribute(
        "transform",
        `translate(${offsetX}, ${offsetY}) scale(${targetScale})`
      );
    }
    setZoom({
      scale: targetScale,
      x: offsetX,
      y: offsetY,
    });
  };

  // 时间格式化 MM:SS
  const formatTime = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const progressPercent = ((guessedIds.size / totalCount) * 100).toFixed(1);

  // 打字速度 (CPM / APM)
  const currentApm = useMemo(() => {
    if (elapsedSeconds <= 0) return 0;
    const mins = elapsedSeconds / 60;
    return Math.round(guessedIds.size / mins);
  }, [guessedIds.size, elapsedSeconds]);

  // 性能关键优化：矢量多边形缓存记忆，鼠标悬停时绝不引起所有路径重新 Diff 渲染！
  const renderedMapPaths = useMemo(() => {
    return items.map((item) => {
      const isGuessed = guessedIds.has(item.id);
      const isJustGuessed = lastGuessedCity?.id === item.id;
      const isMissed = gameState === "surrendered" && !isGuessed;

      let polygonClass = "map-city-polygon unfilled";
      if (isGuessed) {
        polygonClass = isJustGuessed
          ? "map-city-polygon guessed just-guessed"
          : "map-city-polygon guessed";
      } else if (isMissed) {
        polygonClass = "map-city-polygon missed";
      }

      if (isWorldMode && item.paths) {
        return (
          <g
            key={item.id}
            className={polygonClass}
            onMouseEnter={() => setHoveredCity(item)}
            onMouseLeave={() => setHoveredCity(null)}
          >
            {item.paths.map((p, idx) => (
              <path
                key={idx}
                d={p.d}
                transform={p.transform || undefined}
                className="map-country-subpath"
              />
            ))}
          </g>
        );
      }

      return (
        <path
          key={item.id}
          d={item.d}
          className={polygonClass}
          onMouseEnter={() => setHoveredCity(item)}
          onMouseLeave={() => setHoveredCity(null)}
        />
      );
    });
  }, [items, guessedIds, lastGuessedCity, gameState, isWorldMode]);

  return (
    <section
      className="travel-game-section"
      id="travel-game-section"
      aria-label={
        isWorldMode
          ? "世界地图填充小游戏"
          : isProvinceMode
          ? "省级地图填充小游戏"
          : "中国地图填充小游戏"
      }
    >
      {/* ================================================================
          1. 顶部全局标题栏与选项卡 (对标旅行图寻头部)
          ================================================================ */}
      <div className="travel-game-header-row">
        <div className="travel-game-title-group">
          <h2 className="notes-hero-title">
            <MapIcon className="notes-hero-icon" size={24} />
            <span className="game-hero-brand-text">MAP FILL</span>
            <span className="notes-title-sub">世界 / 中国 地图填充</span>
          </h2>
          <p className="travel-game-subtitle">
            <Sparkles size={16} className="game-sub-icon" />
            <span>
              {isWorldMode
                ? "盲填全球 197 个主权国家与地区。输入国名点亮地球！"
                : isProvinceMode
                ? "盲填全国 34 个省级行政区。输入省名或简称点亮华夏全境！"
                : "盲填全国 389 个地级行政区。输入地名点亮壮丽山河！"}
            </span>
          </p>
        </div>

        {/* 顶部操作群组：玩家代号 + 排行榜 + 地图分类选项卡 + 行政区名录 */}
        <div className="travel-game-header-actions">
          {/* 玩家当前名称展示胶囊 */}
          <div
            className="game-player-badge-pill"
            title="当前玩家代号 (点击可快速修改)"
            onClick={() => {
              if (gameState === "idle") {
                const el = document.getElementById("welcome-player-input");
                if (el) el.focus();
              } else {
                const newName = prompt("请输入您的玩家代号或昵称：", playerName);
                if (newName !== null && newName.trim()) {
                  handlePlayerNameChange(newName.trim());
                }
              }
            }}
          >
            <User size={13} className="player-badge-icon" />
            <span className="player-badge-name">{playerName}</span>
          </div>

          {/* 荣耀排行榜按钮 */}
          <button
            type="button"
            className="game-leaderboard-btn"
            onClick={() => setIsLeaderboardOpen(true)}
            title={
              isWorldMode
                ? "查看世界地图盲填荣耀排行榜"
                : isProvinceMode
                ? "查看省级地图盲填荣耀排行榜"
                : "查看中国地图盲填荣耀排行榜"
            }
          >
            <Trophy size={15} />
            <span>排行榜</span>
          </button>

          {/* 题库分类选项卡：对应 全球 / 中国 / 省级 */}
          <div className="travel-game-category-tabs">
            <button
              type="button"
              className={`game-tab-btn ${activeMapMode === "world" ? "active" : ""}`}
              onClick={() => handleSwitchMode("world")}
              title="全球地图盲填 (197个主权国家与地区)"
            >
              全球
            </button>
            <button
              type="button"
              className={`game-tab-btn ${activeMapMode === "china" ? "active" : ""}`}
              onClick={() => handleSwitchMode("china")}
              title="中国地图盲填 (389个地级行政区)"
            >
              中国
            </button>
            <button
              type="button"
              className={`game-tab-btn ${activeMapMode === "province" ? "active" : ""}`}
              onClick={() => handleSwitchMode("province")}
              title="省级地图盲填 (34个省级行政区)"
            >
              省级
            </button>
          </div>

          {/* 行政区 / 全球国家名录按钮 */}
          <button
            type="button"
            className={`game-roster-btn ${isDrawerOpen ? "is-active" : ""}`}
            onClick={() => setIsDrawerOpen((prev) => !prev)}
            title={
              isWorldMode
                ? "查看全球国家名录与大洲探索进度"
                : isProvinceMode
                ? "查看全国省级政区名录与分区探索进度"
                : "查看全国行政区名录与分区探索进度"
            }
          >
            <ListFilter size={15} />
            <span>{isWorldMode ? "全球国家名录" : isProvinceMode ? "省级政区名录" : "行政区名录"}</span>
            <span className="btn-counter-badge">
              {guessedIds.size}/{totalCount}
            </span>
          </button>
        </div>
      </div>

      {/* 主游戏交互卡片容器：对标 TravelGuessGame 的 travel-game-card */}
      <div className="travel-game-card">
        {/* ================================================================
            2. 视图分支 A：欢迎主界面 (IDLE 状态，对标实景图寻主界面)
            ================================================================ */}
        {gameState === "idle" && (
          <div className="game-welcome-banner">
            <div className="game-welcome-content">
            <div className="game-welcome-badge">
              <Globe2 size={15} />
              <span>
                {isWorldMode
                  ? "联合国全成员国及观察员国 · 矢量盲填"
                  : isProvinceMode
                  ? "全国 34 省级行政区全域 · 矢量盲填"
                  : "全国地级行政区行政区划 · 矢量盲填"}
              </span>
            </div>
            <h3>
              {isWorldMode
                ? "欢迎来到世界地图盲填！"
                : isProvinceMode
                ? "欢迎来到省级地图盲填！"
                : "欢迎来到中国地图盲填！"}
            </h3>
            <p className="game-welcome-desc">
              {isWorldMode
                ? "考验您的全球国家地理与世界版图储备——无需回车，直接输入国家中文或官方英文名称，逐一点亮地球上 197 个国家的轮廓！"
                : isProvinceMode
                ? "考验您的中国34个省级行政区划记忆与地理储备——无需回车，直接输入省份名称或简称，点亮华夏全境！"
                : "考验您的中国全域行政区划记忆与地理储备——无需回车，直接输入地名，逐一点亮 389 个行政区轮廓，描摹壮丽山河的辽阔版图！"}
            </p>

            {/* 玩家昵称输入设置区 */}
            <div className="game-player-setup-card">
              <div className="player-setup-left">
                <div className="player-avatar-badge">
                  <User size={18} />
                </div>
                <div className="player-input-group">
                  <label htmlFor="welcome-player-input">探索者昵称 / 玩家名称</label>
                  <input
                    id="welcome-player-input"
                    type="text"
                    className="welcome-player-input"
                    placeholder="输入您的昵称 (默认: 旅行探险家)"
                    maxLength={16}
                    value={playerName}
                    onChange={(e) => handlePlayerNameChange(e.target.value)}
                    onBlur={handlePlayerNameBlur}
                  />
                </div>
              </div>
              <button
                type="button"
                className="welcome-check-leaderboard-btn"
                onClick={() => setIsLeaderboardOpen(true)}
                title="查看历史排行榜"
              >
                <Trophy size={16} />
                <span>查看排行榜</span>
              </button>
            </div>

            {/* 三大规则特色卡片 */}
            <div className="game-rules-grid">
              <div className="game-rule-item">
                <div className="rule-icon-box">1</div>
                <div>
                  <strong>
                    {isWorldMode
                      ? "输入地名点亮地图"
                      : isProvinceMode
                      ? "输入地名点亮地图"
                      : "输入地名点亮地图"}
                  </strong>
                  <p>
                    {isWorldMode
                      ? "支持简体/繁体中文名称、官方英文名称（如美国/United States、英国/United Kingdom 等），输入命中后即刻点亮。"
                      : isProvinceMode
                      ? "支持省份全称、简称的输入，输入命中后即刻点亮相应省份地图。"
                      : "输入城市名命中后系统自动识别点亮，清空输入框并保持聚焦。"}
                  </p>
                </div>
              </div>
              <div className="game-rule-item">
                <div className="rule-icon-box">2</div>
                <div>
                  <strong>光标自由缩放地图</strong>
                  <p>鼠标悬停任意位置滑动滚轮，精准以光标为锚点平滑缩放，微距观察地图细节。</p>
                </div>
              </div>
              <div className="game-rule-item">
                <div className="rule-icon-box">3</div>
                <div>
                  <strong>
                    {isWorldMode
                      ? "197 全球主权国家全覆盖"
                      : isProvinceMode
                      ? "34 省级行政区全覆盖"
                      : "389 地级行政区全覆盖"}
                  </strong>
                  <p>
                    {isWorldMode
                      ? "涵盖亚洲48国、欧洲44国、非洲54国、北美洲23国、南美洲12国、大洋洲16国，全矢量地图精细绘制。"
                      : isProvinceMode
                      ? "涵盖全国23个省、5个自治区、4个直辖市及2个特别行政区，全境地图矢量边界渲染"
                      : "涵盖全国 389 个地级市、地区、自治州、盟及省直辖县市的地图行政区划矢量轮廓。"}
                  </p>
                </div>
              </div>
            </div>

            {/* 开始挑战大按钮 */}
            <div className="game-welcome-actions">
              <button
                type="button"
                className="game-primary-btn start-btn"
                onClick={handleStartGame}
              >
                <Compass size={18} />
                以「{playerName || "旅行探险家"}」开始挑战
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          3. 视图分支 B：游戏进行中 / 结算复盘看板 (PLAYING / SURRENDERED / COMPLETED)
          ================================================================ */}
      {gameState !== "idle" && (
        <div className="map-fill-arena-wrapper">
          {/* 现代仪表盘控制栏：数据指标 + 居中极速打字胶囊 + 挑战控制 */}
          <div className="map-fill-dashboard-bar">
            {/* 左侧指标群：用时 + 进度 + 手速 */}
            <div className="map-fill-metrics-group">
              <div className="map-fill-metric-pill timer-pill" title="挑战进行用时">
                <Clock size={15} className="metric-icon timer-icon" />
                <span className="metric-value">{formatTime(elapsedSeconds)}</span>
              </div>

              <div
                className="map-fill-metric-pill progress-pill"
                title={
                  isWorldMode
                    ? "已点亮国家数量"
                    : isProvinceMode
                    ? "已点亮省级政区数量"
                    : "已点亮行政区数量"
                }
              >
                <Trophy size={15} className="metric-icon trophy-icon" />
                <span className="metric-value">
                  <strong>{guessedIds.size}</strong> / {totalCount}
                </span>
                <span className="metric-sub">({progressPercent}%)</span>
              </div>

              <div className="map-fill-metric-pill apm-pill" title="当前输入答题手速">
                <Zap size={15} className="metric-icon zap-icon" />
                <span className="metric-value">{currentApm}</span>
                <span className="metric-sub">
                  {isWorldMode ? "国/分" : isProvinceMode ? "省/分" : "市/分"}
                </span>
              </div>
            </div>

            {/* 中间核心输入胶囊 */}
            <div className="map-fill-input-box">
              <div
                className={`map-fill-input-capsule ${
                  gameState === "playing" ? "is-focused" : ""
                }`}
              >
                <Search size={18} className="input-search-icon" />
                <input
                  ref={inputRef}
                  type="text"
                  className="map-fill-main-input"
                  value={inputVal}
                  onChange={handleInputChange}
                  onKeyDown={handleInputKeyDown}
                  onCompositionStart={() => {
                    isComposingRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    isComposingRef.current = false;
                    evaluateInputMatch(e.currentTarget.value, false);
                  }}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={gameState === "surrendered" || gameState === "completed"}
                  placeholder={
                    isWorldMode
                      ? "输入国家名称，无需回车立即点亮..."
                      : isProvinceMode
                      ? "输入省份名，无需回车立即点亮..."
                      : "输入地名，无需回车立即点亮..."
                  }
                />
                {pendingAmbiguousMatch && (
                  <button
                    type="button"
                    className="input-confirm-chip"
                    onClick={() => evaluateInputMatch(inputVal, true)}
                    title="按回车确认点亮当前地名，或继续输入更长地名"
                    style={{
                      flexShrink: 0,
                      border: "1px solid rgba(16, 185, 129, 0.4)",
                      background: "rgba(16, 185, 129, 0.14)",
                      color: "#047857",
                      borderRadius: "999px",
                      padding: "2px 9px",
                      fontSize: "12px",
                      fontWeight: 700,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    ↵ {pendingAmbiguousMatch.name}
                  </button>
                )}
                {inputVal && (
                  <button
                    type="button"
                    className="input-clear-btn"
                    onClick={() => setInputVal("")}
                    title="清空输入"
                  >
                    <X size={15} />
                  </button>
                )}
                <span className="input-counter-tag">
                  {guessedIds.size} / {totalCount}
                </span>
              </div>

              {/* 全局轻提示浮标 */}
              {toast && (
                <div className={`map-fill-toast toast-${toast.type}`}>
                  {toast.type === "success" && <Sparkles size={15} />}
                  {toast.type === "warning" && <AlertCircle size={15} />}
                  {toast.type === "info" && <Compass size={15} />}
                  <span>{toast.msg}</span>
                </div>
              )}
            </div>

            {/* 右侧主行动按钮 */}
            <div className="map-fill-actions-group">
              {gameState === "playing" && (
                <>
                  <button
                    type="button"
                    className="map-fill-btn btn-danger-ghost"
                    onClick={handleSurrender}
                    title={
                      isWorldMode
                        ? "结束挑战并揭晓全图所有未填国家"
                        : isProvinceMode
                        ? "结束挑战并揭晓全图所有未填省级行政区"
                        : "结束挑战并揭晓全图所有未填行政区"
                    }
                  >
                    <Flag size={15} />
                    <span>交卷揭晓</span>
                  </button>
                  <button
                    type="button"
                    className="map-fill-btn btn-ghost"
                    onClick={handleRestart}
                    title="重新开始挑战"
                  >
                    <RotateCcw size={15} />
                  </button>
                  <button
                    type="button"
                    className="map-fill-btn btn-ghost"
                    onClick={handleReturnToLobby}
                    title="返回游戏主界面"
                  >
                    <Home size={15} />
                  </button>
                </>
              )}

              {(gameState === "surrendered" || gameState === "completed") && (
                <>
                  <button
                    type="button"
                    className="map-fill-btn btn-primary"
                    onClick={handleStartGame}
                  >
                    <RotateCcw size={16} />
                    <span>再战一局</span>
                  </button>
                  <button
                    type="button"
                    className="map-fill-btn btn-ghost"
                    onClick={handleReturnToLobby}
                    title="返回主界面"
                  >
                    <Home size={15} />
                    <span>主界面</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* 整体进度细长光条 */}
          <div className="map-fill-progress-track">
            <div
              className="map-fill-progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* 游戏主交互舞台区：注入海洋水系色调，告别灰蒙蒙，使主体立体饱满！ */}
          <div className="map-fill-stage">
            {/* 核心 SVG 矢量地图视口容器 */}
            <div
              ref={mapSvgContainerRef}
              className={`map-fill-viewport ${isDragging ? "is-dragging" : ""}`}
              onPointerDown={handlePointerDown}
            >
              {/* 地图悬浮工具箱 (放大、缩小、重置视角) */}
              <div className="map-fill-view-tools">
                <button
                  type="button"
                  className="tool-btn"
                  onClick={handleZoomIn}
                  title="放大地图"
                >
                  <ZoomIn size={18} />
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={handleZoomOut}
                  title="缩小地图"
                >
                  <ZoomOut size={18} />
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={handleResetZoom}
                  title="重置全景主体视角"
                >
                  <RotateCcw size={16} />
                </button>
              </div>

              {/* 实时光标悬停行政区/国家卡片：仅对已答出或揭晓生效，保密防作弊 */}
              {hoveredCity &&
                (guessedIds.has(hoveredCity.id) ||
                  gameState === "surrendered" ||
                  gameState === "completed") && (
                  <div className="map-fill-hover-card">
                    <div className="hover-card-title">{hoveredCity.fullName || hoveredCity.name}</div>
                    <div className="hover-card-sub">
                      {isWorldMode
                        ? hoveredCity.continent
                        : isProvinceMode
                        ? `${hoveredCity.region} · 简称:${hoveredCity.abbr} · 省会:${hoveredCity.capital}`
                        : `${hoveredCity.province} · ${hoveredCity.region}`}
                    </div>
                    <div className="hover-card-status">
                      {guessedIds.has(hoveredCity.id) ? (
                        <span className="status-unlocked">
                          <Check size={13} /> 已点亮
                        </span>
                      ) : (
                        <span className="status-missed">未答出</span>
                      )}
                    </div>
                  </div>
                )}

              {/* SVG 主画板 */}
              <svg
                ref={svgRef}
                className="map-fill-svg-canvas"
                viewBox={
                  isWorldMode
                    ? (metadata.viewBox || "0 0 800 547")
                    : isProvinceMode
                    ? (metadata.viewBox || "-110 -68 510 495")
                    : "0 -30 800 540"
                }
                strokeLinejoin="round"
                strokeLinecap="round"
              >
                <defs>
                  <linearGradient id="guessedGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#38bdf8" />
                    <stop offset="50%" stopColor="#2563eb" />
                    <stop offset="100%" stopColor="#1d4ed8" />
                  </linearGradient>
                </defs>

                {/* 可平移缩放主图层组 */}
                <g
                  ref={svgGroupRef}
                  transform={`translate(${zoom.x}, ${zoom.y}) scale(${zoom.scale})`}
                  className="map-fill-interactive-group"
                >
                  {/* 中国地级行政区宏观边框轮廓底层 */}
                  {isChinaPrefectureMode && metadata.chinaOutline && (
                    <path
                      d={metadata.chinaOutline}
                      className="map-fill-china-outline-bg"
                    />
                  )}

                  {/* 省级地图填充背景线 (海洋海岸线、国界、十段线等) */}
                  {isProvinceMode &&
                    metadata.backgroundPaths &&
                    metadata.backgroundPaths.map((bg, idx) => (
                      <path
                        key={bg.id || idx}
                        d={bg.d}
                        className={`map-fill-province-bg ${bg.type || ""}`}
                      />
                    ))}

                  {/* 世界地图背景非答题领土 (南极洲、西撒哈拉等) */}
                  {isWorldMode &&
                    metadata.backgroundPaths &&
                    metadata.backgroundPaths
                      .filter((bg) => bg.id !== "十段线")
                      .map((bg, idx) => (
                        <path
                          key={bg.id || idx}
                          d={bg.d}
                          transform={bg.transform || undefined}
                          className="map-fill-bg-territory"
                        />
                      ))}

                  {/* 矢量路径 (已使用 useMemo 缓存，悬停 0 消耗) */}
                  {renderedMapPaths}

                  {/* 顶层悬停高光轮廓线：无论与任何相邻单元共享边界，均在最上层绘制，保证 360 度绝对等宽 */}
                  {hoveredCity && (
                    <g className="map-city-hover-stroke-top">
                      {isWorldMode && hoveredCity.paths ? (
                        hoveredCity.paths.map((p, idx) => (
                          <path
                            key={idx}
                            d={p.d}
                            transform={p.transform || undefined}
                          />
                        ))
                      ) : (
                        <path d={hoveredCity.d} />
                      )}
                    </g>
                  )}
                </g>
              </svg>
            </div>

            {/* 提前交卷居中精致确认浮窗（置于地图舞台正中心，玻璃拟物设计） */}
            {surrenderModalOpen && (
              <div
                className="map-fill-confirm-overlay"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setSurrenderModalOpen(false);
                }}
              >
                <div className="map-fill-confirm-card" role="dialog" aria-modal="true">
                  <div className="confirm-card-icon-halo">
                    <Flag size={28} className="confirm-card-flag-icon" />
                  </div>
                  <h3 className="confirm-card-title">提前交卷揭晓全图？</h3>
                  <p className="confirm-card-subtitle">
                    当前对局已点亮 <strong>{guessedIds.size}</strong> / {totalCount} 个{isWorldMode ? "国家" : isProvinceMode ? "省级行政区" : "地级行政区"}
                  </p>
                  <div className="confirm-progress-pill">
                    <div
                      className="confirm-progress-pill-fill"
                      style={{ width: `${progressPercent}%` }}
                    />
                    <span className="confirm-progress-pill-label">
                      探索完成度 {progressPercent}%
                    </span>
                  </div>
                  <div className="confirm-notice-box">
                    <div className="confirm-notice-item">
                      <Trophy size={14} className="notice-icon-gold" />
                      <span>成绩自动结算：已点亮战绩将即刻归档并核对排行榜</span>
                    </div>
                    <div className="confirm-notice-item">
                      <Eye size={14} className="notice-icon-blue" />
                      <span>全图答案揭晓：未填写的区域将以亮橙色高亮，支持复盘</span>
                    </div>
                    <div className="confirm-notice-item">
                      <AlertTriangle size={14} className="notice-icon-amber" />
                      <span>挑战立即终止：交卷后本轮作答即告结束，不可撤回</span>
                    </div>
                  </div>
                  <div className="confirm-card-actions">
                    <button
                      type="button"
                      className="confirm-btn-cancel"
                      onClick={() => setSurrenderModalOpen(false)}
                    >
                      继续答题
                    </button>
                    <button
                      type="button"
                      className="confirm-btn-danger"
                      onClick={() => {
                        setSurrenderModalOpen(false);
                        executeSurrender();
                      }}
                    >
                      <Flag size={15} />
                      <span>确认交卷揭晓</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      </div>

      {/* ================================================================
          4. 右侧行政区名录抽屉看板 (更名自“分区打卡”，遮罩浮层与极速全览网格)
          ================================================================ */}
      {isDrawerOpen && (
        <div
          className="game-drawer-overlay"
          onClick={() => setIsDrawerOpen(false)}
        >
          <aside
            className="map-fill-drawer is-open"
            onClick={(e) => e.stopPropagation()}
          >
        <div className="drawer-header">
          <div className="drawer-title-group">
            <ListFilter size={18} className="drawer-icon" />
            <div>
              <h3 className="drawer-title">
                {isWorldMode ? "全球国家名录" : isProvinceMode ? "全国省级政区名录" : "全国行政区名录"}
              </h3>
              <span className="drawer-sub">
                {isWorldMode
                  ? "六大洲 · 197 国家清单"
                  : isProvinceMode
                  ? "七大区域 · 34 省级政区清单"
                  : "七大区域 · 389 城市清单"}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="drawer-close-btn"
            onClick={() => setIsDrawerOpen(false)}
            title="关闭名录"
          >
            <X size={18} />
          </button>
        </div>

        {/* 区域 / 大洲过滤选项卡：网格标签，确保全部完全可见直接点击！ */}
        <div className="drawer-tabs-grid">
          {(isWorldMode ? WORLD_CONTINENT_CONFIG : CHINA_REGION_CONFIG).map((r) => {
            const info =
              r.key === "all"
                ? null
                : isWorldMode
                ? worldGrouped[r.name]
                : isProvinceMode
                ? provinceGrouped[r.name]
                : regionGrouped[r.name];
            const count = r.key === "all" ? totalCount : info?.count || 0;
            const guessed = r.key === "all" ? guessedIds.size : info?.guessed || 0;
            const pct = count ? Math.round((guessed / count) * 100) : 0;

            return (
              <button
                key={r.key}
                type="button"
                className={`drawer-tab-card ${activeRegionTab === r.key ? "is-active" : ""}`}
                onClick={() => setActiveRegionTab(r.key)}
              >
                <div className="tab-card-top">
                  <span className="tab-card-name">{r.name}</span>
                  <span className="tab-card-pct">{pct}%</span>
                </div>
                <div className="tab-card-counter">
                  {guessed}/{count}
                </div>
              </button>
            );
          })}
        </div>

        {/* 清单列表：按中国省份城市 或 全球大洲国家 或 省级政区渲染 */}
        <div className="drawer-content-scroll">
          {isWorldMode ? (
            /* 全球地图：按大洲展示 197 个国家卡片 */
            Object.entries(worldGrouped)
              .filter(([contName]) => {
                if (activeRegionTab === "all") return true;
                const config = WORLD_CONTINENT_CONFIG.find((c) => c.name === contName);
                return config?.key === activeRegionTab;
              })
              .map(([contName, contData]) => {
                const contPercent = (
                  (contData.guessed / (contData.count || 1)) *
                  100
                ).toFixed(0);

                return (
                  <div key={contName} className="drawer-region-block">
                    <div className="region-block-header">
                      <div className="region-block-title-row">
                        <span className="region-name">{contName}</span>
                        <span className="region-badge-pill">
                          {contData.guessed} / {contData.count} ({contPercent}%)
                        </span>
                      </div>
                      <div className="region-sub-progress-bar">
                        <div
                          className="region-sub-progress-fill"
                          style={{ width: `${contPercent}%` }}
                        />
                      </div>
                    </div>

                    <div className="province-card">
                      <div className="city-chips-grid">
                        {contData.items.map((country, idx) => {
                          const isGuessed = guessedIds.has(country.id);
                          const isMissed =
                            gameState === "surrendered" && !isGuessed;

                          return (
                            <button
                              key={country.id}
                              type="button"
                              className={`city-chip ${
                                isGuessed
                                  ? "is-guessed"
                                  : isMissed
                                  ? "is-missed"
                                  : "is-locked"
                              }`}
                              onClick={() => {
                                if (gameState !== "idle") {
                                  handleFocusCity(country);
                                }
                              }}
                              title={
                                isGuessed
                                  ? `已点亮 · 点击在地图上定位 ${country.name}`
                                  : isMissed
                                  ? `未答出 · 点击在地图上定位 ${country.name}`
                                  : "尚未填入该国家"
                              }
                            >
                              {isGuessed ? (
                                <>
                                  <Check size={12} className="chip-check-icon" />
                                  <span>{country.name}</span>
                                </>
                              ) : isMissed ? (
                                <span>{country.name}</span>
                              ) : (
                                <span className="chip-slot-num">
                                  {(idx + 1).toString().padStart(2, "0")}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })
          ) : isProvinceMode ? (
            /* 省级地图：按七大区域展示 34 个省份卡片 */
            Object.entries(provinceGrouped)
              .filter(([regName]) => {
                if (activeRegionTab === "all") return true;
                const config = CHINA_REGION_CONFIG.find((c) => c.name === regName);
                return config?.key === activeRegionTab;
              })
              .map(([regName, regData]) => {
                const regPercent = (
                  (regData.guessed / (regData.count || 1)) *
                  100
                ).toFixed(0);

                return (
                  <div key={regName} className="drawer-region-block">
                    <div className="region-block-header">
                      <div className="region-block-title-row">
                        <span className="region-name">{regName}</span>
                        <span className="region-badge-pill">
                          {regData.guessed} / {regData.count} ({regPercent}%)
                        </span>
                      </div>
                      <div className="region-sub-progress-bar">
                        <div
                          className="region-sub-progress-fill"
                          style={{ width: `${regPercent}%` }}
                        />
                      </div>
                    </div>

                    <div className="province-card">
                      <div className="city-chips-grid">
                        {regData.items.map((prov, idx) => {
                          const isGuessed = guessedIds.has(prov.id);
                          const isMissed =
                            gameState === "surrendered" && !isGuessed;

                          return (
                            <button
                              key={prov.id}
                              type="button"
                              className={`city-chip ${
                                isGuessed
                                  ? "is-guessed"
                                  : isMissed
                                  ? "is-missed"
                                  : "is-locked"
                              }`}
                              onClick={() => {
                                if (gameState !== "idle") {
                                  handleFocusCity(prov);
                                }
                              }}
                              title={
                                isGuessed
                                  ? `已点亮 · 点击在地图上定位 ${prov.fullName} (简称:${prov.abbr} · 省会:${prov.capital})`
                                  : isMissed
                                  ? `未答出 · 点击在地图上定位 ${prov.fullName} (简称:${prov.abbr} · 省会:${prov.capital})`
                                  : "尚未填入该省份"
                              }
                            >
                              {isGuessed ? (
                                <>
                                  <Check size={12} className="chip-check-icon" />
                                  <span>{prov.shortName}</span>
                                </>
                              ) : isMissed ? (
                                <span>{prov.shortName}</span>
                              ) : (
                                <span className="chip-slot-num">
                                  {(idx + 1).toString().padStart(2, "0")}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })
          ) : (
            /* 中国地图：按七大区与各省份展示 389 个城市清单 */
            Object.entries(regionGrouped)
              .filter(([regName]) => {
                if (activeRegionTab === "all") return true;
                const config = CHINA_REGION_CONFIG.find((c) => c.name === regName);
                return config?.key === activeRegionTab;
              })
              .map(([regName, regData]) => {
                const regPercent = (
                  (regData.guessed / (regData.count || 1)) *
                  100
                ).toFixed(0);

                return (
                  <div key={regName} className="drawer-region-block">
                    <div className="region-block-header">
                      <div className="region-block-title-row">
                        <span className="region-name">{regName}</span>
                        <span className="region-badge-pill">
                          {regData.guessed} / {regData.count} ({regPercent}%)
                        </span>
                      </div>
                      <div className="region-sub-progress-bar">
                        <div
                          className="region-sub-progress-fill"
                          style={{ width: `${regPercent}%` }}
                        />
                      </div>
                    </div>

                    {/* 省级清单 */}
                    <div className="provinces-stack">
                      {Object.entries(regData.provinces).map(
                        ([provName, cityList]) => {
                          const provGuessed = cityList.filter((c) =>
                            guessedIds.has(c.id)
                          ).length;
                          const isComplete = provGuessed === cityList.length;
                          const provPct = Math.round(
                            (provGuessed / cityList.length) * 100
                          );

                          return (
                            <div
                              key={provName}
                              className={`province-card ${isComplete ? "is-complete" : ""}`}
                            >
                              <div className="province-card-head">
                                <div className="province-title-side">
                                  <span className="province-name">{provName}</span>
                                  {isComplete && (
                                    <span className="province-cleared-tag">已全点亮</span>
                                  )}
                                </div>
                                <span className="province-counter">
                                  {provGuessed} / {cityList.length} ({provPct}%)
                                </span>
                              </div>

                              <div className="city-chips-grid">
                                {cityList.map((city, idx) => {
                                  const isCityGuessed = guessedIds.has(city.id);
                                  const isCityMissed =
                                    gameState === "surrendered" && !isCityGuessed;

                                  return (
                                    <button
                                      key={city.id}
                                      type="button"
                                      className={`city-chip ${
                                        isCityGuessed
                                          ? "is-guessed"
                                          : isCityMissed
                                          ? "is-missed"
                                          : "is-locked"
                                      }`}
                                      onClick={() => {
                                        if (gameState !== "idle") {
                                          handleFocusCity(city);
                                        }
                                      }}
                                      title={
                                        isCityGuessed
                                          ? `已点亮 · 点击在地图上定位 ${city.name}`
                                          : isCityMissed
                                          ? `未答出 · 点击在地图上定位 ${city.name}`
                                          : "尚未填入该行政区"
                                      }
                                    >
                                      {isCityGuessed ? (
                                        <>
                                          <Check size={12} className="chip-check-icon" />
                                          <span>{city.name}</span>
                                        </>
                                      ) : isCityMissed ? (
                                        <span>{city.name}</span>
                                      ) : (
                                        <span className="chip-slot-num">
                                          {(idx + 1).toString().padStart(2, "0")}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        }
                      )}
                    </div>
                  </div>
                );
              })
          )}
        </div>
          </aside>
        </div>
      )}

      {/* ================================================================
          5. 结算战报弹窗 (达成 100% 或交卷揭晓时)
          ================================================================ */}
      {showResultModal && (
        <div className="map-fill-modal-backdrop" onClick={() => setShowResultModal(false)}>
          <div className="map-fill-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-badge-row">
                <Trophy size={18} className="modal-badge-icon" />
                <span>CHALLENGE REPORT</span>
              </div>
              <h3 className="modal-title">
                {gameState === "completed"
                  ? (isWorldMode
                    ? "🎉 完美通关！全球国家全部点亮！"
                    : isProvinceMode
                    ? "🎉 完美通关！全国省级行政区全部点亮！"
                    : "🎉 完美通关！中国地图全部点亮！")
                  : "🗺️ 挑战结算战报"}
              </h3>
              <p className="modal-subtitle">{getRatingTitle(guessedIds.size, activeMapMode)}</p>
            </div>

            {/* 全网排名成就展卡 */}
            {latestRecordInfo && latestRecordInfo.rank > 0 && (
              <div className="modal-rank-banner">
                <div className={`modal-rank-badge rank-badge-${latestRecordInfo.rank <= 3 ? latestRecordInfo.rank : latestRecordInfo.rank <= 10 ? "top10" : "general"}`}>
                  {latestRecordInfo.rank === 1 ? (
                    <span className="medal-icon gold">🥇</span>
                  ) : latestRecordInfo.rank === 2 ? (
                    <span className="medal-icon silver">🥈</span>
                  ) : latestRecordInfo.rank === 3 ? (
                    <span className="medal-icon bronze">🥉</span>
                  ) : (
                    <span className="rank-num">#{latestRecordInfo.rank}</span>
                  )}
                </div>
                <div className="modal-rank-content">
                  <div className="modal-rank-title">
                    {latestRecordInfo.rank <= 3
                      ? "🎉 登顶三甲荣誉！"
                      : latestRecordInfo.rank <= 10
                      ? "⭐ 跻身十强之列！"
                      : "🏆 成功录入全网榜单！"}
                  </div>
                  <div className="modal-rank-desc">
                    当前全网排在 <strong>第 {latestRecordInfo.rank} 名</strong>
                    <span className="modal-rank-total">（全网共收录 {latestRecordInfo.total} 场挑战记录）</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="modal-rank-view-btn"
                  onClick={() => setIsLeaderboardOpen(true)}
                >
                  <Trophy size={14} />
                  <span>查看排行榜</span>
                </button>
              </div>
            )}

            {/* 核心战绩数据看板 */}
            <div className="modal-stats-grid">
              <div className="modal-stat-box">
                <span className="stat-num">{guessedIds.size}</span>
                <span className="stat-label">
                  已填{isWorldMode ? "国家" : isProvinceMode ? "省份" : "行政区"} (共{totalCount})
                </span>
              </div>
              <div className="modal-stat-box">
                <span className="stat-num">{progressPercent}%</span>
                <span className="stat-label">{isWorldMode ? "全球" : "全国"}点亮达成率</span>
              </div>
              <div className="modal-stat-box">
                <span className="stat-num">{formatTime(elapsedSeconds)}</span>
                <span className="stat-label">总用时</span>
              </div>
              <div className="modal-stat-box">
                <span className="stat-num">{currentApm}</span>
                <span className="stat-label">
                  平均手速 ({isWorldMode ? "国/分" : isProvinceMode ? "省/分" : "市/分"})
                </span>
              </div>
            </div>

            <div className="modal-footer-actions">
              <button
                type="button"
                className="map-fill-btn btn-ghost"
                onClick={() => setShowResultModal(false)}
              >
                <span>复盘浏览</span>
              </button>
              <button
                type="button"
                className="map-fill-btn btn-primary"
                onClick={() => {
                  setShowResultModal(false);
                  handleStartGame();
                }}
              >
                <RotateCcw size={16} />
                <span>再战一局</span>
              </button>
              <button
                type="button"
                className="map-fill-btn btn-ghost"
                onClick={() => {
                  setShowResultModal(false);
                  handleReturnToLobby();
                }}
              >
                <Home size={16} />
                <span>返回主界面</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          6. 荣誉排行榜弹窗
          ================================================================ */}
      {isLeaderboardOpen && (
        <div className="game-modal-overlay" onClick={() => setIsLeaderboardOpen(false)}>
          <div
            className="game-modal-card leaderboard-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 弹窗头部 */}
            <div className="game-modal-header">
              <div className="modal-title-group">
                <Trophy className="modal-header-icon" size={24} />
                <div>
                  <h3 className="game-modal-title">
                    {isWorldMode
                      ? "世界地图盲填 · 荣誉排行榜"
                      : isProvinceMode
                      ? "省级地图盲填 · 荣誉排行榜"
                      : "中国地图盲填 · 荣誉排行榜"}
                  </h3>
                  <p className="game-modal-subtitle">
                    {isWorldMode
                      ? "记录全球 197 主权国家与地区盲填挑战的高光战绩与手速巅峰"
                      : isProvinceMode
                      ? "记录全国 34 省级行政区盲填挑战的高光战绩与手速巅峰"
                      : "记录全国 389 域行政区盲填挑战的高光战绩与手速巅峰"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-icon-btn"
                onClick={() => setIsLeaderboardOpen(false)}
                title="关闭"
              >
                <X size={20} />
              </button>
            </div>

            {/* 弹窗内容区 */}
            <div className="game-modal-body">
              <div className="leaderboard-list-view">
                <div className="leaderboard-dropdown-bar">
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span className="leaderboard-count-tag">
                      {leaderboard.length > 0
                        ? `已收录全部 ${leaderboard.length} 位挑战者记录`
                        : "云端排行榜"}
                    </span>
                    <span
                      style={{
                        fontSize: "0.82rem",
                        color: "#059669",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        fontWeight: 700,
                      }}
                    >
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: "#10b981",
                          display: "inline-block",
                          boxShadow: "0 0 6px rgba(16, 185, 129, 0.6)",
                        }}
                      />
                      云端实时互通
                    </span>
                  </div>
                </div>

                {leaderboard.length === 0 ? (
                  <div className="leaderboard-empty-box">
                    <Trophy className="empty-trophy" size={48} />
                    <h4>暂无挑战记录</h4>
                    <p>快来成为首位上榜的探索者吧！完成一局挑战即可点亮榜单！</p>
                  </div>
                ) : (
                  <div className="leaderboard-rows-container">
                  {leaderboard.map((entry, index) => {
                    const rank = index + 1;
                    const isMyRecord = entry.id === latestRecordInfo?.id;
                    const entryPct = entry.total
                      ? Math.round((entry.score / entry.total) * 100)
                      : 0;

                    return (
                      <div
                        key={entry.id || index}
                        className={`leaderboard-row-card rank-${rank} ${isMyRecord ? "current-record-glow" : ""}`}
                      >
                        <div className={`leaderboard-rank-badge rank-badge-${rank}`}>
                          {rank === 1 ? (
                            <span className="medal-icon gold" title="第 1 名 · 冠军">🥇</span>
                          ) : rank === 2 ? (
                            <span className="medal-icon silver" title="第 2 名 · 亚军">🥈</span>
                          ) : rank === 3 ? (
                            <span className="medal-icon bronze" title="第 3 名 · 季军">🥉</span>
                          ) : (
                            <span className="rank-num">#{rank}</span>
                          )}
                        </div>

                        <div className="leaderboard-player-meta">
                          <div className="player-title-row">
                            <span className="player-avatar-mini">
                              <User size={15} />
                            </span>
                            <strong className="player-display-name">
                              {entry.playerName}
                            </strong>
                            {isMyRecord && (
                              <span className="my-record-pill">本次挑战</span>
                            )}
                            <span className="player-title-tag">
                              {entry.title || (isWorldMode ? "环球探险家" : "华夏探险家")}
                            </span>
                          </div>
                          <div className="player-sub-meta-chips">
                            <span className="meta-chip time-chip" title="挑战时间">
                              <Calendar size={13} />
                              <span>{entry.date ? entry.date.split("T")[0] : "近期"}</span>
                            </span>
                            <span className="meta-chip duration-chip" title="挑战总用时">
                              <Clock size={13} />
                              <span>用时 {formatTime(entry.elapsedSeconds)}</span>
                            </span>
                            <span className="meta-chip apm-chip" title="平均答题手速">
                              <Zap size={13} />
                              <span>
                                {entry.apm || 0}{" "}
                                {isWorldMode ? "国/分" : isProvinceMode ? "省/分" : "市/分"}
                              </span>
                            </span>
                          </div>
                        </div>

                        <div className="leaderboard-score-right">
                          <span className="leaderboard-score-val">
                            {entry.score}
                            <small> / {entry.total || totalCount}</small>
                          </span>
                          <span className="leaderboard-score-sub">{entryPct}% 点亮</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default React.memo(MapFillGame);
