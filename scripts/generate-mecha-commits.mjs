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
      // Realistic sparse-to-clustered activity (~45 active days)
      const count = seed > 0.87 ? Math.floor((seed - 0.87) * 80) + 1 : 0;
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
// 3. Grid Layout & Target Partitioning (Cap at 70, Pool A Mecha ~55%, Pool B Drones ~45%)
// ----------------------------------------------------------------------------
const GRID_X = 72;
const GRID_Y = 58;
const CELL = 16;
const GAP = 4;
const PITCH = CELL + GAP; // 20px
const GRID_W = 53 * PITCH - GAP; // 1056px
const GRID_H = 7 * PITCH - GAP; // 136px
const RAIL_TOP_Y = 252;
const RAIL_BOT_Y = 258;

const PIVOT_X = 6;
const PIVOT_Y = 224;
const BARREL_LEN = 30;
const STANCE_OFFSET = 18;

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

// Collect all active cells
const allActive = [];
for (let w = 0; w < weeks.length; w++) {
  for (const day of weeks[w].contributionDays) {
    if (day.contributionCount > 0) {
      const x = GRID_X + w * PITCH;
      const y = GRID_Y + day.weekday * PITCH;
      allActive.push({
        w,
        d: day.weekday,
        x,
        y,
        cx: x + CELL / 2,
        cy: y + CELL / 2,
        count: day.contributionCount,
        color: tierColor(day.contributionCount),
      });
    }
  }
}

// Cap at 70 by prioritizing highest-commit days and distributing across columns
let choreoCells = allActive;
if (allActive.length > 70) {
  const byIntensity = [...allActive].sort((a, b) => b.count - a.count || a.w - b.w);
  const picked = byIntensity.slice(0, 70);
  picked.sort((a, b) => a.w - b.w || a.d - b.d);
  choreoCells = picked;
}

// Partition Pool A (~55% highest-intensity) -> Mecha, Pool B (~45% remaining) -> Drones
const poolASize = Math.max(1, Math.round(choreoCells.length * 0.55));
const sortedByCount = [...choreoCells].sort((a, b) => b.count - a.count || a.w - b.w);
const poolASet = new Set(sortedByCount.slice(0, poolASize).map((c) => `${c.w}-${c.d}`));

const mechaTargets = choreoCells.filter((c) => poolASet.has(`${c.w}-${c.d}`));
const residualTargets = choreoCells.filter((c) => !poolASet.has(`${c.w}-${c.d}`));

// Nearest-neighbor ordering for deliberate flight paths
function nearestNeighborOrder(cells, startX, startY) {
  const rem = [...cells];
  const ordered = [];
  let cx = startX;
  let cy = startY;
  while (rem.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < rem.length; i++) {
      const dist = Math.hypot(rem[i].cx - cx, rem[i].cy - cy);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    const next = rem.splice(bestIdx, 1)[0];
    ordered.push(next);
    cx = next.cx;
    cy = next.cy;
  }
  return ordered;
}

// Split residual targets between Drone Alpha (left/even) and Drone Beta (right/odd)
const midIdx = Math.ceil(residualTargets.length / 2);
const alphaTargets = nearestNeighborOrder(residualTargets.slice(0, midIdx), 120, 40);
const betaTargets = nearestNeighborOrder(residualTargets.slice(midIdx), 1080, 40);

// ----------------------------------------------------------------------------
// 4. Helpers for Monotonic 2-Decimal Keyframes (30s Seamless 3-Act Loop)
// ----------------------------------------------------------------------------
const f2 = (n) => Number(n).toFixed(2);
const pct = (n) => `${f2(n)}%`;

function monotonicStops(stops) {
  // stops: Array<[percentNumber, cssBody]>
  const sorted = [...stops].sort((a, b) => a[0] - b[0]);
  const out = [];
  let last = -1;
  for (let [p, body] of sorted) {
    p = Math.max(0, Math.min(100, Number(p.toFixed(2))));
    if (p <= last) p = Number((last + 0.01).toFixed(2));
    if (p > 100) continue;
    last = p;
    out.push(`${f2(p)}%{${body}}`);
  }
  return out.join("");
}

