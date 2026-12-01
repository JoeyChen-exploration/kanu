// npm run art:props：从柜台场景的完整版里抠出每样道具（2026-11-27 美术定稿，柜台 2.5D 分层）。
// 两张图都是 Gemini 出的，道具以外也有细小差别，不能整张相减。做法：按位置框（再放宽一点）裁出来，
// 框内 |完整版 − 干净版| → 模糊 → 阈值 → 开运算去杂点、闭运算补洞 → 只留大块 → 填内部空洞 → 边缘柔化，
// 当透明通道贴在完整版上，输出 public/art/props/<id>.webp；位置按画面宽高的百分比写进 packages/client/src/scene/props.json。
// 原图在 ART_RAW_DIR/scenes/（counter.png 干净底图、counter-full.png 完整版）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'packages/client/public/art/props');
const LAYOUT = path.join(ROOT, 'packages/client/src/scene/props.json');
const DEBUG = path.join(ROOT, '.scratch/props-debug');

function rawDir() {
  if (process.env.ART_RAW_DIR) return process.env.ART_RAW_DIR;
  const env = path.join(ROOT, '.env');
  const m = fs.existsSync(env) ? /^ART_RAW_DIR=(.*)$/m.exec(fs.readFileSync(env, 'utf8')) : null;
  if (!m) throw new Error('没有 ART_RAW_DIR（.env）');
  return m[1].trim().replace(/^"|"$/g, '');
}

/** 位置框（画面百分比，美术用差异图算的，可能差几个百分点）；pad 往外放宽多少百分比 */
const PROPS = [
  // hull：硬边的东西（柜子、座机）用蒙版的凸包，补上和背景太像被漏掉的部分
  { id: 'cabinet', name: '嵌墙珍藏柜', x: [8.5, 21.1], y: [23.5, 54.4], pad: 1, hull: true },
  { id: 'sign', name: '营业翻牌', x: [30.9, 40.0], y: [28.0, 40.3], pad: 0.5 },
  { id: 'note', name: '纸条', x: [62.7, 66.7], y: [29.0, 34.9], pad: 1.5 },
  { id: 'clipboard', name: '失窃登记表夹板', x: [83.5, 90.4], y: [28.9, 45.7], pad: 1.5 },
  // 座机：框收窄到台灯左下，不然会把重画过的台灯一角带进来
  { id: 'phone', name: '座机', x: [68.0, 79.0], y: [61.0, 79.5], pad: 0.5 },
  // 放大镜：美术给的框偏小，柄一直伸到 x 9% 左右
  { id: 'magnifier', name: '放大镜', x: [8.3, 20.6], y: [88.0, 96.0], pad: 0.5, threshold: 12 },
  { id: 'binder', name: '卡册', x: [41.8, 50.5], y: [84.0, 94.7], pad: 2, hull: true, threshold: 14 },
  { id: 'manual', name: '假卡识别手册', x: [56.0, 65.3], y: [83.2, 95.1], pad: 2, hull: true, hullReach: 10, keep: 1 },
];
/** 输出按 1920 宽的画面算（和场景底图一样） */
const SCENE_W = 1920;
const THRESHOLD = 26;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 方形结构元素的腐蚀 / 膨胀（先横后竖，O(n·r)） */
function morph(src, w, h, r, dilate) {
  const pass = (a, horizontal) => {
    const out = new Uint8Array(a.length);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      let v = dilate ? 0 : 1;
      for (let k = -r; k <= r; k += 1) {
        const xx = horizontal ? x + k : x, yy = horizontal ? y : y + k;
        const p = xx < 0 || yy < 0 || xx >= w || yy >= h ? (dilate ? 0 : 1) : a[yy * w + xx];
        if (dilate ? p : !p) { v = dilate ? 1 : 0; break; }
      }
      out[y * w + x] = v;
    }
    return out;
  };
  return pass(pass(src, true), false);
}
const open = (m, w, h, r) => morph(morph(m, w, h, r, false), w, h, r, true);
const close = (m, w, h, r) => morph(morph(m, w, h, r, true), w, h, r, false);

