import fs from "node:fs";
import path from "node:path";
import opentype from "opentype.js";

const ROOT = process.cwd();
const FONTS_DIR = path.join(ROOT, "fonts");
const ASSETS_DIR = path.join(ROOT, "assets");
fs.mkdirSync(ASSETS_DIR, { recursive: true });

// Recursively scan ./fonts/ for .ttf / .otf files
function findFonts(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findFonts(full));
    } else if (/\.(ttf|otf)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const fontFiles = findFonts(FONTS_DIR);
if (fontFiles.length === 0) {
  console.error("ERROR: No .ttf or .otf font files found in ./fonts/. Halting.");
  process.exit(1);
}

// Prefer Regular.ttf -> Regular.otf -> Bold -> first available
const pickFont = (files) => {
  const priority = [
    (f) => /regular\.ttf$/i.test(f),
    (f) => /regular\.otf$/i.test(f),
    (f) => /bold\.ttf$/i.test(f),
    (f) => !/outline|oblique/i.test(f) && /\.ttf$/i.test(f),
    (f) => /\.ttf$/i.test(f),
  ];
  for (const pred of priority) {
    const match = files.find(pred);
    if (match) return match;
  }
  return files[0];
};

const selectedFontPath = pickFont(fontFiles);
console.log(`Loaded font: ${path.relative(ROOT, selectedFontPath)}`);

const fontBuf = fs.readFileSync(selectedFontPath);
const displayFont = opentype.parse(
  fontBuf.buffer.slice(fontBuf.byteOffset, fontBuf.byteOffset + fontBuf.byteLength)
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
  const bbox = combined.getBoundingBox();
  const cls = className ? ` class="${className}"` : "";
  const op = opacity !== 1 ? ` opacity="${opacity}"` : "";
  return {
    svg: `<path d="${d}" fill="${fill}"${op}${cls}/>`,
    bbox,
    width: totalWidth,
  };
}

function renderFittedVectorText(font, text, x, y, targetFontSize, maxWidth, opts = {}) {
  const { letterSpacing = 0 } = opts;
  const measured = measureText(font, text, targetFontSize, letterSpacing);
  const scaleFactor = measured > maxWidth ? maxWidth / measured : 1;
  const fittedSize = targetFontSize * scaleFactor;
  const fittedSpacing = letterSpacing * scaleFactor;
  return textPath(font, text, x, y, fittedSize, { ...opts, letterSpacing: fittedSpacing });
}

function writeSvg(name, content) {
  fs.writeFileSync(path.join(ASSETS_DIR, name), content.trim() + "\n", "utf8");
  console.log(`Generated assets/${name}`);
}

const MONO = `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;

// ============================================================================
// 1. HERO (1200x300)
// ============================================================================
function buildHero() {
  // Fit CREBERUS comfortably in left 68% (x=36..780)
  const titleObj = textPath(displayFont, "CREBERUS", 36, 152, 62, {
    letterSpacing: 3.5,
    fill: "#F0F6FC",
  });
  if (titleObj.bbox.x2 > 790) {
    throw new Error(`Hero title overflows x2=${titleObj.bbox.x2}`);
  }

  // Parametric 3D-projected wireframe torus (projected onto 2D around cx=996, cy=148)
  const cx = 996;
  const cy = 148;
  const R = 64;
  const r = 24;
  const tiltX = 0.62;
  const tiltZ = 0.25;

  function projectTorus(u, v) {
    const x3 = (R + r * Math.cos(v)) * Math.cos(u);
    const y3 = (R + r * Math.cos(v)) * Math.sin(u);
    const z3 = r * Math.sin(v);
    // Rotate around X
    const y1 = y3 * Math.cos(tiltX) - z3 * Math.sin(tiltX);
    const z1 = y3 * Math.sin(tiltX) + z3 * Math.cos(tiltX);
    // Rotate around Z
    const x2 = x3 * Math.cos(tiltZ) - y1 * Math.sin(tiltZ);
    const y2 = x3 * Math.sin(tiltZ) + y1 * Math.cos(tiltZ);
    return { x: cx + x2, y: cy + y2, z: z1 };
  }

  let torusRings = "";
  const uSteps = 18;
  const vSteps = 14;
  // Poloidal rings
  for (let i = 0; i < uSteps; i++) {
    const u = (i / uSteps) * Math.PI * 2;
    let d = "";
    let avgZ = 0;
    for (let j = 0; j <= vSteps; j++) {
      const v = (j / vSteps) * Math.PI * 2;
      const p = projectTorus(u, v);
      avgZ += p.z;
      d += j === 0 ? `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}` : ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }
    const op = avgZ / (vSteps + 1) > 0 ? 0.55 : 0.22;
    torusRings += `<path d="${d} Z" fill="none" stroke="#30363D" stroke-width="1" opacity="${op}"/>\n    `;
  }
  // Toroidal rings
  for (let j = 0; j < 6; j++) {
    const v = (j / 6) * Math.PI * 2;
    let d = "";
    for (let i = 0; i <= 48; i++) {
      const u = (i / 48) * Math.PI * 2;
      const p = projectTorus(u, v);
      d += i === 0 ? `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}` : ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }
    torusRings += `<path d="${d} Z" fill="none" stroke="#21262D" stroke-width="1"/>\n    `;
  }

  // Smooth Lissajous orbital path for the single #F97316 node
  let orbitD = "";
  for (let i = 0; i <= 96; i++) {
    const t = (i / 96) * Math.PI * 2;
    const ox = cx + Math.sin(t) * 78;
    const oy = cy + Math.sin(2 * t) * 34;
    orbitD += i === 0 ? `M ${ox.toFixed(1)} ${oy.toFixed(1)}` : ` L ${ox.toFixed(1)} ${oy.toFixed(1)}`;
  }
  orbitD += " Z";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 300" width="100%" height="100%" role="img" aria-label="Pahulveer Singh — CREBERUS">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .title-reveal {
        animation: clipReveal 1.1s cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      .torus-spin {
        transform-origin: ${cx}px ${cy}px;
        animation: torusRot 42s linear infinite;
      }
      .torus-breath {
        animation: depthBreath 7s ease-in-out infinite;
      }
      .bottom-rule {
        stroke-dasharray: 1128;
        stroke-dashoffset: 1128;
        animation: drawRule 1.6s cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      @keyframes clipReveal {
        0% { clip-path: inset(100% 0 0 0); transform: translateY(10px); opacity: 0; }
        100% { clip-path: inset(0 0 0 0); transform: translateY(0); opacity: 1; }
      }
      @keyframes torusRot {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      @keyframes depthBreath {
        0%, 100% { opacity: 0.72; }
        50% { opacity: 1; }
      }
      @keyframes drawRule {
        to { stroke-dashoffset: 0; }
      }
    </style>
    <pattern id="archGrid" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#161B22" stroke-width="1" shape-rendering="crispEdges"/>
    </pattern>
  </defs>

  <!-- Seamless GitHub Dark Canvas -->
  <rect width="1200" height="300" fill="#0D1117"/>
  <rect x="24" y="16" width="1152" height="268" fill="url(#archGrid)"/>

  <!-- Top & Bottom Structural Hairlines -->
  <line x1="36" y1="24" x2="1164" y2="24" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
  <line x1="36" y1="276" x2="1164" y2="276" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
  <line x1="36" y1="276" x2="1164" y2="276" stroke="#30363D" stroke-width="1" class="bottom-rule" shape-rendering="crispEdges"/>
  <line x1="36" y1="24" x2="84" y2="24" stroke="#F97316" stroke-width="1.5" shape-rendering="crispEdges"/>

  <!-- 5px Corner Calibration Crosshairs (+) -->
  <g stroke="#30363D" stroke-width="1" shape-rendering="crispEdges">
    <path d="M 33.5 24 H 38.5 M 36 21.5 V 26.5"/>
    <path d="M 1161.5 24 H 1166.5 M 1164 21.5 V 26.5"/>
    <path d="M 33.5 276 H 38.5 M 36 273.5 V 278.5"/>
    <path d="M 1161.5 276 H 1166.5 M 1164 273.5 V 278.5"/>
  </g>

  <!-- Left 68%: Editorial Hierarchy -->
  <g>
    <circle cx="40" cy="64" r="2.8" fill="#F97316"/>
    <text x="52" y="68" class="mono" font-size="12" letter-spacing="1.6" fill="#7D8590">PAHULVEER SINGH · B.TECH CSE</text>

    <g class="title-reveal">
      ${titleObj.svg}
    </g>

    <text x="36" y="196" class="mono" font-size="14" fill="#F0F6FC">Systems, Wayland Desktop Architecture &amp; Full-Stack Web Engineering.</text>

    <line x1="36" y1="222" x2="760" y2="222" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>

    <text x="36" y="248" class="mono" font-size="12" fill="#7D8590">
      Wayland / Hyprland  ·  C++20 / SDL3  ·  Next.js / Three.js  ·  <tspan fill="#F97316">@creberus.dev</tspan>
    </text>
  </g>

  <!-- Right 32%: Parametric 3D-Projected Wireframe Torus & Lissajous Orbital Node -->
  <g>
    <g class="torus-breath">
      <g class="torus-spin">
        ${torusRings}
      </g>
    </g>
    <path d="${orbitD}" fill="none" stroke="#21262D" stroke-width="1" stroke-dasharray="2 4"/>
    <circle r="3.5" fill="#F97316">
      <animateMotion dur="11s" repeatCount="indefinite" path="${orbitD}"/>
    </circle>
  </g>
</svg>`;
  writeSvg("hero.svg", svg);
}

