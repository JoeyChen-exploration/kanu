// 特殊事件（DESIGN 8.6）：纯函数。判断哪些事件今天能发生、抽一件、把随机参数（标签、系列）定下来。随机源由调用方传入。
import { EVENTS, type CustomerType } from '@kanu/shared/balance';
import type { Rng } from './rng.ts';

export type EventEffect =
  | { kind: 'extraCustomers'; type: CustomerType; n: number }
  | { kind: 'specialCustomer'; type: CustomerType; floatMult: number }
  | { kind: 'tagPremium'; tag: string; pct: number }
  | { kind: 'wholesaleDiscount'; mult: number }
  | { kind: 'gift'; seriesId: string; count: number };

export interface EventDef {
  id: string;
  ppm: number;
  title: string;
  body: string;
  when?: { minDay?: number; maxDay?: number; minRep?: number; maxRep?: number; tech?: string; dates?: string[] };
  effects: EventEffect[];
}

/** 抽中以后定下来的事件（随机参数已经替换好），存进 day_events */
export interface RolledEvent { id: string; title: string; body: string; effects: EventEffect[] }

export interface EventContext {
  day: number;
  reputation: number;
  tech: Set<string>;
  /** 悉尼日期 'MM-DD' */
  date: string;
  tags: string[];
  series: Array<{ id: string; name: string }>;
}

export function eligible(e: EventDef, ctx: EventContext): boolean {
  const w = e.when ?? {};
  if (w.minDay !== undefined && ctx.day < w.minDay) return false;
  if (w.maxDay !== undefined && ctx.day > w.maxDay) return false;
  if (w.minRep !== undefined && ctx.reputation < w.minRep) return false;
  if (w.maxRep !== undefined && ctx.reputation > w.maxRep) return false;
  if (w.tech && !ctx.tech.has(w.tech)) return false;
  if (w.dates && !w.dates.includes(ctx.date)) return false;
  return true;
}

/** 科技树 C1 / C3 / C6 提高事件概率（相乘） */
export const techPpmMult = (tech: Set<string>) => Object.entries(EVENTS.techPpmMult).reduce((m, [id, x]) => (tech.has(id) ? m * x : m), 1);

/** 抽一次：能发生的事件按 ppm（× 科技倍数）排成一条，掷一个 0～1,000,000 的数落在哪件上；落在外面就是平常的一天 */
export function rollEvent(rng: Rng, defs: EventDef[], ctx: EventContext): RolledEvent | null {
  const mult = techPpmMult(ctx.tech);
  const pool = defs.filter((e) => eligible(e, ctx));
  const r = rng.int(1_000_000);
  let acc = 0;
  for (const e of pool) {
    acc += Math.round(e.ppm * mult);
    if (r < acc) return resolve(rng, e, ctx);
  }
  return null;
}

/** 把 * 换成抽到的标签 / 系列，文案里的 {tag} {series} 跟着换 */
export function resolve(rng: Rng, e: EventDef, ctx: EventContext): RolledEvent {
  let tag = '', seriesName = '';
  const effects = e.effects.map((x): EventEffect => {
    if (x.kind === 'tagPremium' && x.tag === '*') { tag = ctx.tags[rng.int(ctx.tags.length)] ?? ''; return { ...x, tag }; }
    if (x.kind === 'tagPremium') tag = x.tag;
    if (x.kind === 'gift') {
      const s = x.seriesId === '*' ? ctx.series[rng.int(ctx.series.length)] : ctx.series.find((y) => y.id === x.seriesId);
      if (!s) return { ...x, count: 0 };
      seriesName = s.name;
      return { ...x, seriesId: s.id };
    }
    return x;
  });
  const fill = (s: string) => s.replaceAll('{tag}', tag).replaceAll('{series}', seriesName);
  return { id: e.id, title: fill(e.title), body: fill(e.body), effects };
}

/** 今天这些事件合起来的效果 */
export function dayEffects(events: RolledEvent[]) {
  const forced: Array<{ type: CustomerType; floatMult: number }> = [];
  let extra = 0, wholesaleMult = 1;
  const tagPct: Record<string, number> = {};
  for (const e of events) for (const x of e.effects) {
    if (x.kind === 'specialCustomer') forced.unshift({ type: x.type, floatMult: x.floatMult });
    else if (x.kind === 'extraCustomers') { extra += x.n; for (let i = 0; i < x.n; i += 1) forced.push({ type: x.type, floatMult: 1 }); }
    else if (x.kind === 'tagPremium' && x.tag) tagPct[x.tag] = (tagPct[x.tag] ?? 0) + x.pct;
    else if (x.kind === 'wholesaleDiscount') wholesaleMult *= x.mult;
  }
  return { forced, extra, wholesaleMult, tagPct };
}

/** 带这些标签的卡今天的心理价位倍数 */
export const tagMindMult = (tagPct: Record<string, number>, tags: string[]) => 1 + tags.reduce((s, t) => s + (tagPct[t] ?? 0), 0);
