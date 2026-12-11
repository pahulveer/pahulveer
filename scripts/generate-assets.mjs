import fs from "node:fs";
import path from "node:path";
import opentype from "opentype.js";

const ROOT = process.cwd();
const ASSETS_DIR = path.join(ROOT, "assets");
fs.mkdirSync(ASSETS_DIR, { recursive: true });

const FONT_BOLD_PATH = "C:\\Windows\\Fonts\\AGENCYB.TTF";
const FONT_REG_PATH = "C:\\Windows\\Fonts\\AGENCYR.TTF";

async function loadFont(localPath, fallbackUrl) {
  if (fs.existsSync(localPath)) {
    const buf = fs.readFileSync(localPath);
    return opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  }
  const res = await fetch(fallbackUrl);
  if (!res.ok) throw new Error(`Failed to fetch fallback font: ${fallbackUrl}`);
  const ab = await res.arrayBuffer();
  return opentype.parse(ab);
}

const fontBold = await loadFont(
  FONT_BOLD_PATH,
  "https://github.com/google/fonts/raw/main/ofl/barlowcondensed/BarlowCondensed-Bold.ttf"
);
const fontReg = await loadFont(
  FONT_REG_PATH,
  "https://github.com/google/fonts/raw/main/ofl/barlowcondensed/BarlowCondensed-Regular.ttf"
);

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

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

function textPath(font, text, x, y, fontSize, opts = {}) {
  const { letterSpacing = 0, fill = "#F0F6FC", opacity = 1, className = "", align = "left" } = opts;
  const scale = fontSize / font.unitsPerEm;
  const glyphs = font.stringToGlyphs(text);
  const totalWidth = measureText(font, text, fontSize, letterSpacing);

  let cursorX = x;
  if (align === "center") cursorX = x - totalWidth / 2;
  else if (align === "right") cursorX = x - totalWidth;

  const combined = new opentype.Path();
  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs[i];
    const gp = g.getPath(cursorX, y, fontSize);
    combined.commands.push(...gp.commands);
    cursorX += g.advanceWidth * scale;
    if (i < glyphs.length - 1) {
      cursorX += font.getKerningValue(g, glyphs[i + 1]) * scale + letterSpacing;
    }
  }

  const d = combined.toPathData(2);
  const cls = className ? ` class="${className}"` : "";
  const op = opacity !== 1 ? ` opacity="${opacity}"` : "";
  return `<path d="${d}" fill="${fill}"${op}${cls}/>`;
}

function writeSvg(name, content) {
  fs.writeFileSync(path.join(ASSETS_DIR, name), content.trim() + "\n", "utf8");
  console.log(`Generated assets/${name}`);
}

