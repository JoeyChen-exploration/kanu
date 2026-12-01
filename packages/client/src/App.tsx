// 卡奴前端：登录 → 六个标签页（店铺、科技、进货、柜台、库存、图鉴）。
// 横屏游戏（2026-11-17 用户定，版式学旺财牌局）：横屏时标签在左侧栏竖排，方屏 / 竖屏退回顶栏 + 底部标签，见 style.css 末尾。
import { useEffect, useRef, useState } from 'react';
import type { ConfigResponse, MeResponse } from '@kanu/shared/types';
import { WRITE_EVENT, api } from './api.ts';
import { devLogin, insideDiscord, loginWithDiscord } from './discord.ts';
import { GameDayContext, fmt } from './Card.tsx';
import { Packs } from './pages/Packs.tsx';
import { Inventory } from './pages/Inventory.tsx';
import { Collection } from './pages/Collection.tsx';
import { Counter } from './pages/Counter.tsx';
import { Admin } from './pages/Admin.tsx';
import { Phone } from './Phone.tsx';
import { Booklet, bookletUnseen } from './Booklet.tsx';
import { QuestBar } from './QuestBar.tsx';
import { TechPage } from './TechTree.tsx';
import { RentPanel } from './RentPanel.tsx';
import { ExchangePanel } from './ExchangePanel.tsx';
import { FactionPanel } from './FactionPanel.tsx';
import { NewsPaper } from './NewsPaper.tsx';

type State =
  | { kind: 'loading'; text: string }
  | { kind: 'dev-login'; cfg: ConfigResponse }
  | { kind: 'ready'; me: MeResponse }
  | { kind: 'error'; text: string };

type Tab = 'shop' | 'tech' | 'packs' | 'counter' | 'inventory' | 'collection' | 'admin';
const TABS: Array<[Tab, string]> = [['shop', '店铺'], ['tech', '科技'], ['packs', '进货'], ['counter', '柜台'], ['inventory', '库存'], ['collection', '图鉴']];

export function App() {
  const [state, setState] = useState<State>({ kind: 'loading', text: '正在开店…' });
  const [tab, setTab] = useState<Tab>('shop');
  /** 新手手册：第一次进游戏自动打开，之后点顶栏 📖 */
  const [booklet, setBooklet] = useState(bookletUnseen);
  /** 电话（道具浮窗）：送评、以后订货 */
  const [phone, setPhone] = useState(false);
  /** 空间站日报（DESIGN 8.2） */
  const [paper, setPaper] = useState(false);
  const started = useRef(false);

  const loadMe = async () => setState({ kind: 'ready', me: await api<MeResponse>('/me') });
  // 资源栏跟着变：任何写操作成功后重新拿一次 /me（合并 300 毫秒内的多次写）
  useEffect(() => {
    let t = 0;
    const onWrite = () => { window.clearTimeout(t); t = window.setTimeout(() => { api<MeResponse>('/me').then((me) => setState((s) => (s.kind === 'ready' ? { kind: 'ready', me } : s))).catch(() => {}); }, 300); };
    window.addEventListener(WRITE_EVENT, onWrite);
    return () => { window.removeEventListener(WRITE_EVENT, onWrite); window.clearTimeout(t); };
  }, []);

  useEffect(() => {
    if (started.current) return; // StrictMode 下 effect 会跑两次，登录只做一次
    started.current = true;
    (async () => {
      const cfg = await api<ConfigResponse>('/config');
      if (cfg.disabled) return setState({ kind: 'error', text: '卡奴维护中，稍后再来' });
      if (insideDiscord()) {
        setState({ kind: 'loading', text: '正在用 Discord 登录…' });
        await loginWithDiscord(cfg);
        await loadMe();
      } else if (cfg.devAuth) {
        setState({ kind: 'dev-login', cfg });
      } else {
        setState({ kind: 'error', text: '请在 Discord 里打开卡奴' });
      }
    })().catch((e: Error) => setState({ kind: 'error', text: e.message || '出错了' }));
  }, []);

  if (state.kind === 'loading') return <main className="center">{state.text}</main>;
  if (state.kind === 'error') return <main className="center">{state.text}</main>;
  if (state.kind === 'dev-login') return <DevLogin onLogin={async (name) => { await devLogin(name); await loadMe(); }} />;

  const { me } = state;
  const patchMe = (p: Partial<MeResponse>) => setState({ kind: 'ready', me: { ...me, ...p } });

  return (
    <GameDayContext.Provider value={me.gameDay}>
    {/* 学旺财牌局：.app 占满整屏、是容器，.shell 按容器比例换版式（横屏左侧栏 + 右主画面；方屏 / 竖屏顶栏 + 底部标签；画中画只留信息） */}
    <div className="app">
    <div className="shell">
      <header className="topbar">
        <Avatar url={me.user.avatar} />
        <span className="topbar-name">{me.user.name}</span>
        <div className="topbar-tools">
          <button className="topbar-book" onClick={() => setBooklet(true)} aria-label="新手手册" title="新手手册">📖</button>
          <button className="topbar-book topbar-phone" onClick={() => setPhone(!phone)} aria-label="电话" title="电话">📞</button>
          <button className="topbar-book topbar-news" onClick={() => setPaper(!paper)} aria-label="日报" title="空间站日报">📰</button>
        </div>
        <ResourceBar me={me} onGo={(t) => setTab(t as Tab)} />
      </header>
      {booklet && <Booklet onClose={() => setBooklet(false)} />}
      {paper && <NewsPaper onClose={() => setPaper(false)} />}
      {phone && <Phone onClose={() => setPhone(false)} onChange={patchMe} />}
      <QuestBar onGo={(t) => setTab(t as Tab)} onChange={patchMe} />
      <main className="content">
        {tab === 'shop' && <Shop me={me} onChange={patchMe} onGo={(t) => setTab(t as Tab)} />}
        {tab === 'tech' && <TechPage onChange={patchMe} />}
        {tab === 'packs' && <Packs me={me} onChange={patchMe} />}
        {tab === 'counter' && <Counter credits={me.credits} onPhone={() => setPhone(true)} onChange={patchMe} onGo={(t) => setTab(t as Tab)} />}
        {tab === 'inventory' && <Inventory onChange={patchMe} />}
        {tab === 'collection' && <Collection />}
        {tab === 'admin' && me.isAdmin && <Admin />}
      </main>
      <nav className="tabs">
        {[...TABS, ...(me.isAdmin ? [['admin', '管理'] as [Tab, string]] : [])].map(([k, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); if (k === 'shop') loadMe().catch(() => {}); }}>{label}</button>
        ))}
      </nav>
    </div>
    </div>
    </GameDayContext.Provider>
  );
}

