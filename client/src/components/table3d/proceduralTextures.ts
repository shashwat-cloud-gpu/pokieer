import * as THREE from 'three';
import type { Card, Suit } from '@pokieer/shared';
import { formatRank, getSuitSymbol } from '../../utils/cards';
import { CHIP_STYLES, type ChipDenom } from './chipUtils';
import {
  FELT_THEMES,
  TABLE_PRESETS,
  type FeltTheme,
  type TablePresetKey,
} from './tableLayout';

const cardFrontCache = new Map<string, THREE.CanvasTexture>();
const cardBackCache = new Map<FeltTheme, THREE.CanvasTexture>();
const feltCache = new Map<string, { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }>();
const woodCache = new Map<FeltTheme, THREE.CanvasTexture>();
const leatherCache = new Map<FeltTheme, { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }>();
const chipTopCache = new Map<ChipDenom, THREE.CanvasTexture>();
const chipSideCache = new Map<ChipDenom, THREE.CanvasTexture>();

let cachedFeltBump: THREE.CanvasTexture | null = null;
let cachedLeatherBump: THREE.CanvasTexture | null = null;
let cachedDealerTop: THREE.CanvasTexture | null = null;
let cachedBokehTexture: THREE.CanvasTexture | null = null;
let cachedCardShadowTexture: THREE.CanvasTexture | null = null;
let cachedChipShadowTexture: THREE.CanvasTexture | null = null;

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy = 8
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function getSharedFeltBump(): THREE.CanvasTexture {
  if (cachedFeltBump) return cachedFeltBump;
  const [bumpCanvas, bumpCtx] = createCanvas(512, 512);
  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 4) {
    for (let x = 0; x < 512; x += 4) {
      const v = 120 + ((x + y) % 8 === 0 ? 18 : -10) + ((x * 7 + y * 13) % 14);
      bumpCtx.fillStyle = `rgb(${v},${v},${v})`;
      bumpCtx.fillRect(x, y, 3, 3);
    }
  }
  cachedFeltBump = configureTexture(bumpCanvas, false, 4);
  cachedFeltBump.wrapS = THREE.RepeatWrapping;
  cachedFeltBump.wrapT = THREE.RepeatWrapping;
  cachedFeltBump.repeat.set(9, 6);
  return cachedFeltBump;
}

function traceStadium2D(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfStraightPx: number,
  endRxPx: number,
  rzPx: number
) {
  ctx.beginPath();
  ctx.moveTo(cx - halfStraightPx, cy - rzPx);
  ctx.lineTo(cx + halfStraightPx, cy - rzPx);
  ctx.ellipse(cx + halfStraightPx, cy, endRxPx, rzPx, 0, -Math.PI / 2, Math.PI / 2, false);
  ctx.lineTo(cx - halfStraightPx, cy + rzPx);
  ctx.ellipse(cx - halfStraightPx, cy, endRxPx, rzPx, 0, Math.PI / 2, (Math.PI * 3) / 2, false);
  ctx.closePath();
}

/**
 * Woven casino speed-cloth felt with theme palette, subtle diamond weave,
 * champagne-gold stadium betting-line inset matching preset geometry, and quiet PokieeR watermark.
 */
