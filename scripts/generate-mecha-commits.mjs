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
const RAIL_TOP_Y = 252;
const RAIL_BOT_Y = 258;

// Turret pivot in mecha-local coordinates & barrel length
const PIVOT_X = 6;
const PIVOT_Y = 224;
const BARREL_LEN = 30;
const STANCE_OFFSET = 18; // Mecha stops 18px left of target column so turret pitches forward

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
// 4. Smart Patrol Pacing & Synchronized Ballistic Choreography (24s loop)
// ----------------------------------------------------------------------------
const N = Math.max(1, targets.length);
const START_P = 3.5;
const END_P = 91.5;
const STEP = (END_P - START_P) / N;
const pct = (v) => `${v.toFixed(2)}%`;

let mechaKf = `0%{transform:translateX(-95px);opacity:0}\n1.5%{opacity:1}\n`;
let turretRotKf = `0%{transform:rotate(14deg)}\n`;
let barrelRecoilKf = `0%,100%{transform:translateY(0px)}\n`;
let sledRecoilKf = `0%,100%{transform:translateY(0px)}\n`;
let thrusterKf = `0%{opacity:0.95;transform:scaleX(1.2)}\n`;

const perShotCss = [];
const perShotElements = [];

targets.forEach((t, i) => {
  const t0 = START_P + i * STEP;
  const tArrive = t0 + STEP * 0.36;
  const tLock = t0 + STEP * 0.44;
  const tFire = t0 + STEP * 0.72; // ~180ms optical lock before fire
  const tAfter = t0 + STEP * 0.90;

  const mechaX = t.cx - STANCE_OFFSET;
  const dx = t.cx - (mechaX + PIVOT_X);
  const dy = PIVOT_Y - t.cy;
  const angleRad = Math.atan2(dx, dy);
  const angleDeg = (angleRad * 180) / Math.PI;

  const muzzleX = mechaX + PIVOT_X + BARREL_LEN * Math.sin(angleRad);
  const muzzleY = PIVOT_Y - BARREL_LEN * Math.cos(angleRad);
  const beamLen = Math.hypot(t.cx - muzzleX, t.cy - muzzleY);

  // Patrol position + thruster flare ONLY during lateral transit
  mechaKf += `${pct(t0 + 0.05)}{transform:translateX(${(i === 0 ? mechaX - 60 : targets[i - 1].cx - STANCE_OFFSET).toFixed(1)}px);opacity:1}\n`;
  mechaKf += `${pct(tArrive)}{transform:translateX(${mechaX.toFixed(1)}px);opacity:1}\n`;
  mechaKf += `${pct(tAfter)}{transform:translateX(${mechaX.toFixed(1)}px);opacity:1}\n`;

  const prevW = i === 0 ? 0 : targets[i - 1].w;
  const fastBurst = t.w - prevW > 2 ? 1.3 : 0.85;
  thrusterKf += `${pct(t0 + 0.08)}{opacity:0.95;transform:scaleX(${fastBurst})}\n${pct(tArrive - 0.05)}{opacity:0.85;transform:scaleX(0.9)}\n${pct(tArrive + 0.08)}{opacity:0;transform:scaleX(0.2)}\n${pct(tAfter)}{opacity:0;transform:scaleX(0.2)}\n`;

  // Dynamic turret pitch into firing alignment
  turretRotKf += `${pct(tArrive)}{transform:rotate(${angleDeg.toFixed(2)}deg)}\n${pct(tAfter)}{transform:rotate(${angleDeg.toFixed(2)}deg)}\n`;

  // Barrel 4px local-axis recoil + subtle sled settle
  barrelRecoilKf += `${pct(tFire - 0.08)}{transform:translateY(0px)}${pct(tFire + 0.14)}{transform:translateY(4px)}${pct(tFire + 0.65)}{transform:translateY(0px)}\n`;
  sledRecoilKf += `${pct(tFire - 0.08)}{transform:translateY(0px)}${pct(tFire + 0.14)}{transform:translateY(1.2px)}${pct(tFire + 0.55)}{transform:translateY(0px)}\n`;

  const mx = muzzleX.toFixed(1);
  const my = muzzleY.toFixed(1);
  const bl = beamLen.toFixed(1);

  perShotCss.push(`
@keyframes ls${i}{0%,${pct(tLock - 0.1)}{opacity:0}${pct(tLock)}{opacity:0.45}${pct(tFire - 0.02)}{opacity:0.45}${pct(tFire + 0.06)}{opacity:0}100%{opacity:0}}
@keyframes rk${i}{0%,${pct(tLock - 0.1)}{opacity:0;transform:scale(1.35)}${pct(tLock)}{opacity:1;transform:scale(1)}${pct(tFire + 0.25)}{opacity:1;transform:scale(1)}${pct(tFire + 0.55)}{opacity:0;transform:scale(0.85)}100%{opacity:0}}
@keyframes bm${i}{0%,${pct(tFire - 0.06)}{opacity:0;stroke-dashoffset:${bl}}${pct(tFire + 0.04)}{opacity:1;stroke-dashoffset:0}${pct(tFire + 0.28)}{opacity:1;stroke-dashoffset:0}${pct(tFire + 0.45)}{opacity:0;stroke-dashoffset:-${bl}}100%{opacity:0}}
@keyframes mw${i}{0%,${pct(tFire - 0.04)}{opacity:0;transform:scale(0.3)}${pct(tFire + 0.08)}{opacity:1;transform:scale(1)}${pct(tFire + 0.42)}{opacity:0;transform:scale(1.8)}100%{opacity:0}}
@keyframes cl${i}{0%,${pct(tFire)}{opacity:1;fill:${tierColor(t.count)}}${pct(tFire + 0.08)}{opacity:1;fill:#F0F6FC}${pct(tFire + 0.22)}{opacity:1;fill:#F97316}${pct(tFire + 0.65)}{opacity:0.16;fill:#161B22}${pct(96.5)}{opacity:0.16;fill:#161B22}${pct(99.2)}{opacity:1;fill:${tierColor(t.count)}}100%{opacity:1}}
@keyframes sp${i}{0%,${pct(tFire)}{opacity:0;transform:scale(0.3)}${pct(tFire + 0.14)}{opacity:1;transform:scale(1)}${pct(tFire + 0.72)}{opacity:0;transform:scale(1.6)}100%{opacity:0}}
.ls${i}{animation:ls${i} 24s linear infinite}
.rk${i}{transform-origin:${t.cx}px ${t.cy}px;animation:rk${i} 24s linear infinite}
.bm${i}{stroke-dasharray:${bl};animation:bm${i} 24s linear infinite}
.mw${i}{transform-origin:${mx}px ${my}px;animation:mw${i} 24s linear infinite}
.cl${i}{animation:cl${i} 24s linear infinite}
.sp${i}{transform-origin:${t.cx}px ${t.cy}px;animation:sp${i} 24s linear infinite}`);

  perShotElements.push(
    // Phase 1: Optical Rangefinder Laser Sightline + Corner Lock Brackets
    `<line x1="${mx}" y1="${my}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="0.75" stroke-dasharray="3 3" class="ls${i}"/>`,
    `<g class="rk${i}" fill="none" stroke="#F97316" stroke-width="1"><path d="M${t.x - 3} ${t.y + 2}V${t.y - 3}H${t.x + 2}M${t.x + CELL - 2} ${t.y - 3}H${t.x + CELL + 3}V${t.y + 2}M${t.x - 3} ${t.y + CELL - 2}V${t.y + CELL + 3}H${t.x + 2}M${t.x + CELL - 2} ${t.y + CELL + 3}H${t.x + CELL + 3}V${t.y + CELL - 2}"/></g>`,
    // Phase 2: Railgun Discharge (#F97316 outer rails + #F0F6FC core + Diamond Shockwave)
    `<line x1="${mx}" y1="${my}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="2.4" class="bm${i}"/>`,
    `<line x1="${mx}" y1="${my}" x2="${t.cx}" y2="${t.cy}" stroke="#F0F6FC" stroke-width="0.9" class="bm${i}"/>`,
    `<polygon points="${mx},${(muzzleY - 5).toFixed(1)} ${(muzzleX + 5).toFixed(1)},${my} ${mx},${(muzzleY + 5).toFixed(1)} ${(muzzleX - 5).toFixed(1)},${my}" fill="none" stroke="#F97316" stroke-width="1" class="mw${i}"/>`,
    // Phase 3: 4 Tiny 3px Diagonal Vector Shards
    `<g class="sp${i}" stroke="#F97316" stroke-width="1"><line x1="${t.cx - 8}" y1="${t.cy - 8}" x2="${t.cx - 5}" y2="${t.cy - 5}"/><line x1="${t.cx + 8}" y1="${t.cy - 8}" x2="${t.cx + 5}" y2="${t.cy - 5}"/><line x1="${t.cx - 8}" y1="${t.cy + 8}" x2="${t.cx - 5}" y2="${t.cy + 5}"/><line x1="${t.cx + 8}" y1="${t.cy + 8}" x2="${t.cx + 5}" y2="${t.cy + 5}"/></g>`
  );
});