function DevTools({ onChange }: { onChange: (p: Partial<MeResponse>) => void }) {
  const [value, setValue] = useState('100000');
  const [msg, setMsg] = useState('');
  const save = async () => {
    try {
      const r = await api<{ credits: number }>('/dev/credits', { method: 'POST', body: { credits: Number(value) } });
      onChange({ credits: r.credits });
      setMsg(`已设为 ${fmt(r.credits)}`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <section className="devtools">
      <h2>测试工具 <small>只有测试账号看得到</small></h2>
      <label className="price-input">
        信用点设为
        <input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))} />
      </label>
      <button className="secondary" disabled={!value} onClick={save}>保存</button>
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}

/**
 * 资源栏（2026-12-01 Joey：信用点、蓝图等数字全部放到一起，方便查看）。横屏在左侧栏头像下面，竖屏在顶栏下面一排。
 * 点一格跳到相关的页面。
 */
function ResourceBar({ me, onGo }: { me: MeResponse; onGo: (tab: string) => void }) {
  const coins = me.wallet.coins === null ? '—' : !me.wallet.opened ? '未开户' : fmt(me.wallet.coins);
  const rent = me.rent.owned ? { v: '已买下', s: '不用交租', warn: false }
    : me.rent.arrears ? { v: fmt(me.rent.arrears.amount), s: '欠租！', warn: true }
      : me.rent.next ? { v: fmt(me.rent.next.amount), s: me.rent.next.day - me.gameDay <= 0 ? '今天打烊交' : `${me.rent.next.day - me.gameDay} 天后交`, warn: me.rent.next.day - me.gameDay <= 1 && me.credits < me.rent.next.amount }
        : null;
  const cell = (key: string, icon: string, label: string, value: string, tab: string, extra = '') => (
    <button key={key} type="button" className={`res res-${key}${extra}`} onClick={() => onGo(tab)} title={label}>
      <span className="res-icon" aria-hidden>{icon}</span><span className="res-label">{label}</span><b className="res-value">{value}</b>
    </button>
  );
  return (
    <div className="resbar">
      {cell('credits', '💰', '信用点', fmt(me.credits), 'shop')}
      {cell('blueprints', '📐', '蓝图', fmt(me.blueprints), 'tech')}
      {cell('coins', '🪙', '旺财金币', coins, 'shop')}
      {cell('rep', '⭐', '信誉', String(me.reputation), 'shop')}
      {cell('day', '📅', '营业', `第 ${me.gameDay} 天`, 'counter')}
      {cell('packs', '📦', '今天还能订', `${me.packsLeftToday} 包`, 'packs')}
      {rent && cell('rent', '🏷️', `摊位费 · ${rent.s}`, rent.v, 'shop', rent.warn ? ' warn' : '')}
    </div>
  );
}

function Shop({ me, onChange, onGo }: { me: MeResponse; onChange: (p: Partial<MeResponse>) => void; onGo: (tab: string) => void }) {
  return (
    <section className="page">
      <h1>你好，{me.user.name}</h1>
      <p className="hint">去"进货"开包，再到"柜台"把卡卖给顾客。不清楚规则就点 📖 看新手手册。</p>
      <RentPanel onChange={onChange} />
      <ExchangePanel onChange={onChange} />
      <FactionPanel onChange={onChange} />
      <button className="secondary shop-tech" onClick={() => onGo('tech')}>🔧 打开科技树：升级你的店</button>
      {me.devTools && <DevTools onChange={onChange} />}
    </section>
  );
}

// Activity 里不能直接请求外部域名（C-1）：Discord 头像走 Developer Portal 里的 URL Mapping
// `/discord-cdn` → `cdn.discordapp.com`。没配映射或加载失败就显示占位。
function Avatar({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return <div className="avatar placeholder" />;
  const src = insideDiscord() ? url.replace('https://cdn.discordapp.com', '/discord-cdn') : url;
  return <img className="avatar" src={src} alt="" onError={() => setBroken(true)} />;
}

function DevLogin({ onLogin }: { onLogin: (name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  return (
    <main className="center">
      <form
        className="dev-login"
        onSubmit={(e) => {
          e.preventDefault();
          onLogin(name).catch((x: Error) => setErr(x.message));
        }}
      >
        <p>本机开发登录</p>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="随便起个名字" maxLength={20} />
        <button type="submit" disabled={!name.trim()}>进店</button>
        {err && <p className="error">{err}</p>}
      </form>
    </main>
  );
}
