// -*- coding: utf-8 -*-
/**
 * WorldLiveCams.jsx
 * 
 * OSIRIS (https://osirisai.live/) 仿生全球实时摄像头 (Live World) 模块主入口组件。
 * 融合 3D/2D 投影切换、实时天文晨昏线、全球公开监控流与高阶暗黑科技视觉。
 */
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  RadioTower,
  Globe,
  Map,
  Layers,
  Palette,
  SunMoon,
  RotateCcw,
  Maximize2,
  Minimize2,
  Video,
  Plane,
  Satellite,
  Sparkles,
} from "lucide-react";
import LiveCamsMap from "./LiveCamsMap";
import LiveCamsSidebar from "./LiveCamsSidebar";
import CameraViewer from "./CameraViewer";
import AviationSidebar from "./aviation/AviationSidebar";
import FlightViewer from "./aviation/FlightViewer";
import SatelliteSidebar from "./satellites/SatelliteSidebar";
import SatelliteViewer from "./satellites/SatelliteViewer";
import { useSatellites } from "./satellites/useSatellites";
import LiveCamsStatusBar from "./LiveCamsStatusBar";
import MapThemeModal from "./components/MapThemeModal";
import { RAW_CAMERAS, filterCameras, loadFullCamerasData } from "./services/cameraCatalog";
import { fetchFlightsData, fetchFlightRoute, filterFlights } from "./services/flightService";
import {
  getSavedMapTheme,
  saveMapTheme,
  getDefaultThemeForTab,
  getLuminance,
} from "./utils/mapTheme";
import "./liveCams.css";

const PREFERRED_INITIAL_CAMERA_ID = "tfl-JamCams_00001.09096";