mechaKf += `94.5%{transform:translateX(1280px);opacity:1}\n96%,100%{transform:translateX(1280px);opacity:0}`;
turretRotKf += `94.5%,100%{transform:rotate(14deg)}`;
thrusterKf += `92.5%{opacity:0.95;transform:scaleX(1.4)}95%,100%{opacity:0;transform:scaleX(0.2)}`;

// ----------------------------------------------------------------------------
// 5. Build Grid, Double-Rail Gantry, Month Ticks & Typography
// ----------------------------------------------------------------------------
const cellsSvg = [];
const railTicks = [];
for (let w = 0; w < weeks.length; w++) {
  const wx = GRID_X + w * PITCH + CELL / 2;
  railTicks.push(`<line x1="${wx}" y1="${RAIL_TOP_Y}" x2="${wx}" y2="${RAIL_BOT_Y}" stroke="#21262D" stroke-width="0.75"/>`);
  for (const day of weeks[w].contributionDays) {
    const x = GRID_X + w * PITCH;
    const y = GRID_Y + day.weekday * PITCH;
    const idx = targetMap.get(`${w}-${day.weekday}`);
    if (idx !== undefined) {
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
.sled{animation:sledRecoil 24s linear infinite}
.turret-gimbal{transform-origin:${PIVOT_X}px ${PIVOT_Y}px;animation:turretRot 24s cubic-bezier(0.22,1,0.36,1) infinite}
.turret-barrel{animation:barrelRecoil 24s linear infinite}
.thruster{transform-origin:-38px 239px;animation:thrusterFlare 24s linear infinite}
.scan-reset{animation:scanReset 24s ease-in-out infinite}
@keyframes mechaPatrol{${mechaKf}}
@keyframes turretRot{${turretRotKf}}
@keyframes barrelRecoil{${barrelRecoilKf}}
@keyframes sledRecoil{${sledRecoilKf}}
@keyframes thrusterFlare{${thrusterKf}}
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

<!-- Precision Double-Rail Gantry (6px tall track with calibration ticks & chamfered end-stops) -->
<line x1="40" y1="${RAIL_TOP_Y}" x2="1160" y2="${RAIL_TOP_Y}" stroke="#30363D" stroke-width="1" shape-rendering="crispEdges"/>
<line x1="40" y1="${RAIL_BOT_Y}" x2="1160" y2="${RAIL_BOT_Y}" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
${railTicks.join("")}
<polygon points="34,250 42,250 42,260 34,260 30,257 30,253" fill="#11161D" stroke="#484F58" stroke-width="1"/>
<polygon points="1166,250 1158,250 1158,260 1166,260 1170,257 1170,253" fill="#11161D" stroke="#484F58" stroke-width="1"/>

${perShotElements.join("")}

<!-- Autonomous Rail-Mounted Tactical Mecha Unit (Zero <rect> primitives) -->
<g class="mecha">
  <!-- Sliding Rail Coordinate Cursor -->
  <polygon points="-24,261 24,261 20,264 -20,264" fill="none" stroke="#30363D" stroke-width="0.75"/>
  <line x1="0" y1="258" x2="0" y2="266" stroke="#F97316" stroke-width="1"/>

  <g class="sled">
    <!-- Layer B: Articulated Dual-Rail Accelerator Turret (Gimbal Pivot at 6, 224) -->
    <g id="mecha-turret" class="turret-gimbal">
      <g class="turret-barrel">
        <!-- Rear Breech Counterweight -->
        <polygon points="1,226 11,226 13,233 -1,233" fill="#161B22" stroke="#484F58" stroke-width="0.75"/>
        <!-- Split-Rail Electromagnetic Blades -->
        <polygon points="2.5,222 4.5,194 5.4,194 5.4,222" fill="#11161D" stroke="#8B949E" stroke-width="0.75"/>
        <polygon points="9.5,222 7.5,194 6.6,194 6.6,222" fill="#11161D" stroke="#8B949E" stroke-width="0.75"/>
        <!-- Glowing Capacitor Core Between Rails -->
        <line x1="6" y1="218" x2="6" y2="200" stroke="#F97316" stroke-width="1"/>
      </g>
      <!-- Circular Mechanical Gimbal Pivot -->
      <circle cx="${PIVOT_X}" cy="${PIVOT_Y}" r="5.5" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
      <circle cx="${PIVOT_X}" cy="${PIVOT_Y}" r="2" fill="#F97316"/>
    </g>

    <!-- Layer A: Heavy Mag-Lev Sled / Stabilizer Base -->
    <g id="mecha-chassis">
      <!-- Twin Rear Micro-Thruster Flare (active only during lateral transit) -->
      <g class="thruster">
        <polygon points="-38,236 -54,234 -46,238 -56,240 -38,241" fill="#F97316" opacity="0.85"/>
        <polygon points="-38,242 -50,242 -42,245 -38,246" fill="#F0F6FC" opacity="0.75"/>
      </g>

      <!-- Twin Rear Comms Antennae (35-deg sweep) -->
      <line x1="-18" y1="226" x2="-30" y2="210" stroke="#484F58" stroke-width="0.75"/>
      <line x1="-14" y1="226" x2="-24" y2="213" stroke="#8B949E" stroke-width="0.75"/>

      <!-- Main Faceted Hexagonal / Trapezoidal Armored Hull -->
      <polygon points="-38,244 -34,231 -14,223 18,223 36,232 42,244 34,249 -32,249" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
      <!-- Recessed Inner Armor Plate -->
      <polygon points="-28,244 -24,234 -10,228 12,228 24,235 28,244" fill="#161B22" stroke="#484F58" stroke-width="0.75"/>

      <!-- Forward Integrated Sensor Pod & Horizontal Slit Visor -->
      <polygon points="18,229 34,232 39,239 22,239" fill="#0D1117" stroke="#8B949E" stroke-width="0.75"/>
      <line x1="23" y1="235.5" x2="36" y2="235.5" stroke="#F97316" stroke-width="1.5"/>

      <!-- 3 Angled Cooling Louvers -->
      <line x1="-18" y1="233" x2="-14" y2="241" stroke="#484F58" stroke-width="1"/>
      <line x1="-13" y1="233" x2="-9" y2="241" stroke="#484F58" stroke-width="1"/>
      <line x1="-8" y1="233" x2="-4" y2="241" stroke="#F97316" stroke-width="0.8"/>

      <!-- Dual Front/Rear Hydraulic Stabilizer Clamps & Micro-Suspension Pistons -->
      <polygon points="-34,249 -20,249 -18,252 -36,252" fill="#161B22" stroke="#8B949E" stroke-width="0.75"/>
      <polygon points="18,249 34,249 36,252 16,252" fill="#161B22" stroke="#8B949E" stroke-width="0.75"/>
      <line x1="-26" y1="245" x2="-26" y2="251" stroke="#484F58" stroke-width="1"/>
      <line x1="26" y1="245" x2="26" y2="251" stroke="#484F58" stroke-width="1"/>
    </g>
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