export function getFeltTextures(
  theme: FeltTheme = 'crimson',
  presetKey: TablePresetKey = 'compact'
): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const cacheKey = `${theme}:${presetKey}`;
  const existing = feltCache.get(cacheKey);
  if (existing) return existing;

  const palette = FELT_THEMES[theme];
  const preset = TABLE_PRESETS[presetKey];
  const W = 2048;
  const H = 1024;
  const [canvas, ctx] = createCanvas(W, H);

  const grad = ctx.createRadialGradient(W * 0.5, H * 0.45, 90, W * 0.5, H * 0.5, W * 0.52);
  grad.addColorStop(0, palette.feltInner);
  grad.addColorStop(0.55, palette.feltMid);
  grad.addColorStop(1, palette.feltOuter);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle woven diamond speed-cloth pattern
  const [tileCanvas, tileCtx] = createCanvas(32, 32);
  tileCtx.strokeStyle = 'rgba(255, 255, 255, 0.032)';
  tileCtx.lineWidth = 1;
  tileCtx.beginPath();
  tileCtx.moveTo(16, 0);
  tileCtx.lineTo(32, 16);
  tileCtx.lineTo(16, 32);
  tileCtx.lineTo(0, 16);
  tileCtx.closePath();
  tileCtx.stroke();
  tileCtx.fillStyle = 'rgba(0, 0, 0, 0.05)';
  tileCtx.fillRect(15, 15, 2, 2);

  const weavePattern = ctx.createPattern(tileCanvas, 'repeat');
  if (weavePattern) {
    ctx.fillStyle = weavePattern;
    ctx.fillRect(0, 0, W, H);
  }

  // Golden betting-line stadium inset matched to actual preset felt bounds
  const totalFeltHalfW = preset.halfStraight + preset.feltEndRx;
  const scaleX = (W * 0.5) / totalFeltHalfW;
  const scaleZ = (H * 0.5) / preset.feltRz;
  const cx = W * 0.5;
  const cy = H * 0.5;
  const hsPx = preset.halfStraight * scaleX;
  const betEndRxPx = (preset.feltEndRx - preset.betInset) * scaleX;
  const betRzPx = (preset.feltRz - preset.betInset) * scaleZ;

  ctx.save();
  ctx.strokeStyle = palette.betLineColor;
  ctx.lineWidth = 4.5;
  traceStadium2D(ctx, cx, cy, hsPx, betEndRxPx, betRzPx);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(224, 184, 102, 0.16)';
  ctx.lineWidth = 1.5;
  traceStadium2D(ctx, cx, cy, hsPx, Math.max(40, betEndRxPx - 14), Math.max(40, betRzPx - 12));
  ctx.stroke();

  // Subtle embossed club typography framed cleanly above board zone, clear of center pot cluster
  ctx.fillStyle = 'rgba(232, 200, 128, 0.14)';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText("POKIEER  •  HIGH STAKES NO-LIMIT HOLD'EM", cx, cy + betRzPx * 0.14);
  ctx.restore();

  const result = {
    map: configureTexture(canvas, true, 8),
    bumpMap: getSharedFeltBump(),
  };
  feltCache.set(cacheKey, result);
  return result;
}

/**
 * Dark mahogany/walnut procedural wood grain for the racetrack trim.
 */
export function getWoodTexture(theme: FeltTheme = 'crimson'): THREE.CanvasTexture {
  const existing = woodCache.get(theme);
  if (existing) return existing;

  const palette = FELT_THEMES[theme];
  const [canvas, ctx] = createCanvas(1024, 512);
  const grad = ctx.createLinearGradient(0, 0, 1024, 512);
  grad.addColorStop(0, palette.woodDark);
  grad.addColorStop(0.5, palette.woodLight);
  grad.addColorStop(1, palette.woodDark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  for (let i = 0; i < 180; i++) {
    const y = (i / 180) * 512;
    const alpha = 0.045 + (i % 5) * 0.014;
    ctx.strokeStyle =
      i % 2 === 0 ? `rgba(10, 4, 2, ${alpha})` : `rgba(130, 74, 42, ${alpha * 0.75})`;
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 64) {
      const wave = Math.sin(x * 0.012 + i * 0.35) * 6 + Math.cos(x * 0.025 - i * 0.2) * 3;
      ctx.lineTo(x, y + wave);
    }
    ctx.stroke();
  }

  const tex = configureTexture(canvas, true, 8);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  woodCache.set(theme, tex);
  return tex;
}

/**
 * Pebbled dark matte leather grain with subtle saddle stitching for the armrest rail.
 */