// Helper for cell neutralization -> dashed hollow -> synchronized refresh wave
function buildCellCss(idx, tFire, col, origColor) {
  const restorePct = 87.5 + (col / 52) * 9.5;
  const stops = [
    [0, `opacity:1;fill:${origColor}`],
    [tFire, `opacity:1;fill:${origColor}`],
    [tFire + 0.08, `opacity:1;fill:#F0F6FC`],
    [tFire + 0.24, `opacity:1;fill:#F97316`],
    [tFire + 0.55, `opacity:0.16;fill:#161B22`],
    [restorePct - 0.05, `opacity:0.16;fill:#161B22`],
    [restorePct, `opacity:1;fill:#F97316`],
    [restorePct + 0.45, `opacity:1;fill:${origColor}`],
    [100, `opacity:1;fill:${origColor}`],
  ];
  return `@keyframes cl${idx}{${monotonicStops(stops)}}\n.cl${idx}{animation:cl${idx} 30s linear infinite}`;
}

const cellTargetMap = new Map();
const perShotCss = [];
const perShotElements = [];
let shotIdx = 0;

// ----------------------------------------------------------------------------
// 5. ACT 1: Rail-Mecha Choreography (0% -> 55%)
// ----------------------------------------------------------------------------
const M_START = 2.5;
const M_END = 50.5;
const mStep = (M_END - M_START) / Math.max(1, mechaTargets.length);

const mechaStops = [
  [0, "transform:translateX(-95px);opacity:0"],
  [1.2, "transform:translateX(-30px);opacity:1"],
];
const turretStops = [[0, "transform:rotate(14deg)"]];
const barrelStops = [[0, "transform:translateY(0px)"]];
const sledStops = [[0, "transform:translateY(0px)"]];
const thrusterStops = [[0, "opacity:0.9;transform:scaleX(1.2)"]];

