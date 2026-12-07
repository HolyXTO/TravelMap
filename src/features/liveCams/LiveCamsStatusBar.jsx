// -*- coding: utf-8 -*-
/**
 * LiveCamsStatusBar.jsx
 * 
 * OSIRIS 风格底部极简半透明状态栏：
 * 实时展示相机视心经纬度、地图缩放层级、3D/2D 投影标识、UTC 时间与开放底图署名。
 */
import React, { useState, useEffect } from "react";
import { Compass, Eye, Clock, Layers } from "lucide-react";
import { formatFlightSyncMeta } from "./services/flightService";

export default function LiveCamsStatusBar({
  map,
  centerCoords = { lat: 0, lng: 15 },
  zoom = 1.8,
  projectionMode = "3d",
  baseMapType = "dark",
  activeModuleTab = "cameras",
  flightCount = 0,
  flightSyncInfo = null,
  satelliteCount = 0,
}) {
  const [coords, setCoords] = useState(centerCoords);
  const [currentZoom, setCurrentZoom] = useState(zoom);
  const [utcTime, setUtcTime] = useState("");

  useEffect(() => {
    if (!map) return;
    let rafId = null;

    const handleUpdate = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        try {
          const c = map.getCenter();
          const z = map.getZoom();
          setCoords({ lat: c.lat, lng: c.lng });
          setCurrentZoom(z);
        } catch {}
      });
    };

    handleUpdate();
    map.on("move", handleUpdate);
    map.on("zoom", handleUpdate);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      map.off("move", handleUpdate);
      map.off("zoom", handleUpdate);
    };
  }, [map]);

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setUtcTime(now.toUTCString().replace("GMT", "UTC"));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  const showFlightSyncInClockSlot =
    activeModuleTab === "aviation" && flightCount > 0 && Boolean(flightSyncInfo?.timestamp);
  const flightSyncMeta = showFlightSyncInClockSlot
    ? formatFlightSyncMeta(
        flightSyncInfo.timestamp,
        Boolean(flightSyncInfo.isSnapshot),
        Boolean(flightSyncInfo.isCloudSync),
      )
    : null;

  const latStr = `${Math.abs(coords.lat).toFixed(2)}°${coords.lat >= 0 ? "N" : "S"}`;
  const lngStr = `${Math.abs(coords.lng).toFixed(2)}°${coords.lng >= 0 ? "E" : "W"}`;

  return (
    <div className="livecam-statusbar">
      <div className="livecam-status-left">
        <div className="livecam-status-item">
          <Compass size={13} color="#00e5ff" />
          <span>{latStr}, {lngStr}</span>
        </div>
        <div className="livecam-status-item">
          <Eye size={13} color="#d4af37" />
          <span>ZOOM {currentZoom.toFixed(1)}</span>
        </div>
        <div className="livecam-status-item">
          <Layers size={13} color="#00e676" />
          <span>{projectionMode.toUpperCase()} · {baseMapType.toUpperCase()}</span>
        </div>
        {activeModuleTab === "aviation" && flightCount > 0 && (
          <div className="livecam-status-item" style={{ color: "#00E5FF" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "#00E5FF", display: "inline-block", marginRight: 4 }} />
            <span>RADAR: {flightCount.toLocaleString()} AIRCRAFT IN AIRSPACE</span>
          </div>
        )}
        {activeModuleTab === "satellites" && satelliteCount > 0 && (
          <div className="livecam-status-item" style={{ color: "#38BDF8" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "#38BDF8", display: "inline-block", marginRight: 4 }} />
            <span>ORBIT: {satelliteCount.toLocaleString()} TRACKED OBJECTS</span>
          </div>
        )}
      </div>

      <div className="livecam-status-right">
        {flightSyncMeta ? (
          <div className="livecam-status-item" title={flightSyncMeta.tooltip}>
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                backgroundColor:
                  flightSyncMeta.mode === "snapshot" ? "#f59e0b" : "#10b981",
                display: "inline-block",
                marginRight: 2,
              }}
            />
            <Clock size={13} />
            <span>{flightSyncMeta.statusBarText}</span>
          </div>
        ) : (
          <div className="livecam-status-item">
            <Clock size={13} />
            <span>{utcTime}</span>
          </div>
        )}
        <div className="livecam-status-item" style={{ opacity: 0.65 }}>
          <span>© CARTO / OSM / Open Data</span>
        </div>
      </div>
    </div>
  );
}
