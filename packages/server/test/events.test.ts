import { afterEach, describe, expect, it } from 'vitest';
import { CUSTOMER, EVENTS, PACKS, WHOLESALE } from '@kanu/shared/balance';
import type { CounterResponse, PhoneResponse, SealedPacksResponse } from '@kanu/shared/types';
import { dayEffects, eligible, resolve, rollEvent, tagMindMult, techPpmMult, type EventDef } from '../src/game/events.ts';
import { eventDefs } from '../src/events.ts';
import { seeded } from '../src/game/rng.ts';
import { HIDDEN_KEYS, findKeys, login, setup } from './helpers.ts';

const UID = '123456789012345678';
let cleanup: (() => Promise<void>) | null = null;
afterEach(async () => { await cleanup?.(); cleanup = null; });

const ctx = { day: 5, reputation: 50, tech: new Set<string>(), date: '06-15', tags: ['龙', '火'], series: [{ id: 'NEO', name: '霓虹街头' }] };
const always = (e: Omit<EventDef, 'ppm'>): EventDef => ({ ppm: 1_000_000, ...e });

describe('特殊事件纯函数（DESIGN 8.6）', () => {
  it('事件表能读、文案和效果合法', () => {
    const defs = eventDefs();
    expect(defs.length).toBeGreaterThan(5);
    expect(new Set(defs.map((d) => d.id)).size).toBe(defs.length);
    for (const d of defs) for (const x of d.effects) {
      if (x.kind === 'extraCustomers' || x.kind === 'specialCustomer') expect(CUSTOMER[x.type]).toBeTruthy();
    }
    // 平常一天的事件概率加起来不能超过 100%
    expect(defs.filter((d) => !d.when?.dates).reduce((s, d) => s + d.ppm, 0) * techPpmMult(new Set(Object.keys(EVENTS.techPpmMult)))).toBeLessThan(1_000_000);
  });

  it('条件：营业日、信誉、科技、日期', () => {
    const e = (when: EventDef['when']): EventDef => ({ id: 'x', ppm: 1, title: '', body: '', when, effects: [] });
    expect(eligible(e({ minDay: 6 }), ctx)).toBe(false);
    expect(eligible(e({ maxDay: 4 }), ctx)).toBe(false);
    expect(eligible(e({ minRep: 60 }), ctx)).toBe(false);
    expect(eligible(e({ tech: 'C1' }), ctx)).toBe(false);
    expect(eligible(e({ tech: 'C1' }), { ...ctx, tech: new Set(['C1']) })).toBe(true);
    expect(eligible(e({ dates: ['01-01'] }), ctx)).toBe(false);
    expect(eligible(e({ dates: ['06-15'] }), ctx)).toBe(true);
  });

  it('抽事件：按 ppm 加权，落在外面是平常的一天；科技提高概率', () => {
    const defs: EventDef[] = [{ id: 'a', ppm: 100_000, title: '', body: '', effects: [] }, { id: 'b', ppm: 100_000, title: '', body: '', effects: [] }];
    const rng = seeded(3);
    const counts: Record<string, number> = { a: 0, b: 0, none: 0 };
    for (let i = 0; i < 20_000; i += 1) counts[rollEvent(rng, defs, ctx)?.id ?? 'none']! += 1;
    expect(counts.none! / 20_000).toBeGreaterThan(0.77);
    expect(counts.none! / 20_000).toBeLessThan(0.83);
    expect(techPpmMult(new Set(['C1', 'C6']))).toBeCloseTo(EVENTS.techPpmMult.C1! * EVENTS.techPpmMult.C6!);
  });

  it('随机标签 / 系列会定下来，文案跟着换；效果合并', () => {
    const r = resolve(seeded(1), { id: 'f', ppm: 1, title: '「{tag}」祭', body: '送《{series}》', effects: [{ kind: 'tagPremium', tag: '*', pct: 0.3 }, { kind: 'gift', seriesId: '*', count: 1 }] }, ctx);
    const tag = (r.effects[0] as { tag: string }).tag;
    expect(ctx.tags).toContain(tag);
    expect(r.title).toBe(`「${tag}」祭`);
    expect(r.body).toBe('送《霓虹街头》');
    const fx = dayEffects([r, { id: 'm', title: '', body: '', effects: [{ kind: 'extraCustomers', type: 'resident', n: 2 }, { kind: 'specialCustomer', type: 'collector', floatMult: 2 }, { kind: 'wholesaleDiscount', mult: 0.6 }] }]);
    expect(fx.forced.map((x) => x.type)).toEqual(['collector', 'resident', 'resident']);
    expect(fx).toMatchObject({ extra: 2, wholesaleMult: 0.6, tagPct: { [tag]: 0.3 } });
    expect(tagMindMult(fx.tagPct, [tag, '别的'])).toBeCloseTo(1.3);
  });
});