mechaTargets.forEach((t, i) => {
  const t0 = M_START + i * mStep;
  const tArrive = t0 + mStep * 0.36;
  const tLock = t0 + mStep * 0.44;
  const tFire = t0 + mStep * 0.72;
  const tAfter = t0 + mStep * 0.90;

  const mechaX = t.cx - STANCE_OFFSET;
  const prevX = i === 0 ? mechaX - 50 : mechaTargets[i - 1].cx - STANCE_OFFSET;
  const dx = t.cx - (mechaX + PIVOT_X);
  const dy = PIVOT_Y - t.cy;
  const angleRad = Math.atan2(dx, dy);
  const angleDeg = (angleRad * 180) / Math.PI;

  const muzzleX = mechaX + PIVOT_X + BARREL_LEN * Math.sin(angleRad);
  const muzzleY = PIVOT_Y - BARREL_LEN * Math.cos(angleRad);
  const beamLen = Math.hypot(t.cx - muzzleX, t.cy - muzzleY);

  mechaStops.push(
    [t0 + 0.04, `transform:translateX(${f2(prevX)}px);opacity:1`],
    [tArrive, `transform:translateX(${f2(mechaX)}px);opacity:1`],
    [tAfter, `transform:translateX(${f2(mechaX)}px);opacity:1`]
  );

  const prevW = i === 0 ? 0 : mechaTargets[i - 1].w;
  const burst = t.w - prevW > 2 ? 1.3 : 0.85;
  thrusterStops.push(
    [t0 + 0.06, `opacity:0.95;transform:scaleX(${burst})`],
    [tArrive - 0.04, `opacity:0.8;transform:scaleX(0.9)`],
    [tArrive + 0.06, `opacity:0;transform:scaleX(0.2)`],
    [tAfter, `opacity:0;transform:scaleX(0.2)`]
  );

  turretStops.push(
    [tArrive, `transform:rotate(${f2(angleDeg)}deg)`],
    [tAfter, `transform:rotate(${f2(angleDeg)}deg)`]
  );

  barrelStops.push(
    [tFire - 0.06, "transform:translateY(0px)"],
    [tFire + 0.12, "transform:translateY(4px)"],
    [tFire + 0.55, "transform:translateY(0px)"]
  );
  sledStops.push(
    [tFire - 0.06, "transform:translateY(0px)"],
    [tFire + 0.12, "transform:translateY(1.2px)"],
    [tFire + 0.45, "transform:translateY(0px)"]
  );

  const id = shotIdx++;
  cellTargetMap.set(`${t.w}-${t.d}`, id);
  const mx = f2(muzzleX);
  const my = f2(muzzleY);
  const bl = f2(beamLen);

  perShotCss.push(
    `@keyframes ls${id}{${monotonicStops([[0, "opacity:0"], [tLock - 0.05, "opacity:0"], [tLock, "opacity:0.45"], [tFire - 0.02, "opacity:0.45"], [tFire + 0.05, "opacity:0"], [100, "opacity:0"]])}}`,
    `@keyframes rk${id}{${monotonicStops([[0, "opacity:0;transform:scale(1.35)"], [tLock - 0.05, "opacity:0;transform:scale(1.35)"], [tLock, "opacity:1;transform:scale(1)"], [tFire + 0.2, "opacity:1;transform:scale(1)"], [tFire + 0.45, "opacity:0;transform:scale(0.85)"], [100, "opacity:0"]])}}`,
    `@keyframes bm${id}{${monotonicStops([[0, `opacity:0;stroke-dashoffset:${bl}`], [tFire - 0.04, `opacity:0;stroke-dashoffset:${bl}`], [tFire + 0.03, "opacity:1;stroke-dashoffset:0"], [tFire + 0.25, "opacity:1;stroke-dashoffset:0"], [tFire + 0.4, `opacity:0;stroke-dashoffset:-${bl}`], [100, "opacity:0"]])}}`,
    `@keyframes mw${id}{${monotonicStops([[0, "opacity:0;transform:scale(0.3)"], [tFire - 0.03, "opacity:0;transform:scale(0.3)"], [tFire + 0.06, "opacity:1;transform:scale(1)"], [tFire + 0.36, "opacity:0;transform:scale(1.8)"], [100, "opacity:0"]])}}`,
    `@keyframes sp${id}{${monotonicStops([[0, "opacity:0;transform:scale(0.3)"], [tFire, "opacity:0;transform:scale(0.3)"], [tFire + 0.12, "opacity:1;transform:scale(1)"], [tFire + 0.65, "opacity:0;transform:scale(1.6)"], [100, "opacity:0"]])}}`,
    buildCellCss(id, tFire, t.w, t.color),
    `.ls${id}{animation:ls${id} 30s linear infinite}`,
    `.rk${id}{transform-origin:${t.cx}px ${t.cy}px;animation:rk${id} 30s linear infinite}`,
    `.bm${id}{stroke-dasharray:${bl};animation:bm${id} 30s linear infinite}`,
    `.mw${id}{transform-origin:${mx}px ${my}px;animation:mw${id} 30s linear infinite}`,
    `.sp${id}{transform-origin:${t.cx}px ${t.cy}px;animation:sp${id} 30s linear infinite}`
  );

  perShotElements.push(
    `<line x1="${mx}" y1="${my}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="0.75" stroke-dasharray="3 3" class="ls${id}"/>`,
    `<g class="rk${id}" fill="none" stroke="#F97316" stroke-width="1"><path d="M${t.x - 3} ${t.y + 2}V${t.y - 3}H${t.x + 2}M${t.x + CELL - 2} ${t.y - 3}H${t.x + CELL + 3}V${t.y + 2}M${t.x - 3} ${t.y + CELL - 2}V${t.y + CELL + 3}H${t.x + 2}M${t.x + CELL - 2} ${t.y + CELL + 3}H${t.x + CELL + 3}V${t.y + CELL - 2}"/></g>`,
    `<line x1="${mx}" y1="${my}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="2.2" class="bm${id}"/>`,
    `<line x1="${mx}" y1="${my}" x2="${t.cx}" y2="${t.cy}" stroke="#F0F6FC" stroke-width="0.85" class="bm${id}"/>`,
    `<polygon points="${mx},${f2(muzzleY - 5)} ${f2(muzzleX + 5)},${my} ${mx},${f2(muzzleY + 5)} ${f2(muzzleX - 5)},${my}" fill="none" stroke="#F97316" stroke-width="1" class="mw${id}"/>`,
    `<g class="sp${id}" stroke="#F97316" stroke-width="1"><line x1="${t.cx - 8}" y1="${t.cy - 8}" x2="${t.cx - 5}" y2="${t.cy - 5}"/><line x1="${t.cx + 8}" y1="${t.cy - 8}" x2="${t.cx + 5}" y2="${t.cy - 5}"/><line x1="${t.cx - 8}" y1="${t.cy + 8}" x2="${t.cx - 5}" y2="${t.cy + 5}"/><line x1="${t.cx + 8}" y1="${t.cy + 8}" x2="${t.cx + 5}" y2="${t.cy + 5}"/></g>`
  );
});

