// -*- coding: utf-8 -*-
/**
 * CameraViewer.jsx
 * 
 * OSIRIS 仿生监控流播放终端：
 * 1. 深度适配 HLS (.m3u8) 60FPS 实时视频流 (通过 Hls.js 硬件加速解码)；
 * 2. 深度适配 MP4 实况动态切片 (采用后台隐式双缓冲无感更新机制，保障零卡顿、零闪烁平滑过渡)；
 * 3. 规范化 Iframe (配置 strict-origin-when-cross-origin 避免 YouTube 153 报错)；
 * 4. 真实交通实况快照 (自动定时同步)；
 * 5. UI 标识严格分级 (24H 实时视频流 / 实况动态切片 / 实况快照节点)；
 * 6. 底部三按钮交互：刷新通道、访问原站、下一个探头 (安全越界闭环循环)。
 */
import React, { useState, useEffect, useRef } from "react";
import {
  X,
  RefreshCw,
  ExternalLink,
  Radio,
  MapPin,
  Video,
  Eye,
  ShieldAlert,
  Sparkles,
  SkipForward,
  PictureInPicture2,
} from "lucide-react";
import Hls from "hls.js";
import { getCameraTimezone, formatCameraLocalTime } from "./utils/cameraTimezone";

// 格式化地理坐标，附加 N/S 与 E/W 经纬度方位指向
const formatCoordWithDirection = (lat, lng, decimals = 2) => {
  if (typeof lat !== "number" || typeof lng !== "number" || isNaN(lat) || isNaN(lng)) {
    return "-";
  }
  const latDir = lat >= 0 ? "N" : "S";
  const lngDir = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(decimals)}°${latDir}, ${Math.abs(lng).toFixed(decimals)}°${lngDir}`;
};

export default function CameraViewer({ camera, onClose, onNextCamera, onStreamError }) {
  const [currentImgUrl, setCurrentImgUrl] = useState("");
  const [mjpegSlots, setMjpegSlots] = useState(["", ""]);
  const [activeMjpegSlot, setActiveMjpegSlot] = useState(0);
  const [fallbackToImage, setFallbackToImage] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [liveTime, setLiveTime] = useState("");
  const [isMediaLoading, setIsMediaLoading] = useState(true);
  const [mediaError, setMediaError] = useState(false);
  const [isPipActive, setIsPipActive] = useState(false);

  const videoRef = useRef(null);
  const mediaContainerRef = useRef(null);
  const isInViewRef = useRef(true);
  const pausedByOffscreenRef = useRef(false);
  const hlsRef = useRef(null);
  const pendingUpdateUrlRef = useRef(null);
  const mjpegImgRefs = useRef([null, null]);
  const activeMjpegSlotRef = useRef(0);
  activeMjpegSlotRef.current = activeMjpegSlot;
  const mjpegFailsRef = useRef(0);
  const mjpegClearTimerRef = useRef(null);

  // 0. 视口离屏休眠：当实时监控卡片完全滚出视口时自动暂停后台视频解码与定时轮询，滚回视口自动恢复
  useEffect(() => {
    const node = mediaContainerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;
    const syncVideoPlayback = (visible) => {
      isInViewRef.current = visible;
      const vEl = videoRef.current;
      if (!vEl) return;
      const inPip = typeof document !== "undefined" && document.pictureInPictureElement === vEl;
      if (!visible) {
        if (!vEl.paused && !inPip) {
          pausedByOffscreenRef.current = true;
          try { vEl.pause(); } catch {}
        }
      } else if (pausedByOffscreenRef.current) {
        pausedByOffscreenRef.current = false;
        vEl.play().catch(() => {});
      }
    };
    const initRect = node.getBoundingClientRect();
    syncVideoPlayback(initRect.bottom >= -240 && initRect.top <= window.innerHeight + 240);

    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        syncVideoPlayback(Boolean(latest?.isIntersecting));
      },
      { root: null, rootMargin: "240px", threshold: 0 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [camera?.id]);

  // 1. 本地时钟与当地时区时间戳实时更新 (根据探头所在国家及经纬度呈现当地真实时间)
  useEffect(() => {
    if (!camera) return;
    const tz = getCameraTimezone(camera);
    const updateTime = () => {
      if (!isInViewRef.current) return;
      setLiveTime(formatCameraLocalTime(new Date(), tz));
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, [camera]);

  // 2. 媒体流与生命周期管理
  useEffect(() => {
    if (!camera) return;
    setIsMediaLoading(true);
    setMediaError(false);
    setFallbackToImage(false);
    pendingUpdateUrlRef.current = null;

    const media = camera.media || {};
    const mediaType = media.type || "jpg";
    const videoSourceUrl = media.streamUrl || media.url;

    const videoEl = videoRef.current;

    // 清理旧 Hls 实例与媒体源，避免复用引发 MediaSource 报错与假死
    const cleanupVideo = () => {
      if (hlsRef.current) {
        try {
          hlsRef.current.stopLoad();
        } catch (e) {}
        try {
          hlsRef.current.detachMedia();
        } catch (e) {}
        try {
          hlsRef.current.destroy();
        } catch (e) {}
        hlsRef.current = null;
      }
      if (videoEl) {
        try {
          const oldSrc = videoEl.src;
          videoEl.pause();
          videoEl.removeAttribute("src");
          videoEl.load();
          if (oldSrc && oldSrc.startsWith("blob:")) {
            try {
              URL.revokeObjectURL(oldSrc);
            } catch (err) {}
          }
        } catch (e) {}
      }
    };
    cleanupVideo();

    let mp4Timer = null;
    let stallWatchdog = null;
    let hlsRetryTimer = null;
    let activePreloadVideo = null;
    const videoCleanupHandlers = [];
    const bindVideoListener = (el, evt, fn) => {
      if (!el) return;
      el.addEventListener(evt, fn);
      videoCleanupHandlers.push(() => el.removeEventListener(evt, fn));
    };

    // 2.0 播放器假死保护 (Watchdog)：若 HLS 或 MP4 视频等待 22 秒仍处于 0:00 且未收到数据，先尝试自动恢复，若仍无数据再降级
    if (mediaType === "hls" || mediaType === "mp4") {
      stallWatchdog = setTimeout(() => {
        const v = videoRef.current;
        if (v && v.currentTime === 0 && (v.paused || v.readyState < 2)) {
          console.warn("[CameraViewer] Stream buffering past 22s, attempting auto-recovery...");
          if (hlsRef.current) {
            try {
              hlsRef.current.recoverMediaError();
              hlsRef.current.startLoad();
            } catch (e) {}
          }
          // 给予额外 8 秒进行缓冲恢复
          stallWatchdog = setTimeout(() => {
            const v2 = videoRef.current;
            if (v2 && v2.currentTime === 0 && (v2.paused || v2.readyState < 2)) {
              console.warn("[CameraViewer] Stream stalled after recovery timeout");
              onStreamError?.(camera);
              if (hlsRef.current) {
                try { hlsRef.current.destroy(); } catch (e) {}
                hlsRef.current = null;
              }
              const hasRealFeed = media.feedUrl && !media.feedUrl.includes("unsplash.com");
              if (hasRealFeed) {
                setCurrentImgUrl(media.feedUrl);
                setFallbackToImage(true);
                setIsMediaLoading(false);
              } else {
                setIsMediaLoading(false);
                setMediaError(true);
              }
            }
          }, 8000);
        }
      }, 22000);
    }

    const handleClearWatchdog = () => {
      if (stallWatchdog) {
        clearTimeout(stallWatchdog);
        stallWatchdog = null;
      }
    };
    const handleEnterPip = () => setIsPipActive(true);
    const handleLeavePip = () => {
      setIsPipActive(false);
      if (videoEl) videoEl.disablePictureInPicture = true;
    };
    if (videoEl) {
      bindVideoListener(videoEl, "playing", handleClearWatchdog);
      bindVideoListener(videoEl, "timeupdate", handleClearWatchdog);
      bindVideoListener(videoEl, "enterpictureinpicture", handleEnterPip);
      bindVideoListener(videoEl, "leavepictureinpicture", handleLeavePip);
    }

    const runCommonCleanup = () => {
      if (stallWatchdog) clearTimeout(stallWatchdog);
      if (hlsRetryTimer) clearTimeout(hlsRetryTimer);
      if (mp4Timer) clearInterval(mp4Timer);
      if (activePreloadVideo) {
        try {
          activePreloadVideo.oncanplay = null;
          activePreloadVideo.onerror = null;
          activePreloadVideo.removeAttribute("src");
          activePreloadVideo.load();
        } catch (e) {}
        activePreloadVideo = null;
      }
      videoCleanupHandlers.forEach((fn) => fn());
      cleanupVideo();
    };

    // 2.1 HLS 实时视频流
    if (mediaType === "hls" && videoSourceUrl) {
      if (videoRef.current) {
        videoRef.current.muted = true;
        videoRef.current.defaultMuted = true;
      }

      if (Hls.isSupported() && videoRef.current) {
        const hls = new Hls({
          enableWorker: false, // 提高跨环境兼容性
          lowLatencyMode: false, // 禁用 LL-HLS 激进切片，支持常规公共监控流平稳缓冲，杜绝切片空窗假死
          backBufferLength: 30,
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          liveSyncDurationCount: 3, // 保持在直播边缘后 3 个切片处平稳播放，杜绝卡在未生成的实时边缘切片
          liveMaxLatencyDurationCount: 10,
          manifestLoadingTimeOut: 15000,
          manifestLoadingMaxRetry: 5,
          levelLoadingTimeOut: 15000,
          levelLoadingMaxRetry: 5,
          fragLoadingTimeOut: 20000,
          fragLoadingMaxRetry: 6,
        });
        hlsRef.current = hls;

        hls.loadSource(videoSourceUrl);
        hls.attachMedia(videoRef.current);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setIsMediaLoading(false);
          if (videoRef.current) {
            videoRef.current.muted = true;
            videoRef.current.defaultMuted = true;
            if (isInViewRef.current) {
              videoRef.current.play().catch(() => {});
            } else {
              pausedByOffscreenRef.current = true;
              try { videoRef.current.pause(); } catch {}
            }
          }
        });

        // 当成功接收并缓冲音视频分片时，表示流媒体通道活跃连通，立即解除假死超时报警
        hls.on(Hls.Events.FRAG_BUFFERED, () => {
          setIsMediaLoading(false);
          handleClearWatchdog();
        });

        let fatalRetryCount = 0;
        let mediaRetryCount = 0;
        const handleFatalFallback = () => {
          onStreamError?.(camera);
          const hasRealFeed = media.feedUrl && !media.feedUrl.includes("unsplash.com");
          if (hasRealFeed) {
            setCurrentImgUrl(media.feedUrl);
            setFallbackToImage(true);
            setIsMediaLoading(false);
            setMediaError(false);
          } else {
            setIsMediaLoading(false);
            setMediaError(true);
          }
          if (hlsRef.current) {
            try { hlsRef.current.destroy(); } catch (e) {}
            hlsRef.current = null;
          }
        };

        hls.on(Hls.Events.ERROR, (event, data) => {
          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR:
                console.warn("[CameraViewer HLS Network Error] Attempting recovery...", data);
                if (fatalRetryCount < 3) {
                  fatalRetryCount++;
                  hlsRetryTimer = setTimeout(() => {
                    if (hlsRef.current) hlsRef.current.startLoad();
                  }, 1200);
                } else {
                  handleFatalFallback();
                }
                break;
              case Hls.ErrorTypes.MEDIA_ERROR:
                console.warn("[CameraViewer HLS Media Error] Attempting recovery...", data);
                if (mediaRetryCount < 3) {
                  mediaRetryCount++;
                  hls.recoverMediaError();
                } else {
                  handleFatalFallback();
                }
                break;
              default:
                console.warn("[CameraViewer HLS Fatal Error]", data);
                handleFatalFallback();
                break;
            }
          }
        });
      } else if (videoRef.current?.canPlayType("application/vnd.apple.mpegurl")) {
        // Safari 原生 HLS 解码
        const vEl = videoRef.current;
        vEl.muted = true;
        vEl.src = videoSourceUrl;
        bindVideoListener(vEl, "loadedmetadata", () => {
          setIsMediaLoading(false);
          videoRef.current?.play().catch(() => {});
        });
        bindVideoListener(vEl, "error", () => {
          onStreamError?.(camera);
          const hasRealFeed = media.feedUrl && !media.feedUrl.includes("unsplash.com");
          if (hasRealFeed) {
            const probeImg = new Image();
            probeImg.onload = () => {
              setCurrentImgUrl(media.feedUrl);
              setFallbackToImage(true);
              setIsMediaLoading(false);
              setMediaError(false);
            };
            probeImg.onerror = () => {
              setIsMediaLoading(false);
              setMediaError(true);
            };
            probeImg.src = media.feedUrl;
          } else {
            setIsMediaLoading(false);
            setMediaError(true);
          }
        });
      }
    }

    // 2.2 MP4 实况动态切片 (结合双缓冲后台静默探测更新)
    if (mediaType === "mp4" && videoSourceUrl) {
      if (videoRef.current) {
        const vEl = videoRef.current;
        vEl.muted = true;
        vEl.defaultMuted = true;
        vEl.src = videoSourceUrl;
        bindVideoListener(vEl, "loadeddata", () => {
          setIsMediaLoading(false);
          if (isInViewRef.current) {
            videoRef.current?.play().catch(() => {});
          } else {
            pausedByOffscreenRef.current = true;
            try { videoRef.current?.pause(); } catch {}
          }
        });
        bindVideoListener(vEl, "error", () => {
          onStreamError?.(camera);
          const hasRealFeed = media.feedUrl && !media.feedUrl.includes("unsplash.com");
          if (hasRealFeed) {
            const probeImg = new Image();
            probeImg.onload = () => {
              setCurrentImgUrl(media.feedUrl);
              setFallbackToImage(true);
              setIsMediaLoading(false);
              setMediaError(false);
            };
            probeImg.onerror = () => {
              setIsMediaLoading(false);
              setMediaError(true);
            };
            probeImg.src = media.feedUrl;
          } else {
            setIsMediaLoading(false);
            setMediaError(true);
          }
        });

        // 监听播放进度：在当前切片播放到末尾的瞬间，若后台已预备好新切片，无感切换
        const handleTimeUpdate = () => {
          const v = videoRef.current;
          if (!v || !pendingUpdateUrlRef.current) return;
          if (v.duration && v.currentTime >= v.duration - 0.25) {
            const nextSrc = pendingUpdateUrlRef.current;
            pendingUpdateUrlRef.current = null;
            v.src = nextSrc;
            v.play().catch(() => {});
          }
        };
        bindVideoListener(vEl, "timeupdate", handleTimeUpdate);

        // 每隔 60 秒在后台静默预缓冲可能生成的新版视频切片 (页面不可见或离屏时暂停，销毁前释放预载节点)
        mp4Timer = setInterval(() => {
          if (!isInViewRef.current || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
          const sep = videoSourceUrl.includes("?") ? "&" : "?";
          const probeUrl = `${videoSourceUrl}${sep}_t=${Date.now()}`;
          if (activePreloadVideo) {
            try {
              activePreloadVideo.oncanplay = null;
              activePreloadVideo.removeAttribute("src");
              activePreloadVideo.load();
            } catch (e) {}
          }
          const preloadVideo = document.createElement("video");
          preloadVideo.preload = "auto";
          preloadVideo.muted = true;
          preloadVideo.src = probeUrl;
          preloadVideo.oncanplay = () => {
            pendingUpdateUrlRef.current = probeUrl;
            preloadVideo.oncanplay = null;
            preloadVideo.removeAttribute("src");
            preloadVideo.load();
            if (activePreloadVideo === preloadVideo) activePreloadVideo = null;
          };
          activePreloadVideo = preloadVideo;
        }, 60000);
      }
    }

    // 2.3 实况快照轮询 (每 5 秒自动同步一次，后台切走自动暂停)
    if (mediaType === "jpg" || mediaType === "image") {
      const base = media.feedUrl || media.url || media.posterUrl;
      if (base) {
        const sep = base.includes("?") ? "&" : "?";
        setCurrentImgUrl(`${base}${sep}_t=${Date.now()}`);

        const imgTimer = setInterval(() => {
          if (!isInViewRef.current || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
          setCurrentImgUrl(`${base}${sep}_t=${Date.now()}`);
          setRefreshCount((c) => c + 1);
        }, 5000);

        return () => {
          clearInterval(imgTimer);
          runCommonCleanup();
        };
      }
    }

    // 2.4 MJPEG 实时连续视频流：
    // 台湾高公局/交控等 MJPEG 服务端通常约 8-10 秒会主动断开 Transfer-Encoding: chunked 长连接
    // （导致浏览器报 ERR_INCOMPLETE_CHUNKED_ENCODING 并将 <img> 宽高清零变黑）。
    // 这里采用双槽无缝接力：每 6 秒后台预建下一条连接并在首帧解码后秒切，配合 1 秒掉帧看门狗实时重连，做到零黑屏持续播放。
    if (mediaType === "mjpeg") {
      const stream = media.streamUrl || media.feedUrl || media.url;
      if (stream) {
        const buildBustUrl = () => {
          const sep = stream.includes("?") ? "&" : "?";
          return `${stream}${sep}_t=${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        };

        mjpegFailsRef.current = 0;
        activeMjpegSlotRef.current = 0;
        setActiveMjpegSlot(0);
        setMjpegSlots([buildBustUrl(), ""]);
        setIsMediaLoading(false);

        // 每 6 秒后台向备用槽发起新流预热，避免到达服务端 ~8.9 秒断流上限
        const rolloverTimer = setInterval(() => {
          if (!isInViewRef.current || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
          const cur = activeMjpegSlotRef.current;
          const standby = cur === 0 ? 1 : 0;
          setMjpegSlots((prev) => {
            const next = [...prev];
            next[standby] = buildBustUrl();
            return next;
          });
        }, 6000);

        // 每 1 秒巡检当前活跃槽：若遇到提前断流 (complete && naturalWidth === 0)，立即用备用槽重连
        const mjpegWatchdog = setInterval(() => {
          if (!isInViewRef.current || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
          const cur = activeMjpegSlotRef.current;
          const curEl = mjpegImgRefs.current[cur];
          if (curEl && curEl.complete && curEl.naturalWidth === 0) {
            const standby = cur === 0 ? 1 : 0;
            setMjpegSlots((prev) => {
              if (prev[standby]) return prev; // 备用槽已在拉流中
              const next = [...prev];
              next[standby] = buildBustUrl();
              return next;
            });
          }
        }, 1000);

        return () => {
          clearInterval(rolloverTimer);
          clearInterval(mjpegWatchdog);
          if (mjpegClearTimerRef.current) {
            clearTimeout(mjpegClearTimerRef.current);
            mjpegClearTimerRef.current = null;
          }
          // 显式清空 img.src 以强制浏览器立即中止长连接 MJPEG 流
          mjpegImgRefs.current.forEach((imgEl) => {
            if (imgEl) {
              try { imgEl.src = ""; } catch (e) {}
            }
          });
          setMjpegSlots(["", ""]);
          runCommonCleanup();
        };
      }
    }

    return () => {
      runCommonCleanup();
    };
  }, [camera, reconnectNonce]);

  if (!camera) return null;

  const media = camera.media || {};
  const mediaType = media.type || "jpg";

  // UI 严格三级分级逻辑：
  // 1. 连续视频流 (HLS / YouTube / iframe / MJPEG)
  // 2. 动态切片 (MP4)
  // 3. 静态快照 (JPG / image)
  const isHlsOrLive =
    mediaType === "hls" ||
    mediaType === "iframe" ||
    mediaType === "mjpeg" ||
    camera.source === "YouTube Live";
  const isMp4Clip = mediaType === "mp4";
  const isSnapshot = !isHlsOrLive && !isMp4Clip;

  // 手动重新加载（通过递增 reconnectNonce 让 HLS / MP4 / MJPEG 都能从报错/销毁态完整重建连接）
  const handleManualRefresh = () => {
    setIsMediaLoading(true);
    setMediaError(false);
    setFallbackToImage(false);
    pendingUpdateUrlRef.current = null;

    if (mediaType === "hls" || mediaType === "mp4" || mediaType === "mjpeg") {
      setReconnectNonce((n) => n + 1);
    } else {
      const base = media.feedUrl || media.url || media.posterUrl;
      if (base) {
        const sep = base.includes("?") ? "&" : "?";
        setCurrentImgUrl(`${base}${sep}_t=${Date.now()}`);
      }
    }
  };

  // 画中画 (PiP) 模式受控切换
  const handleTogglePip = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement === v) {
        await document.exitPictureInPicture();
        setIsPipActive(false);
      } else {
        v.disablePictureInPicture = false;
        await v.requestPictureInPicture();
        setIsPipActive(true);
      }
    } catch (e) {
      console.warn("[CameraViewer] PiP error:", e);
    }
  };

  return (
    <div className="livecam-viewer-drawer">
      {/* 顶部标题控制栏 */}
      <div className="livecam-viewer-header">
        <div className="livecam-viewer-title-group">
          <div className="livecam-viewer-title" title={camera.name}>
            {camera.name}
          </div>
          <div className="livecam-viewer-meta">
            <MapPin size={12} style={{ flexShrink: 0 }} />
            <span className="livecam-meta-location" title={`${camera.country} · ${camera.city}`}>
              {camera.country} · {camera.city}
            </span>
            <span className="livecam-meta-sep" style={{ opacity: 0.28, flexShrink: 0 }}>|</span>
            {isHlsOrLive ? (
              <span className="livecam-meta-status" style={{ color: "#00e676" }}>
                <span className="livecam-live-indicator-dot" />
                24H 实时视频流
              </span>
            ) : isMp4Clip ? (
              <span className="livecam-meta-status" style={{ color: "#38bdf8" }}>
                <span className="livecam-clip-indicator-dot" />
                实况动态切片
              </span>
            ) : (
              <span className="livecam-meta-status" style={{ color: "#00e5ff" }}>
                ● 实况快照节点
              </span>
            )}
          </div>
        </div>

        <div className="livecam-viewer-header-actions" style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {(mediaType === "hls" || mediaType === "mp4") && (
            <button
              type="button"
              className={`livecam-icon-btn ${isPipActive ? "is-active" : ""}`}
              onClick={handleTogglePip}
              title={isPipActive ? "退出画中画" : "画中画悬浮播放"}
            >
              <PictureInPicture2 size={16} />
            </button>
          )}
          <button
            type="button"
            className="livecam-icon-btn"
            onClick={onClose}
            title="关闭监控窗口"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* 视频/图像播放主视口 */}
      <div className="livecam-media-container" ref={mediaContainerRef}>
        {mediaError ? (
          <div className="livecam-media-fallback-error">
            <ShieldAlert size={36} color="#ff3d3d" />
            <div className="livecam-fallback-title">该监控流目前受到源端网络或跨域限制</div>
            <div className="livecam-fallback-sub">
              可直接访问官方原始广播站进行高清观看，或一键切换下一个探头
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap", justifyContent: "center" }}>
              <button
                type="button"
                className="livecam-action-btn primary"
                onClick={handleManualRefresh}
                style={{ background: "#0284c7", borderColor: "#0284c7", color: "#ffffff" }}
                title="重新发起连线重试"
              >
                <RefreshCw size={13} />
                <span>重新连接通道</span>
              </button>
              {camera.sourceUrl && (
                <a
                  href={camera.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="livecam-action-btn secondary"
                >
                  <ExternalLink size={13} />
                  <span>访问原站</span>
                </a>
              )}
              {onNextCamera && (
                <button
                  type="button"
                  className="livecam-action-btn next"
                  onClick={onNextCamera}
                >
                  <SkipForward size={13} />
                  <span>下一个</span>
                </button>
              )}
            </div>
          </div>
        ) : mediaType === "hls" && !fallbackToImage ? (
          <video
            key={`hls-${camera.id}`}
            ref={videoRef}
            className="livecam-media-element"
            poster={media.posterUrl || media.feedUrl}
            controls
            autoPlay
            muted
            playsInline
            disablePictureInPicture={true}
            controlsList="nodownload noplaybackrate"
          />
        ) : mediaType === "mp4" && !fallbackToImage ? (
          <video
            key={`mp4-${camera.id}`}
            ref={videoRef}
            className="livecam-media-element"
            poster={media.posterUrl || media.feedUrl}
            controls
            autoPlay
            muted
            playsInline
            loop
            disablePictureInPicture={true}
            controlsList="nodownload noplaybackrate"
          />
        ) : mediaType === "iframe" ? (
          <iframe
            src={media.embedUrl}
            title={camera.name}
            className="livecam-media-iframe"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            onLoad={() => setIsMediaLoading(false)}
            onError={() => {
              setIsMediaLoading(false);
              setMediaError(true);
            }}
          />
        ) : mediaType === "mjpeg" && !fallbackToImage ? (
          <div style={{ position: "relative", width: "100%", height: "100%" }}>
            {[0, 1].map((slotIdx) => {
              const slotSrc = mjpegSlots[slotIdx];
              const isActive = activeMjpegSlot === slotIdx;
              if (!slotSrc) return null;
              return (
                <img
                  key={`mjpeg-slot-${slotIdx}`}
                  ref={(el) => {
                    mjpegImgRefs.current[slotIdx] = el;
                  }}
                  src={slotSrc}
                  alt={camera.name}
                  className="livecam-media-element"
                  style={{
                    position: "absolute",
                    inset: 0,
                    zIndex: isActive ? 2 : 1,
                    opacity: isActive ? 1 : 0,
                    pointerEvents: isActive ? "auto" : "none",
                  }}
                  referrerPolicy="no-referrer"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0) {
                      mjpegFailsRef.current = 0;
                      setIsMediaLoading(false);
                      setMediaError(false);
                      if (activeMjpegSlotRef.current !== slotIdx) {
                        const prevSlot = activeMjpegSlotRef.current;
                        activeMjpegSlotRef.current = slotIdx;
                        setActiveMjpegSlot(slotIdx);
                        if (mjpegClearTimerRef.current) clearTimeout(mjpegClearTimerRef.current);
                        mjpegClearTimerRef.current = setTimeout(() => {
                          setMjpegSlots((prev) => {
                            const next = [...prev];
                            next[prevSlot] = "";
                            return next;
                          });
                        }, 150);
                      }
                    }
                  }}
                  onError={() => {
                    mjpegFailsRef.current += 1;
                    // 若备用槽失败仅清理；若活跃槽首次连续失败多次才触发报错降级
                    if (activeMjpegSlotRef.current !== slotIdx) {
                      setMjpegSlots((prev) => {
                        const next = [...prev];
                        next[slotIdx] = "";
                        return next;
                      });
                    } else if (mjpegFailsRef.current >= 4) {
                      setIsMediaLoading(false);
                      onStreamError?.(camera);
                      setMediaError(true);
                    }
                  }}
                />
              );
            })}
          </div>
        ) : (
          <img
            src={currentImgUrl || media.posterUrl}
            alt={camera.name}
            className="livecam-media-element"
            referrerPolicy="no-referrer"
            onLoad={() => setIsMediaLoading(false)}
            onError={() => {
              setIsMediaLoading(false);
              if (
                media.posterUrl &&
                !media.posterUrl.includes("unsplash.com") &&
                currentImgUrl !== media.posterUrl
              ) {
                setCurrentImgUrl(media.posterUrl);
              } else {
                onStreamError?.(camera);
                setMediaError(true);
              }
            }}
          />
        )}

        {/* 画面上的科技态徽章 */}
        <div className="livecam-media-overlay-badge">
          <Radio size={11} className="livecam-pulse-dot" />
          <span>{isHlsOrLive ? "LIVE 60FPS" : isMp4Clip ? "DYNAMIC CLIP" : "LIVE SYNC"}</span>
        </div>

        {/* 画中画快捷悬浮徽章按钮 (仅视频流有效，放置在播放视口右上角) */}
        {(mediaType === "hls" || mediaType === "mp4") && (
          <button
            type="button"
            className={`livecam-media-pip-badge ${isPipActive ? "is-active" : ""}`}
            onClick={handleTogglePip}
            title={isPipActive ? "退出画中画" : "开启画中画悬浮播放"}
          >
            <PictureInPicture2 size={12} />
            <span>{isPipActive ? "退出画中画" : "画中画"}</span>
          </button>
        )}

        {/* 画面右下角时间戳 */}
        <div className="livecam-media-timestamp">
          {liveTime || "LOCAL TIME SYNC"}
        </div>

        {/* 光学取景器四角准星标线 */}
        <span className="livecam-viewfinder-corner is-tl" aria-hidden="true" />
        <span className="livecam-viewfinder-corner is-tr" aria-hidden="true" />
        <span className="livecam-viewfinder-corner is-bl" aria-hidden="true" />
        <span className="livecam-viewfinder-corner is-br" aria-hidden="true" />
      </div>

      {/* 详细信息与元数据 */}
      <div className="livecam-viewer-body">
        <div className="livecam-desc-box">
          <div className="livecam-desc-title">VIEWPOINT BRIEF · 实况简介</div>
          <div className="livecam-desc-text">
            {camera.description || `${camera.country} · ${camera.city} 公开实况视角，接入全球实时监控矩阵。`}
          </div>
        </div>

        <div className="livecam-data-section">
          <div className="livecam-data-section-title">
            <span>STREAM TELEMETRY · 信号遥测</span>
            <span className="livecam-signal-bars" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className="livecam-data-grid">
            <div className="livecam-data-pill">
              <span className="livecam-data-label">地理坐标</span>
              <span
                className="livecam-data-val"
                title={formatCoordWithDirection(camera.lat, camera.lng, 4)}
              >
                {formatCoordWithDirection(camera.lat, camera.lng, 2)}
              </span>
            </div>

            <div className="livecam-data-pill">
              <span className="livecam-data-label">流媒体格式</span>
              <span
                className="livecam-data-val"
                title={`${mediaType.toUpperCase()} ${isHlsOrLive ? "· 实时视频流" : isMp4Clip ? "· 实况动态切片" : "· 道路实况快照"}`}
                style={{
                  color: isHlsOrLive ? "#00e676" : isMp4Clip ? "#38bdf8" : "#00e5ff",
                }}
              >
                {mediaType.toUpperCase()}{" "}
                {isHlsOrLive
                  ? "· 实时视频流"
                  : isMp4Clip
                  ? "· 实况动态切片"
                  : "· 道路实况快照"}
              </span>
            </div>

            <div className="livecam-data-pill">
              <span className="livecam-data-label">广播源机构</span>
              <span className="livecam-data-val" title={camera.source}>
                {camera.source || "OSIRIS Global"}
              </span>
            </div>

            <div className="livecam-data-pill">
              <span className="livecam-data-label">所属大洲 / 地区</span>
              <span className="livecam-data-val">
                {camera.continent}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 底部操作行动按钮 (三按钮并排) */}
      <div className="livecam-viewer-actions">
        <button
          type="button"
          className="livecam-action-btn secondary"
          onClick={handleManualRefresh}
          title="重新请求最新画面数据"
        >
          <RefreshCw size={13} />
          <span>刷新通道</span>
        </button>

        {camera.sourceUrl && (
          <a
            href={camera.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="livecam-action-btn primary"
            title="直达官方原站监控页面"
          >
            <ExternalLink size={13} />
            <span>访问原站</span>
          </a>
        )}

        {onNextCamera && (
          <button
            type="button"
            className="livecam-action-btn next"
            onClick={onNextCamera}
            title="切换至下一路监控探头 (循环播放)"
          >
            <SkipForward size={13} />
            <span>下一个</span>
          </button>
        )}
      </div>
    </div>
  );
}