export function getLeatherTextures(theme: FeltTheme = 'crimson'): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const existing = leatherCache.get(theme);
  if (existing) return existing;

  const palette = FELT_THEMES[theme];
  const [canvas, ctx] = createCanvas(512, 512);
  ctx.fillStyle = palette.railLeather;
  ctx.fillRect(0, 0, 512, 512);

  let bumpTex = cachedLeatherBump;
  if (!bumpTex) {
    const [bumpCanvas, bumpCtx] = createCanvas(512, 512);
    bumpCtx.fillStyle = '#707070';
    bumpCtx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 4200; i++) {
      const x = ((i * 197) % 512) + Math.sin(i) * 1.4;
      const y = ((i * 313) % 512) + Math.cos(i) * 1.4;
      const r = 1.4 + (i % 4) * 0.6;
      const b = 104 + (i % 44);
      bumpCtx.fillStyle = `rgb(${b},${b},${b})`;
      bumpCtx.beginPath();
      bumpCtx.arc(x, y, r, 0, Math.PI * 2);
      bumpCtx.fill();
    }
    bumpTex = configureTexture(bumpCanvas, false, 4);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(8, 2);
    cachedLeatherBump = bumpTex;
  }

  // Subtle leather pebble tone variation
  for (let i = 0; i < 3600; i++) {
    const x = ((i * 197) % 512) + Math.sin(i) * 1.4;
    const y = ((i * 313) % 512) + Math.cos(i) * 1.4;
    const r = 1.4 + (i % 4) * 0.5;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.12)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle saddle stitch accent lines
  ctx.strokeStyle = 'rgba(212, 168, 83, 0.14)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(0, 256);
  ctx.lineTo(512, 256);
  ctx.stroke();
  ctx.setLineDash([]);

  const map = configureTexture(canvas, true, 4);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(8, 2);

  const result = { map, bumpMap: bumpTex };
  leatherCache.set(theme, result);
  return result;
}