const MONO = `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;

// ============================================================================
// 1. HERO DATASHEET (1200x260)
// ============================================================================
function buildHeroDatasheet() {
  const namePath = textPath(fontBold, "PAHULVEER SINGH", 28, 128, 68, {
    letterSpacing: 3,
    fill: "#F0F6FC",
  });
  const nameW = measureText(fontBold, "PAHULVEER SINGH", 68, 3);
  const aliasPath = textPath(fontReg, "// CREBERUS", 28 + nameW + 18, 128, 30, {
    letterSpacing: 2.2,
    fill: "#8B949E",
  });

  // Generate 2 cycles of a smooth harmonic sine wave (period = 180px, total = 540px)
  // so translating by -180px loops seamlessly inside the 360px oscilloscope viewport.
  let waveD = "";
  const baseY = 130;
  const amp = 34;
  for (let x = 0; x <= 540; x += 4) {
    const theta = (x / 180) * Math.PI * 2;
    const y = baseY - Math.sin(theta) * amp * (0.72 + 0.28 * Math.cos(theta * 0.5));
    waveD += x === 0 ? `M ${x} ${y.toFixed(2)}` : ` L ${x} ${y.toFixed(2)}`;
  }

  // Millimeter tick marks along X axis (x=800..1160) & Y axis (x=980, y=42..218)
  let xTicks = "";
  for (let x = 808; x <= 1152; x += 8) {
    const h = (x - 808) % 32 === 0 ? 7 : 3.5;
    xTicks += `<line x1="${x}" y1="${130 - h}" x2="${x}" y2="${130 + h}" stroke="#21262D" stroke-width="1"/>`;
  }
  let yTicks = "";
  for (let y = 50; y <= 210; y += 8) {
    const w = (y - 50) % 32 === 0 ? 7 : 3.5;
    yTicks += `<line x1="${980 - w}" y1="${y}" x2="${980 + w}" y2="${y}" stroke="#21262D" stroke-width="1"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 260" width="100%" height="100%" role="img" aria-label="Pahulveer Singh — CREBERUS">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .wave-shift { animation: waveLoop 8s linear infinite; }
      .vernier-x { animation: vernierGlide 9s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
      .dot-live { animation: pulseLive 3s ease-in-out infinite; }
      @keyframes waveLoop {
        0% { transform: translateX(800px); }
        100% { transform: translateX(620px); }
      }
      @keyframes vernierGlide {
        0%, 100% { transform: translateX(-64px); }
        50% { transform: translateX(64px); }
      }
      @keyframes pulseLive {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.35; }
      }
    </style>
    <clipPath id="scopeClip">
      <rect x="800" y="34" width="360" height="192" rx="2"/>
    </clipPath>
  </defs>

  <!-- Native GitHub Dark Canvas -->
  <rect width="1200" height="260" fill="#0D1117"/>

  <!-- Top & Bottom Structural Hairline Rules -->
  <line x1="24" y1="20" x2="1176" y2="20" stroke="#21262D" stroke-width="1"/>
  <line x1="24" y1="240" x2="1176" y2="240" stroke="#21262D" stroke-width="1"/>
  <line x1="24" y1="20" x2="88" y2="20" stroke="#FF5500" stroke-width="1.2"/>

  <!-- Structural Coordinate Cross-Marks (+) -->
  <g stroke="#30363D" stroke-width="1">
    <path d="M 20 20 H 28 M 24 16 V 24"/>
    <path d="M 1172 20 H 1180 M 1176 16 V 24"/>
    <path d="M 20 240 H 28 M 24 236 V 244"/>
    <path d="M 1172 240 H 1180 M 1176 236 V 244"/>
    <path d="M 776 20 H 784 M 780 16 V 24"/>
    <path d="M 776 240 H 784 M 780 236 V 244"/>
  </g>

  <!-- Left 65%: Editorial Spec-Sheet Typography -->
  <g>
    <circle cx="32" cy="48" r="2.8" fill="#FF5500" class="dot-live"/>
    <text x="44" y="52" class="mono" font-size="11.5" letter-spacing="1.4" fill="#8B949E">SPEC // REV.2026</text>

    ${namePath}
    ${aliasPath}

    <text x="28" y="164" class="mono" font-size="13.5" fill="#8B949E">Systems, Full-Stack &amp; Interface Engineering · B.Tech CSE</text>

    <line x1="28" y1="186" x2="720" y2="186" stroke="#21262D" stroke-width="1"/>

    <text x="28" y="214" class="mono" font-size="11.5" letter-spacing="1" fill="#484F58">
      <tspan fill="#8B949E">PORTFOLIO</tspan>  ·  <tspan fill="#8B949E">INSTAGRAM @creberus.dev</tspan>  ·  PHAGWARA, IN
    </text>
  </g>

  <!-- Right 35%: Kinetic CAD Drafting / Vernier Oscilloscope Schematic -->
  <g>
    <rect x="800" y="34" width="360" height="192" rx="2" fill="#11161D" stroke="#21262D" stroke-width="1"/>

    <!-- Drafting Axes & Ticks -->
    <line x1="800" y1="130" x2="1160" y2="130" stroke="#21262D" stroke-width="1"/>
    <line x1="980" y1="34" x2="980" y2="226" stroke="#21262D" stroke-width="1"/>
    ${xTicks}
    ${yTicks}

    <!-- Continuous Phase-Shifting Harmonic Wave -->
    <g clip-path="url(#scopeClip)">
      <path d="${waveD}" fill="none" stroke="#30363D" stroke-width="1.4" class="wave-shift"/>
    </g>

    <!-- Gliding Vernier Crosshair & Single Signal Orange Tracking Point -->
    <g class="vernier-x">
      <line x1="980" y1="44" x2="980" y2="216" stroke="#30363D" stroke-width="1" stroke-dasharray="3 4"/>
      <rect x="973" y="123" width="14" height="14" fill="none" stroke="#8B949E" stroke-width="1"/>
      <circle cx="980" cy="130" r="3" fill="#FF5500"/>
    </g>

    <text x="812" y="52" class="mono" font-size="11.5" fill="#484F58">CAD // PHASE</text>
    <text x="1148" y="216" text-anchor="end" class="mono" font-size="11.5" fill="#484F58">1:1</text>
  </g>
