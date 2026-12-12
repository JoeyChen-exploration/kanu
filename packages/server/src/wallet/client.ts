// 调旺财 /wallet/* 的客户端（SRS 6.3）。不 import 旺财的任何代码，只走 HTTP。
// mock：本机开发用，返回固定余额；兑换在内存里模拟旺财的幂等和每人每周上限，不碰任何真钱包。
// live：GET /wallet/<discordId>、POST /wallet/cardshop-redeem，http://127.0.0.1:<WANGCAI_CONTROL_PORT>，
//   Authorization: Bearer <CARDSHOP_SECRET>（服主给卡奴单独配的一把，只放行这两个路由，别的回 403）。
// 接口契约按 2026-12-12 服主的回复（SRS 6.3）。
import { EXCHANGE } from '@kanu/shared/balance';
import type { WalletView } from '@kanu/shared/types';

/**
 * 兑换结果（FR-EXCH-4）：
 *   ok       旺财入账了（含 replay：同一个 key 之前已经入过）
 *   rejected 旺财明确拒绝（HTTP 200 + ok: false + retryable: false）：退信用点
 *   unknown  超时、连不上、403 / 404 / 5xx、retryable: true、回的东西看不懂：不知道到没到账，
 *            兑换单保持 pending，之后用同一个 key 重试（旺财持久去重，不会重复入账）
 */
export type RedeemResult =
  | { kind: 'ok'; replay: boolean; bal: number | null }
  | { kind: 'rejected'; code: string; error: string }
  | { kind: 'unknown'; reason: string };

export interface WalletClient {
  mode: 'mock' | 'live';
  /** 只读，用于首页显示；失败时返回 coins: null，不抛错（FR-AUTH-7） */
  balance(discordId: string): Promise<WalletView>;
  /** 信用点换金币入账（卡奴已经扣好信用点）；key = cardshop:<兑换单 id>-<建单时间>，重试必须用同一个 key */
  redeem(req: { key: string; userId: string; coins: number; week: string }): Promise<RedeemResult>;
}

/** 旺财 cardshop-redeem 的响应（成功、拒绝都是 HTTP 200） */
interface RedeemBody {
  ok?: boolean;
  replay?: boolean;
  bal?: number;
  error?: string;
  retryable?: boolean;
  weekCoins?: number;
  weeklyCap?: number;
  remaining?: number;
  globalWeekCoins?: number;
  globalWeeklyCap?: number;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** 旺财的终态拒绝码 → 给玩家看的中文（"信用点已退回"由前端补，这里不写） */
export function rejectMessage(d: RedeemBody): string {
  switch (d.error) {
    case 'DISABLED': return '旺财那边暂停了兑换（维护中），晚点再试';
    case 'INVALID_PARAMS': return '兑换参数不对，旺财没收这笔';
    case 'NO_ACCOUNT': return '你还没在旺财开户，或者不在这个 Discord 服务器里';
    case 'USER_WEEKLY_CAP': {
      const cap = num(d.weeklyCap), left = num(d.remaining);
      return cap !== null && left !== null ? `超过本周个人兑换上限：每周 ${cap} 金币，旺财记的本周还能兑 ${left}` : '超过本周个人兑换上限';
    }
    case 'GLOBAL_WEEKLY_CAP': return '全服本周的兑换总额度用完了，下周一 00:00（悉尼时间）恢复';
    default: return '旺财拒绝了这笔兑换';
  }
}

export function createWalletClient(opts: {
  mode: 'mock' | 'live';
  port: number | null;
  secret: string | null;
  mockCoins: number;
  fetchImpl?: typeof fetch;
}): WalletClient {
  if (opts.mode === 'mock') {
    // 模拟旺财：同一个 key 只入账一次（连拒绝也记住），每人每周上限
    const seen = new Map<string, RedeemResult>();
    const weekly = new Map<string, number>();
    const bal = new Map<string, number>();
    return {
      mode: 'mock',
      balance: async (id) => ({ coins: bal.get(id) ?? opts.mockCoins, opened: true }),
      async redeem({ key, userId, coins, week }) {
        const prev = seen.get(key);
        if (prev) return prev.kind === 'ok' ? { ...prev, replay: true } : prev;
        const used = weekly.get(`${userId}|${week}`) ?? 0;
        const cap = EXCHANGE.weeklyCapCoins;
        let r: RedeemResult;
        if (!Number.isInteger(coins) || coins <= 0) r = { kind: 'rejected', code: 'INVALID_PARAMS', error: rejectMessage({ error: 'INVALID_PARAMS' }) };
        else if (used + coins > cap) r = { kind: 'rejected', code: 'USER_WEEKLY_CAP', error: rejectMessage({ error: 'USER_WEEKLY_CAP', weeklyCap: cap, remaining: cap - used }) };
        else {
          weekly.set(`${userId}|${week}`, used + coins);
          bal.set(userId, (bal.get(userId) ?? opts.mockCoins) + coins);
          r = { kind: 'ok', replay: false, bal: bal.get(userId)! };
        }
        seen.set(key, r);
        return r;
      },
    };
  }
  if (!opts.port || !opts.secret) throw new Error('WALLET_MODE=live 需要 WANGCAI_CONTROL_PORT 和 CARDSHOP_SECRET');
  const f = opts.fetchImpl ?? fetch;
  const base = `http://127.0.0.1:${opts.port}`;
  const auth = { authorization: `Bearer ${opts.secret}` };
  return {
    mode: 'live',
    async balance(discordId) {
      try {
        const res = await f(`${base}/wallet/${encodeURIComponent(discordId)}`, { headers: auth, signal: AbortSignal.timeout(3000) });
        const data = (await res.json()) as { ok?: boolean; opened?: boolean; bal?: number };
        if (!data.ok) return { coins: null, opened: false };
        if (!data.opened) return { coins: 0, opened: false };
        return { coins: Number(data.bal ?? 0), opened: true };
      } catch {
        return { coins: null, opened: false };
      }
    },
    async redeem({ key, userId, coins }) {
      let res: Response;
      try {
        res = await f(`${base}/wallet/cardshop-redeem`, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ key, userId, coins }),
          signal: AbortSignal.timeout(5000),
        });
      } catch (e) {
        return { kind: 'unknown', reason: `连不上旺财：${(e as Error).message}` };
      }
      // 业务结果一律 HTTP 200；别的状态（403 secret 不对 / 路由没放行、404 还没上接口、5xx）都当"不知道"，保持 pending
      if (res.status !== 200) return { kind: 'unknown', reason: `旺财回 HTTP ${res.status}` };
      let data: RedeemBody;
      try { data = (await res.json()) as RedeemBody; } catch { return { kind: 'unknown', reason: '旺财回的不是 JSON' }; }
      if (data.ok === true) return { kind: 'ok', replay: data.replay === true, bal: num(data.bal) };
      // 只有旺财明说 retryable: false 才算终态拒绝、退信用点（CLAUDE.md 第 7 条）；没写 retryable 的也按"不知道"处理
      if (data.ok === false && data.retryable === false) return { kind: 'rejected', code: String(data.error ?? ''), error: rejectMessage(data) };
      if (data.ok === false) return { kind: 'unknown', reason: `旺财暂时处理不了：${String(data.error ?? '没写原因')}` };
      return { kind: 'unknown', reason: '旺财回的结果看不懂' };
    },
  };
}