mechaStops.push(
  [51.5, `transform:translateX(${f2(mechaTargets[mechaTargets.length - 1]?.cx ?? 900)}px);opacity:1`],
  [54.5, "transform:translateX(1280px);opacity:1"],
  [55.5, "transform:translateX(1280px);opacity:0"],
  [100, "transform:translateX(1280px);opacity:0"]
);
turretStops.push([54.5, "transform:rotate(14deg)"], [100, "transform:rotate(14deg)"]);
barrelStops.push([100, "transform:translateY(0px)"]);
sledStops.push([100, "transform:translateY(0px)"]);
thrusterStops.push(
  [51.6, "opacity:0.95;transform:scaleX(1.35)"],
  [54.8, "opacity:0;transform:scaleX(0.2)"],
  [100, "opacity:0;transform:scaleX(0.2)"]
);

// ----------------------------------------------------------------------------
// 6. ACT 2: Autonomous Wingman Drones Choreography (46% -> 86%)
// ----------------------------------------------------------------------------
function buildDroneChoreo(droneTargets, entryX, exitX, offsetDx) {
  const stops = [
    [0, `transform:translate(${entryX}px,-24px);opacity:0`],
    [46.0, `transform:translate(${entryX}px,-24px);opacity:0`],
  ];

  if (droneTargets.length === 0) {
    stops.push([100, `transform:translate(${exitX}px,-24px);opacity:0`]);
    return stops;
  }

  const D_START = 49.5;
  const D_END = 82.0;
  const dStep = (D_END - D_START) / droneTargets.length;

  droneTargets.forEach((t, i) => {
    const t0 = D_START + i * dStep;
    const tArrive = t0 + dStep * 0.38;
    const tLock = t0 + dStep * 0.45;
    const tFire = t0 + dStep * 0.78;
    const tAfter = t0 + dStep * 0.92;

    const wx = Math.max(40, Math.min(1160, t.cx + offsetDx));
    const wy = Math.max(22, t.cy - 26);

    if (i === 0) {
      stops.push([48.5, `transform:translate(${f2(wx)}px,${f2(wy)}px);opacity:1`]);
    }
    stops.push(
      [tArrive, `transform:translate(${f2(wx)}px,${f2(wy)}px);opacity:1`],
      [tAfter, `transform:translate(${f2(wx)}px,${f2(wy)}px);opacity:1`]
    );

    const id = shotIdx++;
    cellTargetMap.set(`${t.w}-${t.d}`, id);
    const ox = f2(wx);
    const oy = f2(wy + 3);
    const bl = f2(Math.hypot(t.cx - wx, t.cy - (wy + 3)));

    perShotCss.push(
      `@keyframes ls${id}{${monotonicStops([[0, "opacity:0"], [tLock - 0.04, "opacity:0"], [tLock, "opacity:0.45"], [tFire - 0.02, "opacity:0.45"], [tFire + 0.04, "opacity:0"], [100, "opacity:0"]])}}`,
      `@keyframes rk${id}{${monotonicStops([[0, "opacity:0;transform:scale(1.3)"], [tLock - 0.04, "opacity:0;transform:scale(1.3)"], [tLock, "opacity:1;transform:scale(1)"], [tFire + 0.16, "opacity:1;transform:scale(1)"], [tFire + 0.35, "opacity:0;transform:scale(0.85)"], [100, "opacity:0"]])}}`,
      `@keyframes bm${id}{${monotonicStops([[0, `opacity:0;stroke-dashoffset:${bl}`], [tFire - 0.03, `opacity:0;stroke-dashoffset:${bl}`], [tFire + 0.03, "opacity:1;stroke-dashoffset:0"], [tFire + 0.2, "opacity:1;stroke-dashoffset:0"], [tFire + 0.32, `opacity:0;stroke-dashoffset:-${bl}`], [100, "opacity:0"]])}}`,
      `@keyframes sp${id}{${monotonicStops([[0, "opacity:0;transform:scale(0.3)"], [tFire, "opacity:0;transform:scale(0.3)"], [tFire + 0.1, "opacity:1;transform:scale(1)"], [tFire + 0.5, "opacity:0;transform:scale(1.5)"], [100, "opacity:0"]])}}`,
      buildCellCss(id, tFire, t.w, t.color),
      `.ls${id}{animation:ls${id} 30s linear infinite}`,
      `.rk${id}{transform-origin:${t.cx}px ${t.cy}px;animation:rk${id} 30s linear infinite}`,
      `.bm${id}{stroke-dasharray:${bl};animation:bm${id} 30s linear infinite}`,
      `.sp${id}{transform-origin:${t.cx}px ${t.cy}px;animation:sp${id} 30s linear infinite}`
    );

    perShotElements.push(
      `<line x1="${ox}" y1="${oy}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="0.6" stroke-dasharray="2.5 2.5" class="ls${id}"/>`,
      `<g class="rk${id}" fill="none" stroke="#F97316" stroke-width="0.9"><path d="M${t.x - 2} ${t.y + 1.5}V${t.y - 2}H${t.x + 1.5}M${t.x + CELL - 1.5} ${t.y - 2}H${t.x + CELL + 2}V${t.y + 1.5}M${t.x - 2} ${t.y + CELL - 1.5}V${t.y + CELL + 2}H${t.x + 1.5}M${t.x + CELL - 1.5} ${t.y + CELL + 2}H${t.x + CELL + 2}V${t.y + CELL - 1.5}"/></g>`,
      `<line x1="${ox}" y1="${oy}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="1.4" class="bm${id}"/>`,
      `<line x1="${ox}" y1="${oy}" x2="${t.cx}" y2="${t.cy}" stroke="#F0F6FC" stroke-width="0.65" class="bm${id}"/>`,
      `<g class="sp${id}" stroke="#F97316" stroke-width="0.9"><line x1="${t.cx - 7}" y1="${t.cy - 7}" x2="${t.cx - 4}" y2="${t.cy - 4}"/><line x1="${t.cx + 7}" y1="${t.cy - 7}" x2="${t.cx + 4}" y2="${t.cy - 4}"/><line x1="${t.cx - 7}" y1="${t.cy + 7}" x2="${t.cx - 4}" y2="${t.cy + 4}"/><line x1="${t.cx + 7}" y1="${t.cy + 7}" x2="${t.cx + 4}" y2="${t.cy + 4}"/></g>`
    );
  });

  stops.push(
    [82.5, `transform:translate(${f2((droneTargets[droneTargets.length - 1].cx + offsetDx))}px,${f2(Math.max(22, droneTargets[droneTargets.length - 1].cy - 26))}px);opacity:1`],
    [85.5, `transform:translate(${exitX}px,-28px);opacity:0`],
    [100, `transform:translate(${exitX}px,-28px);opacity:0`]
  );
  return stops;
}

