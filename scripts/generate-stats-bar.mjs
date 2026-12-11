import fs from "node:fs";
import path from "node:path";
import opentype from "opentype.js";

const ROOT = process.cwd();
const FONTS_DIR = path.join(ROOT, "fonts");
const DIST_DIR = path.join(ROOT, "dist");
fs.mkdirSync(DIST_DIR, { recursive: true });

// ----------------------------------------------------------------------------
// 1. Load custom display font from ./fonts/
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

const fontBuf = fs.readFileSync(fontPath);
const displayFont = opentype.parse(
  fontBuf.buffer.slice(fontBuf.byteOffset, fontBuf.byteOffset + fontBuf.byteLength)
);

function measureText(font, text, fontSize, letterSpacing = 0) {
  const scale = fontSize / font.unitsPerEm;
  const glyphs = font.stringToGlyphs(text);
  let width = 0;
  for (let i = 0; i < glyphs.length; i++) {
    width += glyphs[i].advanceWidth * scale;
    if (i < glyphs.length - 1) {
      width += font.getKerningValue(glyphs[i], glyphs[i + 1]) * scale + letterSpacing;
    }
  }
  return width;
}

function renderFittedVectorText(font, text, x, y, targetFontSize, maxWidth, opts = {}) {
  const { letterSpacing = 1.5, fill = "#F0F6FC", align = "left" } = opts;
  const measured = measureText(font, text, targetFontSize, letterSpacing);
  const scaleFactor = measured > maxWidth ? maxWidth / measured : 1;
  const fontSize = targetFontSize * scaleFactor;
  const spacing = letterSpacing * scaleFactor;

  const scale = fontSize / font.unitsPerEm;
  const glyphs = font.stringToGlyphs(text);
  const totalWidth = measureText(font, text, fontSize, spacing);

  let cursorX = x;
  if (align === "center") cursorX = x - totalWidth / 2;
  else if (align === "right") cursorX = x - totalWidth;

  const combined = new opentype.Path();
  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs[i];
    combined.commands.push(...g.getPath(cursorX, y, fontSize).commands);
    cursorX += g.advanceWidth * scale;
    if (i < glyphs.length - 1) {
      cursorX += font.getKerningValue(g, glyphs[i + 1]) * scale + spacing;
    }
  }
  return `<path d="${combined.toPathData(2)}" fill="${fill}"/>`;
}

