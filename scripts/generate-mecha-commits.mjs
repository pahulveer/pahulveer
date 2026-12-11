import fs from "node:fs";
import path from "node:path";
import opentype from "opentype.js";

const ROOT = process.cwd();
const FONTS_DIR = path.join(ROOT, "fonts");
const DIST_DIR = path.join(ROOT, "dist");
fs.mkdirSync(DIST_DIR, { recursive: true });

// ----------------------------------------------------------------------------
// 1. Load custom font from ./fonts/
// ----------------------------------------------------------------------------
function findFonts(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findFonts(full));
    else if (/\.(ttf|otf)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

const fontFiles = findFonts(FONTS_DIR);
if (fontFiles.length === 0) {
  console.error("ERROR: No .ttf or .otf fonts found in ./fonts/.");
  process.exit(1);
}
const fontPath =
  fontFiles.find((f) => /regular\.ttf$/i.test(f)) ||
  fontFiles.find((f) => /regular\.otf$/i.test(f)) ||
  fontFiles[0];
console.log(`Loaded font: ${path.relative(ROOT, fontPath)}`);

const fontBuf = fs.readFileSync(fontPath);
const displayFont = opentype.parse(
  fontBuf.buffer.slice(fontBuf.byteOffset, fontBuf.byteOffset + fontBuf.byteLength)
);

function textPath(font, text, x, y, fontSize, { letterSpacing = 1, fill = "#F0F6FC", align = "left" } = {}) {
  const scale = fontSize / font.unitsPerEm;
  const glyphs = font.stringToGlyphs(text);
  let totalW = 0;
  for (let i = 0; i < glyphs.length; i++) {
    totalW += glyphs[i].advanceWidth * scale;
    if (i < glyphs.length - 1) totalW += font.getKerningValue(glyphs[i], glyphs[i + 1]) * scale + letterSpacing;
  }
  let cx = x;
  if (align === "center") cx = x - totalW / 2;
  else if (align === "right") cx = x - totalW;

  const p = new opentype.Path();
  for (let i = 0; i < glyphs.length; i++) {
    p.commands.push(...glyphs[i].getPath(cx, y, fontSize).commands);
    cx += glyphs[i].advanceWidth * scale;
    if (i < glyphs.length - 1) cx += font.getKerningValue(glyphs[i], glyphs[i + 1]) * scale + letterSpacing;
  }
  return `<path d="${p.toPathData(2)}" fill="${fill}"/>`;
}

// ----------------------------------------------------------------------------
// 2. Fetch real GitHub contribution calendar (or deterministic local fallback)
// ----------------------------------------------------------------------------
async function fetchContributions() {
  const token = process.env.GITHUB_TOKEN;
  const login = process.env.GITHUB_USERNAME || "pahulveer";

  if (token) {
    const query = `
      query($login: String!) {
        user(login: $login) {
          contributionsCollection {
            contributionCalendar {
              totalContributions
              weeks {
                contributionDays {
                  date
                  contributionCount
                  weekday
                }
              }
            }
          }
        }
      }`;
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "mecha-commits-generator",
      },
      body: JSON.stringify({ query, variables: { login } }),
    });
    if (!res.ok) throw new Error(`GitHub GraphQL HTTP ${res.status}`);
    const json = await res.json();
    if (json.errors) throw new Error(JSON.stringify(json.errors));
    return json.data.user.contributionsCollection.contributionCalendar;
  }

  // Deterministic 53-week local preview fallback
  console.log("GITHUB_TOKEN not set; using deterministic 53-week preview dataset.");
  const weeks = [];
  let totalContributions = 0;
  const start = new Date("2026-01-04T00:00:00Z");
  for (let w = 0; w < 53; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(start.getTime() + (w * 7 + d) * 86400000);
      const seed = Math.abs(Math.sin((w + 1) * 12.9898 + (d + 1) * 78.233) * 43758.5453) % 1;
      const count = seed > 0.52 ? Math.floor((seed - 0.52) * 24) + 1 : 0;
      totalContributions += count;
      days.push({
        date: dt.toISOString().slice(0, 10),
        contributionCount: count,
        weekday: d,
      });
    }
    weeks.push({ contributionDays: days });
  }
  return { totalContributions, weeks };
}

const calendar = await fetchContributions();
const weeks = calendar.weeks.slice(-53);
const totalCommits = calendar.totalContributions;

