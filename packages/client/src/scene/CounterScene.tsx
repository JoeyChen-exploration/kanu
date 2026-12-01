// 柜台场景小样（2026-11-27 美术定稿：2.5D 分层）。打开方式：本机 http://localhost:5173/?demo=counter，不用登录，不连服务器，不改正式界面。
// 分层：底图（干净版）→ 窗口里的雨和霓虹 → 顾客 → 道具 → 灯光、蒸汽 → 桌上散卡 → 拿起来的卡。
// 2026-12-01 Joey：画面先固定，不跟着鼠标动（去掉视差和卡牌倾斜）；信用点放在左上角固定的铁皮牌上，不放收银机。
// 道具位置来自 npm run art:props 生成的 props.json（画面百分比）。所有光影统一按"上方暖黄灯泡 + 窗外青粉霓虹"打。
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { COUNTER } from '@kanu/shared/balance';
import layout from './props.json';
import './scene.css';

type PropId = 'cabinet' | 'sign' | 'note' | 'clipboard' | 'phone' | 'magnifier' | 'binder' | 'manual';
const P = layout.props as Record<PropId, { name: string; x: number; y: number; w: number; h: number }>;

/** 画面里的固定区域（百分比，按底图量的） */
const WINDOW = { x: 32.6, y: 31.6, w: 68.1 - 32.6, h: 68.5 - 31.6 };
const BULBS = [{ x: 25.1, y: 15.5 }, { x: 66.3, y: 16.2 }, { x: 75.2, y: 12.5 }];
/** 柜台交易区：窗台和前面那条台面（卡拖到这里 = 要卖给客人） */
const COUNTER_ZONE = { x: 33, y: 65.5, w: 35, h: 9.5 };
/** 台灯灯头 */
const LAMP = { x: 79.0, y: 53.5 };
/** 左边台面：散卡放这里 */
const LOOSE = [{ id: 'NEO-03', x: 21.5, y: 80.5, r: -12 }, { id: 'SEA-07', x: 26, y: 82.5, r: 7 }, { id: 'MEC-12', x: 30.5, y: 80.2, r: -3 }];


/** 柜台卡位（COUNTER.tableSlots 个，平均排在交易区里） */
const SLOTS = COUNTER.tableSlots;
const slotRect = (i: number, grow = 1) => {
  const cw = COUNTER_ZONE.w / SLOTS, w = cw * 0.9, h = COUNTER_ZONE.h;
  return { x: COUNTER_ZONE.x + i * cw + (cw - w * grow) / 2, y: COUNTER_ZONE.y - (h * (grow - 1)) / 2, w: w * grow, h: h * grow };
};
/** 左边台面的散卡位（画出来的样子是平放的，所以碰撞框只取下半截） */
const looseRect = (i: number) => ({ x: LOOSE[i]!.x, y: LOOSE[i]!.y, w: 5.2, h: 12.9 });
const looseHit = (i: number) => ({ x: LOOSE[i]!.x - 0.5, y: LOOSE[i]!.y + 4, w: 6.2, h: 9 });
/** 能接卡的道具 */
type DropProp = 'binder' | 'cabinet' | 'phone' | 'clipboard';
const DROP_PROPS: DropProp[] = ['binder', 'cabinet', 'phone', 'clipboard'];
const DROP_LABEL: Record<DropProp, string> = { binder: '收进卡册', cabinet: '放进珍藏柜', phone: '送评', clipboard: '查登记表' };
type Spot = { kind: 'loose' | 'counter'; i: number } | { kind: 'sold' | 'binder' | 'cabinet' | 'phone' };
type Target = { kind: 'loose' | 'counter'; i: number } | { kind: DropProp };
const targetLabel = (t: Target) => (t.kind === 'counter' ? '放到柜台上 = 要卖' : t.kind === 'loose' ? '放回台面' : DROP_LABEL[t.kind]);
/** 小样里的市场价（正式版从服务器拿） */
const MARKET: Record<string, number> = { 'NEO-03': 820, 'SEA-07': 1450, 'MEC-12': 600 };

