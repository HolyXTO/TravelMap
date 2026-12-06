#!/usr/bin/env node
/**
 * 全球实时航班定时采集与云端同步脚本 (GitHub Actions / 独立节点通用)
 *
 * 采集策略（按优先级自动容错）：
 *   1. 若配置了 OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET，优先尝试 OpenSky OAuth2 全球全量拉取；
 *   2. 否则（或 OpenSky 屏蔽机房 IP / 超时时），采用 OSIRIS 同款「全球核心航空走廊串行慢扫」：
 *      - 全球军用航空：api.adsb.lol/v2/mil（备源 opendata.adsb.fi/api/v2/mil）
 *      - 全球主要空域：串行慢扫 api.adsb.lol/v2/point/{lat}/{lon}/250（间隔 1.15s，防并发限流）
 *   3. 通过标准 ICAO 24-bit 地址段映射补全每架航空器的注册国家（与前端 airports.js 国旗库完全对齐）；
 *   4. 若配置了 SUPABASE_URL 与 SUPABASE_SERVICE_ROLE_KEY，使用 x-upsert: true 覆盖写入
 *      Supabase Storage 的单个公开文件（默认 live-data/flights.json），永远只占 ~1 MB，不会累积历史文件。
 */

import fs from "fs";
import path from "path";

const USER_AGENT = "TravelMap/1.0 (+https://github.com/HolyXTO/TravelMap)";

// 覆盖全球 32 个高密度航空走廊（半径 250 海里 ≈ 463 km），32 + 1 军机 = 33 次请求/轮，
// 即使按每 2 小时（12 轮/天）且单 IP 计算也仅 396 次/天，低于 adsb.lol 500 次/天限额
const GLOBAL_REGIONS = [
  // 北美 (8)
  { name: "US-NE", lat: 40.8, lon: -74.0 },
  { name: "US-Midwest", lat: 41.8, lon: -87.6 },
  { name: "US-SE-FL", lat: 30.5, lon: -82.5 },
  { name: "US-Texas", lat: 31.2, lon: -97.0 },
  { name: "US-Central", lat: 39.2, lon: -104.5 },
  { name: "US-West-CA", lat: 35.8, lon: -119.5 },
  { name: "US-PNW", lat: 47.4, lon: -122.3 },
  { name: "Canada-East", lat: 44.5, lon: -76.5 },
  // 拉美 (3)
  { name: "Mexico", lat: 19.5, lon: -99.1 },
  { name: "Brazil-SE", lat: -23.0, lon: -46.5 },
  { name: "Argentina", lat: -34.6, lon: -58.4 },
  // 欧洲 (7)
  { name: "UK-Ireland", lat: 52.0, lon: -1.5 },
  { name: "France-Benelux", lat: 49.0, lon: 3.5 },
  { name: "Central-EU", lat: 50.2, lon: 11.5 },
  { name: "Iberia", lat: 40.4, lon: -3.7 },
  { name: "Italy-Alps", lat: 43.8, lon: 12.0 },
  { name: "Scandinavia", lat: 59.0, lon: 15.0 },
  { name: "East-EU-Turkey", lat: 45.0, lon: 25.0 },
  // 中东与南亚 (3)
  { name: "Gulf-Dubai", lat: 25.0, lon: 52.5 },
  { name: "India-North", lat: 28.5, lon: 77.2 },
  { name: "India-South", lat: 15.5, lon: 76.5 },
  // 东亚与东南亚 (8)
  { name: "China-North", lat: 39.8, lon: 116.4 },
  { name: "China-East", lat: 31.2, lon: 120.5 },
  { name: "China-South-HK-TW", lat: 23.2, lon: 115.5 },
  { name: "China-SW", lat: 30.2, lon: 105.0 },
  { name: "Japan", lat: 35.6, lon: 138.5 },
  { name: "Korea-Kyushu", lat: 35.5, lon: 128.5 },
  { name: "SE-Asia-BKK", lat: 13.7, lon: 101.0 },
  { name: "Singapore-MY-ID", lat: 1.5, lon: 104.0 },
  // 大洋洲与非洲 (3)
  { name: "Australia-East", lat: -33.5, lon: 150.5 },
  { name: "NewZealand", lat: -38.5, lon: 175.0 },
  { name: "South-Africa", lat: -26.2, lon: 28.2 },
];