</svg>`;
  writeSvg("hero-datasheet.svg", svg);
}

// ============================================================================
// 2. 4 FLAGSHIP SYSTEM CARDS (590x230 each)
// ============================================================================
function cardShell({ file, idx, cat, title, l1, l2, l3, tags, viewportContent, extraCss = "" }) {
  const titleSvg = textPath(fontBold, title, 28, 92, 34, {
    letterSpacing: 2,
    fill: "#F0F6FC",
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 590 230" width="100%" height="100%" role="img" aria-label="${escapeXml(title)}">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      ${extraCss}
    </style>
  </defs>

  <rect x="0.5" y="0.5" width="589" height="229" rx="2" fill="#11161D" stroke="#21262D" stroke-width="1"/>

  <!-- Left Editorial Copy -->
  <text x="28" y="42" class="mono" font-size="11.5" letter-spacing="1.2" fill="#8B949E"><tspan fill="#FF5500">${escapeXml(idx)}</tspan> · ${escapeXml(cat)}</text>
  ${titleSvg}

  <text x="28" y="128" class="mono" font-size="12" fill="#8B949E">${escapeXml(l1)}</text>
  <text x="28" y="148" class="mono" font-size="12" fill="#8B949E">${escapeXml(l2)}</text>
  ${l3 ? `<text x="28" y="168" class="mono" font-size="12" fill="#8B949E">${escapeXml(l3)}</text>` : ""}

  <text x="28" y="202" class="mono" font-size="11.5" fill="#484F58">${escapeXml(tags)}</text>

  <!-- Right Framed Schematic Viewport (150x150) -->
  <rect x="414" y="40" width="150" height="150" rx="2" fill="#0D1117" stroke="#21262D" stroke-width="1"/>
  ${viewportContent}
</svg>`;
}

