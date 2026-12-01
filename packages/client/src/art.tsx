// 美术接入（docs/ART.md）：图片放在 packages/client/public/art/，按名字找。
// 缺图时回退到现在代码画的占位，不报错——美术可以一张一张地放进去。
// 加载失败的处理（2026-12-01 改）：在 Discord 里图片要经过代理和隧道，同时请求几十张时偶尔会有几张超时。
// 以前失败一次就记成"没有这张图"、整次打开都不再请求，于是有图的卡也显示占位。现在失败后隔 RETRY_MS 重试
// （加参数绕开缓存），都失败才显示占位；占位也只记 FORGET_MS，过后再渲染会重新试。
import { useEffect, useState, type ReactNode } from 'react';

const RETRY_MS = [1500, 5000];
const FORGET_MS = 60_000;
/** 地址 → 失败了几次、最后一次什么时候 */
const failures = new Map<string, { n: number; at: number }>();
const gaveUp = (src: string) => {
  const f = failures.get(src);
  if (!f || f.n <= RETRY_MS.length) return false;
  if (Date.now() - f.at > FORGET_MS) { failures.delete(src); return false; }
  return true;
};

/** 依次试 srcs 里的图，第一张能加载的就显示；都没有就显示 fallback */
export function ArtImg({ srcs, fallback, className, alt = '' }: { srcs: string[]; fallback: ReactNode; className?: string; alt?: string }) {
  const [, bump] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const src = srcs.find((s) => !gaveUp(s));
  const tries = src ? failures.get(src)?.n ?? 0 : 0;
  // 等重试的时候先显示占位，到点再请求一次
  useEffect(() => {
    if (!waiting) return;
    const t = window.setTimeout(() => { setWaiting(false); bump((n) => n + 1); }, RETRY_MS[Math.min(tries, RETRY_MS.length) - 1] ?? 0);
    return () => window.clearTimeout(t);
  }, [waiting, tries]);
  if (!src || waiting) return <>{fallback}</>;
  return (
    <img
      className={className}
      src={tries ? `${src}?retry=${tries}` : src}
      alt={alt}
      draggable={false}
      onLoad={() => failures.delete(src)}
      onError={() => {
        failures.set(src, { n: tries + 1, at: Date.now() });
        if (tries + 1 <= RETRY_MS.length) setWaiting(true);
        else bump((n) => n + 1);
      }}
    />
  );
}

/** 各类图的路径（和 docs/ART.md "做好的图放在哪"一致） */
export const ART = {
  card: (templateId: string) => `/art/cards/${templateId}.webp`,
  frame: (style: string) => `/art/frames/${style}.webp`,
  rarity: (rarity: string) => `/art/rarity/${rarity}.webp`,
  cardBack: '/art/cards/back.webp',
  pack: (seriesId: string) => `/art/packs/${seriesId}.webp`,
  box: (seriesId: string) => `/art/packs/${seriesId}-box.webp`,
  customer: (type: string, n: number) => `/art/customers/${type}-${n}.webp`,
  contact: (id: string) => `/art/contacts/${id}.webp`,
};

/** 卡包包装：有图显示图，没图显示现在的色块 + 系列名前两个字 */
export function PackArt({ seriesId, name, kind, small, box, className = '' }: { seriesId?: string; name: string; kind?: string; small?: boolean; box?: boolean; className?: string }) {
  const placeholder = <div className={`pack-art${small ? ' small' : ''}${kind ? ` kind-${kind}` : ''} ${className}`} aria-hidden>{name.slice(0, 2)}</div>;
  if (!seriesId) return placeholder;
  const srcs = box ? [ART.box(seriesId), ART.pack(seriesId)] : [ART.pack(seriesId)];
  return <ArtImg srcs={srcs} className={`pack-art pack-img${small ? ' small' : ''} ${className}`} fallback={placeholder} />;
}

/** 顾客头像：每类 1–3 个变体，按顾客 id 挑一个；没有这个变体就用 1 号；都没有显示 emoji */
export function CustomerAvatar({ type, id, emoji, className = 'visitor-avatar' }: { type: string; id?: number; emoji: string; className?: string }) {
  const n = id ? (id % 3) + 1 : 1;
  const srcs = n === 1 ? [ART.customer(type, 1)] : [ART.customer(type, n), ART.customer(type, 1)];
  return <ArtImg srcs={srcs} className={`${className} avatar-img`} fallback={<span className={className} aria-hidden>{emoji}</span>} />;
}