// ----------------------------------------------------------------------------
// 3. Grid Layout & Target Selection (up to 26 well-spaced shots)
// ----------------------------------------------------------------------------
const GRID_X = 72;
const GRID_Y = 58;
const CELL = 16;
const GAP = 4;
const PITCH = CELL + GAP; // 20px
const RAIL_Y = 258;
const MUZZLE_Y = 212;

const tiers = ["#161B22", "#262C36", "#484F58", "#8B949E", "#F0F6FC"];
const maxCount = Math.max(
  1,
  ...weeks.flatMap((w) => w.contributionDays.map((d) => d.contributionCount))
);
function tierColor(count) {
  if (count <= 0) return tiers[0];
  const r = count / maxCount;
  if (r <= 0.25) return tiers[1];
  if (r <= 0.5) return tiers[2];
  if (r <= 0.75) return tiers[3];
  return tiers[4];
}

// Pick highest-commit cell per active week, then sample up to 26 evenly across weeks
const activeByWeek = [];
for (let w = 0; w < weeks.length; w++) {
  const best = weeks[w].contributionDays
    .filter((d) => d.contributionCount > 0)
    .sort((a, b) => b.contributionCount - a.contributionCount)[0];
  if (best) {
    const x = GRID_X + w * PITCH;
    const y = GRID_Y + best.weekday * PITCH;
    activeByWeek.push({
      w,
      d: best.weekday,
      x,
      y,
      cx: x + CELL / 2,
      cy: y + CELL / 2,
      count: best.contributionCount,
    });
  }
}

const MAX_SHOTS = 26;
const targets = [];
if (activeByWeek.length <= MAX_SHOTS) {
  targets.push(...activeByWeek);
} else {
  for (let i = 0; i < MAX_SHOTS; i++) {
    const idx = Math.round((i / (MAX_SHOTS - 1)) * (activeByWeek.length - 1));
    targets.push(activeByWeek[idx]);
  }
}

const targetMap = new Map();
targets.forEach((t, idx) => targetMap.set(`${t.w}-${t.d}`, idx));

// ----------------------------------------------------------------------------
// 4. Choreography Keyframes (24s seamless loop)
// ----------------------------------------------------------------------------
const N = Math.max(1, targets.length);
const START_P = 3.5;
const END_P = 91.5;
const STEP = (END_P - START_P) / N;

const pct = (v) => `${v.toFixed(2)}%`;

// Mecha horizontal patrol keyframes
let mechaKf = `0%{transform:translateX(-70px);opacity:0}\n1.5%{opacity:1}\n`;
let recoilKf = `0%,100%{transform:translateY(0px)}\n`;
let barrelKf = `0%,100%{transform:translateY(0px)}\n`;
let muzzleKf = `0%,100%{opacity:0;transform:scale(0.4)}\n`;

const perShotCss = [];
const perShotElements = [];