/** 连通块：只留面积 ≥ 最大块 × minRatio 的 */
function keepBig(m, w, h, minRatio = 0.15) {
  const label = new Int32Array(m.length);
  const sizes = [0];
  for (let i = 0; i < m.length; i += 1) {
    if (!m[i] || label[i]) continue;
    const id = sizes.length;
    let n = 0;
    const stack = [i];
    label[i] = id;
    while (stack.length) {
      const p = stack.pop();
      n += 1;
      const x = p % w, y = (p - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (m[q] && !label[q]) { label[q] = id; stack.push(q); }
      }
    }
    sizes.push(n);
  }
  const max = Math.max(0, ...sizes);
  const out = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i += 1) if (label[i] && sizes[label[i]] >= max * minRatio) out[i] = 1;
  return out;
}

/** 凸包（单调链）再填满：硬边道具用，补上和背景太像被漏掉的部分 */
function hullFill(m, w, h) {
  const pts = [];
  for (let y = 0; y < h; y += 1) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x += 1) if (m[y * w + x]) { if (a < 0) a = x; b = x; }
    if (a >= 0) pts.push([a, y], [b, y]);
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of [...pts].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  const out = new Uint8Array(m.length);
  for (let y = 0; y < h; y += 1) {
    // 扫描线和多边形的交点
    const xs = [];
    for (let i = 0; i < hull.length; i += 1) {
      const [x1, y1] = hull[i], [x2, y2] = hull[(i + 1) % hull.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x += 1) out[y * w + x] = 1;
  }
  for (let i = 0; i < m.length; i += 1) if (m[i]) out[i] = 1;
  return out;
}

/** 填内部空洞：从边框出发泛洪"外面"，剩下没碰到的都算道具 */
function fillHoles(m, w, h) {
  const outside = new Uint8Array(m.length);
  const stack = [];
  for (let x = 0; x < w; x += 1) { stack.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y += 1) { stack.push(y * w, y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop();
    if (outside[p] || m[p]) continue;
    outside[p] = 1;
    const x = p % w, y = (p - x) / w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - w);
    if (y < h - 1) stack.push(p + w);
  }
  const out = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i += 1) out[i] = outside[i] ? 0 : 1;
  return out;
}

