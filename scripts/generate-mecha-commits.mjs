import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const FONTS_DIR = path.join(ROOT, "fonts");
const DIST_DIR = path.join(ROOT, "dist");
fs.mkdirSync(DIST_DIR, { recursive: true });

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
if (findFonts(FONTS_DIR).length === 0) {
  console.error("ERROR: No .ttf or .otf fonts found in ./fonts/.");
  process.exit(1);
}

// ----------------------------------------------------------------------------
// 1. Fetch real GitHub contribution calendar (or deterministic local fallback)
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

// ----------------------------------------------------------------------------
// 2. Grid Layout & Dynamic Workload Balancing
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

const PIVOT_X = 14;
const PIVOT_Y = 224;
const BARREL_LEN = 30;
const STANCE_OFFSET = 22;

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

let choreoCells = allActive;
if (allActive.length > 70) {
  const byIntensity = [...allActive].sort((a, b) => b.count - a.count || a.w - b.w);
  choreoCells = byIntensity.slice(0, 70).sort((a, b) => a.w - b.w || a.d - b.d);
}

const poolASize = Math.max(1, Math.round(choreoCells.length * 0.50));
const sortedByCount = [...choreoCells].sort((a, b) => b.count - a.count || a.w - b.w);
const poolASet = new Set(sortedByCount.slice(0, poolASize).map((c) => `${c.w}-${c.d}`));

const mechaTargets = choreoCells.filter((c) => poolASet.has(`${c.w}-${c.d}`));
const residualTargets = choreoCells
  .filter((c) => !poolASet.has(`${c.w}-${c.d}`))
  .sort((a, b) => a.w - b.w || a.d - b.d);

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

// Exact Bay Anchor (bayX = mechaStageX, bayY = railY - 18)
const avgClusterX =
  choreoCells.reduce((acc, c) => acc + c.cx, 0) / Math.max(1, choreoCells.length);
const mechaStageX = Number(Math.max(180, Math.min(980, avgClusterX)).toFixed(2));
const bayX = mechaStageX;
const bayY = Number((RAIL_TOP_Y - 18).toFixed(2)); // 234

const uavClusters = [[], [], [], []];
for (let i = 0; i < residualTargets.length; i++) {
  const clusterIdx = Math.min(3, Math.floor((i * 4) / residualTargets.length));
  uavClusters[clusterIdx].push(residualTargets[i]);
}
const uavOrdered = uavClusters.map((cluster) => nearestNeighborOrder(cluster, bayX, bayY - 16));

// ----------------------------------------------------------------------------
// 3. Monotonic Keyframe Helpers (30s Seamless Loop)
// ----------------------------------------------------------------------------
const f2 = (n) => Number(n).toFixed(2);

