// 柜台场景小样（2026-11-27 美术定稿：2.5D 分层）。打开方式：本机 http://localhost:5173/?demo=counter，不用登录，不连服务器，不改正式界面。
// 分层：底图（干净版）→ 窗口里的雨和霓虹 → 顾客 → 道具 → 灯光、蒸汽 → 桌上散卡 → 拿起来的卡。
// 2026-12-01 Joey：画面先固定，不跟着鼠标动（去掉视差和卡牌倾斜）；信用点放在左上角固定的铁皮牌上，不放收银机。
// 道具位置来自 npm run art:props 生成的 props.json（画面百分比）。所有光影统一按"上方暖黄灯泡 + 窗外青粉霓虹"打。
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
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
  const [onCounter, setOnCounter] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; from: 'loose' | 'counter'; x: number; y: number; over: boolean } | null>(null);

  const startCardDrag = (e: RPointerEvent, id: string, from: 'loose' | 'counter') => {
    e.preventDefault();
    const r = stage.current!.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const pos = (ev: { clientX: number; clientY: number }) => {
      const x = ((ev.clientX - r.left) / r.width) * 100, y = ((ev.clientY - r.top) / r.height) * 100;
      return { x, y, over: x >= COUNTER_ZONE.x && x <= COUNTER_ZONE.x + COUNTER_ZONE.w && y >= COUNTER_ZONE.y && y <= COUNTER_ZONE.y + COUNTER_ZONE.h };
    };
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      moved = true;
      setDrag({ id, from, ...pos(ev) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (!moved) { if (from === 'loose') setCard({ id, stage: 'up' }); else setSelected(id); return; }
      const { over } = pos(ev);
      if (over && from === 'loose') { setOnCounter((xs) => [...xs, id]); setSelected(id); say('放到柜台上：想把这张卖给客人'); }
      else if (!over && from === 'counter') { setOnCounter((xs) => xs.filter((x) => x !== id)); setSelected((s) => (s === id ? null : s)); say('拿回来了'); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const sell = (id: string, price: number) => {
    setOnCounter((xs) => xs.filter((x) => x !== id));
    setSelected(null);
    setSold((xs) => [...xs, id]);
    setCredits((c) => c + price);
    say(`成交！卖了 ${price.toLocaleString('zh-CN')} 信用点`);
  };
  const [sold, setSold] = useState<string[]>([]);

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
            <div className="sc-customer"><div className="sc-customer-head" /><div className="sc-customer-body" /><span className="sc-bubble">有没有《霓虹街头》的 SR？</span></div>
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
        {/* 柜台交易区：拖卡的时候亮起来 */}
        <div className="sc-layer">
          <div className={`sc-counter-zone${drag ? ' active' : ''}${drag?.over ? ' over' : ''}`} style={pct(COUNTER_ZONE)}>
            {drag && <span>{drag.from === 'loose' ? '放到柜台上 = 想卖给客人' : '拖出去 = 拿回来'}</span>}
          </div>
          {/* 柜台上要卖的卡：平放在窗台上 */}
          {onCounter.map((id, i) => drag?.id !== id && (
            <button key={id} type="button" className={`sc-on-counter${selected === id ? ' on' : ''}`}
              style={{ left: `${COUNTER_ZONE.x + 6 + i * 7}%`, top: `${COUNTER_ZONE.y + 0.5}%` }}
              onPointerDown={(e) => startCardDrag(e, id, 'counter')} title="点一下选中；拖出柜台拿回来">
              <img src={`/art/cards/${id}.webp`} alt="" draggable={false} />
            </button>
          ))}
        </div>
        {/* 左边台面的散卡（真实卡面，代码叠）：轻点拿起来看，拖到柜台上表示要卖 */}
        <div className="sc-layer" >
          {LOOSE.map((c) => card?.id !== c.id && drag?.id !== c.id && !onCounter.includes(c.id) && !sold.includes(c.id) && (
            <button key={c.id} type="button" className="sc-loose" style={{ left: `${c.x}%`, top: `${c.y}%`, '--r': `${c.r}deg` } as CSSProperties}
              onPointerDown={(e) => startCardDrag(e, c.id, 'loose')} title="轻点拿起来看；拖到柜台上要卖">
              <img src={`/art/cards/${c.id}.webp`} alt="" draggable={false} />
            </button>
          ))}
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
                <button type="button" className="sc-btn" onClick={() => { const id = card.id; setCard({ ...card, stage: 'sill' }); window.setTimeout(() => { setCard(null); setOnCounter((xs) => [...xs, id]); setSelected(id); }, 1000); say('放到柜台上：想把这张卖给客人'); }}>放到柜台上</button>
                <button type="button" className="sc-btn ghost" onClick={() => setCard(null)}>放回去</button>
              </div>
            )}
          </div>
        )}
        {/* 拖着的卡 */}
        {drag && (
          <div className={`sc-drag-card${drag.over ? ' over' : ''}`} style={{ left: `${drag.x}%`, top: `${drag.y}%` }}>
            <img src={`/art/cards/${drag.id}.webp`} alt="" draggable={false} />
          </div>
        )}
        {/* 选中柜台上的卡：开价按钮（铁皮按钮，结果靠按钮确认） */}
        {selected && onCounter.includes(selected) && !drag && (
          <div className="sc-offer" style={{ left: `${COUNTER_ZONE.x + COUNTER_ZONE.w / 2}%`, top: `${COUNTER_ZONE.y + COUNTER_ZONE.h + 1}%` }}>
            <span>卖给这位客人</span>
            <button type="button" className="sc-btn" onClick={() => sell(selected, 1200)}>开价 1,200</button>
            <button type="button" className="sc-btn" onClick={() => sell(selected, 900)}>快速出售 900</button>
            <button type="button" className="sc-btn ghost" onClick={() => { setOnCounter((xs) => xs.filter((x) => x !== selected)); setSelected(null); }}>拿回来</button>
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
