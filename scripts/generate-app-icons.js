/**
 * Generates the BPWI *app* icon family (favicon, PWA, home-screen) from a single drop artwork.
 *
 *   node scripts/generate-app-icons.js
 *
 * Writes into public/:
 *   app-icon.svg               favicon / in-browser mark (drop only, transparent)
 *   app-icon-dark.svg          navy tile, white drop with wave cut-lines (alternate / monochrome-style mark)
 *   app-icon-192.png / -512    manifest "any"       (white rounded tile, transparent corners)
 *   app-icon-maskable-192/512  manifest "maskable"  (full-bleed white, drop inside the 80% safe zone)
 *   apple-touch-icon.png       iOS home screen      (full-bleed white; iOS applies its own corner mask)
 *
 * NOTE: this is separate from scripts/generate-assets.js, which owns the BP Waterworks company logo
 * (bpwi-logo.svg / bpwi-logo.png). Do not merge the two.
 */
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const COLORS = {
  pale: '#BFEAF8',
  cyan: '#00B3E3',
  blue: '#0074C8',
  navy: '#103A71',
  tile: '#0B2559',
  white: '#FFFFFF',
};

// The drop is authored in its own coordinate space; every output just scales and centres it.
const DROP_BOX = { cx: 395, cy: 487.5, h: 835 }; // bbox: x 100–690, y 70–905
const DROP_PATH =
  'M 395 70 C 337 170 100 380 100 610 A 295 295 0 0 0 690 610 C 690 380 453 170 395 70 Z';

// Wave boundaries share one 320-unit period (crests at x=160, 480; troughs at x=0, 320, 640).
function wavePoints(crestY, troughY) {
  const pts = [];
  for (let i = 0; i < 6; i++) pts.push([i * 160, i % 2 === 0 ? troughY : crestY]);
  return pts;
}

function waveLine(crestY, troughY) {
  const pts = wavePoints(crestY, troughY);
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    d += ` C ${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`;
  }
  return d;
}

/** Closed region above a wave line (fills everything from the wave up to the top). */
function waveAbove(crestY, troughY) {
  return `${waveLine(crestY, troughY)} L 800 0 L 0 0 Z`;
}

function transform(size, heightFraction) {
  const s = (heightFraction * size) / DROP_BOX.h;
  return `translate(${(size / 2 - DROP_BOX.cx * s).toFixed(3)} ${(size / 2 - DROP_BOX.cy * s).toFixed(3)}) scale(${s.toFixed(5)})`;
}

function colorDrop(size, heightFraction, uid) {
  return `<g transform="${transform(size, heightFraction)}">
    <defs><clipPath id="${uid}"><path d="${DROP_PATH}"/></clipPath></defs>
    <g clip-path="url(#${uid})">
      <rect x="90" y="60" width="610" height="855" fill="${COLORS.navy}"/>
      <path d="${waveAbove(731, 794)}" fill="${COLORS.blue}"/>
      <path d="${waveAbove(570, 632)}" fill="${COLORS.cyan}"/>
      <path d="${waveAbove(393, 455)}" fill="${COLORS.pale}"/>
    </g>
  </g>`;
}

function whiteDropWithWaves(size, heightFraction, uid) {
  return `<g transform="${transform(size, heightFraction)}">
    <defs><clipPath id="${uid}"><path d="${DROP_PATH}"/></clipPath></defs>
    <path d="${DROP_PATH}" fill="${COLORS.white}"/>
    <g clip-path="url(#${uid})" fill="none" stroke="${COLORS.tile}" stroke-width="38">
      <path d="${waveLine(413, 475)}"/>
      <path d="${waveLine(620, 682)}"/>
    </g>
  </g>`;
}

function svgDoc(size, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${body}
</svg>
`;
}

const faviconSvg = svgDoc(512, `<title>BPWI</title>${colorDrop(512, 0.94, 'drop-clip')}`);

const darkTileSvg = svgDoc(
  512,
  `<title>BPWI</title>
  <rect width="512" height="512" rx="115" ry="115" fill="${COLORS.tile}"/>
  ${whiteDropWithWaves(512, 0.65, 'drop-clip')}`,
);

function tileSvg(size, { rounded, heightFraction }) {
  const radius = rounded ? Math.round(size * 0.225) : 0;
  return svgDoc(
    size,
    `<rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="${COLORS.white}"/>
  ${colorDrop(size, heightFraction, 'drop-clip')}`,
  );
}

async function png(svg, size, file) {
  await sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toFile(file);
  console.log(`Created ${path.relative(process.cwd(), file)}`);
}

async function main() {
  const publicDir = path.join(__dirname, '..', 'public');
  const out = (name) => path.join(publicDir, name);

  fs.writeFileSync(out('app-icon.svg'), faviconSvg, 'utf-8');
  console.log('Created public/app-icon.svg');
  fs.writeFileSync(out('app-icon-dark.svg'), darkTileSvg, 'utf-8');
  console.log('Created public/app-icon-dark.svg');

  // "any": rounded white tile with transparent corners, drop ≈65% of tile height.
  for (const size of [192, 512]) {
    await png(tileSvg(size, { rounded: true, heightFraction: 0.65 }), size, out(`app-icon-${size}.png`));
  }
  // "maskable": full-bleed; the drop stays well inside the 80% safe-zone circle.
  for (const size of [192, 512]) {
    await png(tileSvg(size, { rounded: false, heightFraction: 0.62 }), size, out(`app-icon-maskable-${size}.png`));
  }
  // iOS home screen: full-bleed, system applies the corner mask.
  await png(tileSvg(180, { rounded: false, heightFraction: 0.64 }), 180, out('apple-touch-icon.png'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