// 国际民航组织 ICAO 24-bit 十六进制地址分配表（严格按起始地址升序，支持二分查找）
const ICAO_COUNTRY_RANGES = [
  [0x004000, 0x0043ff, "Zimbabwe"],
  [0x006000, 0x006fff, "Mozambique"],
  [0x008000, 0x00ffff, "South Africa"],
  [0x010000, 0x017fff, "Egypt"],
  [0x018000, 0x01ffff, "Libya"],
  [0x020000, 0x027fff, "Morocco"],
  [0x028000, 0x02ffff, "Tunisia"],
  [0x030000, 0x0303ff, "Botswana"],
  [0x032000, 0x032fff, "Burundi"],
  [0x034000, 0x034fff, "Cameroon"],
  [0x035000, 0x0353ff, "Comoros"],
  [0x036000, 0x036fff, "Congo"],
  [0x038000, 0x038fff, "Ivory Coast"],
  [0x03e000, 0x03efff, "Gabon"],
  [0x040000, 0x040fff, "Ethiopia"],
  [0x042000, 0x042fff, "Equatorial Guinea"],
  [0x044000, 0x044fff, "Ghana"],
  [0x046000, 0x046fff, "Guinea"],
  [0x048000, 0x0483ff, "Guinea-Bissau"],
  [0x04a000, 0x04a3ff, "Lesotho"],
  [0x04c000, 0x04cfff, "Kenya"],
  [0x050000, 0x050fff, "Liberia"],
  [0x054000, 0x054fff, "Madagascar"],
  [0x058000, 0x058fff, "Malawi"],
  [0x05a000, 0x05a3ff, "Maldives"],
  [0x05c000, 0x05cfff, "Mali"],
  [0x05e000, 0x05e3ff, "Mauritania"],
  [0x060000, 0x0603ff, "Mauritius"],
  [0x062000, 0x062fff, "Niger"],
  [0x064000, 0x064fff, "Nigeria"],
  [0x068000, 0x068fff, "Uganda"],
  [0x06a000, 0x06a3ff, "Qatar"],
  [0x06c000, 0x06cfff, "Central African Republic"],
  [0x06e000, 0x06efff, "Rwanda"],
  [0x070000, 0x070fff, "Senegal"],
  [0x074000, 0x0743ff, "Seychelles"],
  [0x076000, 0x0763ff, "Sierra Leone"],
  [0x078000, 0x078fff, "Somalia"],
  [0x07a000, 0x07a3ff, "Eswatini"],
  [0x07c000, 0x07cfff, "Sudan"],
  [0x080000, 0x080fff, "Tanzania"],
  [0x084000, 0x084fff, "Chad"],
  [0x088000, 0x088fff, "Togo"],
  [0x08a000, 0x08afff, "Zambia"],
  [0x08c000, 0x08cfff, "Democratic Republic of the Congo"],
  [0x090000, 0x090fff, "Angola"],
  [0x094000, 0x0943ff, "Benin"],
  [0x096000, 0x0963ff, "Cape Verde"],
  [0x098000, 0x0983ff, "Djibouti"],
  [0x09a000, 0x09afff, "Gambia"],
  [0x09c000, 0x09cfff, "Burkina Faso"],
  [0x09e000, 0x09e3ff, "Sao Tome and Principe"],
  [0x0a0000, 0x0a7fff, "Algeria"],
  [0x0a8000, 0x0a8fff, "Bahamas"],
  [0x0aa000, 0x0aa3ff, "Barbados"],
  [0x0ab000, 0x0ab3ff, "Belize"],
  [0x0ac000, 0x0acfff, "Colombia"],
  [0x0ae000, 0x0aefff, "Costa Rica"],
  [0x0b0000, 0x0b0fff, "Cuba"],
  [0x0b2000, 0x0b2fff, "El Salvador"],
  [0x0b4000, 0x0b4fff, "Guatemala"],
  [0x0b6000, 0x0b6fff, "Guyana"],
  [0x0b8000, 0x0b8fff, "Haiti"],
  [0x0ba000, 0x0bafff, "Honduras"],
  [0x0bc000, 0x0bc3ff, "Saint Vincent and the Grenadines"],
  [0x0be000, 0x0befff, "Jamaica"],
  [0x0c0000, 0x0c0fff, "Nicaragua"],
  [0x0c2000, 0x0c2fff, "Panama"],
  [0x0c4000, 0x0c4fff, "Dominican Republic"],
  [0x0c6000, 0x0c6fff, "Trinidad and Tobago"],
  [0x0c8000, 0x0c8fff, "Suriname"],
  [0x0ca000, 0x0ca3ff, "Antigua and Barbuda"],
  [0x0cc000, 0x0cc3ff, "Grenada"],
  [0x0d0000, 0x0d7fff, "Mexico"],
  [0x0d8000, 0x0dffff, "Venezuela"],
  [0x100000, 0x1fffff, "Russia"],
  [0x201000, 0x2013ff, "Namibia"],
  [0x202000, 0x2023ff, "Eritrea"],
  [0x300000, 0x33ffff, "Italy"],
  [0x340000, 0x37ffff, "Spain"],
  [0x380000, 0x3bffff, "France"],
  [0x3c0000, 0x3fffff, "Germany"],
  [0x400000, 0x43ffff, "United Kingdom"],
  [0x440000, 0x447fff, "Austria"],
  [0x448000, 0x44ffff, "Belgium"],
  [0x450000, 0x457fff, "Bulgaria"],
  [0x458000, 0x45ffff, "Denmark"],
  [0x460000, 0x467fff, "Finland"],
  [0x468000, 0x46ffff, "Greece"],
  [0x470000, 0x477fff, "Hungary"],
  [0x478000, 0x47ffff, "Norway"],
  [0x480000, 0x487fff, "Netherlands"],
  [0x488000, 0x48ffff, "Poland"],
  [0x490000, 0x497fff, "Portugal"],
  [0x498000, 0x49ffff, "Czech Republic"],
  [0x4a0000, 0x4a7fff, "Romania"],
  [0x4a8000, 0x4affff, "Sweden"],
  [0x4b0000, 0x4b7fff, "Switzerland"],
  [0x4b8000, 0x4bffff, "Turkey"],
  [0x4c0000, 0x4c7fff, "Serbia"],
  [0x4c8000, 0x4c83ff, "Cyprus"],
  [0x4ca000, 0x4cafff, "Ireland"],
  [0x4cc000, 0x4ccfff, "Iceland"],
  [0x4d0000, 0x4d03ff, "Luxembourg"],
  [0x4d2000, 0x4d2fff, "Malta"],
  [0x4d4000, 0x4d43ff, "Monaco"],
  [0x500000, 0x5003ff, "San Marino"],
  [0x501000, 0x5013ff, "Albania"],
  [0x501c00, 0x501fff, "Croatia"],
  [0x502c00, 0x502fff, "Latvia"],
  [0x503c00, 0x503fff, "Lithuania"],
  [0x504c00, 0x504fff, "Moldova"],
  [0x505c00, 0x505fff, "Slovakia"],
  [0x506c00, 0x506fff, "Slovenia"],
  [0x507c00, 0x507fff, "Uzbekistan"],
  [0x508000, 0x50ffff, "Ukraine"],
  [0x510000, 0x5103ff, "Belarus"],
  [0x511000, 0x5113ff, "Estonia"],
  [0x512000, 0x5123ff, "North Macedonia"],
  [0x513000, 0x5133ff, "Bosnia and Herzegovina"],
  [0x514000, 0x5143ff, "Georgia"],
  [0x515000, 0x5153ff, "Tajikistan"],
  [0x516000, 0x5163ff, "Montenegro"],
  [0x600000, 0x6003ff, "Armenia"],
  [0x600800, 0x600bff, "Azerbaijan"],
  [0x601000, 0x6013ff, "Kyrgyzstan"],
  [0x601800, 0x601bff, "Turkmenistan"],
  [0x680000, 0x6803ff, "Bhutan"],
  [0x681000, 0x6813ff, "Micronesia"],
  [0x682000, 0x6823ff, "Mongolia"],
  [0x683000, 0x6833ff, "Kazakhstan"],
  [0x684000, 0x6843ff, "Palau"],
  [0x700000, 0x700fff, "Afghanistan"],
  [0x702000, 0x702fff, "Bangladesh"],
  [0x704000, 0x704fff, "Myanmar"],
  [0x706000, 0x706fff, "Kuwait"],
  [0x708000, 0x708fff, "Laos"],
  [0x70a000, 0x70afff, "Nepal"],
  [0x70c000, 0x70c3ff, "Oman"],
  [0x70e000, 0x70efff, "Cambodia"],
  [0x710000, 0x717fff, "Saudi Arabia"],
  [0x718000, 0x71ffff, "South Korea"],
  [0x720000, 0x727fff, "North Korea"],
  [0x728000, 0x72ffff, "Iraq"],
  [0x730000, 0x737fff, "Iran"],
  [0x738000, 0x73ffff, "Israel"],
  [0x740000, 0x747fff, "Jordan"],
  [0x748000, 0x74ffff, "Lebanon"],
  [0x750000, 0x757fff, "Malaysia"],
  [0x758000, 0x75ffff, "Philippines"],
  [0x760000, 0x767fff, "Pakistan"],
  [0x768000, 0x76ffff, "Singapore"],
  [0x770000, 0x777fff, "Sri Lanka"],
  [0x778000, 0x77ffff, "Syria"],
  [0x780000, 0x7bffff, "China"],
  [0x7c0000, 0x7fffff, "Australia"],
  [0x800000, 0x83ffff, "India"],
  [0x840000, 0x87ffff, "Japan"],
  [0x880000, 0x887fff, "Thailand"],
  [0x888000, 0x88ffff, "Vietnam"],
  [0x890000, 0x890fff, "Yemen"],
  [0x894000, 0x894fff, "Bahrain"],
  [0x895000, 0x8953ff, "Brunei"],
  [0x896000, 0x896fff, "United Arab Emirates"],
  [0x897000, 0x8973ff, "Solomon Islands"],
  [0x898000, 0x898fff, "Papua New Guinea"],
  [0x899000, 0x8993ff, "Taiwan"],
  [0x8a0000, 0x8a7fff, "Indonesia"],
  [0x900000, 0x9003ff, "Marshall Islands"],
  [0x901000, 0x9013ff, "Cook Islands"],
  [0x902000, 0x9023ff, "Samoa"],
  [0xa00000, 0xafffff, "United States"],
  [0xc00000, 0xc3ffff, "Canada"],
  [0xc80000, 0xc87fff, "New Zealand"],
  [0xc88000, 0xc88fff, "Fiji"],
  [0xc8a000, 0xc8a3ff, "Nauru"],
  [0xc8c000, 0xc8c3ff, "Saint Lucia"],
  [0xc8d000, 0xc8d3ff, "Tonga"],
  [0xc8e000, 0xc8e3ff, "Kiribati"],
  [0xc90000, 0xc903ff, "Vanuatu"],
  [0xe00000, 0xe3ffff, "Argentina"],
  [0xe40000, 0xe7ffff, "Brazil"],
  [0xe80000, 0xe80fff, "Chile"],
  [0xe84000, 0xe84fff, "Ecuador"],
  [0xe88000, 0xe88fff, "Paraguay"],
  [0xe8c000, 0xe8cfff, "Peru"],
  [0xe90000, 0xe90fff, "Uruguay"],
  [0xe94000, 0xe94fff, "Bolivia"],
];