function buildFlagshipCards() {
  // 01. PARADOX OS — Dynamic Tiling Window Manager Diagram
  writeSvg(
    "card-paradox.svg",
    cardShell({
      file: "card-paradox.svg",
      idx: "01",
      cat: "WAYLAND DESKTOP",
      title: "PARADOX OS",
      l1: "Custom Hyprland & Quickshell (QML/JS) Linux",
      l2: "desktop with native utilities (Rift, Odin, Vault,",
      l3: "Shutter) and 5 multi-genre UI realms.",
      tags: "Hyprland · Quickshell · QML/JS",
      extraCss: `
        .wm-a { animation: focusA 9s steps(1, end) infinite; }
        .wm-b { animation: focusB 9s steps(1, end) infinite; }
        .wm-c { animation: focusC 9s steps(1, end) infinite; }
        .wm-split { animation: splitShift 9s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
        @keyframes focusA { 0%, 33% { stroke: #FF5500; } 34%, 100% { stroke: #30363D; } }
        @keyframes focusB { 0%, 33% { stroke: #30363D; } 34%, 66% { stroke: #FF5500; } 67%, 100% { stroke: #30363D; } }
        @keyframes focusC { 0%, 66% { stroke: #30363D; } 67%, 100% { stroke: #FF5500; } }
        @keyframes splitShift { 0%, 33% { transform: translateX(0px); } 34%, 66% { transform: translateX(8px); } 67%, 100% { transform: translateX(-6px); } }
      `,
      viewportContent: `
        <rect x="424" y="50" width="130" height="8" fill="#11161D" stroke="#21262D" stroke-width="1"/>
        <rect x="424" y="64" width="66" height="116" fill="#11161D" stroke="#30363D" stroke-width="1" class="wm-a"/>
        <g class="wm-split">
          <rect x="496" y="64" width="58" height="54" fill="#11161D" stroke="#30363D" stroke-width="1" class="wm-b"/>
          <rect x="496" y="124" width="58" height="56" fill="#11161D" stroke="#30363D" stroke-width="1" class="wm-c"/>
        </g>
      `,
    })
  );

  // 02. VICARIUS — Analog-Stick Coordinate Plane
  writeSvg(
    "card-vicarius.svg",
    cardShell({
      file: "card-vicarius.svg",
      idx: "02",
      cat: "C++ / SDL3",
      title: "VICARIUS",
      l1: "Native Windows background utility with a",
      l2: "manga-styled GUI mapping controllers to",
      l3: "cursor input, Game Mode & an OSK.",
      tags: "C++20 · SDL3 · Windows",
      extraCss: `
        .stick-move { animation: stickTrack 7s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
        @keyframes stickTrack {
          0%, 100% { transform: translate(0px, 0px); }
          25% { transform: translate(26px, -20px); }
          50% { transform: translate(-22px, -16px); }
          75% { transform: translate(18px, 24px); }
        }
      `,
      viewportContent: `
        <line x1="424" y1="115" x2="554" y2="115" stroke="#21262D" stroke-width="1"/>
        <line x1="489" y1="50" x2="489" y2="180" stroke="#21262D" stroke-width="1"/>
        <circle cx="489" cy="115" r="44" fill="none" stroke="#21262D" stroke-width="1"/>
        <circle cx="489" cy="115" r="14" fill="none" stroke="#30363D" stroke-width="1" stroke-dasharray="2 3"/>
        <g class="stick-move">
          <line x1="489" y1="115" x2="489" y2="115" stroke="#8B949E" stroke-width="1"/>
          <line x1="481" y1="115" x2="497" y2="115" stroke="#8B949E" stroke-width="1"/>
          <line x1="489" y1="107" x2="489" y2="123" stroke="#8B949E" stroke-width="1"/>
          <circle cx="489" cy="115" r="3.5" fill="#FF5500"/>
        </g>
      `,
    })
  );

  // 03. NEURAL — Geometric Node-Graph with Traveling Signal Packet
  writeSvg(
    "card-neural.svg",
    cardShell({
      file: "card-neural.svg",
      idx: "03",
      cat: "FULL-STACK",
      title: "NEURAL",
      l1: "Collaborative research workspace featuring",
      l2: "neo-skeuomorphic motion, structured task",
      l3: "boards, and markdown lab notes.",
      tags: "Next.js · TypeScript · Workspace",
      extraCss: `
        .pkt-path { stroke-dasharray: 18 140; animation: pktRun 4.5s linear infinite; }
        @keyframes pktRun { 0% { stroke-dashoffset: 158; } 100% { stroke-dashoffset: 0; } }
      `,
      viewportContent: `
        <path d="M 444 148 L 474 82 L 524 102 L 538 148 L 488 156 Z" fill="none" stroke="#21262D" stroke-width="1"/>
        <line x1="474" y1="82" x2="488" y2="156" stroke="#21262D" stroke-width="1"/>
        <path d="M 444 148 L 474 82 L 524 102 L 538 148" fill="none" stroke="#FF5500" stroke-width="1.5" class="pkt-path"/>
        <circle cx="444" cy="148" r="3.5" fill="#11161D" stroke="#8B949E" stroke-width="1.2"/>
        <circle cx="474" cy="82" r="4" fill="#11161D" stroke="#F0F6FC" stroke-width="1.2"/>
        <circle cx="524" cy="102" r="3.5" fill="#11161D" stroke="#8B949E" stroke-width="1.2"/>
        <circle cx="538" cy="148" r="3.5" fill="#11161D" stroke="#8B949E" stroke-width="1.2"/>
        <circle cx="488" cy="156" r="3.5" fill="#11161D" stroke="#30363D" stroke-width="1.2"/>
      `,
    })
  );

  // 04. THERMAL SHIELD — Step-Response Curve + Threshold Relay Trip
  writeSvg(
    "card-thermal.svg",
    cardShell({
      file: "card-thermal.svg",
      idx: "04",
      cat: "ESP32 / HARDWARE",
      title: "THERMAL SHIELD",
      l1: "Smart thermal & over-current charging",
      l2: "protection with relay cutoff, servo cable",
      l3: "ejection, and SSD1306 OLED telemetry.",
      tags: "ESP32 · Arduino · OLED",
      extraCss: `
        .curve-draw { stroke-dasharray: 160; animation: riseTrip 6s ease-in-out infinite; }
        .relay-arm { transform-origin: 516px 68px; animation: relaySnap 6s steps(1, end) infinite; }
        @keyframes riseTrip {
          0% { stroke-dashoffset: 160; opacity: 1; }
          65% { stroke-dashoffset: 0; opacity: 1; }
          85% { stroke-dashoffset: 0; opacity: 0.3; }
          100% { stroke-dashoffset: 160; opacity: 0; }
        }
        @keyframes relaySnap {
          0%, 54% { transform: rotate(0deg); stroke: #8B949E; }
          55%, 88% { transform: rotate(-28deg); stroke: #FF5500; }
          89%, 100% { transform: rotate(0deg); stroke: #8B949E; }
        }
      `,
      viewportContent: `
        <!-- Threshold Line -->
        <line x1="426" y1="88" x2="552" y2="88" stroke="#FF5500" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>
        <!-- Baseline Grid -->
        <line x1="426" y1="164" x2="552" y2="164" stroke="#21262D" stroke-width="1"/>
        <!-- Thermal Rise Curve -->
        <path d="M 426 164 Q 466 158, 492 88 L 520 88 L 548 164" fill="none" stroke="#F0F6FC" stroke-width="1.3" class="curve-draw"/>
        <!-- Relay Switch Schematic (Top-Right) -->
        <circle cx="516" cy="68" r="2" fill="#8B949E"/>
        <circle cx="542" cy="68" r="2" fill="#8B949E"/>
        <line x1="516" y1="68" x2="542" y2="68" stroke="#8B949E" stroke-width="1.5" class="relay-arm"/>
      `,
    })
  );
}