describe('特殊事件接进柜台（DESIGN 8.6）', () => {
  const counter = async (app: ReturnType<typeof setup>['app'], h: Record<string, string>) => (await app.inject({ method: 'GET', url: '/api/counter', headers: h })).json() as CounterResponse;

  it('夜市：今天多来 3 位、排在最前面都是居民；柜台响应带事件，没有隐藏字段', async () => {
    const list = [always({ id: 'nm', title: '夜市开张', body: '多来 3 位居民', effects: [{ kind: 'extraCustomers', type: 'resident', n: 3 }] })];
    const { app, repo } = setup({ events: { rng: seeded(2), list } });
    cleanup = () => app.close();
    const h = await login(app);
    const s = await counter(app, h);
    expect(s.events).toEqual([{ id: 'nm', title: '夜市开张', body: '多来 3 位居民' }]);
    expect(findKeys(s, HIDDEN_KEYS)).toEqual([]);
    const types: string[] = [];
    let cur = s.current;
    for (let i = 0; i < 3 && cur; i += 1) {
      types.push(cur.type);
      await app.inject({ method: 'POST', url: `/api/counter/${cur.id}/dismiss`, headers: h });
      cur = (await counter(app, h)).current;
    }
    expect(types).toEqual(['resident', 'resident', 'resident']);
    expect(repo.getPlayer(UID)!.day_customer_count).toBeGreaterThanOrEqual(8 + 3);
    // 同一天再打开不会再掷
    expect((await counter(app, h)).events).toHaveLength(1);
  });

  it('上层区藏家：第一位是收藏家，心理价位翻倍（float × 2）', async () => {
    const list = [always({ id: 'uc', title: '藏家', body: '', effects: [{ kind: 'specialCustomer', type: 'collector', floatMult: 2 }] })];
    const { app, repo } = setup({ events: { rng: seeded(4), list } });
    cleanup = () => app.close();
    const h = await login(app);
    const s = await counter(app, h);
    expect(s.current!.type).toBe('collector');
    const float = (repo.db.prepare('SELECT float FROM customers WHERE id = ?').get(s.current!.id) as { float: number }).float;
    expect(float).toBeGreaterThanOrEqual(2 * (1 + CUSTOMER.collector.premium[0]));
  });

  it('房东送卡包、批发商清仓', async () => {
    const list = [always({ id: 'g', title: '送包', body: '', effects: [{ kind: 'gift', seriesId: 'NEO', count: 2 }, { kind: 'wholesaleDiscount', mult: 0.5 }] })];
    const { app, repo } = setup({ events: { rng: seeded(5), list } });
    cleanup = () => app.close();
    const h = await login(app);
    await counter(app, h);
    const sealed = (await app.inject({ method: 'GET', url: '/api/packs', headers: h })).json() as SealedPacksResponse;
    expect(sealed.groups.find((g) => g.seriesId === 'NEO')!.ids).toHaveLength(2);
    repo.setPhone(UID);
    const phone = (await app.inject({ method: 'GET', url: '/api/phone', headers: h })).json() as PhoneResponse & { wholesale: { offers: Array<{ seriesId: string; boxPrice: number }> } };
    const neo = JSON.stringify(phone).match(/"seriesId":"NEO"[^}]*"boxPrice":(\d+)/);
    const normal = PACKS.themed.price;
    expect(Number(neo![1])).toBeLessThanOrEqual(Math.round(normal * WHOLESALE.discount * 0.5) * WHOLESALE.boxPacks + WHOLESALE.boxPacks);
  });

  it('不开事件（测试默认）就不掷', async () => {
    const { app } = setup();
    cleanup = () => app.close();
    const h = await login(app);
    expect((await counter(app, h)).events).toEqual([]);
  });
});