function resolveCountryFromHex(hexStr) {
  const clean = String(hexStr || "").trim().replace(/^~/, "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return "";
  const val = parseInt(clean, 16);
  let lo = 0;
  let hi = ICAO_COUNTRY_RANGES.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [start, end, country] = ICAO_COUNTRY_RANGES[mid];
    if (val < start) hi = mid - 1;
    else if (val > end) lo = mid + 1;
    else return country;
  }
  return "";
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
  "A319","A320","A321","A332","A333","A339","A343","A359","A388","A20N","A21N",
  "B737","B738","B739","B38M","B39M","B752","B753","B763","B764",
  "B772","B77L","B77W","B788","B789","B78X","E170","E175","E190","E195","E290","E295",
  "CRJ7","CRJ9","AT43","AT72","AT76","DH8D","BCS1","BCS3","C919","ARJ21",
]);
const BIZJET_OPERATORS = new Set([
  "EJA","EJM","NJE","LXJ","FJO","VJT","XOJ","JTL","WUP","GAJ","DPJ","CLY","TWY",
]);
const AIRLINE_CODE_RE = /^([A-Z]{3})\d/;
const CALLSIGN_RE = /^[A-Z0-9]{3,8}$/;
const MIL_CALLSIGN_RE = /^(RCH|KING|DUKE|EVAC|JAKE|REACH|CONVOY)\d/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function classifyFlight(f) {
  const modelUpper = String(f.t || "").trim().toUpperCase();
  const flightStr = String(f.flight || "").trim().toUpperCase();
  const dbFlags = Number(f.dbFlags || 0);
  if (modelUpper === "TWR" || modelUpper === "GND") return null;

  const lat = Number(f.lat);
  const lon = Number(f.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }

  const hex = String(f.hex || "").toLowerCase().trim();
  if (!hex) return null;

  const callsign = flightStr || hex.toUpperCase();
  const altBaroRaw = f.alt_baro;
  const altIsGroundStr = typeof altBaroRaw === "string" && altBaroRaw.toLowerCase() === "ground";
  const altFeet = typeof altBaroRaw === "number" ? altBaroRaw : (typeof f.alt_geom === "number" ? f.alt_geom : 0);
  const altMeters = altIsGroundStr ? 0 : Math.max(0, Math.round(altFeet * 0.3048));
  const speedKnots = typeof f.gs === "number" ? Math.round(f.gs * 10) / 10 : 0;
  const heading = typeof f.track === "number" ? Math.round(f.track) : 0;

  const catCode = String(f.category || "").toUpperCase();
  const isHeli = HELI_TYPES.has(modelUpper) || f.category_os === 8 || catCode === "A7";
  const isGrounded = Boolean(f.grounded || altIsGroundStr || (typeof altBaroRaw === "number" && altBaroRaw < 100));

  const isOsMilitary = f.category_os === 14;
  const isOsHighPerf = f.category_os === 7 || catCode === "A6";
  const isOsLight = f.category_os === 2 || catCode === "A1";
  const isOsHeavy = f.category_os === 4 || f.category_os === 5 || f.category_os === 6 || catCode === "A3" || catCode === "A4" || catCode === "A5";

  const airlineMatch = AIRLINE_CODE_RE.exec(callsign);
  const airlineCode = airlineMatch ? airlineMatch[1] : "";
  const isGaCallsign = !airlineCode && CALLSIGN_RE.test(flightStr);
  const cruisesLikeAJet = altMeters > 8500 && speedKnots > 300;

  let category = "commercial";
  if (
    f._forceMilitary ||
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

  const country = String(f.country || "").trim() || resolveCountryFromHex(hex);

  return {
    callsign,
    lat: Math.round(lat * 10000) / 10000,
    lng: Math.round(lon * 10000) / 10000,
    alt: altMeters,
    heading,
    speed_knots: speedKnots,
    model: f.t || (isHeli ? "HELI" : "Unknown"),
    icao24: hex,
    registration: f.r || "",
    squawk: f.squawk || "",
    airline_code: airlineCode,
    aircraft_category: isHeli ? "heli" : "plane",
    category,
    country,
    grounded: isGrounded,
    type: "flight",
  };
}

async function fetchOpenSkyLive() {
  const clientId = (process.env.OPENSKY_CLIENT_ID || "").trim();
  const clientSecret = (process.env.OPENSKY_CLIENT_SECRET || "").trim();
  let bearer = "";

  if (clientId && clientSecret) {
    try {
      const tokenRes = await fetch(
        "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": USER_AGENT,
          },
          body: new URLSearchParams({
            grant_type: "client_credentials",
            client_id: clientId,
            client_secret: clientSecret,
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (tokenRes.ok) {
        const json = await tokenRes.json();
        bearer = json?.access_token || "";
      } else {
        console.log(`[OpenSky] Token HTTP ${tokenRes.status}, falling back to anon check`);
      }
    } catch (err) {
      console.log(`[OpenSky] Token skipped (${err.message})`);
    }
  }

  try {
    const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    const res = await fetch("https://opensky-network.org/api/states/all?extended=1", {
      headers,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      console.log(`[OpenSky] States HTTP ${res.status}`);
      return [];
    }
    const data = await res.json();
    if (!Array.isArray(data?.states) || data.states.length < 500) {
      console.log(`[OpenSky] Insufficient states: ${data?.states?.length || 0}`);
      return [];
    }
    console.log(`[OpenSky] OK: ${data.states.length} raw states (${bearer ? "OAuth2" : "anon"})`);
    return data.states
      .filter((s) => s && s[0] && s[5] != null && s[6] != null)
      .map((s) => ({
        hex: String(s[0]).toLowerCase().trim(),
        flight: s[1] ? String(s[1]).trim() : "",
        country: s[2] || "",
        lon: s[5],
        lat: s[6],
        alt_baro: typeof s[7] === "number" ? s[7] * 3.28084 : null,
        grounded: Boolean(s[8]),
        gs: typeof s[9] === "number" ? s[9] * 1.94384 : null,
        track: s[10] || 0,
        squawk: s[14] || "",
        category_os: s[17],
      }));
  } catch (err) {
    console.log(`[OpenSky] Fetch skipped (${err.message})`);
    return [];
  }
}

async function fetchMilitaryFeed() {
  const endpoints = [
    ["adsb.lol/mil", "https://api.adsb.lol/v2/mil"],
    ["adsb.fi/mil", "https://opendata.adsb.fi/api/v2/mil"],
  ];
  for (const [label, url] of endpoints) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        console.log(`[Military] ${label} HTTP ${res.status}`);
        continue;
      }
      const data = await res.json();
      if (Array.isArray(data?.ac) && data.ac.length > 0) {
        console.log(`[Military] ${label} OK: ${data.ac.length} aircraft`);
        return data.ac.map((item) => ({ ...item, _forceMilitary: true }));
      }
    } catch (err) {
      console.log(`[Military] ${label} error: ${err.message}`);
    }
  }
  return [];
}

async function fetchAdsbLolGlobalSweep() {
  const collected = [];
  let okRegions = 0;
  let failedRegions = 0;
  const gapMs = Number(process.env.SWEEP_GAP_MS) || 2600;

  for (let i = 0; i < GLOBAL_REGIONS.length; i++) {
    const r = GLOBAL_REGIONS[i];
    const url = `https://api.adsb.lol/v2/point/${r.lat}/${r.lon}/250`;
    let success = false;
    let lastStatus = "";

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: AbortSignal.timeout(10000),
        });
        if (res.ok) {
          const data = await res.json();
          const ac = Array.isArray(data?.ac) ? data.ac : [];
          okRegions += 1;
          for (const item of ac) collected.push(item);
          console.log(`  [${String(i + 1).padStart(2, "0")}/${GLOBAL_REGIONS.length}] ${r.name}: ${ac.length}`);
          success = true;
          break;
        }
        lastStatus = `HTTP ${res.status}`;
        if (res.status === 429 && attempt < 2) {
          const retryAfterSec = Number(res.headers.get("retry-after"));
          const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(retryAfterSec * 1000, 45000)
            : (attempt === 0 ? 18000 : 35000);
          console.log(`  [${String(i + 1).padStart(2, "0")}/${GLOBAL_REGIONS.length}] ${r.name}: 429 -> backoff ${(waitMs / 1000).toFixed(0)}s`);
          await sleep(waitMs);
          continue;
        }
        break;
      } catch (err) {
        lastStatus = `ERR ${err.message}`;
        if (attempt < 2) {
          await sleep(4000);
          continue;
        }
      }
    }

    if (!success) {
      failedRegions += 1;
      console.log(`  [${String(i + 1).padStart(2, "0")}/${GLOBAL_REGIONS.length}] ${r.name}: FAILED (${lastStatus})`);
    }
    if (i < GLOBAL_REGIONS.length - 1) {
      await sleep(gapMs);
    }
  }

  console.log(`[adsb.lol sweep] Done: ${okRegions}/${GLOBAL_REGIONS.length} regions OK, ${failedRegions} failed, ${collected.length} raw hits`);
  return { collected, okRegions, failedRegions };
}