const alphaStops = buildDroneChoreo(alphaTargets, -40, -40, -16);
const betaStops = buildDroneChoreo(betaTargets, 1240, 1240, 16);

// ----------------------------------------------------------------------------
// 7. Build Grid, Double-Rail Gantry & Month Ticks
// ----------------------------------------------------------------------------
const cellsSvg = [];
const railTicks = [];
for (let w = 0; w < weeks.length; w++) {
  const wx = GRID_X + w * PITCH + CELL / 2;
  railTicks.push(`<line x1="${wx}" y1="${RAIL_TOP_Y}" x2="${wx}" y2="${RAIL_BOT_Y}" stroke="#21262D" stroke-width="0.75"/>`);
  for (const day of weeks[w].contributionDays) {
    const x = GRID_X + w * PITCH;
    const y = GRID_Y + day.weekday * PITCH;
    const idx = cellTargetMap.get(`${w}-${day.weekday}`);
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

// ----------------------------------------------------------------------------
// 8. Assemble & Write dist/mecha-commits.svg
// ----------------------------------------------------------------------------
const waveEndX = 52 * PITCH; // 1040px sweep from Week 0 (x=80) to Week 52 (x=1120)

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 280" width="100%" height="100%" role="img" aria-label="Contribution Telemetry Mecha">
<defs>
<style>
.m{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.mecha{animation:mechaPatrol 30s cubic-bezier(0.22,1,0.36,1) infinite}
.sled{animation:sledRecoil 30s linear infinite}
.turret-gimbal{transform-origin:${PIVOT_X}px ${PIVOT_Y}px;animation:turretRot 30s cubic-bezier(0.22,1,0.36,1) infinite}
.turret-barrel{animation:barrelRecoil 30s linear infinite}
.thruster{transform-origin:-38px 239px;animation:thrusterFlare 30s linear infinite}
.drone-a{animation:droneAlpha 30s cubic-bezier(0.22,1,0.36,1) infinite}
.drone-b{animation:droneBeta 30s cubic-bezier(0.22,1,0.36,1) infinite}
.drone-hover{animation:hoverBob 1.8s ease-in-out infinite}
.drone-thr{animation:thrPulse 0.9s ease-in-out infinite}
.wave-sweep{animation:waveRun 30s linear infinite}
@keyframes mechaPatrol{${monotonicStops(mechaStops)}}
@keyframes turretRot{${monotonicStops(turretStops)}}
@keyframes barrelRecoil{${monotonicStops(barrelStops)}}
@keyframes sledRecoil{${monotonicStops(sledStops)}}
@keyframes thrusterFlare{${monotonicStops(thrusterStops)}}
@keyframes droneAlpha{${monotonicStops(alphaStops)}}
@keyframes droneBeta{${monotonicStops(betaStops)}}
@keyframes hoverBob{0%,100%{transform:translateY(-1.8px)}50%{transform:translateY(1.8px)}}
@keyframes thrPulse{0%,100%{opacity:0.9}50%{opacity:0.3}}
@keyframes waveRun{0%,87%{opacity:0;transform:translateX(0px)}87.5%{opacity:1;transform:translateX(0px)}97%{opacity:1;transform:translateX(${waveEndX}px)}97.8%,100%{opacity:0;transform:translateX(${waveEndX}px)}}
${perShotCss.join("\n")}
</style>

<!-- Trailing Gradient for Synchronized Refresh Wave -->
<linearGradient id="waveTrail" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0%" stop-color="#F97316" stop-opacity="0"/>
  <stop offset="100%" stop-color="#F97316" stop-opacity="0.14"/>
</linearGradient>

<clipPath id="gridClip">
  <rect x="${GRID_X}" y="${GRID_Y}" width="${GRID_W}" height="${GRID_H}"/>
</clipPath>

<!-- Reusable Angular Stealth CAD Micro-Drone (~24x12px, Zero <rect> primitives) -->
<g id="cad-drone">
  <g class="drone-hover">
    <!-- Twin Swept Micro-Wings -->
    <polygon points="-12,-3 -3,-1 -4,3 -10,4" fill="#11161D" stroke="#8B949E" stroke-width="0.85"/>
    <polygon points="12,-3 3,-1 4,3 10,4" fill="#11161D" stroke="#8B949E" stroke-width="0.85"/>
    <line x1="-9" y1="-1" x2="-4" y2="1" stroke="#484F58" stroke-width="0.6"/>
    <line x1="9" y1="-1" x2="4" y2="1" stroke="#484F58" stroke-width="0.6"/>
    <!-- Faceted Diamond/Chevron Fuselage -->
    <polygon points="0,-5 5,0 0,5 -5,0" fill="#161B22" stroke="#8B949E" stroke-width="0.85"/>
    <!-- Central Optical Sensor Eye & Underside Hover-Thruster Tick -->
    <circle cx="0" cy="2" r="1.3" fill="#F97316"/>
    <line x1="-2.5" y1="6.2" x2="2.5" y2="6.2" stroke="#F97316" stroke-width="0.9" class="drone-thr"/>
  </g>
</g>
</defs>

<rect width="1200" height="280" fill="#0D1117"/>
<line x1="72" y1="36" x2="1128" y2="36" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
<text x="72" y="28" class="m" font-size="10" letter-spacing="1.4" fill="#7D8590">COMMIT ACTIVITY</text>
${monthTicks}
${cellsSvg.join("")}

<!-- Synchronized Blueprint Refresh Wave (87% -> 98%) -->
<g clip-path="url(#gridClip)">
  <g class="wave-sweep">
    <rect x="${GRID_X - 56}" y="${GRID_Y}" width="56" height="${GRID_H}" fill="url(#waveTrail)"/>
    <line x1="${GRID_X}" y1="${GRID_Y}" x2="${GRID_X}" y2="${GRID_Y + GRID_H}" stroke="#F97316" stroke-width="1.5"/>
  </g>
</g>
<!-- Top & Bottom Lockstep Calibration Chevrons -->
<g class="wave-sweep">
  <polygon points="${GRID_X - 3},42 ${GRID_X + 3},42 ${GRID_X},46" fill="#F97316"/>
  <polygon points="${GRID_X - 3},250 ${GRID_X + 3},250 ${GRID_X},246" fill="#F97316"/>
</g>

<!-- Precision Double-Rail Gantry -->
<line x1="40" y1="${RAIL_TOP_Y}" x2="1160" y2="${RAIL_TOP_Y}" stroke="#30363D" stroke-width="1" shape-rendering="crispEdges"/>
<line x1="40" y1="${RAIL_BOT_Y}" x2="1160" y2="${RAIL_BOT_Y}" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
${railTicks.join("")}
<polygon points="34,250 42,250 42,260 34,260 30,257 30,253" fill="#11161D" stroke="#484F58" stroke-width="1"/>
<polygon points="1166,250 1158,250 1158,260 1166,260 1170,257 1170,253" fill="#11161D" stroke="#484F58" stroke-width="1"/>

${perShotElements.join("")}

<!-- Autonomous Wingman CAD Drones (Act 2) -->
<g id="drone-alpha" class="drone-a"><use href="#cad-drone"/></g>
<g id="drone-beta" class="drone-b"><use href="#cad-drone"/></g>

<!-- Autonomous Rail-Mounted Tactical Mecha Unit (Act 1) -->
<g class="mecha">
  <polygon points="-24,261 24,261 20,264 -20,264" fill="none" stroke="#30363D" stroke-width="0.75"/>
  <line x1="0" y1="258" x2="0" y2="266" stroke="#F97316" stroke-width="1"/>

  <g class="sled">
    <g id="mecha-turret" class="turret-gimbal">
      <g class="turret-barrel">
        <polygon points="1,226 11,226 13,233 -1,233" fill="#161B22" stroke="#484F58" stroke-width="0.75"/>
        <polygon points="2.5,222 4.5,194 5.4,194 5.4,222" fill="#11161D" stroke="#8B949E" stroke-width="0.75"/>
        <polygon points="9.5,222 7.5,194 6.6,194 6.6,222" fill="#11161D" stroke="#8B949E" stroke-width="0.75"/>
        <line x1="6" y1="218" x2="6" y2="200" stroke="#F97316" stroke-width="1"/>
      </g>
      <circle cx="${PIVOT_X}" cy="${PIVOT_Y}" r="5.5" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
      <circle cx="${PIVOT_X}" cy="${PIVOT_Y}" r="2" fill="#F97316"/>
    </g>

    <g id="mecha-chassis">
      <g class="thruster">
        <polygon points="-38,236 -54,234 -46,238 -56,240 -38,241" fill="#F97316" opacity="0.85"/>
        <polygon points="-38,242 -50,242 -42,245 -38,246" fill="#F0F6FC" opacity="0.75"/>
      </g>
      <line x1="-18" y1="226" x2="-30" y2="210" stroke="#484F58" stroke-width="0.75"/>
      <line x1="-14" y1="226" x2="-24" y2="213" stroke="#8B949E" stroke-width="0.75"/>
      <polygon points="-38,244 -34,231 -14,223 18,223 36,232 42,244 34,249 -32,249" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
      <polygon points="-28,244 -24,234 -10,228 12,228 24,235 28,244" fill="#161B22" stroke="#484F58" stroke-width="0.75"/>
      <polygon points="18,229 34,232 39,239 22,239" fill="#0D1117" stroke="#8B949E" stroke-width="0.75"/>
      <line x1="23" y1="235.5" x2="36" y2="235.5" stroke="#F97316" stroke-width="1.5"/>
      <line x1="-18" y1="233" x2="-14" y2="241" stroke="#484F58" stroke-width="1"/>
      <line x1="-13" y1="233" x2="-9" y2="241" stroke="#484F58" stroke-width="1"/>
      <line x1="-8" y1="233" x2="-4" y2="241" stroke="#F97316" stroke-width="0.8"/>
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
console.log(
  `Active commits found: ${allActive.length} | Choreographed: ${choreoCells.length} (Mecha: ${mechaTargets.length}, Drone Alpha: ${alphaTargets.length}, Drone Beta: ${betaTargets.length}) | Output: dist/mecha-commits.svg (${(bytes / 1024).toFixed(1)} KB)`
);
if (bytes > 350 * 1024) {
  throw new Error(`SVG exceeded 350KB limit: ${bytes} bytes`);
}