targets.forEach((t, i) => {
  const t0 = START_P + i * STEP;
  const tArrive = t0 + STEP * 0.42;
  const tLock = t0 + STEP * 0.56;
  const tFire = t0 + STEP * 0.68;
  const tAfter = t0 + STEP * 0.88;

  mechaKf += `${pct(tArrive)}{transform:translateX(${t.cx}px);opacity:1}\n`;
  mechaKf += `${pct(tAfter)}{transform:translateX(${t.cx}px);opacity:1}\n`;

  recoilKf += `${pct(tFire - 0.1)}{transform:translateY(0px)}${pct(tFire + 0.15)}{transform:translateY(2.5px)}${pct(tFire + 0.7)}{transform:translateY(0px)}\n`;
  barrelKf += `${pct(tFire - 0.1)}{transform:translateY(0px)}${pct(tFire + 0.12)}{transform:translateY(4px)}${pct(tFire + 0.65)}{transform:translateY(0px)}\n`;
  muzzleKf += `${pct(tFire - 0.1)}{opacity:0;transform:scale(0.4)}${pct(tFire + 0.08)}{opacity:1;transform:scale(1.1)}${pct(tFire + 0.45)}{opacity:0;transform:scale(0.4)}\n`;

  // Per-target reticle, beam, flash, sparks, and cell neutralization
  const beamLen = MUZZLE_Y - t.cy;
  perShotCss.push(`
@keyframes rk${i}{0%,${pct(tLock - 0.1)}{opacity:0;transform:scale(1.35)}${pct(tLock)}{opacity:1;transform:scale(1)}${pct(tFire + 0.2)}{opacity:1;transform:scale(1)}${pct(tFire + 0.5)}{opacity:0;transform:scale(0.8)}100%{opacity:0}}
@keyframes bm${i}{0%,${pct(tFire - 0.08)}{opacity:0;stroke-dashoffset:${beamLen}}${pct(tFire + 0.02)}{opacity:1;stroke-dashoffset:0}${pct(tFire + 0.35)}{opacity:1;stroke-dashoffset:0}${pct(tFire + 0.65)}{opacity:0;stroke-dashoffset:-${beamLen}}100%{opacity:0}}
@keyframes cl${i}{0%,${pct(tFire)}{opacity:1;fill:${tierColor(t.count)}}${pct(tFire + 0.12)}{opacity:1;fill:#F97316}${pct(tFire + 0.65)}{opacity:0.18;fill:#161B22}${pct(96.5)}{opacity:0.18;fill:#161B22}${pct(99.2)}{opacity:1;fill:${tierColor(t.count)}}100%{opacity:1}}
@keyframes sp${i}{0%,${pct(tFire)}{opacity:0;transform:scale(0.3)}${pct(tFire + 0.15)}{opacity:1;transform:scale(1)}${pct(tFire + 0.75)}{opacity:0;transform:scale(1.65)}100%{opacity:0}}
.rk${i}{transform-origin:${t.cx}px ${t.cy}px;animation:rk${i} 24s linear infinite}
.bm${i}{stroke-dasharray:${beamLen};animation:bm${i} 24s linear infinite}
.cl${i}{animation:cl${i} 24s linear infinite}
.sp${i}{transform-origin:${t.cx}px ${t.cy}px;animation:sp${i} 24s linear infinite}`);

  perShotElements.push(
    // Corner Lock Reticle
    `<g class="rk${i}" fill="none" stroke="#F97316" stroke-width="1.1"><path d="M${t.x - 3} ${t.y + 2}V${t.y - 3}H${t.x + 2}M${t.x + CELL - 2} ${t.y - 3}H${t.x + CELL + 3}V${t.y + 2}M${t.x - 3} ${t.y + CELL - 2}V${t.y + CELL + 3}H${t.x + 2}M${t.x + CELL - 2} ${t.y + CELL + 3}H${t.x + CELL + 3}V${t.y + CELL - 2}"/></g>`,
    // Railgun Beam + Core
    `<line x1="${t.cx}" y1="${MUZZLE_Y}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="2.2" class="bm${i}"/>`,
    `<line x1="${t.cx}" y1="${MUZZLE_Y}" x2="${t.cx}" y2="${t.cy}" stroke="#F0F6FC" stroke-width="0.9" class="bm${i}"/>`,
    // 4 Radial Micro-Sparks
    `<g class="sp${i}" stroke="#F97316" stroke-width="1.1"><line x1="${t.cx - 10}" y1="${t.cy - 10}" x2="${t.cx - 5}" y2="${t.cy - 5}"/><line x1="${t.cx + 10}" y1="${t.cy - 10}" x2="${t.cx + 5}" y2="${t.cy - 5}"/><line x1="${t.cx - 10}" y1="${t.cy + 10}" x2="${t.cx - 5}" y2="${t.cy + 5}"/><line x1="${t.cx + 10}" y1="${t.cy + 10}" x2="${t.cx + 5}" y2="${t.cy + 5}"/></g>`
  );
});

mechaKf += `94.5%{transform:translateX(1260px);opacity:1}\n96%,100%{transform:translateX(1260px);opacity:0}`;

// ----------------------------------------------------------------------------
// 5. Build Grid Cells, Month Labels & Typography
// ----------------------------------------------------------------------------
const cellsSvg = [];
for (let w = 0; w < weeks.length; w++) {
  for (const day of weeks[w].contributionDays) {
    const x = GRID_X + w * PITCH;
    const y = GRID_Y + day.weekday * PITCH;
    const idx = targetMap.get(`${w}-${day.weekday}`);
    if (idx !== undefined) {
      // Underlying hollow outline visible once neutralized
      cellsSvg.push(
        `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2" fill="#161B22" stroke="#21262D" stroke-width="1" stroke-dasharray="2 2"/>`,
        `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2" fill="${tierColor(day.contributionCount)}" class="cl${idx}"/>`
      );
    } else {
      cellsSvg.push(
        `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2" fill="${tierColor(day.contributionCount)}"/>`
      );
    }
  }
}