// ----------------------------------------------------------------------------
// 2. Two-Step Full-History GitHub GraphQL Fetch (or Deterministic Fallback)
// ----------------------------------------------------------------------------
async function graphql(token, query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "contribution-stats-bar",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL HTTP ${res.status}`);
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

async function fetchFullHistory() {
  const token = process.env.GITHUB_TOKEN;
  const login = process.env.GITHUB_USERNAME || "pahulveer";
  const todayStr = new Date().toISOString().slice(0, 10);

  if (token) {
    // Step A: Fetch account creation date & all contributionYears
    const metaQuery = `
      query($login: String!) {
        user(login: $login) {
          createdAt
          contributionsCollection {
            contributionYears
          }
        }
      }`;
    const meta = await graphql(token, metaQuery, { login });
    const createdAt = meta.user.createdAt.slice(0, 10);
    const years = meta.user.contributionsCollection.contributionYears;

    // Step B: Single aliased query fetching all years
    const aliases = years
      .map(
        (yr) => `
      y${yr}: contributionsCollection(from: "${yr}-01-01T00:00:00Z", to: "${yr}-12-31T23:59:59Z") {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }`
      )
      .join("\n");

    const histQuery = `query($login: String!) { user(login: $login) { ${aliases} } }`;
    const histData = await graphql(token, histQuery, { login });

    const dayMap = new Map();
    for (const yr of years) {
      const cal = histData.user[`y${yr}`]?.contributionCalendar;
      if (!cal) continue;
      for (const week of cal.weeks) {
        for (const day of week.contributionDays) {
          if (day.date <= todayStr) {
            dayMap.set(day.date, Math.max(dayMap.get(day.date) ?? 0, day.contributionCount));
          }
        }
      }
    }
    return { createdAt, dayMap, todayStr };
  }

  // Deterministic local fallback matching 53-week preview
  console.log("GITHUB_TOKEN not set; using deterministic local sample calendar.");
  const dayMap = new Map();
  const today = new Date(`${todayStr}T00:00:00Z`);
  const start = new Date(today.getTime() - 370 * 86400000);
  for (let i = 0; i <= 370; i++) {
    const dt = new Date(start.getTime() + i * 86400000);
    const ds = dt.toISOString().slice(0, 10);
    const seed = Math.abs(Math.sin((i + 1) * 12.9898) * 43758.5453) % 1;
    let count = seed > 0.62 ? Math.floor((seed - 0.62) * 18) + 1 : 0;
    // Ensure a clean sample current streak for local visual inspection
    if (i >= 364) count = (i % 4) + 2;
    dayMap.set(ds, count);
  }
  return { createdAt: start.toISOString().slice(0, 10), dayMap, todayStr };
}

const { createdAt, dayMap, todayStr } = await fetchFullHistory();

// ----------------------------------------------------------------------------
// 3. Exact Metric Calculations (Deduplicated Chronological Day Array)
// ----------------------------------------------------------------------------
const days = [...dayMap.entries()]
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([date, contributionCount]) => ({ date, contributionCount }));

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
function fmtMonDay(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${MONTHS[Number(m) - 1]} ${d}`;
}
function fmtMonYear(iso) {
  if (!iso) return "—";
  const [y, m] = iso.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

const totalContributions = days.reduce((sum, d) => sum + d.contributionCount, 0);
const firstActiveDay = days.find((d) => d.contributionCount > 0)?.date || createdAt;
const totalSpan = `${fmtMonYear(firstActiveDay)} – PRESENT`;

// Current Streak (start from today; if today == 0, start from yesterday)
let currLen = 0;
let currEnd = null;
let currStart = null;
if (days.length > 0) {
  let idx = days.length - 1;
  if (days[idx].date === todayStr && days[idx].contributionCount === 0 && idx > 0) {
    idx--;
  }
  while (idx >= 0 && days[idx].contributionCount > 0) {
    if (!currEnd) currEnd = days[idx].date;
    currStart = days[idx].date;
    currLen++;
    idx--;
  }
}
const currSpan = currLen > 0 ? `${fmtMonDay(currStart)} – ${fmtMonDay(currEnd)}` : "NO ACTIVE STREAK";

// Longest Streak
let bestLen = 0;
let bestStart = null;
let bestEnd = null;
let runLen = 0;
let runStart = null;
for (const d of days) {
  if (d.contributionCount > 0) {
    if (runLen === 0) runStart = d.date;
    runLen++;
    if (runLen > bestLen) {
      bestLen = runLen;
      bestStart = runStart;
      bestEnd = d.date;
    }
  } else {
    runLen = 0;
    runStart = null;
  }
}
const bestSpan = bestLen > 0 ? `${fmtMonDay(bestStart)} – ${fmtMonDay(bestEnd)}` : "—";

// Last 7 days micro-telemetry
const last7 = days.slice(-7).map((d) => d.contributionCount > 0);
while (last7.length < 7) last7.unshift(false);

const unit = (n) => (n === 1 ? "DAY" : "DAYS");
const totalStr = totalContributions.toLocaleString("en-US");
const currStr = `${currLen} ${unit(currLen)}`;
const bestStr = `${bestLen} ${unit(bestLen)}`;

// ----------------------------------------------------------------------------
// 4. Build Architectural SVG (1200x126)
// ----------------------------------------------------------------------------
const MONO = `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;

const col1Num = renderFittedVectorText(displayFont, totalStr, 36, 82, 34, 320, {
  letterSpacing: 1.8,
  fill: "#F0F6FC",
});
const col2Num = renderFittedVectorText(displayFont, currStr, 436, 82, 34, 320, {
  letterSpacing: 1.8,
  fill: "#F97316",
});
const col3Num = renderFittedVectorText(displayFont, bestStr, 836, 82, 34, 320, {
  letterSpacing: 1.8,
  fill: "#F0F6FC",
});

// 7 minimal 6x6px activity pips right-aligned inside Col 2 (x=706..764, y=100)
const pipsSvg = last7
  .map((active, i) => {
    const px = 704 + i * 9;
    return `<rect x="${px}" y="99" width="6" height="6" rx="1" fill="${active ? "#F97316" : "#21262D"}"/>`;
  })
  .join("");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 126" width="100%" height="100%" role="img" aria-label="Contribution Streak and Totals">
