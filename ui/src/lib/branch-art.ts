// 組み枝と光の線の装飾（DTP-UI-010〜022、doc/0.DTP/features/dashboard-layout.md）。
// 名称の由来（組み＋枝）を見せる演出で、状態は表さない。形は名前から決めた種で決まり、描き直しても変わらない。
// React と IPC には依存せず、渡された位置に SVG を組み立てるだけにする。

const NS = 'http://www.w3.org/2000/svg';
const TAU = Math.PI * 2;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ArtLayout {
  width: number;
  height: number;
  trunk: Box;
  band: Box;
  remote: Box;
  local: Box;
  remoteBoard: Box | null;
  localBoard: Box | null;
  remoteActive: boolean;
  localActive: boolean;
  remoteCards: { key: string; box: Box }[];
  localCards: { key: string; box: Box }[];
}

type Pt = [number, number];
type Rand = () => number;

/** 決まった種から乱数を作る */
function rng(seed: number): Rand {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** 文字列から種を作る（カードの名前ごとに枝の形を固定するため） */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent?.appendChild(e);
  return e;
}

const f1 = (v: number) => v.toFixed(1);

// ---- 形の計算 ---------------------------------------------------------------

interface SpineOpts {
  amp?: number;
  waves?: number;
  n?: number;
  pin?: boolean;
  extra?: (t: number) => number;
}

/** 芯線: 周期の違う 2 つの波を重ねてゆるく曲げる（本物の枝の不規則なうねり） */
function spine(x1: number, y1: number, x2: number, y2: number, rand: Rand, { amp = 8, waves = 1.5, n = 48, pin = true, extra }: SpineOpts = {}): Pt[] {
  const dx = x2 - x1,
    dy = y2 - y1,
    len = Math.hypot(dx, dy) || 1,
    nx = -dy / len,
    ny = dx / len;
  const p1 = rand() * TAU,
    p2 = rand() * TAU;
  const k1 = waves * (0.7 + rand() * 0.6),
    k2 = waves * 2.6 * (0.7 + rand() * 0.6);
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      env = pin ? Math.pow(Math.sin(Math.PI * t), 0.6) : 1;
    let o = amp * env * (0.68 * Math.sin(t * Math.PI * k1 + p1) + 0.32 * Math.sin(t * Math.PI * k2 + p2));
    if (extra) o += extra(t);
    pts.push([x1 + dx * t + nx * o, y1 + dy * t + ny * o]);
  }
  return pts;
}

function normals(pts: Pt[]): Pt[] {
  return pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)]!,
      b = pts[Math.min(pts.length - 1, i + 1)]!;
    const tx = b[0] - a[0],
      ty = b[1] - a[1],
      l = Math.hypot(tx, ty) || 1;
    return [-ty / l, tx / l];
  });
}