const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const monthTicks = months
  .map((m, i) => {
    const wx = GRID_X + Math.round((i / 12) * 52) * PITCH;
    return `<line x1="${wx}" y1="45" x2="${wx}" y2="51" stroke="#21262D" stroke-width="1"/><text x="${wx + 4}" y="49" class="m" font-size="9.5" fill="#7D8590">${m}</text>`;
  })
  .join("");

const leftCaption = textPath(
  displayFont,
  "CONTRIBUTION TELEMETRY // TARGETING ACTIVE COMMITS",
  72,
  28,
  14.5,
  { letterSpacing: 1.4, fill: "#8B949E" }
);
const rightReadout = textPath(
  displayFont,
  `[${totalCommits}] COMMITS INDEXED`,
  1128,
  28,
  14.5,
  { letterSpacing: 1.4, fill: "#F0F6FC", align: "right" }
);

// ----------------------------------------------------------------------------
// 6. Assemble & Write dist/mecha-commits.svg
// ----------------------------------------------------------------------------
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 280" width="100%" height="100%" role="img" aria-label="Contribution Telemetry Mecha">
<defs>
<style>
.m{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.mecha{animation:mechaPatrol 24s cubic-bezier(0.22,1,0.36,1) infinite}
.recoil{animation:recoilKf 24s linear infinite}
.barrel{animation:barrelKf 24s linear infinite}
.muzzle{transform-origin:0px 212px;animation:muzzleKf 24s linear infinite}
.scan-reset{animation:scanReset 24s ease-in-out infinite}
@keyframes mechaPatrol{${mechaKf}}
@keyframes recoilKf{${recoilKf}}
@keyframes barrelKf{${barrelKf}}
@keyframes muzzleKf{${muzzleKf}}
@keyframes scanReset{0%,96%{opacity:0;transform:translateX(0)}97.5%{opacity:0.85}100%{opacity:0;transform:translateX(1060px)}}
${perShotCss.join("")}
</style>
</defs>
<rect width="1200" height="280" fill="#0D1117"/>
<line x1="72" y1="36" x2="1128" y2="36" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
${leftCaption}
${rightReadout}
${monthTicks}
${cellsSvg.join("")}
<rect x="68" y="56" width="2" height="140" fill="#F97316" class="scan-reset"/>
<line x1="40" y1="258" x2="1160" y2="258" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
<path d="M40 255v6M1160 255v6" stroke="#30363D" stroke-width="1"/>
${perShotElements.join("")}
<g class="mecha">
<g class="recoil">
<!-- CAD Wireframe / Manga-Blueprint Mecha Chassis (44x48px centered on x=0, riding rail y=258) -->
<g class="barrel">
<rect x="-2.5" y="210" width="5" height="14" fill="#161B22" stroke="#F0F6FC" stroke-width="1"/>
<line x1="0" y1="210" x2="0" y2="218" stroke="#F97316" stroke-width="1.2"/>
</g>
<circle cx="0" cy="210" r="4" fill="#F97316" class="muzzle"/>
<!-- Shoulder Pauldrons -->
<polygon points="-22,226 -10,220 -10,236 -20,238" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
<polygon points="22,226 10,220 10,236 20,238" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
<!-- Core Torso & Head Visor -->
<polygon points="-10,222 10,222 13,242 -13,242" fill="#161B22" stroke="#F0F6FC" stroke-width="1"/>
<rect x="-6" y="216" width="12" height="7" fill="#0D1117" stroke="#8B949E" stroke-width="1"/>
<line x1="-4" y1="219.5" x2="4" y2="219.5" stroke="#F97316" stroke-width="1.6"/>
<!-- Stabilizer Thrusters & Rail Skids -->
<path d="M-11 242L-15 256H-5L-4 242M11 242L15 256H5L4 242" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
<line x1="-18" y1="256.5" x2="-3" y2="256.5" stroke="#F97316" stroke-width="1.2"/>
<line x1="3" y1="256.5" x2="18" y2="256.5" stroke="#F97316" stroke-width="1.2"/>
</g>
</g>
</svg>`;

const outPath = path.join(DIST_DIR, "mecha-commits.svg");
fs.writeFileSync(outPath, svg, "utf8");
const bytes = Buffer.byteLength(svg, "utf8");
console.log(`Total commits: ${totalCommits} | Target shots: ${targets.length} | Output: dist/mecha-commits.svg (${(bytes / 1024).toFixed(1)} KB)`);
if (bytes > 300 * 1024) {
  throw new Error(`SVG exceeded 300KB limit: ${bytes} bytes`);
}
