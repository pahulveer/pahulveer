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

/**
 * Converts text into an SVG <path> using opentype.js with custom letterSpacing & alignment.
 */
function textPath(font, text, x, y, fontSize, opts = {}) {
  const {
    letterSpacing = 0,
    fill = "#F8FAFC",
    opacity = 1,
    className = "",
    align = "left",
  } = opts;

  const scale = fontSize / font.unitsPerEm;
  const glyphs = font.stringToGlyphs(text);

  // Measure total width first for center/right alignment
  let totalWidth = 0;
  for (let i = 0; i < glyphs.length; i++) {
    totalWidth += glyphs[i].advanceWidth * scale;
    if (i < glyphs.length - 1) {
      totalWidth += font.getKerningValue(glyphs[i], glyphs[i + 1]) * scale + letterSpacing;
    }
  }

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
  const outPath = path.join(ASSETS_DIR, name);
  fs.writeFileSync(outPath, content.trim() + "\n", "utf8");
  console.log(`Generated assets/${name}`);
}

const MONO = `'JetBrains Mono', 'Fira Code', 'SFMono-Regular', Consolas, monospace`;

// ============================================================================
// 1. HERO BLUEPRINT (1200x360)
// ============================================================================
function buildHero() {
  const headline = textPath(fontBold, "PAHULVEER SINGH // CREBERUS", 56, 178, 66, {
    letterSpacing: 3.5,
    fill: "#F8FAFC",
  });
  const headlineCyan = textPath(fontBold, "PAHULVEER SINGH // CREBERUS", 56, 178, 66, {
    letterSpacing: 3.5,
    fill: "#00F0FF",
    opacity: 0.25,
    className: "glitch-c",
  });
  const headlineCrimson = textPath(fontBold, "PAHULVEER SINGH // CREBERUS", 56, 178, 66, {
    letterSpacing: 3.5,
    fill: "#FF2A5F",
    opacity: 0.25,
    className: "glitch-r",
  });
  const subhead = textPath(
    fontReg,
    "THE DIGITAL ARCHITECT — SYSTEMS, FULL-STACK & UI/UX ENGINEERING",
    58,
    218,
    25,
    { letterSpacing: 2.8, fill: "#94A3B8" }
  );

  const pill1 = textPath(fontBold, "SYS: ONLINE", 78, 274, 15, { letterSpacing: 1.6, fill: "#00F0FF" });
  const pill2 = textPath(fontBold, "B.TECH CSE // LPU", 206, 274, 15, { letterSpacing: 1.6, fill: "#F8FAFC" });
  const pill3 = textPath(fontBold, "BRAND: @CREBERUS.DEV", 362, 274, 15, { letterSpacing: 1.6, fill: "#FF2A5F" });
  const emblemTag = textPath(fontBold, "CREBERUS // 0x26", 1045, 294, 15, {
    letterSpacing: 2,
    fill: "#94A3B8",
    align: "center",
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 360" width="100%" height="100%" role="img" aria-label="Pahulveer Singh // CREBERUS — The Digital Architect">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .grid-move { animation: gridScroll 22s linear infinite; }
      .scan-sweep { animation: scanY 6.5s ease-in-out infinite; }
      .reticle-pulse { animation: rPulse 3.5s ease-in-out infinite; }
      .emblem-cw { transform-origin: 1045px 172px; animation: rotCW 30s linear infinite; }
      .emblem-ccw { transform-origin: 1045px 172px; animation: rotCCW 20s linear infinite; }
      .led-blink { animation: ledFade 2s ease-in-out infinite; }
      .glitch-c { animation: gShiftC 8s ease-in-out infinite; }
      .glitch-r { animation: gShiftR 8s ease-in-out infinite; }
      .flow-line { stroke-dasharray: 6 10; animation: dashFlow 4s linear infinite; }
      .hex-float-1 { animation: floatUp 9s ease-in-out infinite; }
      .hex-float-2 { animation: floatUp 11s ease-in-out 2s infinite; }
      @keyframes gridScroll { 0% { transform: translate(0,0); } 100% { transform: translate(48px,48px); } }
      @keyframes scanY {
        0% { transform: translateY(20px); opacity: 0; }
        12% { opacity: 0.85; }
        88% { opacity: 0.85; }
        100% { transform: translateY(336px); opacity: 0; }
      }
      @keyframes rPulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
      @keyframes rotCW { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
      @keyframes rotCCW { 0% { transform: rotate(360deg); } 100% { transform: rotate(0deg); } }
      @keyframes ledFade { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
      @keyframes dashFlow { 0% { stroke-dashoffset: 32; } 100% { stroke-dashoffset: 0; } }
      @keyframes floatUp { 0%, 100% { transform: translateY(0px); opacity: 0.25; } 50% { transform: translateY(-10px); opacity: 0.65; } }
      @keyframes gShiftC {
        0%, 90%, 100% { transform: translate(0,0); opacity: 0; }
        92% { transform: translate(-2.5px,-0.5px); opacity: 0.45; }
        94% { transform: translate(1.5px,0.5px); opacity: 0.2; }
        96% { transform: translate(0,0); opacity: 0; }
      }
      @keyframes gShiftR {
        0%, 90%, 100% { transform: translate(0,0); opacity: 0; }
        92% { transform: translate(2.5px,0.5px); opacity: 0.45; }
        94% { transform: translate(-1.5px,-0.5px); opacity: 0.2; }
        96% { transform: translate(0,0); opacity: 0; }
      }
    </style>

    <pattern id="bpGrid" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#1E293B" stroke-width="0.7" opacity="0.45"/>
      <circle cx="0" cy="0" r="1" fill="#00F0FF" opacity="0.25"/>
    </pattern>

    <filter id="cyanGlow" x="-20%" y="-200%" width="140%" height="500%">
      <feGaussianBlur stdDeviation="3" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>

    <linearGradient id="scanLine" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#00F0FF" stop-opacity="0"/>
      <stop offset="20%" stop-color="#00F0FF" stop-opacity="0.5"/>
      <stop offset="50%" stop-color="#F8FAFC" stop-opacity="0.85"/>
      <stop offset="80%" stop-color="#00F0FF" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#00F0FF" stop-opacity="0"/>
    </linearGradient>

    <radialGradient id="subtleSpot" cx="86%" cy="48%" r="36%">
      <stop offset="0%" stop-color="#00F0FF" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="#07090D" stop-opacity="0"/>
    </radialGradient>

    <clipPath id="heroClip">
      <rect x="12" y="12" width="1176" height="336" rx="6"/>
    </clipPath>
  </defs>

  <!-- Deep Void Canvas & Panel -->
  <rect width="1200" height="360" rx="8" fill="#07090D"/>
  <rect x="12" y="12" width="1176" height="336" rx="6" fill="#0E131D" stroke="#1E293B" stroke-width="1"/>

  <g clip-path="url(#heroClip)">
    <g class="grid-move">
      <rect x="-48" y="-48" width="1296" height="456" fill="url(#bpGrid)"/>
    </g>
    <rect x="12" y="12" width="1176" height="336" fill="url(#subtleSpot)"/>

    <!-- Axis Lines & Ticks -->
    <line x1="12" y1="54" x2="1188" y2="54" stroke="#1E293B" stroke-width="1"/>
    <line x1="12" y1="312" x2="1188" y2="312" stroke="#1E293B" stroke-width="1"/>
    <line x1="888" y1="54" x2="888" y2="312" stroke="#1E293B" stroke-width="1" stroke-dasharray="3 5"/>

    <!-- Laser Scanline -->
    <rect x="12" y="0" width="1176" height="1.5" fill="url(#scanLine)" filter="url(#cyanGlow)" class="scan-sweep"/>

    <!-- Floating Telemetry Particles -->
    <text x="850" y="96" class="mono hex-float-1" font-size="9" fill="#00F0FF">0x0F</text>
    <text x="840" y="286" class="mono hex-float-2" font-size="9" fill="#FF2A5F">0110</text>
    <text x="1152" y="96" class="mono hex-float-2" font-size="9" fill="#94A3B8">A9</text>
  </g>

  <!-- Corner Targeting Reticles -->
  <g class="reticle-pulse" fill="none" stroke-width="1.6">
    <path d="M 12 34 L 12 12 L 34 12" stroke="#00F0FF"/>
    <path d="M 1166 12 L 1188 12 L 1188 34" stroke="#00F0FF"/>
    <path d="M 12 326 L 12 348 L 34 348" stroke="#00F0FF"/>
    <path d="M 1166 348 L 1188 348 L 1188 326" stroke="#00F0FF"/>
  </g>

  <!-- Top Axis Coordinates -->
  <g class="mono" font-size="10" letter-spacing="1.8" fill="#94A3B8">
    <text x="36" y="38">00 // <tspan fill="#00F0FF">BLUEPRINT.HUD</tspan></text>
    <text x="320" y="38">01 // <tspan fill="#F8FAFC">ARCHITECTURE</tspan></text>
    <text x="610" y="38">02 // <tspan fill="#F8FAFC">TELEMETRY</tspan></text>
    <text x="1164" y="38" text-anchor="end">NODE: <tspan fill="#00F0FF">@creberus.dev</tspan></text>
  </g>

  <!-- Accent Left Rail -->
  <rect x="38" y="114" width="3" height="108" fill="#00F0FF"/>
  <rect x="38" y="196" width="3" height="26" fill="#FF2A5F"/>

  <!-- Agency FB Headline & Subtitle -->
  ${headlineCyan}
  ${headlineCrimson}
  ${headline}
  ${subhead}

  <!-- Precision Rule -->
  <line x1="58" y1="238" x2="820" y2="238" stroke="#1E293B" stroke-width="1"/>
  <line x1="58" y1="238" x2="340" y2="238" stroke="#00F0FF" stroke-width="1.2" class="flow-line"/>

  <!-- Blinking HUD Status Pills -->
  <g>
    <rect x="58" y="256" width="114" height="26" rx="3" fill="#07090D" stroke="#1E293B" stroke-width="1"/>
    <circle cx="69" cy="269" r="3" fill="#00F0FF" class="led-blink"/>
    ${pill1}

    <rect x="184" y="256" width="144" height="26" rx="3" fill="#07090D" stroke="#1E293B" stroke-width="1"/>
    <rect x="193" y="265" width="3" height="8" fill="#FFB020"/>
    ${pill2}

    <rect x="340" y="256" width="166" height="26" rx="3" fill="#07090D" stroke="#1E293B" stroke-width="1"/>
    <circle cx="351" cy="269" r="3" fill="#FF2A5F" class="led-blink"/>
    ${pill3}
  </g>

  <!-- Geometric CREBERUS Wireframe Emblem (Right) -->
  <g>
    <circle cx="1045" cy="172" r="76" fill="none" stroke="#1E293B" stroke-width="1"/>
    <circle cx="1045" cy="172" r="68" fill="none" stroke="#00F0FF" stroke-width="1" stroke-dasharray="24 10 4 10" opacity="0.65" class="emblem-cw"/>
    <circle cx="1045" cy="172" r="52" fill="none" stroke="#FF2A5F" stroke-width="1" stroke-dasharray="14 8" opacity="0.65" class="emblem-ccw"/>
    <g class="emblem-cw" fill="none" stroke="#F8FAFC" stroke-width="1" opacity="0.45">
      <polygon points="1045,112 1097,142 1097,202 1045,232 993,202 993,142"/>
    </g>
    <polygon points="1045,148 1066,184 1024,184" fill="#07090D" stroke="#00F0FF" stroke-width="1.5"/>
    <circle cx="1045" cy="172" r="4" fill="#FF2A5F"/>
    ${emblemTag}
  </g>

  <!-- Bottom Strip -->
  <text x="36" y="334" class="mono" font-size="10" letter-spacing="1.5" fill="#94A3B8">STACK: <tspan fill="#F8FAFC">HYPRLAND · QUICKSHELL · C++ / SDL3 · NEXT.JS · THREE.JS · ESP32</tspan></text>
  <text x="1164" y="334" text-anchor="end" class="mono" font-size="10" letter-spacing="1.5" fill="#00F0FF">BUILD.2026 <tspan fill="#94A3B8">//</tspan> <tspan fill="#FFB020">ACTIVE</tspan></text>
</svg>`;
  writeSvg("hero-blueprint.svg", svg);
}

// ============================================================================
// 2. DIVIDER PULSE (1200x24)
// ============================================================================
function buildDivider() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 24" width="100%" height="100%" role="img" aria-label="Animated data-circuit divider">
  <defs>
    <style>
      .pkt-a { animation: slideA 4.5s cubic-bezier(0.4,0,0.2,1) infinite; }
      .pkt-b { animation: slideB 4.5s cubic-bezier(0.4,0,0.2,1) infinite; }
      @keyframes slideA { 0% { transform: translateX(0px); opacity: 0; } 12% { opacity: 1; } 88% { opacity: 1; } 100% { transform: translateX(1080px); opacity: 0; } }
      @keyframes slideB { 0% { transform: translateX(1080px); opacity: 0; } 12% { opacity: 1; } 88% { opacity: 1; } 100% { transform: translateX(0px); opacity: 0; } }
    </style>
    <linearGradient id="gCyan" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#00F0FF" stop-opacity="0"/>
      <stop offset="70%" stop-color="#00F0FF" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="#F8FAFC" stop-opacity="1"/>
    </linearGradient>
    <linearGradient id="gCrim" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#F8FAFC" stop-opacity="1"/>
      <stop offset="30%" stop-color="#FF2A5F" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="#FF2A5F" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <line x1="12" y1="12" x2="1188" y2="12" stroke="#1E293B" stroke-width="1"/>
  <rect x="10" y="9" width="6" height="6" fill="#07090D" stroke="#00F0FF" stroke-width="1.2"/>
  <rect x="1184" y="9" width="6" height="6" fill="#07090D" stroke="#FF2A5F" stroke-width="1.2"/>
  <polygon points="600,6 606,12 600,18 594,12" fill="#07090D" stroke="#1E293B" stroke-width="1.2"/>
  <g class="pkt-a"><rect x="20" y="11" width="90" height="2" rx="1" fill="url(#gCyan)"/></g>
  <g class="pkt-b"><rect x="20" y="11" width="70" height="2" rx="1" fill="url(#gCrim)"/></g>
</svg>`;
  writeSvg("divider-pulse.svg", svg);
}

// ============================================================================
// 3. ACHIEVEMENTS HUD (1200x220)
// ============================================================================
function buildAchievementsHud() {
  const cols = [
    {
      x: 12,
      idx: "01 // FINALIST",
      color: "#00F0FF",
      title: "CODE TO CAREER AI HACKATHON",
      line1: "Round 2 Qualifier & Certified Finalist",
      line2: "(Coding Ninjas LPU x Macbease) with Carbon Plus.",
      tag: "AI CARBON INTELLIGENCE",
      delay: "0s",
    },
    {
      x: 412,
      idx: "02 // LIVE SHIPPING",
      color: "#FF2A5F",
      title: "HACKATHON PITCH & DEPLOYMENTS",
      line1: "Built & pitched Klear (neo-brutalist UPI",
      line2: "expense simplifier) + 4+ live Vercel apps.",
      tag: "VERCEL EDGE // PRODUCTION",
      delay: "0.7s",
    },
    {
      x: 812,
      idx: "03 // YEAR 1 SCOPE",
      color: "#FFB020",
      title: "FULL-STACK TO BARE METAL",
      line1: "Architected Wayland DE (Paradox OS), C++/SDL3",
      line2: "utility (Vicarius), & ESP32 protection hardware.",
      tag: "LINUX // C++ // EMBEDDED",
      delay: "1.4s",
    },
  ];

  const panels = cols
    .map((c) => {
      const h = textPath(fontBold, c.title, c.x + 24, 72, 24, {
        letterSpacing: 1.8,
        fill: "#F8FAFC",
      });
      const tag = textPath(fontBold, c.tag, c.x + 34, 184, 14, {
        letterSpacing: 1.6,
        fill: c.color,
      });
      return `
  <g>
    <rect x="${c.x}" y="12" width="376" height="196" rx="5" fill="#0E131D" stroke="#1E293B" stroke-width="1"/>
    <rect x="${c.x}" y="12" width="376" height="196" rx="5" fill="none" stroke="${c.color}" stroke-width="1" stroke-dasharray="180 960" class="trace" style="animation-delay:${c.delay}"/>
    <circle cx="${c.x + 28}" cy="38" r="3.5" fill="${c.color}" class="led" style="animation-delay:${c.delay}"/>
    <text x="${c.x + 42}" y="42" class="mono" font-size="10" letter-spacing="1.8" fill="#94A3B8">${escapeXml(c.idx)}</text>
    ${h}
    <line x1="${c.x + 24}" y1="88" x2="${c.x + 352}" y2="88" stroke="#1E293B" stroke-width="1"/>
    <text x="${c.x + 24}" y="116" class="mono" font-size="11.5" fill="#CBD5E1">${escapeXml(c.line1)}</text>
    <text x="${c.x + 24}" y="136" class="mono" font-size="11.5" fill="#CBD5E1">${escapeXml(c.line2)}</text>
    <rect x="${c.x + 24}" y="166" width="328" height="26" rx="3" fill="#07090D" stroke="#1E293B" stroke-width="1"/>
    ${tag}
  </g>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 220" width="100%" height="100%" role="img" aria-label="Achievements &amp; Milestones Telemetry">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .led { animation: ledPulse 2.4s ease-in-out infinite; }
      .trace { animation: borderRun 6s linear infinite; opacity: 0.7; }
      @keyframes ledPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
      @keyframes borderRun { 0% { stroke-dashoffset: 1140; } 100% { stroke-dashoffset: 0; } }
    </style>
  </defs>
  <rect width="1200" height="220" rx="8" fill="#07090D"/>
  ${panels}
</svg>`;
  writeSvg("achievements-hud.svg", svg);
}

// ============================================================================
// 4. CLICKABLE ANIMATED PROJECT CARDS (8 x 580x210)
// ============================================================================
const CARDS = [
  {
    file: "card-paradox-os.svg",
    status: "ACTIVE // LINUX DE",
    accent: "#00F0FF",
    title: "PARADOX OS",
    l1: "Custom Hyprland & Quickshell (QML/JS) desktop environment",
    l2: "with Rift, Odin, Vault, Shutter & 5 multi-genre UI realms.",
    pills: ["HYPRLAND", "QUICKSHELL", "QML / JS"],
    icon: `
      <rect x="498" y="28" width="26" height="18" rx="1.5" fill="#07090D" stroke="#00F0FF" stroke-width="1.2" class="pane-a"/>
      <rect x="528" y="28" width="20" height="28" rx="1.5" fill="#07090D" stroke="#1E293B" stroke-width="1.2"/>
      <rect x="498" y="50" width="26" height="14" rx="1.5" fill="#07090D" stroke="#FF2A5F" stroke-width="1.2" class="pane-b"/>
    `,
  },
  {
    file: "card-vicarius.svg",
    status: "C++ // SDL3",
    accent: "#FF2A5F",
    title: "VICARIUS",
    l1: "Native Windows background utility with a manga-styled GUI",
    l2: "mapping controllers to cursor, Game Mode & OSK.",
    pills: ["C++20", "SDL3", "WINDOWS"],
    icon: `
      <circle cx="524" cy="46" r="16" fill="none" stroke="#1E293B" stroke-width="1.2"/>
      <circle cx="524" cy="46" r="9" fill="none" stroke="#FF2A5F" stroke-width="1.2" class="pulse-ring"/>
      <line x1="504" y1="46" x2="544" y2="46" stroke="#00F0FF" stroke-width="1"/>
      <line x1="524" y1="26" x2="524" y2="66" stroke="#00F0FF" stroke-width="1"/>
    `,
  },
  {
    file: "card-neural.svg",
    status: "FULL-STACK",
    accent: "#00F0FF",
    title: "NEURAL",
    l1: "Collaborative research workspace featuring neo-skeuomorphic",
    l2: "transitions, interactive task boards & markdown lab notes.",
    pills: ["NEXT.JS", "TYPESCRIPT", "WORKSPACE"],
    icon: `
      <line x1="506" y1="34" x2="542" y2="34" stroke="#1E293B" stroke-width="1.2"/>
      <line x1="506" y1="34" x2="524" y2="58" stroke="#00F0FF" stroke-width="1.2" class="flow-mini"/>
      <line x1="542" y1="34" x2="524" y2="58" stroke="#00F0FF" stroke-width="1.2" class="flow-mini"/>
      <circle cx="506" cy="34" r="4" fill="#00F0FF"/>
      <circle cx="542" cy="34" r="4" fill="#FF2A5F"/>
      <circle cx="524" cy="58" r="4" fill="#F8FAFC"/>
    `,
  },
  {
    file: "card-klear.svg",
    status: "HACKATHON // LIVE",
    accent: "#FFB020",
    title: "KLEAR",
    l1: "Neo-brutalist roommate expense-tracking and UPI",
    l2: "debt-simplification engine built for hackathon pitch.",
    pills: ["NEXT.JS", "TAILWIND", "UPI ENGINE"],
    icon: `
      <rect x="502" y="30" width="44" height="32" rx="2" fill="#07090D" stroke="#1E293B" stroke-width="1.2"/>
      <polyline points="508,52 518,44 528,48 540,36" fill="none" stroke="#FFB020" stroke-width="1.5" class="flow-mini"/>
      <circle cx="540" cy="36" r="2.5" fill="#00F0FF"/>
    `,
  },
  {
    file: "card-kinesis.svg",
    status: "NATIVE // WINDOWS",
    accent: "#00F0FF",
    title: "KINESIS",
    l1: "PC game launcher with local directory scanning, SteamGridDB",
    l2: "cover verification, playtime telemetry & JSON manifests.",
    pills: ["WINDOWS", "STEAMGRIDDB", "JSON"],
    icon: `
      <rect x="502" y="30" width="12" height="14" rx="1" fill="#00F0FF" opacity="0.7"/>
      <rect x="518" y="30" width="12" height="14" rx="1" fill="#1E293B"/>
      <rect x="534" y="30" width="12" height="14" rx="1" fill="#1E293B"/>
      <rect x="502" y="48" width="12" height="14" rx="1" fill="#1E293B"/>
      <rect x="518" y="48" width="12" height="14" rx="1" fill="#FF2A5F" opacity="0.8"/>
      <rect x="534" y="48" width="12" height="14" rx="1" fill="#1E293B"/>
    `,
  },
  {
    file: "card-aurahive.svg",
    status: "FULL-STACK // LIVE",
    accent: "#FF2A5F",
    title: "AURA HIVE STAY",
    l1: "Paying Guest (PG) rental ecosystem with dual role-based",
    l2: "Warden/Owner and Tenant portals deployed on Vercel.",
    pills: ["FULL-STACK", "PORTALS", "VERCEL"],
    icon: `
      <polygon points="524,28 546,42 546,62 502,62 502,42" fill="#07090D" stroke="#FF2A5F" stroke-width="1.3"/>
      <rect x="518" y="48" width="12" height="14" fill="none" stroke="#00F0FF" stroke-width="1.1"/>
    `,
  },
  {
    file: "card-esp32-shield.svg",
    status: "ESP32 // HARDWARE",
    accent: "#FFB020",
    title: "SMART THERMAL SHIELD",
    l1: "Thermal & over-current charging protection prototype with",
    l2: "relay cut-off, servo ejection & SSD1306 OLED telemetry.",
    pills: ["ESP32", "ARDUINO", "OLED"],
    icon: `
      <rect x="504" y="30" width="40" height="32" rx="2" fill="#07090D" stroke="#FFB020" stroke-width="1.2"/>
      <polyline points="508,46 516,46 520,36 526,56 530,46 540,46" fill="none" stroke="#00F0FF" stroke-width="1.3" class="flow-mini"/>
    `,
  },
  {
    file: "card-ecolyse.svg",
    status: "AI HACKATHON // LIVE",
    accent: "#00F0FF",
    title: "ECOLYSE & CARBON PLUS",
    l1: "Carbon footprint analytics & sustainability tracking web",
    l2: "platforms — Code2Career AI Hackathon Round 2 Finalist.",
    pills: ["ANALYTICS", "AI HACKATHON", "VERCEL"],
    icon: `
      <rect x="504" y="48" width="7" height="14" fill="#1E293B"/>
      <rect x="515" y="40" width="7" height="22" fill="#00F0FF" opacity="0.8"/>
      <rect x="526" y="34" width="7" height="28" fill="#00F0FF"/>
      <rect x="537" y="44" width="7" height="18" fill="#FF2A5F"/>
    `,
  },
];

function buildCards() {
  for (const c of CARDS) {
    const title = textPath(fontBold, c.title, 28, 78, 32, {
      letterSpacing: 2,
      fill: "#F8FAFC",
    });

    let pillX = 28;
    const pillsSvg = c.pills
      .map((p) => {
        const w = Math.max(68, p.length * 9.5 + 22);
        const label = textPath(fontBold, p, pillX + w / 2, 174, 13.5, {
          letterSpacing: 1.4,
          fill: "#94A3B8",
          align: "center",
        });
        const block = `<rect x="${pillX}" y="156" width="${w}" height="25" rx="3" fill="#07090D" stroke="#1E293B" stroke-width="1"/>${label}`;
        pillX += w + 10;
        return block;
      })
      .join("\n  ");

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 580 210" width="100%" height="100%" role="img" aria-label="${escapeXml(c.title)}">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .shimmer { animation: sweepX 5s ease-in-out infinite; }
      .dot { animation: pulseD 2.2s ease-in-out infinite; }
      .pane-a { animation: pulseD 3s ease-in-out infinite; }
      .pane-b { animation: pulseD 3s ease-in-out 1.5s infinite; }
      .pulse-ring { animation: pulseD 2.5s ease-in-out infinite; }
      .flow-mini { stroke-dasharray: 40; animation: dashM 3s linear infinite; }
      @keyframes sweepX { 0% { transform: translateX(-140px); opacity: 0; } 20% { opacity: 0.9; } 80% { opacity: 0.9; } 100% { transform: translateX(580px); opacity: 0; } }
      @keyframes pulseD { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
      @keyframes dashM { 0% { stroke-dashoffset: 80; } 100% { stroke-dashoffset: 0; } }
    </style>
    <linearGradient id="topShim" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${c.accent}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${c.accent}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${c.accent}" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="cClip">
      <path d="M 14 2 L 578 2 L 578 196 L 566 208 L 2 208 L 2 14 Z"/>
    </clipPath>
  </defs>

  <!-- Chamfered Blueprint Card -->
  <path d="M 14 2 L 578 2 L 578 196 L 566 208 L 2 208 L 2 14 Z" fill="#0E131D" stroke="#1E293B" stroke-width="1.2"/>

  <!-- Top Scanning Shimmer -->
  <g clip-path="url(#cClip)">
    <rect x="0" y="2" width="140" height="2" fill="url(#topShim)" class="shimmer"/>
  </g>

  <!-- Corner Accents -->
  <path d="M 2 24 L 2 14 L 14 2 L 24 2" fill="none" stroke="${c.accent}" stroke-width="1.5"/>
  <path d="M 556 208 L 566 208 L 578 196 L 578 186" fill="none" stroke="${c.accent}" stroke-width="1.5"/>

  <!-- Status Dot & Label -->
  <circle cx="32" cy="34" r="3.5" fill="${c.accent}" class="dot"/>
  <text x="44" y="38" class="mono" font-size="10" letter-spacing="1.8" fill="${c.accent}">${escapeXml(c.status)}</text>

  <!-- Mini Animated Schematic Icon -->
  ${c.icon}

  <!-- Agency FB Title -->
  ${title}

  <!-- Description -->
  <text x="28" y="108" class="mono" font-size="11.5" fill="#CBD5E1">${escapeXml(c.l1)}</text>
  <text x="28" y="128" class="mono" font-size="11.5" fill="#94A3B8">${escapeXml(c.l2)}</text>

  <!-- Tech Pills -->
  ${pillsSvg}
</svg>`;
    writeSvg(c.file, svg);
  }
}

// ============================================================================
// 5. TECH MATRIX (1200x300)
// ============================================================================
function buildTechMatrix() {
  const domains = [
    {
      x: 24,
      y: 24,
      w: 270,
      h: 230,
      idx: "01",
      color: "#00F0FF",
      title: "INTERFACE & 3D",
      items: ["React · Next.js", "Tailwind CSS · Three.js", "JavaScript · HTML / CSS", "Figma · Spatial UI"],
    },
    {
      x: 318,
      y: 24,
      w: 270,
      h: 230,
      idx: "02",
      color: "#FF2A5F",
      title: "SYSTEMS & LINUX",
      items: ["C++ · SDL3", "QML · Quickshell", "Hyprland · Wayland", "Fedora · Kali Linux"],
    },
    {
      x: 612,
      y: 24,
      w: 270,
      h: 230,
      idx: "03",
      color: "#FFB020",
      title: "HARDWARE & IOT",
      items: ["ESP32 · Arduino", "Relays · Servo Actuators", "SSD1306 OLED Telemetry", "Thermal & Current Sensors"],
    },
    {
      x: 906,
      y: 24,
      w: 270,
      h: 230,
      idx: "04",
      color: "#00F0FF",
      title: "WORKFLOW & CLOUD",
      items: ["Git · GitHub Actions", "Vercel Edge Deploy", "VS Code", "Antigravity IDE"],
    },
  ];

  const blocks = domains
    .map((d) => {
      const h = textPath(fontBold, d.title, d.x + 22, d.y + 62, 26, {
        letterSpacing: 2,
        fill: "#F8FAFC",
      });
      const rows = d.items
        .map(
          (item, i) =>
            `<text x="${d.x + 22}" y="${d.y + 106 + i * 28}" class="mono" font-size="11.5" fill="#CBD5E1"><tspan fill="${d.color}">·</tspan>  ${escapeXml(item)}</text>`
        )
        .join("\n    ");
      return `
  <g>
    <rect x="${d.x}" y="${d.y}" width="${d.w}" height="${d.h}" rx="5" fill="#0E131D" stroke="#1E293B" stroke-width="1"/>
    <rect x="${d.x}" y="${d.y}" width="44" height="2.5" fill="${d.color}"/>
    <text x="${d.x + 22}" y="${d.y + 32}" class="mono" font-size="10" letter-spacing="2" fill="#94A3B8">DOMAIN // ${d.idx}</text>
    ${h}
    <line x1="${d.x + 22}" y1="${d.y + 76}" x2="${d.x + d.w - 22}" y2="${d.y + 76}" stroke="#1E293B" stroke-width="1"/>
    ${rows}
  </g>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 300" width="100%" height="100%" role="img" aria-label="Architecture Stack &amp; Tooling Matrix">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .bus { stroke-dasharray: 8 8; animation: busFlow 3s linear infinite; }
      @keyframes busFlow { 0% { stroke-dashoffset: 32; } 100% { stroke-dashoffset: 0; } }
    </style>
  </defs>
  <rect width="1200" height="300" rx="8" fill="#07090D"/>

  <!-- Schematic Data Bus Connecting 4 Domains -->
  <line x1="159" y1="274" x2="1041" y2="274" stroke="#1E293B" stroke-width="1.5"/>
  <line x1="159" y1="274" x2="1041" y2="274" stroke="#00F0FF" stroke-width="1.5" opacity="0.7" class="bus"/>
  <line x1="159" y1="254" x2="159" y2="274" stroke="#00F0FF" stroke-width="1.2"/>
  <line x1="453" y1="254" x2="453" y2="274" stroke="#FF2A5F" stroke-width="1.2"/>
  <line x1="747" y1="254" x2="747" y2="274" stroke="#FFB020" stroke-width="1.2"/>
  <line x1="1041" y1="254" x2="1041" y2="274" stroke="#00F0FF" stroke-width="1.2"/>
  <circle cx="159" cy="274" r="3.5" fill="#00F0FF"/>
  <circle cx="453" cy="274" r="3.5" fill="#FF2A5F"/>
  <circle cx="747" cy="274" r="3.5" fill="#FFB020"/>
  <circle cx="1041" cy="274" r="3.5" fill="#00F0FF"/>

  ${blocks}
</svg>`;
  writeSvg("tech-matrix.svg", svg);
}

// ============================================================================
// 6. FOOTER SIGNAL (1200x110)
// ============================================================================
function buildFooter() {
  const title = textPath(fontBold, "PAHULVEER SINGH // CREBERUS // @CREBERUS.DEV", 600, 82, 22, {
    letterSpacing: 3,
    fill: "#F8FAFC",
    align: "center",
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 110" width="100%" height="100%" role="img" aria-label="Footer Signal">
  <defs>
    <style>
      .wave-a { stroke-dasharray: 220; animation: waveMove 5s linear infinite; }
      .wave-b { stroke-dasharray: 180; animation: waveMove 7s linear infinite reverse; }
      @keyframes waveMove { 0% { stroke-dashoffset: 440; } 100% { stroke-dashoffset: 0; } }
    </style>
  </defs>
  <rect width="1200" height="110" rx="8" fill="#07090D"/>
  <rect x="12" y="10" width="1176" height="90" rx="5" fill="#0E131D" stroke="#1E293B" stroke-width="1"/>
  <line x1="24" y1="36" x2="1176" y2="36" stroke="#1E293B" stroke-width="1"/>
  <polyline points="24,36 220,36 232,22 242,48 252,28 262,36 580,36 592,20 602,50 612,26 622,36 930,36 942,24 952,46 962,36 1176,36" fill="none" stroke="#00F0FF" stroke-width="1.4" class="wave-a"/>
  <polyline points="24,36 380,36 390,28 400,44 410,36 790,36 800,26 810,46 820,36 1176,36" fill="none" stroke="#FF2A5F" stroke-width="1.1" opacity="0.7" class="wave-b"/>
  ${title}
</svg>`;
  writeSvg("footer-signal.svg", svg);
}

buildHero();
buildDivider();
buildAchievementsHud();
buildCards();
buildTechMatrix();
buildFooter();