export default function WorldLiveCams({
  activeTab: propActiveTab,
  onTabChange: propOnTabChange,
}) {
  const [internalActiveTab, setInternalActiveTab] = useState("cameras");
  const activeModuleTab = propActiveTab !== undefined ? propActiveTab : internalActiveTab;

  const setActiveModuleTab = useCallback(
    (nextTab) => {
      setInternalActiveTab(nextTab);
      if (propOnTabChange) {
        propOnTabChange(nextTab);
      }
    },
    [propOnTabChange]
  );
  const [allCameras, setAllCameras] = useState(RAW_CAMERAS);
  const [projectionMode, setProjectionMode] = useState("3d");
  const [baseMapType, setBaseMapType] = useState("dark");
  const [dayNightVisible, setDayNightVisible] = useState(true);
  const [selectedContinent, setSelectedContinent] = useState("all");
  const [streamFilter, setStreamFilter] = useState("all"); // 'all' | 'live' | 'snapshot'
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCamera, setSelectedCamera] = useState(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [resetTrigger, setResetTrigger] = useState(0);
  const [mapInstance, setMapInstance] = useState(null);
  const [currentZoom, setCurrentZoom] = useState(() =>
    activeModuleTab === "satellites" ? 1.45 : 2.3,
  );
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [mapThemes, setMapThemes] = useState(() => ({
    cameras: getSavedMapTheme("cameras"),
    aviation: getSavedMapTheme("aviation"),
    satellites: getSavedMapTheme("satellites"),
  }));
  const mapTheme = mapThemes[activeModuleTab] || getDefaultThemeForTab(activeModuleTab);
  const hasUserSelectedCameraRef = useRef(false);
  const failedSourcesRef = useRef(new Set());
  const failedCameraIdsRef = useRef(new Set());
  const autoFallbackAttemptsRef = useRef(0);

  // ── 航班模块状态 (Aviation States) ──
  const [flightsData, setFlightsData] = useState({
    all: [],
    commercial: [],
    privateFlights: [],
    jets: [],
    military: [],
    total: 0,
    counts: { total: 0, commercial: 0, private: 0, jets: 0, military: 0 },
    source: "live",
    timestamp: "",
  });
  const [selectedFlight, setSelectedFlight] = useState(null);
  const [selectedFlightCategory, setSelectedFlightCategory] = useState("all");
  const [flightSearchQuery, setFlightSearchQuery] = useState("");
  const [flightRouteData, setFlightRouteData] = useState(null);
  const [flightRouteLoading, setFlightRouteLoading] = useState(false);
  const [isFlightsLoading, setIsFlightsLoading] = useState(false);

  useEffect(() => {
    if (activeModuleTab !== "aviation") {
      setSelectedFlight(null);
      setFlightRouteData(null);
    }
  }, [activeModuleTab]);

  // ── 卫星模块状态 (Satellite States - 仅在激活时懒加载 GP 目录与 SGP4 Web Worker) ──
  const satState = useSatellites({ enabled: activeModuleTab === "satellites" });

  // 选中某颗卫星并平滑转向其星下点所在半球
  const handleSelectSatellite = useCallback(
    (sat, shouldLocate = true) => {
      satState.selectSatellite(sat);
      if (!sat || !shouldLocate || !mapInstance) return;

      const buf = satState.positionsRef.current?.data;
      const offset = sat.index * 4;
      if (buf && offset + 2 < buf.length) {
        const lng = buf[offset];
        const lat = buf[offset + 1];
        if (Number.isFinite(lng) && Number.isFinite(lat)) {
          const curZoom = mapInstance.getZoom();
          const targetZoom = curZoom > 6.5 ? 3.5 : Math.max(curZoom, 2.5);
          mapInstance.flyTo({
            center: [lng, lat],
            zoom: targetZoom,
            duration: 850,
            essential: true,
          });
        }
      }
    },
    [satState.selectSatellite, satState.positionsRef, mapInstance],
  );

  // 右侧卡片定位卫星视角 (保持低于 SAT_MAX_ZOOM，防止低空近地放大遮挡/消失)
  const handleLocateSatellite = useCallback(
    (lat, lng) => {
      if (mapInstance && Number.isFinite(lat) && Number.isFinite(lng)) {
        const curZoom = mapInstance.getZoom();
        const targetZoom = Math.min(Math.max(curZoom, 2.8), 4.8);
        mapInstance.flyTo({
          center: [lng, lat],
          zoom: targetZoom,
          duration: 800,
          essential: true,
        });
      }
    },
    [mapInstance],
  );

  const lastFlightFetchAtRef = useRef(0);

  // 异步加载全球实时航班（刷新时同步当前已选中航班的遥测坐标与高度）
  const loadFlights = useCallback(async (force = false) => {
    setIsFlightsLoading(true);
    try {
      const data = await fetchFlightsData({ force: Boolean(force) });
      lastFlightFetchAtRef.current = Date.now();
      if (data && data.all && data.all.length > 0) {
        setFlightsData(data);
        setSelectedFlight((prev) => {
          if (!prev) return null;
          const updated = data.all.find((f) => f.icao24 === prev.icao24);
          return updated || prev;
        });
      }
    } catch (e) {
      console.warn("[WorldLiveCams] Flights load notice:", e);
    } finally {
      setIsFlightsLoading(false);
    }
  }, []);

  // 仅在航班选项卡激活且页面处于前台可见时加载与轮询（5 分钟节奏，配合 ETag 协商节省云端流量）
  useEffect(() => {
    if (activeModuleTab !== "aviation") return undefined;
    loadFlights(false);
    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        loadFlights(false);
      }
    }, 300000);
    const onVisibility = () => {
      if (document.visibilityState === "visible" && Date.now() - lastFlightFetchAtRef.current >= 300000) {
        loadFlights(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeModuleTab, loadFlights]);

  // 地图与左侧航班侧栏共享同一套过滤结果
  const displayedFlights = useMemo(() => {
    return filterFlights({
      flights: flightsData?.all || [],
      category: selectedFlightCategory,
      searchQuery: flightSearchQuery,
      limit: 0,
    });
  }, [flightsData?.all, selectedFlightCategory, flightSearchQuery]);

  // 当选中某架飞机时，自动解析其起降大圆航线 (确保只在 callsign/icao24 改变时触发，避免位置微动打断航线)
  useEffect(() => {
    if (!selectedFlight) {
      setFlightRouteData(null);
      setFlightRouteLoading(false);
      return;
    }
    const cs = (selectedFlight.callsign || "").trim().toUpperCase();
    const hex = (selectedFlight.icao24 || "").trim().toLowerCase();
    setFlightRouteLoading(true);
    let cancelled = false;
    fetchFlightRoute(cs, hex, selectedFlight.lat, selectedFlight.lng)
      .then((res) => {
        if (!cancelled) {
          setFlightRouteData(res);
          setFlightRouteLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFlightRouteLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFlight?.callsign, selectedFlight?.icao24]);

  // 选择指定飞机
  const handleSelectFlight = useCallback((flight) => {
    setSelectedFlight(flight);
    if (mapInstance && flight && Number.isFinite(flight.lat) && Number.isFinite(flight.lng)) {
      const curZoom = mapInstance.getZoom();
      // 如果当前缩放过大（如之前查看过探头处于 12+ 街景级别），智能收回至 5.8 广域航线视角，确保能看清飞机与大圆航线弧线
      const targetZoom = curZoom > 8 ? 5.8 : Math.max(curZoom, 5.5);
      mapInstance.flyTo({
        center: [flight.lng, flight.lat],
        zoom: targetZoom,
        duration: 900,
        essential: true,
      });
    }
  }, [mapInstance]);

  // 定位对齐飞机视角
  const handleLocateFlight = useCallback((lat, lng) => {
    if (mapInstance && Number.isFinite(lat) && Number.isFinite(lng)) {
      mapInstance.flyTo({
        center: [lng, lat],
        zoom: Math.max(mapInstance.getZoom(), 7),
        duration: 800,
        essential: true,
      });
    }
  }, [mapInstance]);

  // 聚焦全航线视角 (将起降机场与大圆航线完整框选在屏幕可视区内，兼容跨越 180° 日界线航线)
  const handleFitFlightRoute = useCallback(() => {
    if (!mapInstance || !flightRouteData || !flightRouteData.found) return;
    const { origin, destination } = flightRouteData;
    if (!origin || !destination) return;
    try {
      let oLng = origin.lng;
      let dLng = destination.lng;
      if (Math.abs(oLng - dLng) > 180) {
        if (oLng < 0) oLng += 360;
        if (dLng < 0) dLng += 360;
      }
      const minLng = Math.min(oLng, dLng);
      const maxLng = Math.max(oLng, dLng);
      const minLat = Math.min(origin.lat, destination.lat);
      const maxLat = Math.max(origin.lat, destination.lat);
      const isCompact = typeof window !== "undefined" && window.innerWidth <= 900;
      mapInstance.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        {
          padding: isCompact
            ? { top: 64, bottom: 64, left: 32, right: 32 }
            : { top: 90, bottom: 90, left: 340, right: 380 },
          maxZoom: 6.5,
          duration: 1100,
          essential: true,
        }
      );
    } catch (err) {
      console.warn("[WorldLiveCams] fitBounds notice:", err);
    }
  }, [mapInstance, flightRouteData]);

  // 随机探索：随机挑选一个大概率具有起降航线的在空民航/喷气机进行聚焦呈现
  const handleRandomFlight = useCallback(() => {
    const list = flightsData?.all || [];
    if (!list.length) return;

    // 优先挑选民航商业航班或公务机，且正处于空中巡航（有明确呼号）
    const candidates = list.filter((f) => {
      if (!f || f.grounded) return false;
      const cs = (f.callsign || "").trim();
      if (!cs || cs === "UNKNOWN" || cs.length < 3) return false;
      return f.category === "commercial" || f.category === "jet" || /^[A-Z]{3}\d/i.test(cs);
    });

    const pool = candidates.length > 0 ? candidates : list.filter((f) => !f.grounded);
    if (!pool.length) return;

    // 排除当前已选中的航班
    const unselected = pool.filter((f) => f.icao24 !== selectedFlight?.icao24);
    const chosenList = unselected.length > 0 ? unselected : pool;
    const randomIndex = Math.floor(Math.random() * chosenList.length);
    const targetFlight = chosenList[randomIndex];

    handleSelectFlight(targetFlight);
  }, [flightsData, selectedFlight, handleSelectFlight]);

  // 异步加载全球 45,000+ 全量摄像头网络，并在首帧加载后自动选择并探测初始默认探头
  useEffect(() => {
    let cancelled = false;
    loadFullCamerasData().then((fullList) => {
      if (cancelled || !fullList || fullList.length === 0) return;
      setAllCameras(fullList);
      if (!hasUserSelectedCameraRef.current) {
        const defaultCam =
          fullList.find((c) => c.id === PREFERRED_INITIAL_CAMERA_ID) || fullList[0] || null;
        if (defaultCam) {
          setSelectedCamera((prev) => prev || defaultCam);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 监听地图实时缩放等级 (用于自适应面板明暗主题)
  useEffect(() => {
    if (!mapInstance) return;
    const updateZoom = () => {
      setCurrentZoom(mapInstance.getZoom());
    };
    updateZoom();
    mapInstance.on("zoom", updateZoom);
    return () => {
      mapInstance.off("zoom", updateZoom);
    };
  }, [mapInstance]);

  // 当前所选大洲下的探头总数与细分数量（用于侧栏动态计数徽标）
  const continentCameras = useMemo(() => {
    if (selectedContinent === "all") return allCameras;
    return filterCameras({ cameras: allCameras, continent: selectedContinent, streamFilter: "all" });
  }, [allCameras, selectedContinent]);

  const liveCount = useMemo(() => {
    return continentCameras.filter((c) => c.hasLiveVideo).length;
  }, [continentCameras]);

  const snapshotCount = useMemo(() => {
    return continentCameras.length - liveCount;
  }, [continentCameras, liveCount]);

  // 摄像头根据大洲、视频流类型 (全部/实时/快照) 及搜索词多维复合过滤
  const displayedCameras = useMemo(() => {
    return filterCameras({
      cameras: allCameras,
      continent: selectedContinent,
      streamFilter,
      query: searchQuery,
    });
  }, [allCameras, selectedContinent, streamFilter, searchQuery]);

  // 根据底色明暗度与地球缩放大小动态计算自适应外观：
  // 兼顾平滑渐进视觉过渡与极限可读性 (WCAG AAA)，消除中间灰度区域造成的字体发虚融色现象
  const themeStyles = useMemo(() => {
    const bg = mapTheme?.bg || "#ffffff";
    const bgLum = getLuminance(bg);
    const landLum = getLuminance(mapTheme?.land || "#000000");
    const isBgLight = bgLum > 0.55;
    const isLandLight = baseMapType === "sat" ? false : landLum > 0.55;

    let isLightSide = false;

    if (!isBgLight && !isLandLight) {
      isLightSide = false;
    } else if (isLandLight) {
      isLightSide = true;
    } else if (projectionMode === "3d") {
      // 3D 模式下：以 2.8 缩放度作为自然视野转折点
      // 放大深入地球 (zoom >= 2.8) -> 沉浸式太空极夜深黑科技主题
      // 缩小拉远俯瞰 (zoom < 2.8) -> 晶莹剔透晨曦白磨砂玻璃主题
      isLightSide = currentZoom < 2.8;
    } else {
      isLightSide = isLandLight;
    }

    if (!isLightSide) {
      // ── 暗色科技主题 (Dark Tech Side) ──
      // 纯净夜航暗黑背景与高对比度浅色文字，保证任何状态下文字清晰锐利
      return {
        "--livecam-bg": mapTheme.bg || "#04040a",
        backgroundColor: mapTheme.bg || "#04040a",
        "--livecam-panel": "rgba(10, 14, 26, 0.90)",
        "--livecam-panel-gradient": "linear-gradient(160deg, rgba(14, 20, 38, 0.94) 0%, rgba(9, 13, 26, 0.90) 50%, rgba(4, 6, 16, 0.86) 100%)",
        "--livecam-card-bg": "rgba(20, 26, 48, 0.82)",
        "--livecam-card-gradient": "linear-gradient(145deg, rgba(22, 28, 52, 0.88) 0%, rgba(14, 18, 36, 0.80) 100%)",
        "--livecam-card-hover": "rgba(32, 42, 72, 0.90)",
        "--livecam-text": "#f8fafc",
        "--livecam-text-muted": "#94a3b8",
        "--livecam-cyan": "#00e5ff",
        "--livecam-panel-border": "rgba(255, 255, 255, 0.12)",
        "--livecam-panel-border-cyan": "rgba(0, 229, 255, 0.28)",
        "--livecam-panel-shadow": "0 18px 50px rgba(0, 0, 0, 0.70)",
        isLightSide: false,
      };
    } else {
      // ── 明亮极昼主题 (Light Frosted Side) ──
      // 高雅通透磨砂白底衬，搭配墨黑与深靛蓝高对比度文字 (WCAG AAA 级可读性)，告别任何发灰融色
      return {
        "--livecam-bg": mapTheme.bg || "#ffffff",
        backgroundColor: mapTheme.bg || "#ffffff",
        "--livecam-panel": "rgba(255, 255, 255, 0.94)",
        "--livecam-panel-gradient": "linear-gradient(160deg, rgba(255, 255, 255, 0.96) 0%, rgba(246, 249, 253, 0.92) 50%, rgba(238, 243, 249, 0.88) 100%)",
        "--livecam-card-bg": "rgba(241, 245, 249, 0.92)",
        "--livecam-card-gradient": "linear-gradient(145deg, rgba(245, 248, 252, 0.95) 0%, rgba(238, 243, 249, 0.90) 100%)",
        "--livecam-card-hover": "rgba(226, 232, 240, 0.96)",
        "--livecam-text": "#0f172a",
        "--livecam-text-muted": "#475569",
        "--livecam-cyan": "#0284c7",
        "--livecam-panel-border": "rgba(15, 23, 42, 0.10)",
        "--livecam-panel-border-cyan": "rgba(2, 132, 199, 0.35)",
        "--livecam-panel-shadow": "0 18px 48px rgba(15, 23, 42, 0.14)",
        isLightSide: true,
      };
    }
  }, [mapTheme?.bg, mapTheme?.land, currentZoom, projectionMode, baseMapType]);

  // 当初始默认伦敦摄像头 (tfl-JamCams_00001.09096) 不可用时，随机挑选一个可用的动态视频流摄像头替代
  const pickRandomAvailableLiveCamera = useCallback(
    (failedCamera) => {
      if (failedCamera?.id) {
        failedCameraIdsRef.current.add(String(failedCamera.id));
      }
      if (failedCamera?.source === "TfL" || String(failedCamera?.id || "").startsWith("tfl-")) {
        failedSourcesRef.current.add("TfL");
      }

      const pool = (allCameras || RAW_CAMERAS).filter((c) => {
        if (!c || !c.hasLiveVideo) return false;
        if (failedCameraIdsRef.current.has(String(c.id))) return false;
        if (failedSourcesRef.current.has(c.source)) return false;
        const mType = c.media?.type;
        return mType === "hls" || mType === "mp4" || mType === "mjpeg";
      });

      if (pool.length === 0) return;

      // 优先从高连通率实时流源中随机抽选
      const highReliabilitySources = new Set([
        "OpenCCTV / dsat",
        "DelDOT",
        "MDOT SHA CHART",
        "nadmorski24.pl",
        "OpenCCTV / twipcam",
        "OpenCCTV / taiwan-freeway",
      ]);
      const preferredPool = pool.filter((c) => highReliabilitySources.has(c.source));
      const candidates = preferredPool.length > 0 ? preferredPool : pool;
      const randomCam = candidates[Math.floor(Math.random() * candidates.length)];
      if (randomCam) {
        setSelectedCamera(randomCam);
      }
    },
    [allCameras]
  );

  // 当初始默认伦敦摄像头加载后主动探测其是否可用；若源站 404/断流且用户尚未手动选择，则切换为随机可用动态摄像头
  const probedInitialCamIdRef = useRef(null);
  useEffect(() => {
    if (!selectedCamera || hasUserSelectedCameraRef.current) return;
    if (selectedCamera.id !== PREFERRED_INITIAL_CAMERA_ID) return;
    if (probedInitialCamIdRef.current === selectedCamera.id) return;
    probedInitialCamIdRef.current = selectedCamera.id;
    const probeUrl = selectedCamera.media?.feedUrl || selectedCamera.media?.posterUrl;
    if (!probeUrl) return;

    let cancelled = false;
    const probeImg = new Image();
    probeImg.onerror = () => {
      if (!cancelled && !hasUserSelectedCameraRef.current) {
        pickRandomAvailableLiveCamera(selectedCamera);
      }
    };
    probeImg.src = `${probeUrl}${probeUrl.includes("?") ? "&" : "?"}_probe=${Date.now()}`;

    return () => {
      cancelled = true;
    };
  }, [selectedCamera, pickRandomAvailableLiveCamera]);

  // 播放器层检测到流异常时的回调：若仍处于初始自动推荐阶段，则自动换一个可用动态探头
  const handleCameraStreamError = useCallback(
    (failedCam) => {
      if (hasUserSelectedCameraRef.current) return;
      if (autoFallbackAttemptsRef.current >= 6) return;
      autoFallbackAttemptsRef.current += 1;
      pickRandomAvailableLiveCamera(failedCam);
    },
    [pickRandomAvailableLiveCamera]
  );

  // 选择摄像头
  const handleSelectCamera = useCallback((camera) => {
    hasUserSelectedCameraRef.current = true;
    setSelectedCamera(camera);
  }, []);

  // 切换至下一个摄像头 (在当前过滤列表安全闭环循环，到达最后一路时自动绕回首路)
  const handleNextCamera = useCallback(() => {
    hasUserSelectedCameraRef.current = true;
    if (!displayedCameras || displayedCameras.length === 0) return;
    const currentIndex = displayedCameras.findIndex(
      (c) => String(c.id) === String(selectedCamera?.id)
    );
    if (currentIndex === -1) {
      setSelectedCamera(displayedCameras[0]);
    } else {
      const nextIndex = (currentIndex + 1) % displayedCameras.length;
      setSelectedCamera(displayedCameras[nextIndex]);
    }
  }, [displayedCameras, selectedCamera]);

  // 重置视角
  const handleResetView = useCallback(() => {
    setResetTrigger((c) => c + 1);
  }, []);

  // 全屏切换
  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev);
  }, []);

  // 配色方案更新（按摄像头 / 航班 / 卫星三个功能模块独立存储）
  const handleThemeChange = useCallback(
    (newTheme) => {
      setMapThemes((prev) => ({
        ...prev,
        [activeModuleTab]: newTheme,
      }));
      saveMapTheme(newTheme, activeModuleTab);
    },
    [activeModuleTab],
  );

  // 恢复当前功能模块的默认配色
  const handleResetTheme = useCallback(() => {
    const defTheme = getDefaultThemeForTab(activeModuleTab);
    setMapThemes((prev) => ({
      ...prev,
      [activeModuleTab]: defTheme,
    }));
    saveMapTheme(defTheme, activeModuleTab);
  }, [activeModuleTab]);

  // 渲染通用控制操作按钮群组（支持普通头部与全屏沉浸悬浮顶部复用）
  const renderControlsToolbar = (inFullscreen = false) => {
    const iconSize = inFullscreen ? 16 : 14;
    return (
      <div className={inFullscreen ? "liveworld-fullscreen-toolbar" : "liveworld-outer-toolbar"}>
        {inFullscreen && (
          <>
            <div className="liveworld-fullscreen-mode-switch" role="group" aria-label="全屏模式切换">
              <button
                type="button"
                className={`liveworld-nav-pill ${activeModuleTab === "cameras" ? "is-active" : ""}`}
                onClick={() => setActiveModuleTab("cameras")}
                title="切换至全球实时摄像头"
              >
                <Video size={iconSize} />
                <span>摄像头</span>
              </button>
              <button
                type="button"
                className={`liveworld-nav-pill ${activeModuleTab === "aviation" ? "is-active" : ""}`}
                onClick={() => setActiveModuleTab("aviation")}
                title="切换至全球实时航班"
              >
                <Plane size={iconSize} />
                <span>航班</span>
              </button>
              <button
                type="button"
                className={`liveworld-nav-pill ${activeModuleTab === "satellites" ? "is-active" : ""}`}
                onClick={() => setActiveModuleTab("satellites")}
                title="切换至全球实时卫星"
              >
                <Satellite size={iconSize} />
                <span>卫星</span>
              </button>
            </div>
            <span className="liveworld-toolbar-divider" aria-hidden="true" />
          </>
        )}

        {/* 3D地球 / 2D地图 */}
        <button
          type="button"
          className={`liveworld-nav-pill ${projectionMode === "3d" ? "is-active" : ""}`}
          onClick={() => setProjectionMode(projectionMode === "3d" ? "2d" : "3d")}
          title="切换 3D 地球球体 / 2D 平面投影"
        >
          {projectionMode === "3d" ? <Globe size={iconSize} /> : <Map size={iconSize} />}
          <span>{projectionMode === "3d" ? "3D 地球" : "2D 地图"}</span>
        </button>

        {/* 矢量底图 / 卫星影像 */}
        <button
          type="button"
          className={`liveworld-nav-pill ${baseMapType === "sat" ? "is-active" : ""}`}
          onClick={() => setBaseMapType(baseMapType === "sat" ? "dark" : "sat")}
          title="切换 CARTO 矢量底图 / 全球卫星影像"
        >
          <Layers size={iconSize} />
          <span>{baseMapType === "sat" ? "卫星影像" : "矢量底图"}</span>
        </button>

        {/* 配色 */}
        <button
          type="button"
          className={`liveworld-nav-pill ${isThemeModalOpen ? "is-active" : ""}`}
          onClick={() => setIsThemeModalOpen(true)}
          title="自定义地图与功能块底色（底色、陆地、海洋、边界、探头）"
        >
          <Palette size={iconSize} />
          <span>配色</span>
        </button>

        {/* 晨昏线 开/关 */}
        <button
          type="button"
          className={`liveworld-nav-pill ${dayNightVisible ? "is-active" : ""}`}
          onClick={() => setDayNightVisible((v) => !v)}
          title="开启 / 关闭全球实时昼夜分界晨昏线与夜半球暗色阴影"
        >
          <SunMoon size={iconSize} />
          <span>晨昏线 {dayNightVisible ? "开" : "关"}</span>
        </button>

        {/* 重置视角 */}
        <button
          type="button"
          className="liveworld-nav-pill"
          onClick={handleResetView}
          title="重置视角，飞回全球中心全景"
        >
          <RotateCcw size={iconSize} />
          <span>重置</span>
        </button>

        {/* 全屏切换 */}
        <button
          type="button"
          className="liveworld-nav-pill"
          onClick={handleToggleFullscreen}
          title={isFullscreen ? "退出全屏" : "全屏沉浸探索"}
        >
          {isFullscreen ? <Minimize2 size={iconSize} /> : <Maximize2 size={iconSize} />}
          <span>{inFullscreen ? "退出全屏" : "全屏"}</span>
        </button>
      </div>
    );
  };

  return (
    <div className="liveworld-master-wrapper">
      {/* 1. 顶部子功能切换选项卡 (全球实时摄像头 vs 全球实时航班 vs 全球实时卫星) */}
      <div style={{ display: "flex", justifyContent: "center", marginBottom: "16px" }}>
        <div className="travel-games-tab-switcher">
          <button
            type="button"
            className={`game-nav-tab-btn ${activeModuleTab === "cameras" ? "is-active" : ""}`}
            onClick={() => setActiveModuleTab("cameras")}
          >
            <Video size={16} />
            <span>全球实时摄像头</span>
          </button>
          <button
            type="button"
            className={`game-nav-tab-btn ${activeModuleTab === "aviation" ? "is-active" : ""}`}
            onClick={() => setActiveModuleTab("aviation")}
          >
            <Plane size={16} />
            <span>全球实时航班</span>
          </button>
          <button
            type="button"
            className={`game-nav-tab-btn ${activeModuleTab === "satellites" ? "is-active" : ""}`}
            onClick={() => setActiveModuleTab("satellites")}
          >
            <Satellite size={16} />
            <span>全球实时卫星</span>
          </button>
        </div>
      </div>

      {/* 2. 标题区与右侧控制栏 */}
      <div className="travel-game-header-row">
        <div className="travel-game-title-group">
          <h2 className="notes-hero-title">
            {activeModuleTab === "aviation" ? (
              <Plane className="notes-hero-icon" size={24} color="#00E5FF" />
            ) : activeModuleTab === "satellites" ? (
              <Satellite className="notes-hero-icon" size={24} color="#38BDF8" />
            ) : (
              <RadioTower className="notes-hero-icon" size={24} color="#0284c7" />
            )}
            <span className="game-hero-brand-text">LIVE WORLD</span>
            <span className="notes-title-sub">
              {activeModuleTab === "aviation"
                ? "全球实时航班"
                : activeModuleTab === "satellites"
                ? "全球实时卫星"
                : "全球实时摄像头"}
            </span>
          </h2>
          <p className="travel-game-subtitle">
            <Sparkles size={16} className="game-sub-icon" />
            <span>
              {activeModuleTab === "aviation"
                ? "接入全球多源 ADS-B 航空网络，实时雷达监测飞行状态航空器"
                : activeModuleTab === "satellites"
                ? "基于 CelesTrak 公开 GP 轨道要素，实时追踪在轨卫星与轨迹"
                : "接入全球 40,000+ 公开探头与 24/7 高清连续视频流，纵览全球实时景象"}
            </span>
          </p>
        </div>

        {/* 右侧操作按钮群组 */}
        <div className="travel-game-header-actions">
          {renderControlsToolbar(false)}
        </div>
      </div>

      {/* 3. 核心地球黑盒容器 */}
      <div
        className={`livecam-shell ${isFullscreen ? "is-fullscreen" : ""} ${themeStyles.isLightSide ? "is-light-theme" : ""}`}
        style={themeStyles}
      >
        {/* 全屏状态下的顶部悬浮功能栏 */}
        {isFullscreen && renderControlsToolbar(true)}

        {/* 左侧多维筛选与探索侧栏 (根据当前功能选项卡三路动态切换) */}
        {activeModuleTab === "cameras" ? (
          <LiveCamsSidebar
            cameras={displayedCameras}
            selectedContinent={selectedContinent}
            onSelectContinent={setSelectedContinent}
            streamFilter={streamFilter}
            onSelectStreamFilter={setStreamFilter}
            totalCount={continentCameras.length}
            liveCount={liveCount}
            snapshotCount={snapshotCount}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            selectedCameraId={selectedCamera?.id}
            onSelectCamera={handleSelectCamera}
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
          />
        ) : activeModuleTab === "aviation" ? (
          <AviationSidebar
            flightsData={flightsData}
            selectedCategory={selectedFlightCategory}
            onSelectCategory={setSelectedFlightCategory}
            searchQuery={flightSearchQuery}
            onSearchChange={setFlightSearchQuery}
            selectedFlight={selectedFlight}
            onSelectFlight={handleSelectFlight}
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
            onRefresh={() => loadFlights(true)}
            isLoading={isFlightsLoading}
          />
        ) : (
          <SatelliteSidebar
            catalog={satState.catalog}
            isLoading={satState.isLoading}
            rateLimitMessage={satState.rateLimitMessage}
            selectedCategory={satState.selectedCategory}
            onSelectCategory={satState.setSelectedCategory}
            searchQuery={satState.searchQuery}
            onSearchChange={satState.setSearchQuery}
            filteredSatellites={satState.filteredSatellites}
            selectedNoradId={satState.selectedNoradId}
            onSelectSatellite={(sat) => handleSelectSatellite(sat, true)}
            validCount={satState.validCount}
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
            onRefresh={satState.refreshCatalog}
            isLightTheme={themeStyles.isLightSide}
          />
        )}

        {/* MapLibre 核心共用地图画布 */}
        <LiveCamsMap
          cameras={displayedCameras}
          projectionMode={projectionMode}
          baseMapType={baseMapType}
          dayNightVisible={dayNightVisible}
          selectedCamera={selectedCamera}
          onSelectCamera={handleSelectCamera}
          onMapReady={setMapInstance}
          resetTrigger={resetTrigger}
          mapTheme={mapTheme}
          activeModuleTab={activeModuleTab}
          flights={displayedFlights}
          selectedFlight={selectedFlight}
          flightRouteData={flightRouteData}
          onSelectFlight={handleSelectFlight}
          filteredSatellites={satState.filteredSatellites}
          satellitePositionsRef={satState.positionsRef}
          satelliteRevision={satState.positionRevision}
          selectedSatellite={satState.selectedSatellite}
          selectedOrbit={satState.selectedOrbit}
          showOrbitTrack={satState.showOrbitTrack}
          followSelectedSatellite={satState.followSelected}
          onSelectSatellite={(sat) => handleSelectSatellite(sat, false)}
          onCancelFollowSatellite={() => satState.setFollowSelected(false)}
        />

        {/* 右侧抽屉 (摄像头播放器 / 航班战术详情面板 / 卫星轨道详情面板) */}
        {activeModuleTab === "cameras" && selectedCamera && (
          <CameraViewer
            key={selectedCamera.id}
            camera={selectedCamera}
            onClose={() => setSelectedCamera(null)}
            onNextCamera={handleNextCamera}
            onStreamError={handleCameraStreamError}
          />
        )}

        {activeModuleTab === "aviation" && selectedFlight && (
          <FlightViewer
            key={selectedFlight.icao24}
            flight={selectedFlight}
            routeData={flightRouteData}
            isRouteLoading={flightRouteLoading}
            isSnapshot={Boolean(flightsData.isSnapshot)}
            isCloudSync={Boolean(flightsData.isCloudSync)}
            dataTimestamp={flightsData.timestamp}
            onClose={() => setSelectedFlight(null)}
            onLocate={handleLocateFlight}
            onFitRoute={handleFitFlightRoute}
            onRandomFlight={handleRandomFlight}
          />
        )}

        {activeModuleTab === "satellites" && satState.selectedSatellite && (
          <SatelliteViewer
            key={satState.selectedSatellite.noradId}
            satellite={satState.selectedSatellite}
            telemetry={satState.selectedTelemetry}
            catalog={satState.catalog}
            showOrbitTrack={satState.showOrbitTrack}
            onToggleOrbitTrack={() => satState.setShowOrbitTrack((v) => !v)}
            followSelected={satState.followSelected}
            onToggleFollow={() => satState.setFollowSelected((v) => !v)}
            onLocate={handleLocateSatellite}
            onClose={() => satState.selectSatellite(null)}
            isLightTheme={themeStyles.isLightSide}
          />
        )}

        {/* 底部信息状态栏 */}
        <LiveCamsStatusBar
          map={mapInstance}
          projectionMode={projectionMode}
          baseMapType={baseMapType}
          activeModuleTab={activeModuleTab}
          flightCount={flightsData.total}
          flightSyncInfo={{
            timestamp: flightsData.timestamp,
            isSnapshot: Boolean(flightsData.isSnapshot),
            isCloudSync: Boolean(flightsData.isCloudSync),
          }}
          satelliteCount={satState.validCount || satState.catalog?.totalCount || 0}
        />
      </div>

      {/* 地图多样性配色弹窗 */}
      <MapThemeModal
        isOpen={isThemeModalOpen}
        onClose={() => setIsThemeModalOpen(false)}
        currentTheme={mapTheme}
        onThemeChange={handleThemeChange}
        onResetTheme={handleResetTheme}
        activeModuleTab={activeModuleTab}
      />
    </div>
  );
}