async function main() {
  const raw = path.join(rawDir(), 'scenes');
  const full = sharp(path.join(raw, 'counter-full.png'));
  const { width: W, height: H } = await full.metadata();
  const scale = SCENE_W / W;
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(path.dirname(LAYOUT), { recursive: true });
  fs.mkdirSync(DEBUG, { recursive: true });
  const layout = { note: '柜台场景道具的位置（画面宽高的百分比，npm run art:props 生成，别手改）', scene: 'scenes/counter.webp', props: {} };
  console.log(`柜台道具（原图 ${W} × ${H}）：`);

  for (const p of PROPS) {
    const left = Math.round(clamp(p.x[0] - p.pad, 0, 100) / 100 * W);
    const top = Math.round(clamp(p.y[0] - p.pad, 0, 100) / 100 * H);
    const right = Math.round(clamp(p.x[1] + p.pad, 0, 100) / 100 * W);
    const bottom = Math.round(clamp(p.y[1] + p.pad, 0, 100) / 100 * H);
    const region = { left, top, width: right - left, height: bottom - top };
    const w = region.width, h = region.height;
    const a = await sharp(path.join(raw, 'counter-full.png')).extract(region).removeAlpha().raw().toBuffer();
    const b = await sharp(path.join(raw, 'counter.png')).extract(region).removeAlpha().raw().toBuffer();
    // 每个像素取三个通道里差得最多的
    const diff = Buffer.alloc(w * h);
    for (let i = 0; i < w * h; i += 1) diff[i] = Math.max(Math.abs(a[i * 3] - b[i * 3]), Math.abs(a[i * 3 + 1] - b[i * 3 + 1]), Math.abs(a[i * 3 + 2] - b[i * 3 + 2]));
    const blurred = await sharp(diff, { raw: { width: w, height: h, channels: 1 } }).blur(2.5).extractChannel(0).raw().toBuffer();
    let m = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i += 1) m[i] = blurred[i] > (p.threshold ?? THRESHOLD) ? 1 : 0;
    m = open(m, w, h, 3);
    m = close(m, w, h, 9);
    // keep：只留面积 ≥ 最大块 × keep 的块（手册取凸包前只留最大一块，免得把铁丝网的杂点也包进来）
    m = keepBig(m, w, h, p.keep ?? 0.15);
    m = fillHoles(m, w, h);
    // 凸包只补贴着道具的凹口：和"原蒙版往外扩 hullReach px"取交集，离道具远的空地不包进来
    if (p.hull) {
      const near = morph(m, w, h, p.hullReach ?? 1000, true);
      const hull = hullFill(m, w, h);
      for (let i = 0; i < m.length; i += 1) m[i] = hull[i] && near[i] ? 1 : 0;
    }
    // 实际范围
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (m[y * w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) { console.log(`  ✗ ${p.id}（${p.name}）：框里没找到差异，要单独出图`); continue; }
    // 边缘柔化：先缩 3 px 再模糊 6 px（羽化在原来的边上）
    // 2026-12-01 Joey 反馈卡册边缘发虚缺一块：羽化收窄（缩 1 px、模糊 1.5），硬边道具都取凸包
    const shrunk = morph(m, w, h, 1, false);
    const alpha8 = Buffer.alloc(w * h);
    for (let i = 0; i < w * h; i += 1) alpha8[i] = shrunk[i] ? 255 : 0;
    const soft = await sharp(alpha8, { raw: { width: w, height: h, channels: 1 } }).blur(1.5).extractChannel(0).raw().toBuffer();
    const feather = 4;
    const cx0 = Math.max(0, x0 - feather), cy0 = Math.max(0, y0 - feather), cx1 = Math.min(w - 1, x1 + feather), cy1 = Math.min(h - 1, y1 + feather);
    const cw = cx1 - cx0 + 1, ch = cy1 - cy0 + 1;
    const rgba = Buffer.alloc(cw * ch * 4);
    for (let y = 0; y < ch; y += 1) for (let x = 0; x < cw; x += 1) {
      const s = (y + cy0) * w + (x + cx0), d = (y * cw + x) * 4;
      rgba[d] = a[s * 3]; rgba[d + 1] = a[s * 3 + 1]; rgba[d + 2] = a[s * 3 + 2]; rgba[d + 3] = soft[s];
    }
    const outW = Math.max(1, Math.round(cw * scale)), outH = Math.max(1, Math.round(ch * scale));
    const file = path.join(OUT, `${p.id}.webp`);
    await sharp(rgba, { raw: { width: cw, height: ch, channels: 4 } }).resize(outW, outH).webp({ quality: 88, alphaQuality: 90, effort: 6 }).toFile(file);
    // 调试图：蒙版叠红色，方便看抠得怎么样
    await sharp(rgba, { raw: { width: cw, height: ch, channels: 4 } }).flatten({ background: '#ff00ff' }).png().toFile(path.join(DEBUG, `${p.id}.png`));
    const pct = (v, total) => Math.round((v / total) * 10000) / 100;
    layout.props[p.id] = { name: p.name, x: pct(left + cx0, W), y: pct(top + cy0, H), w: pct(cw, W), h: pct(ch, H) };
    const kb = Math.ceil(fs.statSync(file).size / 1024);
    console.log(`  ${p.id.padEnd(10)} ${String(outW).padStart(4)} × ${String(outH).padEnd(4)} ${kb} KB  位置 x ${layout.props[p.id].x}% y ${layout.props[p.id].y}%（框内 ${(m.reduce((s, v) => s + v, 0) / (w * h) * 100).toFixed(0)}%）`);
  }
  fs.writeFileSync(LAYOUT, `${JSON.stringify(layout, null, 2)}\n`);
  console.log(`位置写进 ${path.relative(ROOT, LAYOUT)}；调试图（品红底）在 .scratch/props-debug/`);
}

main().catch((e) => { console.error(e); process.exit(1); });