/** 中点を通る 2 次ベジェで滑らかにつなぐ */
function smooth(points: Pt[], closed: boolean): string {
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (closed) {
    const s = mid(points[points.length - 1]!, points[0]!);
    let d = `M${f1(s[0])},${f1(s[1])}`;
    points.forEach((p, i) => {
      const q = mid(p, points[(i + 1) % points.length]!);
      d += ` Q${f1(p[0])},${f1(p[1])} ${f1(q[0])},${f1(q[1])}`;
    });
    return d + 'Z';
  }
  let d = `M${f1(points[0]![0])},${f1(points[0]![1])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const q = mid(points[i]!, points[i + 1]!);
    d += ` Q${f1(points[i]![0])},${f1(points[i]![1])} ${f1(q[0])},${f1(q[1])}`;
  }
  const z = points[points.length - 1]!;
  return d + ` L${f1(z[0])},${f1(z[1])}`;
}

/** 太さ: 根元から先へ細くし、節のようなわずかな膨らみを混ぜる */
function widthAt(t: number, w0: number, w1: number, ph: number, bump: number): number {
  return (w0 + (w1 - w0) * Math.pow(t, 0.85)) * (1 + bump * Math.sin(t * 31 + ph) + bump * 0.6 * Math.sin(t * 83 + ph * 1.7));
}

interface OutlineOpts {
  bump?: number;
  shift?: number;
  scale?: number;
  blunt?: boolean;
}

function outline(pts: Pt[], w0: number, w1: number, rand: Rand, { bump = 0.07, shift = 0, scale = 1, blunt = false }: OutlineOpts = {}): string {
  const ns = normals(pts),
    ph = rand() * TAU,
    left: Pt[] = [],
    right: Pt[] = [];
  pts.forEach((p, i) => {
    const t = i / (pts.length - 1),
      h = (widthAt(t, w0, w1, ph, bump) * scale) / 2,
      c = shift * widthAt(t, w0, w1, ph, 0),
      n = ns[i]!;
    left.push([p[0] + n[0] * (h + c), p[1] + n[1] * (h + c)]);
    right.push([p[0] - n[0] * (h - c), p[1] - n[1] * (h - c)]);
  });
  if (!blunt) {
    // 先端を丸める
    const e = pts[pts.length - 1]!,
      n = ns[ns.length - 1]!;
    left.push([e[0] + n[1] * w1 * 0.4, e[1] - n[0] * w1 * 0.4]);
  }
  return smooth(left.concat(right.reverse()), true);
}

// ---- 描く部品 ---------------------------------------------------------------

class Painter {
  private seq = 0;
  constructor(
    private readonly defs: SVGDefsElement,
    private readonly id: (name: string) => string,
  ) {}

  /** 丸太の陰影: 枝の向きに直交するグラデーション（光は左上から） */
  private grad(a: Pt, b: Pt, w: number): string {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy) || 1;
    let nx = -dy / l,
      ny = dx / l;
    if (nx + ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    const mx = (a[0] + b[0]) / 2,
      my = (a[1] + b[1]) / 2,
      id = this.id(`wg${this.seq++}`);
    const g = el('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: mx + nx * w * 0.6, y1: my + ny * w * 0.6, x2: mx - nx * w * 0.6, y2: my - ny * w * 0.6 }, this.defs);
    for (const [o, c] of [
      [0, '#5a3b25'],
      [0.18, '#9a714a'],
      [0.36, '#b58a5f'],
      [0.62, '#73503a'],
      [1, '#2e1d10'],
    ] as const)
      el('stop', { offset: o, 'stop-color': c }, g);
    return `url(#${id})`;
  }

  /** 1 本の枝（陰影・樹皮の質感・ハイライト・木目の筋） */
  limb(parent: Element, pts: Pt[], w0: number, w1: number, rand: Rand, { bark = 'barkT', bump = 0.07, blunt = false, grain = true } = {}): void {
    const g = el('g', {}, parent);
    el('path', { d: outline(pts, w0, w1, rand, { bump, blunt }), fill: this.grad(pts[0]!, pts[pts.length - 1]!, Math.max(w0, w1)), filter: `url(#${this.id(bark)})` }, g);
    el('path', { d: outline(pts, w0, w1, rand, { bump: 0, scale: 0.22, shift: -0.2, blunt }), fill: '#d8b48a', 'fill-opacity': 0.35 }, g);
    if (!grain || w0 <= 5) return;
    const ns = normals(pts);
    for (const off of [-0.22, 0.1, 0.3]) {
      const line = pts.map((p, i): Pt => {
        const w = w0 + (w1 - w0) * (i / (pts.length - 1)),
          n = ns[i]!;
        return [p[0] + n[0] * w * off, p[1] + n[1] * w * off];
      });
      el(
        'path',
        {
          d: smooth(line, false),
          fill: 'none',
          stroke: '#2b1a0d',
          'stroke-opacity': 0.35,
          'stroke-width': 0.8,
          'stroke-dasharray': `${f1(18 + rand() * 30)} ${f1(4 + rand() * 8)} ${f1(6 + rand() * 10)} ${f1(3 + rand() * 6)}`,
          'stroke-dashoffset': f1(rand() * 50),
        },
        g,
      );
    }
  }

  /** 節（枝が落ちた跡） */
  knot(parent: Element, p: Pt, w: number, angle: number): void {
    const g = el('g', { transform: `translate(${f1(p[0])},${f1(p[1])}) rotate(${f1(angle)})` }, parent);
    el('ellipse', { rx: w * 0.42, ry: w * 0.24, fill: `url(#${this.id('knot')})` }, g);
    el('ellipse', { rx: w * 0.2, ry: w * 0.1, fill: 'none', stroke: '#1f1208', 'stroke-width': 0.8, 'stroke-opacity': 0.6 }, g);
  }

  /** 折れた小枝の跡（切り口つき） */
  stub(parent: Element, x: number, y: number, dx: number, dy: number, w: number, len: number, rand: Rand): void {
    const pts = spine(x, y, x + dx * len, y + dy * len, rand, { amp: 1.5, n: 8 });
    this.limb(parent, pts, w, w * 0.75, rand, { blunt: true, grain: false });
    const e = pts[pts.length - 1]!;
    const g = el('g', { transform: `translate(${f1(e[0])},${f1(e[1])}) rotate(${f1((Math.atan2(dy, dx) * 180) / Math.PI)})` }, parent);
    el('ellipse', { rx: w * 0.18, ry: w * 0.38, fill: '#caa577', stroke: '#5a3b25', 'stroke-width': 0.8 }, g);
    el('ellipse', { rx: w * 0.07, ry: w * 0.16, fill: 'none', stroke: '#8a6440', 'stroke-width': 0.6 }, g);
  }

  /** 小枝（細い枝の脇へ出す。長ければ先でもう一度分かれる） */
  twig(parent: Element, x: number, y: number, angle: number, len: number, w: number, rand: Rand): void {
    const pts = spine(x, y, x + Math.cos(angle) * len, y + Math.sin(angle) * len, rand, { amp: len * 0.12, waves: 1, n: 12 });
    this.limb(parent, pts, w, w * 0.3, rand, { grain: false, bump: 0.03 });
    if (len > 16 && rand() > 0.35) {
      const k = pts[Math.round(pts.length * 0.6)]!,
        a2 = angle + (rand() > 0.5 ? 0.6 : -0.6),
        l2 = len * 0.45;
      const p2 = spine(k[0], k[1], k[0] + Math.cos(a2) * l2, k[1] + Math.sin(a2) * l2, rand, { amp: 1.5, n: 8 });
      this.limb(parent, p2, w * 0.5, w * 0.2, rand, { grain: false, bump: 0 });
    }
  }

  /** 太い枝の組み（3 本を撚り合わせ、交差しながら噛み合わせる） */
  braid(parent: Element, a: Pt, b: Pt, seed: number, { w0, w1, bark, spread }: { w0: number; w1: number; bark: string; spread: number }): Rand {
    const rand = rng(seed),
      len = Math.hypot(b[0] - a[0], b[1] - a[1]),
      cycles = len / 190;
    const wob1 = rand() * TAU,
      wob2 = rand() * TAU;
    const strands = [0, 1, 2].map((k) => {
      const ph = (k / 3) * TAU + rand() * 0.5,
        sp = spread * (0.8 + rand() * 0.4);
      const pts = spine(a[0], a[1], b[0], b[1], rand, {
        amp: 2.5,
        waves: 3,
        n: Math.max(40, Math.round(len / 8)),
        pin: false,
        extra: (t) => sp * Math.sin(TAU * cycles * t + ph) + 4 * Math.sin(Math.PI * t * 1.3 + wob1) + 2 * Math.sin(Math.PI * t * 3.1 + wob2),
      });
      return { pts, w0: w0 * (0.85 + rand() * 0.3), w1: w1 * (0.85 + rand() * 0.3) };
    });
    const g = el('g', { filter: `url(#${this.id('shadow')})` }, parent);
    for (const s of strands) this.limb(g, s.pts, s.w0, s.w1, rand, { bark, bump: 0.09 });
    const knots = Math.round(len / 120);
    for (let i = 0; i < knots; i++) {
      const s = strands[Math.floor(rand() * strands.length)]!,
        t = (i + 0.2 + rand() * 0.6) / knots,
        idx = Math.round(t * (s.pts.length - 1));
      const p = s.pts[idx]!,
        q = s.pts[Math.min(s.pts.length - 1, idx + 1)]!;
      this.knot(g, p, s.w0 * (1 - t * 0.3), (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI);
    }
    return rand;
  }

  /** 細い枝（帯からカードへ伸ばし、途中に小枝を出す） */
  thin(parent: Element, a: Pt, b: Pt, seed: number, key: string): void {
    const rand = rng(seed);
    const pts = spine(a[0], a[1], b[0], b[1], rand, { amp: 13 + rand() * 6, waves: 1.3, n: 36 });
    const g = el('g', { filter: `url(#${this.id('shadow')})`, 'data-part': 'thin', 'data-card': key }, parent);
    const twigs = 1 + Math.round(rand() * 1.2);
    for (let i = 0; i < twigs; i++) {
      const idx = Math.round((0.3 + rand() * 0.4) * (pts.length - 1)),
        p = pts[idx]!,
        q = pts[idx + 1]!;
      const base = Math.atan2(q[1] - p[1], q[0] - p[0]),
        side = rand() > 0.5 ? 1 : -1;
      this.twig(g, p[0], p[1], base + side * (0.6 + rand() * 0.4), 14 + rand() * 14, 3, rand);
    }
    this.limb(g, pts, 7, 2.4, rand, { bump: 0.05 });
  }
}

/** 樹皮・影・節のフィルターとグラデーション */
function addDefs(defs: SVGDefsElement, id: (name: string) => string, width: number, height: number): void {
  const bark = (name: string, freq: string, seed: number, region: Record<string, string>) => {
    const f = el('filter', { id: id(name), ...region }, defs);
    el('feTurbulence', { type: 'fractalNoise', baseFrequency: freq, numOctaves: 3, seed, result: 'n' }, f);
    el('feColorMatrix', { in: 'n', type: 'matrix', values: '0 0 0 0 0.10  0 0 0 0 0.06  0 0 0 0 0.03  0 0 0 -2.2 1.35', result: 'd' }, f);
    el('feDisplacementMap', { in: 'SourceGraphic', in2: 'n', scale: 3, xChannelSelector: 'R', yChannelSelector: 'G', result: 'g' }, f);
    el('feComposite', { in: 'd', in2: 'g', operator: 'in', result: 'di' }, f);
    const m = el('feMerge', {}, f);
    el('feMergeNode', { in: 'g' }, m);
    el('feMergeNode', { in: 'di' }, m);
  };
  // 木目の向きが違うので、縦（主幹）・横（帯）・斜め（細い枝）で分ける
  bark('barkV', '0.55 0.025', 7, { x: '-10%', y: '-2%', width: '120%', height: '104%' });
  bark('barkH', '0.025 0.55', 11, { x: '-2%', y: '-20%', width: '104%', height: '140%' });
  const t = el('filter', { id: id('barkT'), x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs);
  el('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.18 0.18', numOctaves: 2, seed: 5, result: 'n' }, t);
  el('feColorMatrix', { in: 'n', type: 'matrix', values: '0 0 0 0 0.12  0 0 0 0 0.07  0 0 0 0 0.04  0 0 0 -1.8 1.1', result: 'd' }, t);
  el('feComposite', { in: 'd', in2: 'SourceGraphic', operator: 'in', result: 'di' }, t);
  const tm = el('feMerge', {}, t);
  el('feMergeNode', { in: 'SourceGraphic' }, tm);
  el('feMergeNode', { in: 'di' }, tm);

  const knot = el('radialGradient', { id: id('knot') }, defs);
  for (const [o, c, a] of [
    [0, '#2a180c', 1],
    [0.45, '#4d3220', 1],
    [0.7, '#8d6644', 1],
    [1, '#8d6644', 0],
  ] as const)
    el('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, knot);

  const shadow = el('filter', { id: id('shadow'), x: '-10%', y: '-10%', width: '130%', height: '130%' }, defs);
  el('feDropShadow', { dx: 2, dy: 3, stdDeviation: 2.5, 'flood-color': '#2a1a0c', 'flood-opacity': 0.28 }, shadow);

  // 水平線はバウンディングボックスの高さが 0 になるため、objectBoundingBox ではなく userSpaceOnUse を使う
  const glow = el(
    'filter',
    { id: id('glow'), filterUnits: 'userSpaceOnUse', x: -20, y: -20, width: Math.max(width, 1) + 40, height: Math.max(height, 1) + 40 },
    defs,
  );
  el('feGaussianBlur', { stdDeviation: 2.5, result: 'b' }, glow);
  const gm = el('feMerge', {}, glow);
  el('feMergeNode', { in: 'b' }, gm);
  el('feMergeNode', { in: 'SourceGraphic' }, gm);
}

/**
 * 装飾をすべて描き直す。
 * @param prefix 文書の中で一意な id の接頭辞（フィルターとグラデーションの参照に使う）
 */
export function drawBranchArt(svg: SVGSVGElement, layout: ArtLayout, prefix: string): void {
  const id = (name: string) => `${prefix}-${name}`;
  svg.replaceChildren();
  svg.setAttribute('width', String(layout.width));
  svg.setAttribute('height', String(layout.height));
  const defs = el('defs', {}, svg);
  addDefs(defs, id, layout.width, layout.height);
  const paint = new Painter(defs, id);
  const branches = el('g', { 'data-part': 'branches' }, svg);
  const flows = el('g', { 'data-part': 'flows' }, svg);
  const { trunk, band, remote, local } = layout;
  const tx = trunk.x + trunk.w / 2,
    by = band.y + band.h / 2;

  // 1) 細い枝: 帯 → 各カード（帯と主幹より先に描き、根元を太い枝の下に隠す）
  for (const [cards, up] of [
    [layout.remoteCards, true],
    [layout.localCards, false],
  ] as const) {
    for (const { key, box } of cards) {
      const seed = seedOf(key),
        r = rng(seed ^ 0x9e3779b9),
        cx = box.x + box.w / 2;
      paint.thin(branches, [cx - 30 + r() * 20, by + (up ? -4 : 4)], [cx - 20 + r() * 40, up ? box.y + box.h - 6 : box.y + 6], seed, key);
    }
  }

  // 2) 帯（水平の太い枝）: 主幹から右へ細くなり、端は小枝に分かれて終わる
  const endX = remote.x + remote.w - 6;
  const bandG = el('g', { 'data-part': 'band' }, branches);
  paint.braid(bandG, [tx, by], [endX, by + 2], 23, { w0: 15, w1: 7, bark: 'barkH', spread: 6 });
  const br = rng(77);
  paint.twig(bandG, endX - 4, by - 2, -0.35, 26, 5, br);
  paint.twig(bandG, endX - 10, by + 4, 0.4, 20, 4, br);

  // 3) 主幹（左の縦の太い枝）: 根元（下）を太くし、折れた小枝の跡を出す
  const top = remote.y - 8,
    bottom = local.y + local.h + 10;
  const trunkG = el('g', { 'data-part': 'trunk' }, branches);
  const tr = paint.braid(trunkG, [tx + 1, bottom], [tx - 1, top], 11, { w0: 17, w1: 11, bark: 'barkV', spread: 7 });
  const stubs = Math.round((bottom - top) / 170);
  for (let i = 0; i < stubs; i++) {
    const y = bottom - ((i + 0.5) / stubs) * (bottom - top),
      side = i % 2 ? 1 : -1;
    if (side > 0 && Math.abs(y - by) < 40) continue; // 帯の付け根は避ける
    paint.stub(trunkG, tx + side * 8, y, side * 0.9, -0.45, 6 + tr() * 2, 9 + tr() * 6, tr);
  }

  // 4) 光の線: 作業環境 ⇔ ホワイトボード（ホワイトボードが右にあるときだけ。ファイルがあるボードのみ光を流す）
  const flow = (d: string, name: string, active: boolean) => {
    const g = el('g', { 'data-part': 'flow', 'data-flow': name }, flows);
    el('path', { d, class: 'kumie-flow-base' }, g);
    if (active) {
      for (const dir of ['ltr', 'rtl']) el('path', { d, class: `kumie-flow kumie-flow-${dir}`, filter: `url(#${id('glow')})` }, g);
    }
  };
  const rb = layout.remoteBoard,
    lb = layout.localBoard;
  const rr = remote.x + remote.w,
    lr = local.x + local.w;
  if (rb && rb.x > rr) {
    const y = Math.min(remote.y + remote.h / 2, rb.y + 60);
    flow(`M${f1(rr)},${f1(y)} L${f1(rb.x)},${f1(y)}`, 'remote', layout.remoteActive);
  }
  if (lb && lb.x > lr) {
    const y = Math.min(local.y + 60, lb.y + lb.h - 20);
    flow(`M${f1(lr)},${f1(y)} L${f1(lb.x)},${f1(y)}`, 'local', layout.localActive);
  }
  if (rb && rb.x > lr) {
    // ローカルの作業環境もリモートホワイトボードへ書ける
    const ey = rb.y + rb.h,
      sy = local.y + 20;
    flow(`M${f1(lr)},${f1(sy)} C${f1(lr + 30)},${f1(sy - 10)} ${f1(rb.x - 10)},${f1(ey + 30)} ${f1(rb.x + 30)},${f1(ey)}`, 'cross', layout.remoteActive);
  }
}
