import { afterEach, describe, expect, it } from 'vitest';
import { STYLES, stylesFor } from '@kanu/shared/balance';
import type { CollectionResponse } from '@kanu/shared/types';
import { HIDDEN_KEYS, NOW, findKeys, login, setup } from './helpers.ts';

const UID = '123456789012345678';
let cleanup: (() => Promise<void>) | null = null;
afterEach(async () => { await cleanup?.(); cleanup = null; });

type Repo = ReturnType<typeof setup>['repo'];
const add = (repo: Repo, templateId: string, style: string, authenticity = 'real', collect = true) =>
  repo.insertCard({ templateId, ownerId: UID, authenticity, grade: '7', origin: 'legit', style: style as 'standard', serialNo: style === 'serial' ? 1 : null, now: NOW, collect });

describe('图鉴：五本册 + 大师图鉴（DESIGN 3.6，FR-INV-5、FR-INV-12）', () => {
  it('每个稀有度只列可能出的风格：N 没有暗物质和编号，SSR 六种都有', () => {
    expect(stylesFor('N')).not.toContain('dark');
    expect(stylesFor('N')).not.toContain('serial');
    expect(stylesFor('SR')).toContain('dark');
    expect(stylesFor('SR')).not.toContain('serial');
    expect(stylesFor('SSR')).toEqual([...STYLES]);
  });

  it('每种风格有过就点亮（卖掉也算），手上几张分开数；全部风格都有过才算大师', async () => {
    const { app, repo } = setup();
    cleanup = () => app.close();
    const h = await login(app);
    const n = 'NEO-01';
    const nStyles = stylesFor('N');
    const ids = nStyles.map((s) => add(repo, n, s));
    add(repo, n, 'holo');
    repo.deleteCard(ids[0]!); // 卖掉标准框那张，仍然算有过

    const body = (await app.inject({ method: 'GET', url: '/api/collection', headers: h })).json() as CollectionResponse;
    expect(body.series).toHaveLength(5);
    const neo = body.series.find((s) => s.id === 'NEO')!;
    const card = neo.cards.find((c) => c.templateId === n)!;
    expect(card.styles.map((s) => s.style)).toEqual(nStyles);
    expect(card.styles.find((s) => s.style === 'standard')).toMatchObject({ owned: true, count: 0 });
    expect(card.styles.find((s) => s.style === 'holo')).toMatchObject({ owned: true, count: 2 });
    expect(card.master).toBe(true);
    expect(neo.master).toBe(1);
    expect(neo.kind).toBe('themed');
    expect(findKeys(body, HIDDEN_KEYS)).toEqual([]);
  });

  it('只差一种风格就不算大师；来路不明的卡（不论真假）验真前不点亮，图鉴不泄露真伪', async () => {
    const { app, repo } = setup();
    cleanup = () => app.close();
    const h = await login(app);
    add(repo, 'NEO-01', 'standard');
    add(repo, 'NEO-01', 'holo', 'real', false);
    add(repo, 'NEO-01', 'ice', 'low_fake', false);
    const body = (await app.inject({ method: 'GET', url: '/api/collection', headers: h })).json() as CollectionResponse;
    const card = body.series.find((s) => s.id === 'NEO')!.cards.find((c) => c.templateId === 'NEO-01')!;
    // 真的和假的来路不明卡看起来一模一样：都没点亮、手上都算 1 张
    expect(card.styles.find((s) => s.style === 'holo')).toMatchObject({ owned: false, count: 1 });
    expect(card.styles.find((s) => s.style === 'ice')).toMatchObject({ owned: false, count: 1 });
    expect(card.master).toBe(false);
  });
});

describe('停用的老模板借同名新卡的图（2026-12-01）', () => {
  it('老卡 artId 指向同名的新模板；正常卡 artId 就是自己；对不上的用自己的编号', async () => {
    const { app, repo } = setup();
    cleanup = () => app.close();
    await login(app);
    repo.db.prepare("INSERT INTO card_templates (id, series_id, name, rarity, tags, retired) VALUES ('OLD-1', 'NEO', '拉面摊老板', 'SR', '[]', 1), ('OLD-2', 'NEO', '没有这张新卡', 'R', '[]', 1)").run();
    const mk = (tpl: string) => repo.insertCard({ templateId: tpl, ownerId: '123456789012345678', authenticity: 'real', grade: '7', origin: 'legit', style: 'standard', serialNo: null, now: NOW });
    const now = repo.db.prepare("SELECT id FROM card_templates WHERE name = '拉面摊老板' AND retired = 0").get() as { id: string };
    expect(repo.cardView(mk('OLD-1'))).toMatchObject({ templateId: 'OLD-1', artId: now.id, rarity: 'SR' });
    expect(repo.cardView(mk('OLD-2'))!.artId).toBe('OLD-2');
    expect(repo.cardView(mk('NEO-09'))!.artId).toBe('NEO-09');
  });
});