function monotonicStops(stops) {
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

const LOOP_SEC = 22;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function buildCellCss(idx, tFire, col, origColor) {
  const restorePct = 82.5 + (col / 52) * 12.5; // Sweeps 82.5% -> 95.0%, finishes flash by 96.5%
  const stops = [
    [0, `opacity:1;fill:${origColor}`],
    [tFire, `opacity:1;fill:${origColor}`],
    [tFire + 0.08, `opacity:1;fill:#F0F6FC`],
    [tFire + 0.22, `opacity:1;fill:#F97316`],
    [tFire + 0.48, `opacity:0.16;fill:#161B22`],
    [restorePct - 0.05, `opacity:0.16;fill:#161B22`],
    [restorePct, `opacity:1;fill:#F97316`],
    [restorePct + 0.45, `opacity:1;fill:${origColor}`],
    [100, `opacity:1;fill:${origColor}`],
  ];
  return `@keyframes cl${idx}{${monotonicStops(stops)}}\n.cl${idx}{animation:cl${idx} ${LOOP_SEC}s linear infinite}`;
}

const cellTargetMap = new Map();
const perShotCss = [];
const perShotElements = [];
let shotIdx = 0;

// ----------------------------------------------------------------------------
// 4. ACT 1: Rail-Mecha Primary Sweep (0% -> 43.5%) & Stationary Carrier Windows
// ----------------------------------------------------------------------------
const M_START = 1.8;
const M_END = 44.5;
const mStep = (M_END - M_START) / Math.max(1, mechaTargets.length);

const mechaStops = [
  [0, "transform:translateX(-95px);opacity:0"],
  [1.0, "transform:translateX(-30px);opacity:1"],
];
const turretStops = [[0, "transform:rotate(14deg)"]];
const barrelStops = [[0, "transform:translateY(0px)"]];
const sledStops = [[0, "transform:translateY(0px)"]];
const thrusterStops = [[0, "opacity:0.9;transform:scaleX(1.2)"]];
const hatchStops = [
  [0, "transform:translateX(0px)"],
  [45.2, "transform:translateX(0px)"],
  [46.1, "transform:translateX(-8px)"],
  [79.2, "transform:translateX(-8px)"],
  [80.2, "transform:translateX(0px)"],
  [100, "transform:translateX(0px)"],
];

mechaTargets.forEach((t, i) => {
  const t0 = M_START + i * mStep;
  const tArrive = t0 + mStep * 0.36;
  const tLock = t0 + mStep * 0.45;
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
    `.ls${id}{animation:ls${id} ${LOOP_SEC}s linear infinite}`,
    `.rk${id}{transform-origin:${t.cx}px ${t.cy}px;animation:rk${id} ${LOOP_SEC}s linear infinite}`,
    `.bm${id}{stroke-dasharray:${bl};animation:bm${id} ${LOOP_SEC}s linear infinite}`,
    `.mw${id}{transform-origin:${mx}px ${my}px;animation:mw${id} ${LOOP_SEC}s linear infinite}`,
    `.sp${id}{transform-origin:${t.cx}px ${t.cy}px;animation:sp${id} ${LOOP_SEC}s linear infinite}`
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

// Freeze Mecha stationary at mechaStageX during Rapid Launch (46.0%->49.0%) & Recovery (74.0%->80.5%)
mechaStops.push(
  [45.5, `transform:translateX(${f2(mechaStageX)}px);opacity:1`],
  [49.0, `transform:translateX(${f2(mechaStageX)}px);opacity:1`],
  [74.0, `transform:translateX(${f2(mechaStageX)}px);opacity:1`],
  [80.2, `transform:translateX(${f2(mechaStageX)}px);opacity:1`],
  [82.2, "transform:translateX(1280px);opacity:1"],
  [83.0, "transform:translateX(1280px);opacity:0"],
  [100, "transform:translateX(1280px);opacity:0"]
);
turretStops.push(
  [45.5, "transform:rotate(82deg)"],
  [80.2, "transform:rotate(82deg)"],
  [81.2, "transform:rotate(14deg)"],
  [100, "transform:rotate(14deg)"]
);
barrelStops.push([100, "transform:translateY(0px)"]);
sledStops.push([100, "transform:translateY(0px)"]);
thrusterStops.push(
  [44.6, "opacity:0.85;transform:scaleX(1.0)"],
  [45.5, "opacity:0;transform:scaleX(0.2)"],
  [80.3, "opacity:0.95;transform:scaleX(1.35)"],
  [82.4, "opacity:0;transform:scaleX(0.2)"],
  [100, "opacity:0;transform:scaleX(0.2)"]
);

// ----------------------------------------------------------------------------
// 5. ACT 2–4: Distance-Weighted 22s UAV Squadron (46.0% -> 81.0%)
// ----------------------------------------------------------------------------
const LAUNCH_STARTS = [46.25, 46.50, 46.75, 47.00];
const uavPosCss = [];
const uavBankCss = [];
const uavDebugLog = [];
let minLegMs = Infinity;
let maxLegMs = 0;

uavOrdered.forEach((targets, uavIdx) => {
  const launchStart = LAUNCH_STARTS[uavIdx];
  const emergePct = launchStart + 0.75; // Clean vertical emerge from dorsal bay
  const dockStart = 74.0;
  const dockOver = 77.2 + uavIdx * 0.25;
  const dockInside = dockOver + 0.75; // <= 78.7%, well before hatch closes at 80.2%

  const hiddenBayTransform = `transform:translate(${f2(bayX)}px,${f2(bayY + 6)}px) scale(0.45);opacity:0;animation-timing-function:cubic-bezier(0.22,1,0.36,1)`;
  const emergedBayTransform = `transform:translate(${f2(bayX)}px,${f2(bayY - 14)}px) scale(1);opacity:1;animation-timing-function:cubic-bezier(0.22,1,0.36,1)`;

  const posStops = [
    [0, hiddenBayTransform],
    [launchStart, hiddenBayTransform],
    [emergePct, emergedBayTransform],
  ];
  const bankStops = [
    [0, "transform:rotate(0deg)"],
    [emergePct, "transform:rotate(0deg)"],
  ];

  if (targets.length > 0) {
    const D_START = 49.0;
    const D_END = 74.0;
    const budget = D_END - D_START; // 25.0%

    // Compute waypoints & Euclidean distances
    let prevX = bayX;
    let prevY = bayY - 14;
    const legs = targets.map((t) => {
      const offsetDx = uavIdx < 2 ? -12 : 12;
      const wx = clamp(t.cx + offsetDx, 40, 1160);
      const wy = Math.max(22, t.cy - 22);
      const dist = Math.hypot(wx - prevX, wy - prevY);
      const weight = 14 + Math.pow(dist, 0.72);
      const leg = { t, wx, wy, prevX, prevY, dist, weight };
      prevX = wx;
      prevY = wy;
      return leg;
    });

    const totalWeight = legs.reduce((s, l) => s + l.weight, 0);
    let cursor = D_START;

    legs.forEach((leg, i) => {
      const span = (leg.weight / totalWeight) * budget;
      const legMs = (span / 100) * LOOP_SEC * 1000;
      if (legMs < minLegMs) minLegMs = legMs;
      if (legMs > maxLegMs) maxLegMs = legMs;

      const tStart = cursor;
      const tArrive = cursor + span * 0.72; // Swift burst into silky deceleration over target
      const tLock = Math.max(tStart + 0.05, tArrive - 0.30); // ~65ms pre-fire lock
      const tFire = tArrive + 0.02; // Snap lock + instant fly-by pulse
      const tEnd = cursor + span;
      cursor = tEnd;

      const bankDeg = clamp((leg.wx - leg.prevX) * 0.14, -14, 14);

      if (i === 0) {
        // Fan-out arc from emergePct -> D_START + span * 0.72
        bankStops.push(
          [emergePct + 0.05, `transform:rotate(${f2(bankDeg)}deg)`],
          [tArrive - 0.12, `transform:rotate(${f2(bankDeg)}deg)`],
          [tArrive, "transform:rotate(0deg)"]
        );
      } else {
        bankStops.push(
          [tStart + 0.04, `transform:rotate(${f2(bankDeg)}deg)`],
          [tArrive - 0.10, `transform:rotate(${f2(bankDeg)}deg)`],
          [tArrive, "transform:rotate(0deg)"]
        );
      }

      posStops.push([
        tArrive,
        `transform:translate(${f2(leg.wx)}px,${f2(leg.wy)}px) scale(1);opacity:1;animation-timing-function:cubic-bezier(0.25,0.85,0.35,1)`,
      ]);

      const { t, wx, wy } = leg;
      const id = shotIdx++;
      cellTargetMap.set(`${t.w}-${t.d}`, id);
      const ox = f2(wx);
      const oy = f2(wy + 3.5);
      const bl = f2(Math.hypot(t.cx - wx, t.cy - (wy + 3.5)));

      perShotCss.push(
        `@keyframes ls${id}{${monotonicStops([[0, "opacity:0"], [tLock - 0.04, "opacity:0"], [tLock, "opacity:0.5"], [tFire, "opacity:0.5"], [tFire + 0.04, "opacity:0"], [100, "opacity:0"]])}}`,
        `@keyframes rk${id}{${monotonicStops([[0, "opacity:0;transform:scale(1.3)"], [tLock - 0.04, "opacity:0;transform:scale(1.3)"], [tLock, "opacity:1;transform:scale(1)"], [tFire + 0.18, "opacity:1;transform:scale(1)"], [tFire + 0.34, "opacity:0;transform:scale(0.85)"], [100, "opacity:0"]])}}`,
        `@keyframes bm${id}{${monotonicStops([[0, `opacity:0;stroke-dashoffset:${bl}`], [tFire - 0.02, `opacity:0;stroke-dashoffset:${bl}`], [tFire + 0.03, "opacity:1;stroke-dashoffset:0"], [tFire + 0.25, "opacity:1;stroke-dashoffset:0"], [tFire + 0.34, `opacity:0;stroke-dashoffset:-${bl}`], [100, "opacity:0"]])}}`,
        `@keyframes sp${id}{${monotonicStops([[0, "opacity:0;transform:scale(0.3)"], [tFire, "opacity:0;transform:scale(0.3)"], [tFire + 0.1, "opacity:1;transform:scale(1)"], [tFire + 0.42, "opacity:0;transform:scale(1.5)"], [100, "opacity:0"]])}}`,
        buildCellCss(id, tFire, t.w, t.color),
        `.ls${id}{animation:ls${id} ${LOOP_SEC}s linear infinite}`,
        `.rk${id}{transform-origin:${t.cx}px ${t.cy}px;animation:rk${id} ${LOOP_SEC}s linear infinite}`,
        `.bm${id}{stroke-dasharray:${bl};animation:bm${id} ${LOOP_SEC}s linear infinite}`,
        `.sp${id}{transform-origin:${t.cx}px ${t.cy}px;animation:sp${id} ${LOOP_SEC}s linear infinite}`
      );

      perShotElements.push(
        `<line x1="${ox}" y1="${oy}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="0.5" stroke-dasharray="2.5 2.5" class="ls${id}"/>`,
        `<g class="rk${id}" fill="none" stroke="#F97316" stroke-width="0.9"><path d="M${t.x - 2} ${t.y + 1.5}V${t.y - 2}H${t.x + 1.5}M${t.x + CELL - 1.5} ${t.y - 2}H${t.x + CELL + 2}V${t.y + 1.5}M${t.x - 2} ${t.y + CELL - 1.5}V${t.y + CELL + 2}H${t.x + 1.5}M${t.x + CELL - 1.5} ${t.y + CELL + 2}H${t.x + CELL + 2}V${t.y + CELL - 1.5}"/></g>`,
        `<line x1="${ox}" y1="${oy}" x2="${t.cx}" y2="${t.cy}" stroke="#F97316" stroke-width="1.3" class="bm${id}"/>`,
        `<line x1="${ox}" y1="${oy}" x2="${t.cx}" y2="${t.cy}" stroke="#F0F6FC" stroke-width="0.6" class="bm${id}"/>`,
        `<g class="sp${id}" stroke="#F97316" stroke-width="0.85"><line x1="${t.cx - 6.5}" y1="${t.cy - 6.5}" x2="${t.cx - 4}" y2="${t.cy - 4}"/><line x1="${t.cx + 6.5}" y1="${t.cy - 6.5}" x2="${t.cx + 4}" y2="${t.cy - 4}"/><line x1="${t.cx - 6.5}" y1="${t.cy + 6.5}" x2="${t.cx - 4}" y2="${t.cy + 4}"/><line x1="${t.cx + 6.5}" y1="${t.cy + 6.5}" x2="${t.cx + 4}" y2="${t.cy + 4}"/></g>`
      );
    });

    const retBank = clamp((bayX - prevX) * 0.14, -14, 14);
    bankStops.push(
      [dockStart + 0.08, `transform:rotate(${f2(retBank)}deg)`],
      [dockOver - 0.15, `transform:rotate(${f2(retBank)}deg)`],
      [dockOver, "transform:rotate(0deg)"],
      [100, "transform:rotate(0deg)"]
    );
  } else {
    bankStops.push([100, "transform:rotate(0deg)"]);
  }

  posStops.push(
    [dockOver, emergedBayTransform],
    [dockInside, hiddenBayTransform],
    [100, hiddenBayTransform]
  );

  const n = uavIdx + 1;
  uavDebugLog.push({ id: `uav-${n}`, launchStart, hiddenBayTransform });
  uavPosCss.push(`@keyframes uavPos${n}{${monotonicStops(posStops)}}\n.uav-${n}{animation:uavPos${n} ${LOOP_SEC}s cubic-bezier(0.25,0.85,0.35,1) infinite}`);
  uavBankCss.push(`@keyframes uavBank${n}{${monotonicStops(bankStops)}}\n.uav-b${n}{animation:uavBank${n} ${LOOP_SEC}s ease-in-out infinite}`);
});

// ----------------------------------------------------------------------------
// 6. Build Grid, Double-Rail Gantry & Month Ticks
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

const waveEndX = 52 * PITCH;

// ----------------------------------------------------------------------------
// 7. Assemble, Assert & Write dist/mecha-commits.svg
// ----------------------------------------------------------------------------
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 280" width="100%" height="100%" role="img" aria-label="Contribution Telemetry Mecha">
<defs>
<style>
.m{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.mecha{animation:mechaPatrol ${LOOP_SEC}s cubic-bezier(0.22,1,0.36,1) infinite}
.sled{animation:sledRecoil ${LOOP_SEC}s linear infinite}
.turret-gimbal{transform-origin:${PIVOT_X}px ${PIVOT_Y}px;animation:turretRot ${LOOP_SEC}s cubic-bezier(0.22,1,0.36,1) infinite}
.turret-barrel{animation:barrelRecoil ${LOOP_SEC}s linear infinite}
.bay-hatch{animation:hatchSlide ${LOOP_SEC}s cubic-bezier(0.22,1,0.36,1) infinite}
.thruster{transform-origin:-38px 239px;animation:thrusterFlare ${LOOP_SEC}s linear infinite}
.uav-hover{animation:hoverBob 2.4s ease-in-out infinite}
.uav-thr{animation:thrPulse 0.8s ease-in-out infinite}
.wave-sweep{animation:waveRun ${LOOP_SEC}s linear infinite}
@keyframes mechaPatrol{${monotonicStops(mechaStops)}}
@keyframes turretRot{${monotonicStops(turretStops)}}
@keyframes barrelRecoil{${monotonicStops(barrelStops)}}
@keyframes sledRecoil{${monotonicStops(sledStops)}}
@keyframes hatchSlide{${monotonicStops(hatchStops)}}
@keyframes thrusterFlare{${monotonicStops(thrusterStops)}}
@keyframes hoverBob{0%,100%{transform:translateY(-1.1px)}50%{transform:translateY(1.1px)}}
@keyframes thrPulse{0%,100%{opacity:0.9}50%{opacity:0.3}}
@keyframes waveRun{0%,82%{opacity:0;transform:translateX(0px)}82.5%{opacity:1;transform:translateX(0px)}95%{opacity:1;transform:translateX(${waveEndX}px)}96.5%,100%{opacity:0;transform:translateX(${waveEndX}px)}}
${uavPosCss.join("\n")}
${uavBankCss.join("\n")}
${perShotCss.join("\n")}
</style>

<linearGradient id="waveTrail" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0%" stop-color="#F97316" stop-opacity="0"/>
  <stop offset="100%" stop-color="#F97316" stop-opacity="0.14"/>
</linearGradient>

<clipPath id="gridClip">
  <rect x="${GRID_X}" y="${GRID_Y}" width="${GRID_W}" height="${GRID_H}"/>
</clipPath>

<clipPath id="uavDeckClip">
  <rect x="0" y="0" width="1200" height="223"/>
</clipPath>

<!-- New 34px Swept Delta-Wing Aerospace Micro-UAV (#sleek-uav, zero <rect>) -->
<g id="sleek-uav">
  <g class="uav-hover">
    <!-- Twin Angled Vertical Stabilizers + Inner Chine Facets -->
    <path d="M-7,-2.2 L-9,-5.7 L-5.5,-3 Z M7,-2.2 L9,-5.7 L5.5,-3 Z M-9,-1.5 L0,1.8 L9,-1.5 L5,-2.5 L0,-1 L-5,-2.5 Z" fill="#0D1117" stroke="#484F58" stroke-width="0.6"/>
    <!-- Main Swept Delta Fuselage (-17px to +17px span, 9px chord, needle nose down-forward) -->
    <polygon points="0,4.5 17,-4.5 6,-2 0,-3.5 -6,-2 -17,-4.5" fill="#11161D" stroke="#E6EDF3" stroke-width="0.85"/>
    <!-- Burnt-Orange Avionics: 3px Nose Optical Slit & Twin 2px Leading-Edge Intake Slits -->
    <line x1="-1.5" y1="2.2" x2="1.5" y2="2.2" stroke="#F97316" stroke-width="0.85"/>
    <line x1="-6.5" y1="0.2" x2="-4.5" y2="-0.6" stroke="#F97316" stroke-width="0.75"/>
    <line x1="6.5" y1="0.2" x2="4.5" y2="-0.6" stroke="#F97316" stroke-width="0.75"/>
    <!-- Twin Rear Vectored Thruster Chevrons -->
    <path d="M-4,-2.6 L-3,-4.2 L-2,-2.6 M2,-2.6 L3,-4.2 L4,-2.6" fill="none" stroke="#F97316" stroke-width="0.7" class="uav-thr"/>
  </g>
</g>
</defs>

<rect width="1200" height="280" fill="#0D1117"/>
<line x1="72" y1="36" x2="1128" y2="36" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
<text x="72" y="28" class="m" font-size="10" letter-spacing="1.4" fill="#7D8590">COMMIT ACTIVITY</text>
${monthTicks}
${cellsSvg.join("")}

<!-- Synchronized Blueprint Refresh Wave (87.5% -> 97.5%) -->
<g clip-path="url(#gridClip)">
  <g class="wave-sweep">
    <rect x="${GRID_X - 56}" y="${GRID_Y}" width="56" height="${GRID_H}" fill="url(#waveTrail)"/>
    <line x1="${GRID_X}" y1="${GRID_Y}" x2="${GRID_X}" y2="${GRID_Y + GRID_H}" stroke="#F97316" stroke-width="1.5"/>
  </g>
</g>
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

<!-- Bay-Locked 4-UAV Squadron -->
<g clip-path="url(#uavDeckClip)">
  <g id="uav-1" class="uav-1"><g class="uav-b1"><use href="#sleek-uav"/></g></g>
  <g id="uav-2" class="uav-2"><g class="uav-b2"><use href="#sleek-uav"/></g></g>
  <g id="uav-3" class="uav-3"><g class="uav-b3"><use href="#sleek-uav"/></g></g>
  <g id="uav-4" class="uav-4"><g class="uav-b4"><use href="#sleek-uav"/></g></g>
</g>

<!-- Autonomous Carrier Rail-Mecha (#rail-mecha) -->
<g id="rail-mecha" class="mecha">
  <polygon points="-24,261 24,261 20,264 -20,264" fill="none" stroke="#30363D" stroke-width="0.75"/>
  <line x1="0" y1="258" x2="0" y2="266" stroke="#F97316" stroke-width="1"/>

  <g class="sled">
    <g id="mecha-turret" class="turret-gimbal">
      <g class="turret-barrel">
        <polygon points="${PIVOT_X - 5},226 ${PIVOT_X + 5},226 ${PIVOT_X + 7},233 ${PIVOT_X - 7},233" fill="#161B22" stroke="#484F58" stroke-width="0.75"/>
        <polygon points="${PIVOT_X - 3.5},222 ${PIVOT_X - 1.5},194 ${PIVOT_X - 0.6},194 ${PIVOT_X - 0.6},222" fill="#11161D" stroke="#8B949E" stroke-width="0.75"/>
        <polygon points="${PIVOT_X + 3.5},222 ${PIVOT_X + 1.5},194 ${PIVOT_X + 0.6},194 ${PIVOT_X + 0.6},222" fill="#11161D" stroke="#8B949E" stroke-width="0.75"/>
        <line x1="${PIVOT_X}" y1="218" x2="${PIVOT_X}" y2="200" stroke="#F97316" stroke-width="1"/>
      </g>
      <circle cx="${PIVOT_X}" cy="${PIVOT_Y}" r="5.5" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
      <circle cx="${PIVOT_X}" cy="${PIVOT_Y}" r="2" fill="#F97316"/>
    </g>

    <g id="mecha-chassis">
      <g class="thruster">
        <polygon points="-38,236 -54,234 -46,238 -56,240 -38,241" fill="#F97316" opacity="0.85"/>
        <polygon points="-38,242 -50,242 -42,245 -38,246" fill="#F0F6FC" opacity="0.75"/>
      </g>
      <line x1="-24" y1="226" x2="-34" y2="210" stroke="#484F58" stroke-width="0.75"/>
      <line x1="-20" y1="226" x2="-28" y2="213" stroke="#8B949E" stroke-width="0.75"/>
      <polygon points="-38,244 -34,231 -14,223 18,223 36,232 42,244 34,249 -32,249" fill="#11161D" stroke="#8B949E" stroke-width="1"/>
      <polygon points="-28,244 -24,234 -10,228 12,228 24,235 28,244" fill="#161B22" stroke="#484F58" stroke-width="0.75"/>

      <!-- Articulated Dorsal Launch Bay (#mecha-bay, centered at x=0) -->
      <g id="mecha-bay">
        <polygon points="-12,223 12,223 10,227 -10,227" fill="#0D1117" stroke="#30363D" stroke-width="0.6"/>
        <line x1="-8" y1="225" x2="8" y2="225" stroke="#F97316" stroke-width="1"/>
        <polygon points="-12,220 12,220 12,223 -12,223" fill="#11161D" stroke="#8B949E" stroke-width="0.75" class="bay-hatch"/>
      </g>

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

if (svg.includes("cad-drone")) {
  throw new Error("ASSERTION FAILED: cad-drone appeared in output SVG!");
}
if (!svg.includes('id="sleek-uav"')) {
  throw new Error("ASSERTION FAILED: #sleek-uav missing from output SVG!");
}

const outPath = path.join(DIST_DIR, "mecha-commits.svg");
fs.writeFileSync(outPath, svg, "utf8");
const bytes = Buffer.byteLength(svg, "utf8");

console.log(`Loop Duration: ${LOOP_SEC}s | Act1 Mecha: ${(0.46 * LOOP_SEC).toFixed(2)}s | Act2 Launch: ${(0.03 * LOOP_SEC).toFixed(2)}s | Act3 UAV Cleanup: ${(0.25 * LOOP_SEC).toFixed(2)}s | Act4 Recovery: ${(0.07 * LOOP_SEC).toFixed(2)}s | Act5 Wave: ${(0.14 * LOOP_SEC).toFixed(2)}s`);
console.log(`UAV Transit Leg Duration: min=${minLegMs === Infinity ? 0 : minLegMs.toFixed(1)}ms, max=${maxLegMs.toFixed(1)}ms`);
console.log(`Bay Anchor: bayX=${bayX}, bayY=${bayY}`);
for (const u of uavDebugLog) {
  console.log(`${u.id} | 0% -> ${u.launchStart}%: ${u.hiddenBayTransform}`);
}
console.log(`Final SVG size: ${(bytes / 1024).toFixed(1)} KB (${bytes} bytes)`);

if (bytes > 380 * 1024) {
  throw new Error(`SVG exceeded 380KB limit: ${bytes} bytes`);
}