async function uploadToSupabaseStorage(payloadJson) {
  const supabaseUrl = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const bucket = (process.env.SUPABASE_FLIGHTS_BUCKET || "live-data").trim();
  const objectPath = (process.env.SUPABASE_FLIGHTS_PATH || "flights.json").trim().replace(/^\/+/, "");

  if (!supabaseUrl || !serviceKey) {
    console.log("[Supabase] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set — dry-run mode (skip upload).");
    return { uploaded: false, reason: "missing_credentials" };
  }

  const authHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };

  // 确保公开存储桶存在（已存在则返回 409 / 400，安全忽略）
  try {
    await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: true,
        file_size_limit: 10 * 1024 * 1024,
        allowed_mime_types: ["application/json"],
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {}

  const uploadUrl = `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`;
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      ...authHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "x-upsert": "true",
      "cache-control": "public, max-age=300",
    },
    body: payloadJson,
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Supabase Storage upload failed (HTTP ${res.status}): ${errText.slice(0, 300)}`);
  }

  const publicUrl = `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${objectPath}`;
  console.log(`[Supabase] Uploaded (upsert) OK -> ${publicUrl}`);
  return { uploaded: true, publicUrl };
}

async function main() {
  const startedAt = Date.now();
  console.log(`[SyncFlights] Starting global flight sync at ${new Date().toISOString()}`);

  const seenHex = new Set();
  const mergedRaw = [];

  // 1. 全球军机（速度快且包含机型和注册号）
  const milRaw = await fetchMilitaryFeed();
  for (const item of milRaw) {
    const hex = String(item.hex || "").toLowerCase().trim();
    if (hex && !seenHex.has(hex)) {
      seenHex.add(hex);
      mergedRaw.push(item);
    }
  }

  // 2. 尝试 OpenSky 全量（若被机房屏蔽则快速跳过）
  let dataSource = "live-adsb";
  let sweepStats = null;
  const openSkyRaw = await fetchOpenSkyLive();

  if (openSkyRaw.length >= 500) {
    dataSource = "live-opensky";
    for (const item of openSkyRaw) {
      if (item.hex && !seenHex.has(item.hex)) {
        seenHex.add(item.hex);
        mergedRaw.push(item);
      }
    }
  } else {
    // 3. 回退 OSIRIS 同款全球核心走廊串行慢扫 (adsb.lol)
    dataSource = "live-adsblol-sweep";
    const sweep = await fetchAdsbLolGlobalSweep();
    sweepStats = { okRegions: sweep.okRegions, totalRegions: GLOBAL_REGIONS.length };
    for (const item of sweep.collected) {
      const hex = String(item.hex || "").toLowerCase().trim();
      if (hex && !seenHex.has(hex)) {
        seenHex.add(hex);
        mergedRaw.push(item);
      }
    }
  }

  const commercial = [];
  const privateFl = [];
  const jets = [];
  const military = [];
  const countryCounter = new Map();
  let unknownCountry = 0;

  for (const raw of mergedRaw) {
    const f = classifyFlight(raw);
    if (!f) continue;
    if (f.country) {
      countryCounter.set(f.country, (countryCounter.get(f.country) || 0) + 1);
    } else {
      unknownCountry += 1;
    }
    if (f.category === "military") military.push(f);
    else if (f.category === "jet") jets.push(f);
    else if (f.category === "private") privateFl.push(f);
    else commercial.push(f);
  }

  const total = commercial.length + privateFl.length + jets.length + military.length;
  console.log("────────────────────────────────────────────");
  console.log(`[SyncFlights] Source: ${dataSource}`);
  console.log(`[SyncFlights] Total classified: ${total} (commercial=${commercial.length}, private=${privateFl.length}, jets=${jets.length}, military=${military.length})`);
  console.log(`[SyncFlights] Countries resolved: ${countryCounter.size} (unmatched hex: ${unknownCountry})`);
  const topCountries = [...countryCounter.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  console.log(`[SyncFlights] Top countries: ${topCountries.map(([c, n]) => `${c}:${n}`).join(", ")}`);
  console.log(`[SyncFlights] China count: ${countryCounter.get("China") || 0}`);

  if (total < 200) {
    console.error(`[SyncFlights] Too few aircraft (${total}) — aborting upload to protect existing cloud snapshot.`);
    process.exit(1);
  }

  const payload = {
    commercial_flights: commercial,
    private_flights: privateFl,
    private_jets: jets,
    military_flights: military,
    total,
    source: dataSource,
    timestamp: new Date().toISOString(),
    counts: {
      total,
      commercial: commercial.length,
      private: privateFl.length,
      jets: jets.length,
      military: military.length,
    },
    ...(sweepStats ? { sweep: sweepStats } : {}),
  };

  const jsonStr = JSON.stringify(payload);
  const sizeKB = Math.round(Buffer.byteLength(jsonStr, "utf8") / 1024);
  console.log(`[SyncFlights] Payload size: ${sizeKB} KB (${(sizeKB / 1024).toFixed(2)} MB), elapsed: ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);

  const outFile = (process.env.LOCAL_OUT_FILE || "").trim();
  if (outFile) {
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    fs.writeFileSync(path.resolve(outFile), jsonStr, "utf8");
    console.log(`[SyncFlights] Wrote local output to ${outFile}`);
  }

  const uploadRes = await uploadToSupabaseStorage(jsonStr);

  // 写入 GitHub Actions Job Summary，方便在网页端一眼查看每次同步概况
  const summaryPath = (process.env.GITHUB_STEP_SUMMARY || "").trim();
  if (summaryPath) {
    const summaryMd = [
      "### ✈️ 全球实时航班云端同步摘要",
      "",
      "| 指标 | 数值 |",
      "| --- | --- |",
      `| 同步时间 (UTC) | \`${payload.timestamp}\` |`,
      `| 数据来源 | \`${dataSource}\` |`,
      `| 航班总数 | **${total.toLocaleString()}** 架 |`,
      `| 分类分布 | 民航 ${commercial.length.toLocaleString()} · 私人 ${privateFl.length.toLocaleString()} · 公务机 ${jets.length.toLocaleString()} · 军用 ${military.length.toLocaleString()} |`,
      `| 覆盖国家 | ${countryCounter.size} 个（中国 ${countryCounter.get("China") || 0} 架） |`,
      `| JSON 体积 | ${sizeKB} KB (${(sizeKB / 1024).toFixed(2)} MB) |`,
      `| Supabase 上传 | ${uploadRes.uploaded ? `✅ 已覆盖更新 (\`${uploadRes.publicUrl}\`)` : `⚠️ 跳过 (${uploadRes.reason})`} |`,
      "",
    ].join("\n");
    try {
      fs.appendFileSync(summaryPath, summaryMd, "utf8");
    } catch {}
  }
}

main().catch((err) => {
  console.error("[SyncFlights] Fatal error:", err);
  process.exit(1);
});