// ============================================================================
// 2. ACHIEVEMENTS LEDGER (1200x205)
// ============================================================================
function buildAchievements() {
  const cols = [
    {
      x: 36,
      num: "01",
      tag: "AI HACKATHON",
      title: "CODE2CAREER",
      l1: "Round 2 Qualifier & Certified Finalist",
      l2: "(Coding Ninjas LPU x Macbease). Built &",
      l3: "shipped Carbon Plus in a 2-person team.",
      delay: "0s",
    },
    {
      x: 428,
      num: "02",
      tag: "LIVE SHIPPING",
      title: "KLEAR & VERCEL",
      l1: "Pitched Klear (UPI debt-simplification",
      l2: "engine) at a university hackathon & shipped",
      l3: "4+ live web apps on Vercel.",
      delay: "1.2s",
    },
    {
      x: 820,
      num: "03",
      tag: "SYSTEMS & OS",
      title: "SYSTEMS & OS",
      l1: "Published open-source C++20/SDL3 Windows",
      l2: "daemon (Vicarius) & architected a custom",
      l3: "Hyprland/QML desktop (Paradox OS).",
      delay: "2.4s",
    },
  ];

  const clips = cols
    .map((c, idx) => `<clipPath id="ach-col-${idx}"><rect x="${c.x}" y="18" width="340" height="168"/></clipPath>`)
    .join("\n    ");

  const colSvg = cols
    .map((c, idx) => {
      const titleObj = renderFittedVectorText(displayFont, c.title, c.x, 74, 22, 310, {
        letterSpacing: 1.4,
        fill: "#F0F6FC",
      });
      return `
  <g clip-path="url(#ach-col-${idx})">
    <line x1="${c.x}" y1="18" x2="${c.x + 340}" y2="18" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
    <line x1="${c.x}" y1="18" x2="${c.x + 340}" y2="18" stroke="#F97316" stroke-width="1" class="top-draw" style="animation-delay:${c.delay}" shape-rendering="crispEdges"/>
    <text x="${c.x}" y="42" class="mono" font-size="10" letter-spacing="1.4" fill="#7D8590"><tspan fill="#F97316">${c.num}</tspan> · ${escapeXml(c.tag)}</text>
    ${titleObj.svg}
    <text x="${c.x}" y="112" class="mono" font-size="12" fill="#7D8590">${escapeXml(c.l1)}</text>
    <text x="${c.x}" y="132" class="mono" font-size="12" fill="#7D8590">${escapeXml(c.l2)}</text>
    <text x="${c.x}" y="152" class="mono" font-size="12" fill="#7D8590">${escapeXml(c.l3)}</text>
  </g>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 205" width="100%" height="100%" role="img" aria-label="Editorial CS Milestones Index">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .top-draw {
        stroke-dasharray: 340;
        stroke-dashoffset: 340;
        animation: seqDraw 9s cubic-bezier(0.22, 1, 0.36, 1) infinite;
      }
      .dot-breath { animation: breath 3.6s ease-in-out infinite; }
      @keyframes seqDraw {
        0% { stroke-dashoffset: 340; opacity: 0.9; }
        25% { stroke-dashoffset: 0; opacity: 0.9; }
        70% { stroke-dashoffset: 0; opacity: 0.25; }
        100% { stroke-dashoffset: 0; opacity: 0; }
      }
      @keyframes breath { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
    </style>
    ${clips}
  </defs>

  <rect width="1200" height="205" fill="#0D1117"/>

  <!-- Vertical 1px Hairline Separators -->
  <line x1="402" y1="18" x2="402" y2="178" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
  <line x1="794" y1="18" x2="794" y2="178" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>

  <!-- Single Slow-Breathing Indicator Dot -->
  <circle cx="1156" cy="40" r="2.8" fill="#F97316" class="dot-breath"/>

  ${colSvg}

  <line x1="36" y1="188" x2="1160" y2="188" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
</svg>`;
  writeSvg("achievements.svg", svg);
}

// ============================================================================
// 3. 6 PURE-CS WORK CARDS (590x215 each)
// ============================================================================
function workCard({ file, cat, title, l1, l2, l3, tags, schematic, extraCss = "", delay = "0s" }) {
  const titleObj = textPath(displayFont, title, 26, 78, 28, {
    letterSpacing: 1.8,
    fill: "#F0F6FC",
  });
  if (titleObj.bbox.x2 > 468) {
    throw new Error(`${file} title overflows schematic: x2=${titleObj.bbox.x2}`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 590 215" width="100%" height="100%" role="img" aria-label="${escapeXml(title)}">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .prog-line {
        animation: glideTop 6.5s cubic-bezier(0.22, 1, 0.36, 1) ${delay} infinite;
      }
      ${extraCss}
      @keyframes glideTop {
        0% { transform: translateX(-120px); opacity: 0; }
        15% { opacity: 0.9; }
        85% { opacity: 0.9; }
        100% { transform: translateX(590px); opacity: 0; }
      }
    </style>
    <clipPath id="clip-${escapeXml(file)}">
      <rect x="0.5" y="0.5" width="589" height="214" rx="4"/>
    </clipPath>
  </defs>

  <rect x="0.5" y="0.5" width="589" height="214" rx="4" fill="#11161D" stroke="#21262D" stroke-width="1"/>

  <!-- 1px Burnt Orange Top Progress Hairline -->
  <g clip-path="url(#clip-${escapeXml(file)})">
    <rect x="0" y="0.5" width="120" height="1.2" fill="#F97316" class="prog-line"/>
  </g>

  <!-- Category Eyebrow -->
  <text x="26" y="34" class="mono" font-size="11" letter-spacing="1.4" fill="#7D8590">${escapeXml(cat)}</text>

  <!-- Custom Display Title -->
  ${titleObj.svg}

  <!-- Description -->
  <text x="26" y="114" class="mono" font-size="12" fill="#7D8590">${escapeXml(l1)}</text>
  <text x="26" y="134" class="mono" font-size="12" fill="#7D8590">${escapeXml(l2)}</text>
  <text x="26" y="154" class="mono" font-size="12" fill="#7D8590">${escapeXml(l3)}</text>

  <!-- Understated Inline Tags -->
  <text x="26" y="190" class="mono" font-size="11.5" fill="#F0F6FC" opacity="0.55">${escapeXml(tags)}</text>

  <!-- Quiet Top-Right Domain Schematic (x=488..564, y=22..78) -->
  <g>
    ${schematic}
  </g>
</svg>`;
}

function buildWorkCards() {
  // 1. PARADOX OS — Tiling panes smoothly sliding
  writeSvg(
    "work-paradox.svg",
    workCard({
      file: "work-paradox.svg",
      cat: "LINUX DESKTOP",
      title: "PARADOX OS",
      l1: "Custom Hyprland & Quickshell (QML/JS) desktop",
      l2: "environment featuring native tools (Rift, Odin,",
      l3: "Vault, Shutter) and 5 UI realms.",
      tags: "Hyprland · Quickshell · QML / JS",
      delay: "0s",
      extraCss: `
        .pane-slide { animation: slidePane 8s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
        @keyframes slidePane { 0%, 100% { transform: translateX(0px); } 50% { transform: translateX(6px); } }
      `,
      schematic: `
        <rect x="492" y="24" width="32" height="50" rx="1" fill="none" stroke="#F97316" stroke-width="1"/>
        <g class="pane-slide">
          <rect x="528" y="24" width="32" height="23" rx="1" fill="none" stroke="#30363D" stroke-width="1"/>
          <rect x="528" y="51" width="32" height="23" rx="1" fill="none" stroke="#30363D" stroke-width="1"/>
        </g>
      `,
    })
  );

  // 2. VICARIUS — Minimal axis crosshair interpolation
  writeSvg(
    "work-vicarius.svg",
    workCard({
      file: "work-vicarius.svg",
      cat: "SYSTEMS · OPEN SOURCE",
      title: "VICARIUS",
      l1: "Native C++20 & SDL3 Windows background daemon",
      l2: "mapping game controllers to cursor input, Game",
      l3: "Mode, and an OSK with a manga-styled GUI.",
      tags: "C++20 · SDL3 · Windows",
      delay: "0.8s",
      extraCss: `
        .cross-xy { animation: xyMove 7s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
        @keyframes xyMove {
          0%, 100% { transform: translate(0px, 0px); }
          33% { transform: translate(10px, -8px); }
          66% { transform: translate(-8px, 8px); }
        }
      `,
      schematic: `
        <line x1="496" y1="49" x2="558" y2="49" stroke="#21262D" stroke-width="1"/>
        <line x1="527" y1="22" x2="527" y2="76" stroke="#21262D" stroke-width="1"/>
        <circle cx="527" cy="49" r="18" fill="none" stroke="#30363D" stroke-width="1"/>
        <g class="cross-xy">
          <line x1="521" y1="49" x2="533" y2="49" stroke="#7D8590" stroke-width="1"/>
          <line x1="527" y1="43" x2="527" y2="55" stroke="#7D8590" stroke-width="1"/>
          <circle cx="527" cy="49" r="2" fill="#F97316"/>
        </g>
      `,
    })
  );

  // 3. KINESIS — Scanning grid sweep
  writeSvg(
    "work-kinesis.svg",
    workCard({
      file: "work-kinesis.svg",
      cat: "NATIVE WINDOWS",
      title: "KINESIS",
      l1: "PC game launcher featuring local directory",
      l2: "indexing, SteamGridDB & Steam CDN cover",
      l3: "pipelines, playtime tracking & JSON manifests.",
      tags: "Native · SteamGridDB · JSON",
      delay: "1.6s",
      extraCss: `
        .grid-scan { animation: scanRow 5s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
        @keyframes scanRow { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(36px); } }
      `,
      schematic: `
        <rect x="496" y="24" width="16" height="20" rx="1" fill="none" stroke="#30363D" stroke-width="1"/>
        <rect x="516" y="24" width="16" height="20" rx="1" fill="none" stroke="#30363D" stroke-width="1"/>
        <rect x="536" y="24" width="16" height="20" rx="1" fill="none" stroke="#30363D" stroke-width="1"/>
        <rect x="496" y="48" width="16" height="20" rx="1" fill="none" stroke="#30363D" stroke-width="1"/>
        <rect x="516" y="48" width="16" height="20" rx="1" fill="none" stroke="#30363D" stroke-width="1"/>
        <rect x="536" y="48" width="16" height="20" rx="1" fill="none" stroke="#30363D" stroke-width="1"/>
        <line x1="494" y1="28" x2="554" y2="28" stroke="#F97316" stroke-width="1" class="grid-scan"/>
      `,
    })
  );

  // 4. NEURAL — Graph edge pulse
  writeSvg(
    "work-neural.svg",
    workCard({
      file: "work-neural.svg",
      cat: "FULL-STACK",
      title: "NEURAL",
      l1: "Collaborative research workspace combining",
      l2: "neo-skeuomorphic motion, interactive task",
      l3: "boards, and markdown lab notes.",
      tags: "Next.js · React · Full-Stack",
      delay: "2.4s",
      extraCss: `
        .edge-pulse { stroke-dasharray: 12 80; animation: edgeFlow 4.5s linear infinite; }
        @keyframes edgeFlow { 0% { stroke-dashoffset: 92; } 100% { stroke-dashoffset: 0; } }
      `,
      schematic: `
        <path d="M 498 64 L 518 30 L 548 40 L 556 66 Z" fill="none" stroke="#30363D" stroke-width="1"/>
        <path d="M 498 64 L 518 30 L 548 40 L 556 66" fill="none" stroke="#F97316" stroke-width="1.2" class="edge-pulse"/>
        <circle cx="498" cy="64" r="2.5" fill="#11161D" stroke="#7D8590" stroke-width="1"/>
        <circle cx="518" cy="30" r="2.5" fill="#11161D" stroke="#F0F6FC" stroke-width="1"/>
        <circle cx="548" cy="40" r="2.5" fill="#11161D" stroke="#7D8590" stroke-width="1"/>
        <circle cx="556" cy="66" r="2.5" fill="#11161D" stroke="#7D8590" stroke-width="1"/>
      `,
    })
  );

  // 5. KLEAR — Ledger balance bars
  writeSvg(
    "work-klear.svg",
    workCard({
      file: "work-klear.svg",
      cat: "HACKATHON · LIVE",
      title: "KLEAR",
      l1: "Neo-brutalist roommate expense-tracking and",
      l2: "UPI debt-simplification engine pitched at a",
      l3: "university hackathon.",
      tags: "Next.js · Tailwind · UPI",
      delay: "3.2s",
      extraCss: `
        .bar-a { animation: barShift 6s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
        @keyframes barShift { 0%, 100% { transform: scaleX(1); } 50% { transform: scaleX(0.65); } }
      `,
      schematic: `
        <line x1="496" y1="30" x2="556" y2="30" stroke="#30363D" stroke-width="2"/>
        <line x1="496" y1="42" x2="544" y2="42" stroke="#F97316" stroke-width="2" style="transform-origin:496px 42px" class="bar-a"/>
        <line x1="496" y1="54" x2="552" y2="54" stroke="#30363D" stroke-width="2"/>
        <line x1="496" y1="66" x2="532" y2="66" stroke="#7D8590" stroke-width="2"/>
      `,
    })
  );

  // 6. AURA HIVE STAY — Dual-portal ring rotation
  writeSvg(
    "work-aurahive.svg",
    workCard({
      file: "work-aurahive.svg",
      cat: "FULL-STACK · LIVE",
      title: "AURA HIVE STAY",
      l1: "Paying Guest rental web platform engineered",
      l2: "with separate role-based Warden/Owner and",
      l3: "Tenant portals.",
      tags: "Full-Stack · RBAC · Vercel",
      delay: "4.0s",
      extraCss: `
        .ring-rot { transform-origin: 526px 49px; animation: spinSlow 24s linear infinite; }
        @keyframes spinSlow { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
      `,
      schematic: `
        <g class="ring-rot">
          <circle cx="518" cy="49" r="16" fill="none" stroke="#30363D" stroke-width="1"/>
          <circle cx="534" cy="49" r="16" fill="none" stroke="#F97316" stroke-width="1" stroke-dasharray="14 86"/>
        </g>
        <circle cx="526" cy="49" r="2" fill="#7D8590"/>
      `,
    })
  );
}

// ============================================================================
// 4. STACK ARCHITECTURE (1200x210)
// ============================================================================
function buildStackArchitecture() {
  const rows = [
    {
      y: 34,
      idx: "01",
      domain: "INTERFACE & 3D",
      items: "React  ·  Next.js  ·  Tailwind CSS  ·  Three.js  ·  JavaScript  ·  HTML/CSS  ·  Figma",
      delay: "0s",
    },
    {
      y: 94,
      idx: "02",
      domain: "SYSTEMS & LINUX",
      items: "C++  ·  SDL3  ·  QML  ·  Quickshell  ·  Hyprland (Wayland)  ·  Fedora  ·  Kali Linux",
      delay: "1.5s",
    },
    {
      y: 154,
      idx: "03",
      domain: "WORKFLOW & DEPLOY",
      items: "Git  ·  GitHub  ·  Vercel  ·  VS Code  ·  Antigravity IDE",
      delay: "3s",
    },
  ];

  const rowSvg = rows
    .map((r) => {
      const domObj = textPath(displayFont, r.domain, 76, r.y + 24, 20, {
        letterSpacing: 1.6,
        fill: "#F0F6FC",
      });
      return `
  <g>
    <text x="36" y="${r.y + 22}" class="mono" font-size="11.5" fill="#F97316">${r.idx}</text>
    ${domObj.svg}
    <path d="M 332 ${r.y + 18} H 412" stroke="#21262D" stroke-width="1" stroke-dasharray="4 4"/>
    <path d="M 332 ${r.y + 18} H 412" stroke="#F97316" stroke-width="1" class="sig-march" style="animation-delay:${r.delay}"/>
    <circle cx="332" cy="${r.y + 18}" r="2" fill="#30363D"/>
    <circle cx="412" cy="${r.y + 18}" r="2" fill="#F97316"/>
    <text x="436" y="${r.y + 22}" class="mono" font-size="12.5" fill="#7D8590">${escapeXml(r.items)}</text>
    <line x1="36" y1="${r.y + 46}" x2="1164" y2="${r.y + 46}" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
  </g>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 210" width="100%" height="100%" role="img" aria-label="Technical Stack Schematic">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .sig-march {
        stroke-dasharray: 8 72;
        animation: march 4.5s linear infinite;
      }
      @keyframes march { 0% { stroke-dashoffset: 80; } 100% { stroke-dashoffset: 0; } }
    </style>
  </defs>
  <rect width="1200" height="210" fill="#0D1117"/>
  <line x1="36" y1="20" x2="1164" y2="20" stroke="#21262D" stroke-width="1" shape-rendering="crispEdges"/>
  ${rowSvg}
</svg>`;
  writeSvg("stack-architecture.svg", svg);
}

// ============================================================================
// 5. CLICKABLE ARCHITECTURAL LINK TILES (4 x 285x64)
// ============================================================================
function buildLinkTiles() {
  const tiles = [
    {
      file: "link-portfolio.svg",
      label: "PORTFOLIO",
      sub: "the digital architect",
      delay: "0s",
      icon: `
        <circle cx="32" cy="32" r="7.5" fill="none" stroke="#F0F6FC" stroke-width="1"/>
        <ellipse cx="32" cy="32" rx="3.5" ry="7.5" fill="none" stroke="#7D8590" stroke-width="1"/>
        <line x1="24.5" y1="32" x2="39.5" y2="32" stroke="#7D8590" stroke-width="1"/>
      `,
    },
    {
      file: "link-github.svg",
      label: "GITHUB",
      sub: "@pahulveer",
      delay: "0.8s",
      icon: `
        <path d="M32 24.5a7.5 7.5 0 0 0-2.37 14.61c.38.07.52-.16.52-.36v-1.28c-2.1.46-2.54-.9-2.54-.9-.34-.87-.84-1.1-.84-1.1-.69-.47.05-.46.05-.46.76.05 1.16.78 1.16.78.68 1.16 1.78.82 2.21.63.07-.49.26-.82.48-1.01-1.68-.19-3.44-.84-3.44-3.73 0-.82.3-1.5.78-2.03-.08-.19-.34-.96.07-2 0 0 .64-.2 2.08.77a7.2 7.2 0 0 1 3.78 0c1.44-.97 2.08-.77 2.08-.77.41 1.04.15 1.81.07 2 .49.53.78 1.21.78 2.03 0 2.9-1.77 3.54-3.45 3.72.27.23.51.69.51 1.4v2.07c0 .2.14.43.52.36A7.5 7.5 0 0 0 32 24.5Z" fill="none" stroke="#F0F6FC" stroke-width="1"/>
      `,
    },
    {
      file: "link-instagram.svg",
      label: "INSTAGRAM",
      sub: "@creberus.dev",
      delay: "1.6s",
      icon: `
        <rect x="25" y="25" width="14" height="14" rx="3.2" fill="none" stroke="#F0F6FC" stroke-width="1"/>
        <circle cx="32" cy="32" r="3.2" fill="none" stroke="#F0F6FC" stroke-width="1"/>
        <circle cx="36" cy="28" r="0.8" fill="#F97316"/>
      `,
    },
    {
      file: "link-linkedin.svg",
      label: "LINKEDIN",
      sub: "pahulveer singh",
      delay: "2.4s",
      icon: `
        <rect x="25" y="25" width="14" height="14" rx="2" fill="none" stroke="#7D8590" stroke-width="1"/>
        <circle cx="28.5" cy="29" r="0.9" fill="#F0F6FC"/>
        <line x1="28.5" y1="31.5" x2="28.5" y2="36" stroke="#F0F6FC" stroke-width="1.2"/>
        <path d="M31.5 36v-4.5m0 1.4c0-1 .8-1.4 1.8-1.4 1.1 0 1.7.7 1.7 1.8V36" fill="none" stroke="#F0F6FC" stroke-width="1.2"/>
      `,
    },
  ];

  for (const t of tiles) {
    const labelObj = renderFittedVectorText(displayFont, t.label, 60, 31, 15, 175, {
      letterSpacing: 1.5,
      fill: "#F0F6FC",
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 285 64" width="100%" height="100%" role="img" aria-label="${escapeXml(t.label)} — ${escapeXml(t.sub)}">
  <defs>
    <style>
      .mono { font-family: ${MONO}; }
      .arrow-nudge { animation: nudge 4s ease-in-out ${t.delay} infinite; }
      @keyframes nudge {
        0%, 100% { transform: translate(0px, 0px); opacity: 0.75; }
        50% { transform: translate(1px, -1px); opacity: 1; }
      }
    </style>
  </defs>
  <rect x="0.5" y="0.5" width="284" height="63" rx="4" fill="#11161D" stroke="#21262D" stroke-width="1"/>
  <line x1="16" y1="0.5" x2="34" y2="0.5" stroke="#F97316" stroke-width="1.2"/>
  <rect x="16" y="16" width="32" height="32" rx="2" fill="#0D1117" stroke="#21262D" stroke-width="1"/>
  ${t.icon}
  ${labelObj.svg}
  <text x="60" y="47" class="mono" font-size="10" letter-spacing="0.6" fill="#7D8590">${escapeXml(t.sub)}</text>
  <g class="arrow-nudge" fill="none" stroke="#F97316" stroke-width="1.2" stroke-linecap="square">
    <path d="M 260 15 H 268 V 23"/>
    <line x1="259" y1="24" x2="268" y2="15"/>
  </g>
</svg>`;
    writeSvg(t.file, svg);
  }
}

buildAchievements();
buildLinkTiles();
