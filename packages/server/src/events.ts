// 特殊事件（DESIGN 8.6）：读 content/events.json、开门时掷一次并落地效果（多来的客人数、送的卡包），查今天的效果。只能在事务里调用。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Deps } from './app.ts';
import type { Repo } from './db/index.ts';
import { dayEffects, rollEvent, type EventDef, type RolledEvent } from './game/events.ts';
import { sydneyDay } from './time.ts';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'content', 'events.json');
let cache: EventDef[] | null = null;
export const eventDefs = (): EventDef[] => (cache ??= (JSON.parse(fs.readFileSync(FILE, 'utf8')) as { events: EventDef[] }).events);
/** 管理接口 reload-content 调：下次重新读文件 */
export const reloadEvents = () => { cache = null; return eventDefs().length; };

export const todayEvents = (repo: Repo, ownerId: string, day: number) => repo.dayEvents(ownerId, day) as RolledEvent[];
export const todayEffects = (repo: Repo, ownerId: string, day: number) => dayEffects(todayEvents(repo, ownerId, day));

/**
 * 营业日开门（柜台第一次定当天客人数）时调：deps.events 开着就掷一次；抽中就存下来，
 * 多来的客人加进当天人数，送的卡包直接放进"我的卡包"。返回多来几位客人。
 */
export function startDayEvents(deps: Deps, ownerId: string, day: number, now: number): number {
  if (!deps.events) return 0;
  const { repo } = deps;
  const player = repo.getPlayer(ownerId)!;
  const ctx = {
    day, reputation: player.reputation, tech: new Set(repo.techOwned(ownerId)), date: sydneyDay(now).slice(5),
    tags: [...new Set(repo.allTemplates().flatMap((t) => JSON.parse(t.tags) as string[]))].sort(),
    series: repo.allSeries().map((s) => ({ id: s.id, name: s.name })),
  };
  const e = rollEvent(deps.events.rng, deps.events.list ?? eventDefs(), ctx);
  if (!e) return 0;
  repo.insertDayEvent(ownerId, day, e.id, e, now);
  for (const x of e.effects) {
    if (x.kind !== 'gift') continue;
    // 房东送的卡包按电脑订货算（保证正品、拆了点亮图鉴）
    const packs = Array.from({ length: x.count }, () => repo.insertSealed(ownerId, x.seriesId, 'store', now));
    if (packs.length) repo.logEvent(ownerId, now, 'event_gift', { day, event: e.id, seriesId: x.seriesId, packs });
  }
  repo.logEvent(ownerId, now, 'day_event', { day, event: e.id, title: e.title });
  return dayEffects([e]).extra;
}