function getSuitColor(suit: Suit, fourColorDeck: boolean): string {
  if (fourColorDeck) {
    switch (suit) {
      case 'spades':
        return '#18181b';
      case 'hearts':
        return '#b91c1c';
      case 'diamonds':
        return '#1d4ed8';
      case 'clubs':
        return '#065f46';
    }
  }
  return suit === 'hearts' || suit === 'diamonds' ? '#b91c1c' : '#18181b';
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Draws a crisp vector suit pip centered at (cx, cy) with height `size` so pips look
 * identical across all OSes/fonts at 1024x1440 resolution.
 */
function drawVectorSuit(
  ctx: CanvasRenderingContext2D,
  suit: Suit,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 24;
  ctx.scale(s, s);
  ctx.translate(-12, -12);
  ctx.fillStyle = color;

  ctx.beginPath();
  switch (suit) {
    case 'spades': {
      ctx.moveTo(12, 2);
      ctx.bezierCurveTo(9, 6.2, 4, 10.2, 4, 14.3);
      ctx.bezierCurveTo(4, 17, 6, 18.8, 8.4, 18.8);
      ctx.bezierCurveTo(9.6, 18.8, 10.7, 18.2, 11.4, 17.3);
      ctx.bezierCurveTo(11.1, 19.2, 10.4, 20.6, 9.1, 22);
      ctx.lineTo(14.9, 22);
      ctx.bezierCurveTo(13.6, 20.6, 12.9, 19.2, 12.6, 17.3);
      ctx.bezierCurveTo(13.3, 18.2, 14.4, 18.8, 15.6, 18.8);
      ctx.bezierCurveTo(18, 18.8, 20, 17, 20, 14.3);
      ctx.bezierCurveTo(20, 10.2, 15, 6.2, 12, 2);
      break;
    }
    case 'hearts': {
      ctx.moveTo(12, 21.3);
      ctx.bezierCurveTo(5.5, 15.6, 2, 12.3, 2, 8.4);
      ctx.bezierCurveTo(2, 5.3, 4.4, 3, 7.5, 3);
      ctx.bezierCurveTo(9.4, 3, 11.2, 4, 12, 5.4);
      ctx.bezierCurveTo(12.8, 4, 14.6, 3, 16.5, 3);
      ctx.bezierCurveTo(19.6, 3, 22, 5.3, 22, 8.4);
      ctx.bezierCurveTo(22, 12.3, 18.5, 15.6, 12, 21.3);
      break;
    }
    case 'diamonds': {
      ctx.moveTo(12, 2);
      ctx.lineTo(20.5, 12);
      ctx.lineTo(12, 22);
      ctx.lineTo(3.5, 12);
      break;
    }
    case 'clubs': {
      ctx.arc(12, 6.8, 4.1, 0, Math.PI * 2);
      ctx.moveTo(7.8 + 4.1, 14);
      ctx.arc(7.8, 14, 4.1, 0, Math.PI * 2);
      ctx.moveTo(16.2 + 4.1, 14);
      ctx.arc(16.2, 14, 4.1, 0, Math.PI * 2);
      ctx.moveTo(11.1, 14.2);
      ctx.lineTo(12.9, 14.2);
      ctx.lineTo(14.8, 21.8);
      ctx.lineTo(9.2, 21.8);
      break;
    }
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Studio-grade 1024x1440 procedural playing card front texture on warm matte ivory
 * stock (#F5F1E6) so overhead lights never blow out ranks or pips.
 */
export function getCardFrontTexture(card: Card, fourColorDeck: boolean): THREE.CanvasTexture {
  const key = `${card.rank}-${card.suit}-${fourColorDeck ? '4c' : '2c'}`;
  const existing = cardFrontCache.get(key);
  if (existing) return existing;

  const W = 1024;
  const H = 1440;
  const [canvas, ctx] = createCanvas(W, H);

  // Warm matte ivory paper stock (#F5F1E6 -> #EAE3D2)
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#F7F4EA');
  bg.addColorStop(0.55, '#F5F1E6');
  bg.addColorStop(1, '#EBE3D2');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Fine paper frame inset
  roundRectPath(ctx, 34, 34, W - 68, H - 68, 40);
  ctx.strokeStyle = 'rgba(110, 98, 78, 0.24)';
  ctx.lineWidth = 5;
  ctx.stroke();

  const color = getSuitColor(card.suit, fourColorDeck);
  const rankStr = formatRank(card.rank);

  // Bold high-contrast corner indices (legible across the table)
  const drawCorner = (x: number, y: number, rotated: boolean) => {
    ctx.save();
    ctx.translate(x, y);
    if (rotated) ctx.rotate(Math.PI);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font =
      rankStr === '10'
        ? '800 176px system-ui, -apple-system, sans-serif'
        : '800 192px system-ui, -apple-system, sans-serif';
    ctx.fillText(rankStr, 0, 0);
    drawVectorSuit(ctx, card.suit, 0, 260, 146, color);
    ctx.restore();
  };

  drawCorner(146, 68, false);
  drawCorner(W - 146, H - 68, true);

  // Center Artwork
  const cx = W * 0.5;
  const cy = H * 0.5;
  const isRoyal = card.rank >= 11 && card.rank <= 13;
  const isAce = card.rank === 14;

  if (isAce) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(196, 152, 68, 0.09)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(176, 134, 54, 0.55)';
    ctx.stroke();

    ctx.beginPath();
    ctx.setLineDash([16, 12]);
    ctx.arc(cx, cy, 188, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(176, 134, 54, 0.48)';
    ctx.stroke();
    ctx.setLineDash([]);

    drawVectorSuit(ctx, card.suit, cx, cy, 330, color);
    ctx.restore();
  } else if (isRoyal) {
    // Stylized geometric court card frame (J / Q / K)
    ctx.save();
    roundRectPath(ctx, cx - 224, cy - 332, 448, 664, 28);
    ctx.fillStyle = 'rgba(196, 152, 68, 0.08)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(176, 134, 54, 0.56)';
    ctx.stroke();

    roundRectPath(ctx, cx - 200, cy - 308, 400, 616, 20);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(176, 134, 54, 0.28)';
    ctx.stroke();

    // Geometric diamond court lattice
    ctx.beginPath();
    ctx.moveTo(cx, cy - 280);
    ctx.lineTo(cx + 170, cy);
    ctx.lineTo(cx, cy + 280);
    ctx.lineTo(cx - 170, cy);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(176, 134, 54, 0.3)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Stylized geometric crown motif
    ctx.fillStyle = '#a67520';
    ctx.beginPath();
    ctx.moveTo(cx - 72, cy - 140);
    ctx.lineTo(cx - 90, cy - 220);
    ctx.lineTo(cx - 32, cy - 178);
    ctx.lineTo(cx, cy - 242);
    ctx.lineTo(cx + 32, cy - 178);
    ctx.lineTo(cx + 90, cy - 220);
    ctx.lineTo(cx + 72, cy - 140);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(cx - 72, cy - 128, 144, 16);

    // Center pip + court letter
    drawVectorSuit(ctx, card.suit, cx, cy + 16, 240, color);

    ctx.fillStyle = color;
    ctx.font = '800 96px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rankStr, cx, cy + 206);
    ctx.restore();
  } else {
    // Crisp large central medallion & vector pip
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 198, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40, 32, 22, 0.032)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(120, 108, 92, 0.2)';
    ctx.stroke();

    drawVectorSuit(ctx, card.suit, cx, cy, 290, color);
    ctx.restore();
  }

  const tex = configureTexture(canvas, true, 16);
  cardFrontCache.set(key, tex);
  return tex;
}

/**
 * Intricate cross-hatched luxury casino card back (1024x1440), harmonized with felt theme.
 */
export function getCardBackTexture(theme: FeltTheme = 'crimson'): THREE.CanvasTexture {
  const existing = cardBackCache.get(theme);
  if (existing) return existing;

  const palette = FELT_THEMES[theme];
  const W = 1024;
  const H = 1440;
  const [canvas, ctx] = createCanvas(W, H);

  // Warm ivory outer margin
  ctx.fillStyle = '#F5F1E6';
  ctx.fillRect(0, 0, W, H);

  roundRectPath(ctx, 42, 42, W - 84, H - 84, 34);
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, palette.cardBackPrimary);
  grad.addColorStop(1, palette.cardBackSecondary);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(218, 178, 96, 0.24)';
  ctx.lineWidth = 2.6;
  const step = 48;
  for (let x = -H; x < W + H; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + H, H);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x, H);
    ctx.lineTo(x + H, 0);
    ctx.stroke();
  }
  ctx.restore();

  roundRectPath(ctx, 64, 64, W - 128, H - 128, 24);
  ctx.strokeStyle = 'rgba(222, 182, 100, 0.78)';
  ctx.lineWidth = 7;
  ctx.stroke();

  roundRectPath(ctx, 90, 90, W - 180, H - 180, 16);
  ctx.strokeStyle = 'rgba(222, 182, 100, 0.36)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Center ornate emblem
  const cx = W * 0.5;
  const cy = H * 0.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 148, 0, Math.PI * 2);
  ctx.fillStyle = palette.cardBackSecondary;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#d4a853';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.setLineDash([14, 10]);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(232, 199, 123, 0.68)';
  ctx.stroke();
  ctx.setLineDash([]);

  drawVectorSuit(ctx, 'spades', cx, cy, 118, '#e8c77b');

  const tex = configureTexture(canvas, true, 16);
  cardBackCache.set(theme, tex);
  return tex;
}