// ============================================================================
// 3. STACK SCHEMATIC (1200x190)
// ============================================================================
function buildStackSchematic() {
  const cols = [
    {
      x: 24,
      idx: "01",
      title: "INTERFACE & 3D",
      rows: ["React · Next.js · TypeScript", "Tailwind CSS · Three.js", "Figma · Design Systems"],
    },
    {
      x: 424,
      idx: "02",
      title: "SYSTEMS & LINUX",
      rows: ["C++20 · SDL3 · Wayland", "QML · Quickshell · Hyprland", "Fedora · Kali Linux"],
    },
    {
      x: 824,
      idx: "03",
      title: "EMBEDDED & HARDWARE",
      rows: ["ESP32 · Arduino · C/C++", "Relays · Servo Actuators", "SSD1306 OLED · Sensors"],
    },
  ];

  const colSvg = cols
    .map((c) => {
      const h = textPath(fontBold, c.title, c.x + 28, 46, 24, {
        letterSpacing: 1.8,
        fill: "#F0F6FC",
      });
      const rows = c.rows
        .map(
          (r, i) =>
            `<text x="${c.x + 4}" y="${82 + i * 24}" class="mono" font-size="12" fill="#8B949E">${escapeXml(r)}</text>`
        )
        .join("\n  ");
      return `
  <text x="${c.x + 4}" y="44" class="mono" font-size="11.5" fill="#FF5500">${c.idx}</text>
  ${h}
  ${rows}
  <line x1="${c.x + 4}" y1="154" x2="${c.x + 4}" y2="174" stroke="#21262D" stroke-width="1"/>
  <circle cx="${c.x + 4}" cy="174" r="2.5" fill="#30363D"/>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 190" width="100%" height="100%" role="img" aria-label="Architecture Stack Schematic">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .bus-pulse { animation: busRun 6s ease-in-out infinite; }
      @keyframes busRun {
        0% { transform: translateX(0px); opacity: 0; }
        12% { opacity: 1; }
        88% { opacity: 1; }
        100% { transform: translateX(1040px); opacity: 0; }
      }
    </style>
  </defs>

  <rect width="1200" height="190" fill="#0D1117"/>
  <line x1="24" y1="12" x2="1176" y2="12" stroke="#21262D" stroke-width="1"/>

  <!-- Vertical Column Separators -->
  <line x1="398" y1="24" x2="398" y2="156" stroke="#21262D" stroke-width="1"/>
  <line x1="798" y1="24" x2="798" y2="156" stroke="#21262D" stroke-width="1"/>

  ${colSvg}

  <!-- Bottom Signal Bus -->
  <line x1="28" y1="174" x2="1172" y2="174" stroke="#21262D" stroke-width="1"/>
  <rect x="28" y="173" width="96" height="2" fill="#FF5500" class="bus-pulse"/>
</svg>`;
  writeSvg("stack-schematic.svg", svg);
}

buildHeroDatasheet();
buildFlagshipCards();
buildStackSchematic();