<defs>
<style>
.m{font-family:${MONO}}
.dot-pulse{animation:dotBreathe 3.2s ease-in-out infinite}
.top-sheen{animation:sheenRun 6s ease-in-out infinite}
@keyframes dotBreathe{0%,100%{opacity:1}50%{opacity:0.3}}
@keyframes sheenRun{0%,100%{transform:translateX(0px);opacity:0.75}50%{transform:translateX(36px);opacity:1}}
</style>
<clipPath id="col2Top">
  <rect x="400" y="0" width="400" height="4"/>
</clipPath>
</defs>

<!-- Card Container -->
<rect x="0.5" y="0.5" width="1199" height="125" rx="4" fill="#11161D" stroke="#21262D" stroke-width="1"/>

<!-- 3-Column 1px Vertical Separators -->
<line x1="400" y1="14" x2="400" y2="112" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
<line x1="800" y1="14" x2="800" y2="112" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>

<!-- Col 2 Top Edge Accent Hairline (84px) -->
<g clip-path="url(#col2Top)">
  <rect x="436" y="0.5" width="84" height="1.2" fill="#F97316" class="top-sheen"/>
</g>

<!-- COL 1: TOTAL CONTRIBUTIONS -->
<text x="36" y="34" class="m" font-size="10" letter-spacing="1.6" fill="#7D8590">TOTAL CONTRIBUTIONS</text>
${col1Num}
<text x="36" y="106" class="m" font-size="10" letter-spacing="1" fill="#7D8590">${totalSpan}</text>

<!-- COL 2: CURRENT STREAK -->
<circle cx="439" cy="30.5" r="2.2" fill="#F97316" class="dot-pulse"/>
<text x="448" y="34" class="m" font-size="10" letter-spacing="1.6" fill="#F0F6FC">CURRENT STREAK</text>
${col2Num}
<text x="436" y="106" class="m" font-size="10" letter-spacing="1" fill="#7D8590">${currSpan}</text>
${pipsSvg}

<!-- COL 3: LONGEST STREAK -->
<text x="836" y="34" class="m" font-size="10" letter-spacing="1.6" fill="#7D8590">LONGEST STREAK</text>
${col3Num}
<text x="836" y="106" class="m" font-size="10" letter-spacing="1" fill="#7D8590">${bestSpan}</text>
</svg>`;

const outPath = path.join(DIST_DIR, "contribution-stats.svg");
fs.writeFileSync(outPath, svg.trim() + "\n", "utf8");
const bytes = Buffer.byteLength(svg, "utf8");

console.log(`Total Contributions: ${totalStr} (${totalSpan})`);
console.log(`Current Streak:      ${currStr} (${currSpan})`);
console.log(`Longest Streak:      ${bestStr} (${bestSpan})`);
console.log(`Last 7 Days Pips:    ${last7.map((x) => (x ? "1" : "0")).join("")}`);
console.log(`Output: dist/contribution-stats.svg (${(bytes / 1024).toFixed(1)} KB)`);

if (bytes >= 60 * 1024) {
  throw new Error(`SVG exceeded 60KB limit: ${bytes} bytes`);
}