/**
 * Multi-stripe weighted clay casino chip top face & cylindrical rim textures.
 */
export function getChipTextures(denom: ChipDenom): {
  top: THREE.CanvasTexture;
  side: THREE.CanvasTexture;
} {
  const existingTop = chipTopCache.get(denom);
  const existingSide = chipSideCache.get(denom);
  if (existingTop && existingSide) {
    return { top: existingTop, side: existingSide };
  }

  const style = CHIP_STYLES[denom];

  const [topCanvas, tCtx] = createCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  tCtx.fillStyle = style.baseColor;
  tCtx.fillRect(0, 0, 256, 256);

  // 8 dual-tone radial clay edge spots
  tCtx.save();
  tCtx.translate(cx, cy);
  for (let i = 0; i < 8; i++) {
    tCtx.rotate((Math.PI * 2) / 8);
    tCtx.fillStyle = style.stripeColor;
    tCtx.fillRect(-14, -128, 28, 36);
    tCtx.fillStyle = style.secondaryStripe;
    tCtx.fillRect(-4, -128, 8, 36);
  }
  tCtx.restore();

  tCtx.beginPath();
  tCtx.arc(cx, cy, 86, 0, Math.PI * 2);
  tCtx.setLineDash([12, 9]);
  tCtx.lineWidth = 5;
  tCtx.strokeStyle = style.ringColor;
  tCtx.stroke();
  tCtx.setLineDash([]);

  tCtx.beginPath();
  tCtx.arc(cx, cy, 68, 0, Math.PI * 2);
  tCtx.fillStyle = style.inlayBg;
  tCtx.fill();
  tCtx.lineWidth = 4;
  tCtx.strokeStyle = style.ringColor;
  tCtx.stroke();

  tCtx.fillStyle = style.inlayText;
  tCtx.font =
    denom >= 1000
      ? '900 34px system-ui, -apple-system, sans-serif'
      : '900 44px system-ui, -apple-system, sans-serif';
  tCtx.textAlign = 'center';
  tCtx.textBaseline = 'middle';
  tCtx.fillText(String(denom), cx, cy + 2);

  // Cylindrical edge stripe texture
  const [sideCanvas, sCtx] = createCanvas(256, 32);
  sCtx.fillStyle = style.baseColor;
  sCtx.fillRect(0, 0, 256, 32);
  for (let i = 0; i < 8; i++) {
    sCtx.fillStyle = style.stripeColor;
    sCtx.fillRect(i * 32 + 9, 0, 14, 32);
    sCtx.fillStyle = style.secondaryStripe;
    sCtx.fillRect(i * 32 + 14, 0, 4, 32);
  }

  const top = configureTexture(topCanvas, true, 8);
  const side = configureTexture(sideCanvas, true, 4);
  chipTopCache.set(denom, top);
  chipSideCache.set(denom, side);
  return { top, side };
}