const pct = (r: { x: number; y: number; w: number; h: number }): CSSProperties => ({ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` });

/** 窗口里的雨：canvas 粒子 */
function Rain() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const drops = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random(), v: 0.6 + Math.random() * 0.8, l: 0.02 + Math.random() * 0.03 }));
    const frame = () => {
      const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
      ctx.clearRect(0, 0, w, h);
      for (const d of drops) {
        d.y += d.v * 0.012;
        d.x -= 0.0012;
        if (d.y > 1) { d.y = -d.l; d.x = Math.random() * 1.1; }
        const g = ctx.createLinearGradient(0, d.y * h, 0, (d.y + d.l) * h);
        g.addColorStop(0, 'rgba(160,230,255,0)');
        g.addColorStop(1, d.x < 0.5 ? 'rgba(140,240,255,0.55)' : 'rgba(255,150,220,0.5)');
        ctx.strokeStyle = g;
        ctx.lineWidth = devicePixelRatio;
        ctx.beginPath();
        ctx.moveTo(d.x * w, d.y * h);
        ctx.lineTo((d.x - 0.004) * w, (d.y + d.l) * h);
        ctx.stroke();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="sc-rain" />;
}

export function CounterSceneDemo() {
  const stage = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<PropId | null>(null);
  const [lifted, setLifted] = useState<PropId | null>(null);
  const [open, setOpen] = useState(true);
  const [lamp, setLamp] = useState(true);
  const [ringing, setRinging] = useState(false);
  const [credits, setCredits] = useState(12480);
  const [toast, setToast] = useState('');
  /** 解锁状态（小样里用开关模拟） */
  const [unlocked, setUnlocked] = useState<Record<PropId, boolean>>({ cabinet: true, sign: true, note: false, clipboard: false, phone: true, magnifier: true, binder: true, manual: true });
  const [justPlaced, setJustPlaced] = useState<PropId | null>(null);
  /** 放大镜拿在手上：跟着鼠标 */
  const [loupe, setLoupe] = useState<{ x: number; y: number } | null>(null);
  /** 拿起来看的卡 → 推到窗台 */
  const [card, setCard] = useState<{ id: string; stage: 'up' | 'sill' } | null>(null);

  /**
   * 拖卡交易（2026-12-01 Joey）：卡都能拖，拖到柜台（窗台那一条）上 = 想卖给这位客人；
   * 柜台上的卡点一下选中再按按钮开价，拖回左边台面 = 拿回来。轻点散卡（没拖动）还是拿起来看。
   */
  /** 每张卡在哪：左边台面第几格、柜台第几格，或者已经卖掉 / 收进卡册 / 放进珍藏柜 / 寄去送评 */
  const [where, setWhere] = useState<Record<string, Spot>>(() => Object.fromEntries(LOOSE.map((c, i) => [c.id, { kind: 'loose', i }])));
  /** 柜台上每张卡的开价（默认市场价） */
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [step, setStep] = useState(50);
  /** 客人的反应：还价（counter）、嫌贵、耐心 */
  const [quote, setQuote] = useState<{ counter: number | null; line: string; patience: number }>({ counter: null, line: '有没有《霓虹街头》的 SR？', patience: 3 });
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; target: Target | null } | null>(null);

  const atCounter = (i: number) => Object.keys(where).find((id) => where[id]!.kind === 'counter' && (where[id] as { i: number }).i === i) ?? null;
  const atLoose = (i: number) => Object.keys(where).find((id) => where[id]!.kind === 'loose' && (where[id] as { i: number }).i === i) ?? null;
  const counterCards = Array.from({ length: SLOTS }, (_, i) => atCounter(i)).filter((x): x is string => !!x);

  /** 鼠标下面是哪个能放卡的地方（拖着的这张自己的格子不算） */
  const targetAt = (x: number, y: number, id: string): Target | null => {
    const inside = (r: { x: number; y: number; w: number; h: number }) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    for (let i = 0; i < SLOTS; i += 1) if (inside(slotRect(i, 1.2))) return { kind: 'counter', i };
    if (inside(COUNTER_ZONE)) {
      const free = Array.from({ length: SLOTS }, (_, i) => i).find((i) => !atCounter(i) || atCounter(i) === id);
      if (free !== undefined) return { kind: 'counter', i: free };
    }
    for (let i = 0; i < LOOSE.length; i += 1) if ((!atLoose(i) || atLoose(i) === id) && inside(looseHit(i))) return { kind: 'loose', i };
    for (const p of DROP_PROPS) if (unlocked[p] && inside(P[p])) return { kind: p };
    return null;
  };

  const startCardDrag = (e: RPointerEvent, id: string) => {
    e.preventDefault();
    const r = stage.current!.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const pos = (ev: { clientX: number; clientY: number }) => {
      const x = ((ev.clientX - r.left) / r.width) * 100, y = ((ev.clientY - r.top) / r.height) * 100;
      return { x, y, target: targetAt(x, y, id) };
    };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      moved = true;
      setDrag({ id, ...pos(ev) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (!moved) { if (where[id]?.kind === 'loose') setCard({ id, stage: 'up' }); return; }
      const t = pos(ev).target;
      if (t) dropOn(id, t);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** 松手放到哪里 */
  const dropOn = (id: string, t: Target) => {
    const from = where[id]!;
    if (t.kind === 'counter') {
      // 格子里已经有卡就和它换位置
      const other = atCounter(t.i);
      setWhere((w) => ({ ...w, [id]: t, ...(other && other !== id ? { [other]: from } : {}) }));
      if (from.kind !== 'counter') { setPrices((p) => ({ ...p, [id]: MARKET[id] ?? 500 })); say('放到柜台上：想把这张卖给客人'); }
      setQuote((q) => ({ ...q, counter: null }));
    } else if (t.kind === 'loose') {
      setWhere((w) => ({ ...w, [id]: t }));
      if (from.kind === 'counter') say('拿回来了');
    } else if (t.kind === 'clipboard') say(`查失窃登记表：「${id}」不在登记表上`);
    else {
      setWhere((w) => ({ ...w, [id]: { kind: t.kind as 'binder' | 'cabinet' | 'phone' } }));
      say(t.kind === 'binder' ? '收进卡册了' : t.kind === 'cabinet' ? '放进珍藏柜了' : '放进电话，准备寄去评级社送评');
    }
  };

  const total = counterCards.reduce((s, id) => s + (prices[id] ?? 0), 0);
  const quickTotal = counterCards.reduce((s, id) => s + Math.round((MARKET[id] ?? 500) * 0.95), 0);
  /** 客人心里的价（小样随便定：市场价 × 1.2）；正式版由服务器判 */
  const mindTotal = counterCards.reduce((s, id) => s + Math.round((MARKET[id] ?? 500) * 1.2), 0);
  const bump = (id: string, d: number) => setPrices((p) => ({ ...p, [id]: Math.max(10, (p[id] ?? 0) + d) }));
  const bumpAll = (f: (v: number, id: string) => number) => setPrices((p) => ({ ...p, ...Object.fromEntries(counterCards.map((id) => [id, Math.max(10, Math.round(f(p[id] ?? 0, id)))])) }));
  const finish = (paid: number) => {
    setWhere((w) => ({ ...w, ...Object.fromEntries(counterCards.map((id) => [id, { kind: 'sold' } as Spot])) }));
    setCredits((c) => c + paid);
    setQuote({ counter: null, line: '合作愉快！', patience: 3 });
    say(`成交！${counterCards.length} 张一共 ${paid.toLocaleString('zh-CN')} 信用点`);
  };
  const offer = () => {
    if (total <= mindTotal) return finish(total);
    const patience = quote.patience - 1;
    if (patience <= 0) { setWhere((w) => ({ ...w, ...Object.fromEntries(counterCards.map((id, i) => [id, { kind: 'loose', i } as Spot])) })); setQuote({ counter: null, line: '算了，太贵了。（客人走了）', patience: 3 }); say('客人嫌贵，走了'); return; }
    if (total <= mindTotal * 1.3) setQuote({ counter: mindTotal, line: `一共 ${mindTotal.toLocaleString('zh-CN')}，行就成交。`, patience });
    else setQuote({ counter: null, line: '这也太贵了吧……再便宜点。', patience });
  };

  const say = (t: string) => { setToast(t); window.setTimeout(() => setToast((x) => (x === t ? '' : x)), 1800); };
  const toggle = (id: PropId) => {
    const on = !unlocked[id];
    setUnlocked({ ...unlocked, [id]: on });
    if (on) { setJustPlaced(id); window.setTimeout(() => setJustPlaced(null), 700); }
  };

  /** 点道具："拿起来"一下，再做它的事 */
  const click = (id: PropId) => {
    if (id === 'magnifier') return;
    setLifted(id);
    window.setTimeout(() => setLifted(null), 380);
    if (id === 'sign') { setOpen(!open); say(open ? '翻到"打烊"：确认后进入下一天' : '开门营业'); }
    else if (id === 'phone') { setRinging(false); say('打开电话浮窗（评级社 · 批发商）'); }
    else if (id === 'cabinet') say('打开珍藏柜');
    else if (id === 'binder') say('打开卡册');
    else if (id === 'manual') say('打开假卡识别手册');
    else if (id === 'note') say('"最近话挺多啊，卡店老板。"');
    else if (id === 'clipboard') say('失窃登记表：把卡拖上来查');
  };

  const grabLoupe = (e: RPointerEvent) => {
    e.preventDefault();
    const r = stage.current!.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => setLoupe({ x: ((ev.clientX - r.left) / r.width) * 100, y: ((ev.clientY - r.top) / r.height) * 100 });
    at(e);
    const move = (ev: PointerEvent) => at(ev);
    const up = () => { setLoupe(null); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const order: PropId[] = ['cabinet', 'sign', 'note', 'clipboard', 'phone', 'binder', 'manual', 'magnifier'];

  return (
    <div className="sc-page">
      <div className="sc-stage" ref={stage}>
        <div className="sc-inner">
        {/* 底图 */}
        <div className="sc-layer" >
          <img className="sc-base" src="/art/scenes/counter.webp" alt="" draggable={false} />
        </div>
        {/* 窗口：雨、霓虹闪烁、顾客（裁在窗口里，底部被窗台挡住） */}
        <div className="sc-layer" >
          <div className="sc-window" style={pct(WINDOW)}>
            <Rain />
            <div className="sc-neon sc-neon-cyan" />
            <div className="sc-neon sc-neon-pink" />
          </div>
        </div>
        <div className="sc-layer" >
          <div className="sc-window sc-window-customer" style={pct(WINDOW)}>
            <div className="sc-customer"><div className="sc-customer-head" /><div className="sc-customer-body" /><span className="sc-bubble">{quote.line}</span></div>
          </div>
        </div>
        {/* 道具 */}
        <div className="sc-layer" >
          {order.map((id) => unlocked[id] && (
            <button key={id} type="button" aria-label={P[id].name} title={P[id].name}
              className={`sc-prop sc-prop-${id}${hover === id ? ' hover' : ''}${lifted === id ? ' lifted' : ''}${justPlaced === id ? ' placed' : ''}${id === 'phone' && ringing ? ' ringing' : ''}${id === 'magnifier' && loupe ? ' in-hand' : ''}${id === 'sign' && !open ? ' closed' : ''}`}
              style={pct(P[id])} onPointerEnter={() => setHover(id)} onPointerLeave={() => setHover(null)}
              onClick={() => click(id)} onPointerDown={id === 'magnifier' ? grabLoupe : undefined}>
              <img src={`/art/props/${id}.webp`} alt="" draggable={false} />
              {id === 'sign' && <span className="sc-sign-text">{open ? '营业中' : '打烊'}</span>}
            </button>
          ))}
        </div>
        {/* 灯光、蒸汽 */}
        <div className="sc-layer sc-fx">
          {BULBS.map((b, i) => <div key={i} className="sc-bulb" style={{ left: `${b.x}%`, top: `${b.y}%`, animationDelay: `${i * -1.3}s` }} />)}
          <div className={`sc-lamp-cone${lamp ? ' on' : ''}`} style={{ left: `${LAMP.x}%`, top: `${LAMP.y}%` }} />
          <div className="sc-steam" style={{ left: '20%', top: '30%' }}><i /><i /><i /></div>
        </div>
        <button type="button" className="sc-lamp-hit" style={{ left: `${LAMP.x - 2}%`, top: `${LAMP.y - 3}%` }} onClick={() => setLamp(!lamp)} title="台灯" aria-label="台灯" />
        {/* 拖卡的时候：所有能放卡的地方亮出黄色格子（柜台卡位、左边台面空位、卡册、珍藏柜、电话、登记表） */}
        <div className="sc-layer">
          {drag && Array.from({ length: SLOTS }, (_, i) => {
            const t = drag.target;
            return <div key={`c${i}`} className={`sc-slot${t?.kind === 'counter' && t.i === i ? ' over' : ''}`} style={pct(slotRect(i))} />;
          })}
          {drag && LOOSE.map((_, i) => (!atLoose(i) || atLoose(i) === drag.id) && (
            <div key={`l${i}`} className={`sc-slot sc-slot-loose${drag.target?.kind === 'loose' && drag.target.i === i ? ' over' : ''}`} style={{ ...pct(looseRect(i)), '--r': `${LOOSE[i]!.r}deg` } as CSSProperties} />
          ))}
          {drag && DROP_PROPS.map((p) => unlocked[p] && (
            <div key={p} className={`sc-slot sc-slot-prop${drag.target?.kind === p ? ' over' : ''}`} style={pct(P[p])}><span>{DROP_LABEL[p]}</span></div>
          ))}
          {/* 柜台上要卖的卡：平放在窗台的卡位上 */}
          {Array.from({ length: SLOTS }, (_, i) => atCounter(i)).map((id, i) => id && drag?.id !== id && (
            <button key={id} type="button" className="sc-on-counter" style={pct(slotRect(i))}
              onPointerDown={(e) => startCardDrag(e, id)} title="拖出柜台拿回来；拖到别的卡位换位置">
              <img src={`/art/cards/${id}.webp`} alt="" draggable={false} />
              <span className="sc-tag">{(prices[id] ?? 0).toLocaleString('zh-CN')}</span>
            </button>
          ))}
        </div>
        {/* 左边台面的散卡（真实卡面，代码叠）：轻点拿起来看，拖到柜台上表示要卖 */}
        <div className="sc-layer" >
          {LOOSE.map((c, i) => {
            const id = atLoose(i);
            if (!id || card?.id === id || drag?.id === id) return null;
            return (
              <button key={id} type="button" className="sc-loose" style={{ left: `${c.x}%`, top: `${c.y}%`, '--r': `${c.r}deg` } as CSSProperties}
                onPointerDown={(e) => startCardDrag(e, id)} title="轻点拿起来看；拖到柜台上要卖">
                <img src={`/art/cards/${id}.webp`} alt="" draggable={false} />
              </button>
            );
          })}
        </div>
        </div>
        {/* 拿起来看的卡：大大地浮在前面；"放到柜台上"推到窗台 */}
        {card && (
          <div className={`sc-held ${card.stage}`}>
            <div className="sc-held-card">
              <img src={`/art/cards/${card.id}.webp`} alt="" draggable={false} />
              <i className="sc-held-sheen" />
            </div>
            {card.stage === 'up' && (
              <div className="sc-held-actions">
                <button type="button" className="sc-btn" onClick={() => {
                  const id = card.id;
                  const free = Array.from({ length: SLOTS }, (_, i) => i).find((i) => !atCounter(i));
                  if (free === undefined) { say(`柜台最多摆 ${SLOTS} 张`); return; }
                  setCard({ ...card, stage: 'sill' });
                  window.setTimeout(() => { setCard(null); dropOn(id, { kind: 'counter', i: free }); }, 1000);
                }}>放到柜台上</button>
                <button type="button" className="sc-btn ghost" onClick={() => setCard(null)}>放回去</button>
              </div>
            )}
          </div>
        )}
        {/* 拖着的卡 */}
        {drag && (
          <div className={`sc-drag-card${drag.target ? ' over' : ''}`} style={{ left: `${drag.x}%`, top: `${drag.y}%` }}>
            <img src={`/art/cards/${drag.id}.webp`} alt="" draggable={false} />
            {drag.target && <span className="ghost-label">{targetLabel(drag.target)}</span>}
          </div>
        )}
        {/* 讲价面板：柜台上有卡就出现在右边。每张单独加减，也能整体加减；按"开价"一起报给客人 */}
        {counterCards.length > 0 && !drag && (
          // 讲价用的平板（2026-12-01 Joey）：深色边框带厚度，屏幕里的开价单可以上下滚动
          <div className="sc-price-panel sc-tablet">
            <i className="sc-tablet-cam" />
            <div className="sc-tablet-screen">
            <header><b>开价单</b><span className="sc-patience" title="客人的耐心">{'●'.repeat(quote.patience)}{'○'.repeat(3 - quote.patience)}</span></header>
            <ul>
              {counterCards.map((id) => {
                const p = prices[id] ?? 0, m = MARKET[id] ?? 500;
                return (
                  <li key={id}>
                    <img src={`/art/cards/${id}.webp`} alt="" />
                    <div className="sc-row-info"><span>{id}</span><small>市场价 {m.toLocaleString('zh-CN')}</small></div>
                    <div className="sc-stepper">
                      <button type="button" onClick={() => bump(id, -step)} aria-label="减价">−</button>
                      <b className={p > m * 1.2 ? 'high' : p <= m ? 'safe' : ''}>{p.toLocaleString('zh-CN')}</b>
                      <button type="button" onClick={() => bump(id, step)} aria-label="加价">+</button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="sc-all">
              <span>整体</span>
              <button type="button" onClick={() => bumpAll((v) => v - step)}>−{step}</button>
              <button type="button" onClick={() => bumpAll((v) => v + step)}>+{step}</button>
              <button type="button" onClick={() => bumpAll((v) => v * 0.9)}>−10%</button>
              <button type="button" onClick={() => bumpAll((v) => v * 1.1)}>+10%</button>
              <button type="button" onClick={() => bumpAll((_, id) => MARKET[id] ?? 500)}>按市场价</button>
            </div>
            <div className="sc-steps"><span>每次</span>{[10, 50, 100, 500].map((s) => <button key={s} type="button" className={s === step ? 'on' : ''} onClick={() => setStep(s)}>{s}</button>)}</div>
            <div className="sc-total"><span>合计 {counterCards.length} 张</span><b>{total.toLocaleString('zh-CN')}</b></div>
            {quote.counter !== null && <p className="sc-counter-offer">客人还价 <b>{quote.counter.toLocaleString('zh-CN')}</b></p>}
            <div className="sc-actions">
              <button type="button" className="sc-btn" onClick={offer}>开价 {total.toLocaleString('zh-CN')}</button>
              {quote.counter !== null && <button type="button" className="sc-btn" onClick={() => finish(quote.counter!)}>接受还价</button>}
              <button type="button" className="sc-btn ghost" onClick={() => finish(quickTotal)}>快速出售 {quickTotal.toLocaleString('zh-CN')}</button>
            </div>
            </div>
          </div>
        )}
        {/* 拿在手上的放大镜 */}
        {loupe && (
          <div className="sc-loupe-hand" style={{ left: `${loupe.x}%`, top: `${loupe.y}%` }}>
            <img src="/art/props/magnifier.webp" alt="" draggable={false} />
          </div>
        )}
        {/* 信用点：左上角固定的铁皮牌（醒目，不跟画面动） */}
        <div className="sc-credits" title="信用点">
          <span className="sc-credits-label">信用点</span>
          <b key={credits} className="sc-credits-value">{credits.toLocaleString('zh-CN')}</b>
        </div>
        {toast && <div className="sc-toast">{toast}</div>}
      </div>

      {/* 小样控制条：模拟解锁、来电 */}
      <div className="sc-controls">
        <b>柜台小样</b>
        {(['note', 'clipboard', 'phone', 'cabinet'] as PropId[]).map((id) => (
          <label key={id}><input type="checkbox" checked={unlocked[id]} onChange={() => toggle(id)} /> {P[id].name}</label>
        ))}
        <button type="button" onClick={() => setRinging(!ringing)}>{ringing ? '挂断' : '来电'}</button>
        <button type="button" onClick={() => setCredits((c) => c + 300)}>模拟进账 +300</button>
        <span className="sc-hint">悬停道具会浮起发光；按住放大镜拖动；轻点散卡拿起来看，拖到柜台上要卖；点台灯开关</span>
      </div>
    </div>
  );
}