/**
 * Ceramic Dealer Button ('D') puck face texture.
 */
export function getDealerButtonTexture(): THREE.CanvasTexture {
  if (cachedDealerTop) return cachedDealerTop;

  const [canvas, ctx] = createCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  const bg = ctx.createRadialGradient(cx, cy - 20, 10, cx, cy, 128);
  bg.addColorStop(0, '#fffdf7');
  bg.addColorStop(0.75, '#ebe2ce');
  bg.addColorStop(1, '#cfc2a6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#c5973e';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 90, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(138, 101, 31, 0.5)';
  ctx.stroke();

  ctx.fillStyle = '#18181b';
  ctx.font = '900 104px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('D', cx, cy + 4);

  cachedDealerTop = configureTexture(canvas, true, 8);
  return cachedDealerTop;
}

/**
 * Soft out-of-focus radial bokeh texture for distant casino lounge lights.
 */
export function getBokehGlowTexture(): THREE.CanvasTexture {
  if (cachedBokehTexture) return cachedBokehTexture;
  const [canvas, ctx] = createCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 224, 170, 0.85)');
  grad.addColorStop(0.35, 'rgba(235, 178, 96, 0.35)');
  grad.addColorStop(0.75, 'rgba(180, 96, 52, 0.09)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  cachedBokehTexture = configureTexture(canvas, true, 1);
  return cachedBokehTexture;
}

/**
 * Soft tight contact shadow texture rendered beneath playing cards on the felt.
 */
export function getCardShadowTexture(): THREE.CanvasTexture {
  if (cachedCardShadowTexture) return cachedCardShadowTexture;
  const W = 256;
  const H = 340;
  const [canvas, ctx] = createCanvas(W, H);
  ctx.clearRect(0, 0, W, H);

  // Layered soft rounded shadows for realistic cardstock ambient occlusion on cloth
  const layers: Array<{ pad: number; alpha: number }> = [
    { pad: 14, alpha: 0.12 },
    { pad: 22, alpha: 0.2 },
    { pad: 30, alpha: 0.34 },
  ];
  for (const layer of layers) {
    roundRectPath(
      ctx,
      layer.pad,
      layer.pad,
      W - layer.pad * 2,
      H - layer.pad * 2,
      26
    );
    ctx.fillStyle = `rgba(4, 3, 5, ${layer.alpha})`;
    ctx.fill();
  }

  cachedCardShadowTexture = configureTexture(canvas, true, 4);
  return cachedCardShadowTexture;
}

/**
 * Circular ambient-occlusion contact shadow disc rendered beneath chip stacks on the felt.
 */
export function getChipShadowTexture(): THREE.CanvasTexture {
  if (cachedChipShadowTexture) return cachedChipShadowTexture;
  const size = 128;
  const [canvas, ctx] = createCanvas(size, size);
  const grad = ctx.createRadialGradient(64, 64, 16, 64, 64, 62);
  grad.addColorStop(0, 'rgba(3, 2, 4, 0.72)');
  grad.addColorStop(0.55, 'rgba(3, 2, 4, 0.44)');
  grad.addColorStop(0.85, 'rgba(3, 2, 4, 0.14)');
  grad.addColorStop(1, 'rgba(3, 2, 4, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  cachedChipShadowTexture = configureTexture(canvas, true, 4);
  return cachedChipShadowTexture;
}
