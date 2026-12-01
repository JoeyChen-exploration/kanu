// 柜台场景外框（2026-12-01 接进正式柜台页）：底图 + 窗口里的雨和霓虹 + 窗口里的客人 + 道具 + 灯光蒸汽 + 信用点牌。
// 只管画，不管逻辑：道具点了做什么、哪些能接卡（data-drop）、拖卡时哪些亮黄格子，都由柜台页传进来。
// 坐标都是画面百分比（底图 1920 × 1080；道具位置来自 npm run art:props 生成的 props.json）。
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { COUNTER } from '@kanu/shared/balance';
import layout from './props.json';
import './scene.css';
import './live.css';

export type PropId = 'cabinet' | 'sign' | 'note' | 'clipboard' | 'phone' | 'magnifier' | 'binder' | 'manual';
export const PROP_RECT = layout.props as Record<PropId, { name: string; x: number; y: number; w: number; h: number }>;
export type Rect = { x: number; y: number; w: number; h: number };

/** 画面里的固定区域（百分比，按底图量的） */
export const WINDOW: Rect = { x: 32.6, y: 31.6, w: 68.1 - 32.6, h: 68.5 - 31.6 };
const BULBS = [{ x: 25.1, y: 15.5 }, { x: 66.3, y: 16.2 }, { x: 75.2, y: 12.5 }];
const LAMP = { x: 79.0, y: 53.5 };
/** 柜台交易区：窗台和前面那条台面 */
export const COUNTER_ZONE: Rect = { x: 33, y: 65.5, w: 35, h: 9.5 };
/** 柜台卡位（COUNTER.tableSlots 个） */
export const SLOTS = COUNTER.tableSlots;
export const slotRect = (i: number): Rect => {
  const cw = COUNTER_ZONE.w / SLOTS, w = cw * 0.9;
  return { x: COUNTER_ZONE.x + i * cw + (cw - w) / 2, y: COUNTER_ZONE.y, w, h: COUNTER_ZONE.h };
};
/** 左边台面：桌上的散卡放这几个位置 */
export const DESK = [{ x: 21.5, y: 80.5, r: -12 }, { x: 26, y: 82.5, r: 7 }, { x: 30.5, y: 80.2, r: -3 }, { x: 16.5, y: 79.5, r: 5 }];
/** 左边纸箱（底图里的）：没拆的卡包在这里 */
export const BOXES: Rect = { x: 9, y: 52, w: 13, h: 15 };

export const pct = (r: Rect): CSSProperties => ({ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` });

/** 窗口里的雨：canvas 粒子 */
function Rain() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const drops = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), v: 0.6 + Math.random() * 0.8, l: 0.02 + Math.random() * 0.03 }));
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

export interface PropSpec {
  show: boolean;
  onClick?: () => void;
  /** 能接卡：拖卡时这个道具的 data-drop */
  drop?: string;
  /** 拖卡时亮黄框，框下面写的字 */
  dropLabel?: string;
  /** 额外的事件（放大镜的拖动） */
  handlers?: Record<string, unknown>;
  extraClass?: string;
  /** 翻牌上的字 */
  text?: string;
}

const ORDER: PropId[] = ['cabinet', 'sign', 'note', 'clipboard', 'phone', 'binder', 'manual', 'magnifier'];

export function SceneFrame({ credits, customer, props, dragging, dragZone, children, overlay, toast }: {
  credits: number;
  /** 窗口里的客人（头像、台词气泡）；null 是窗口空着 */
  customer: ReactNode | null;
  props: Partial<Record<PropId, PropSpec>>;
  /** 正在拖卡：能接卡的道具亮黄框 */
  dragging: boolean;
  dragZone: string | null;
  /** 场景里的东西（柜台卡位、桌上散卡、纸箱……），坐标是画面百分比 */
  children?: ReactNode;
  /** 盖在场景上的界面（平板、提示），不跟画面坐标 */
  overlay?: ReactNode;
  toast?: string;
}) {
  return (
    <div className="sc-stage sc-live" data-drop="back">
      <div className="sc-inner">
        <div className="sc-layer"><img className="sc-base" src="/art/scenes/counter.webp" alt="" draggable={false} /></div>
        <div className="sc-layer">
          <div className="sc-window" style={pct(WINDOW)}>
            <Rain />
            <div className="sc-neon sc-neon-cyan" />
            <div className="sc-neon sc-neon-pink" />
          </div>
        </div>
        <div className="sc-layer">
          <div className="sc-window sc-window-customer" style={pct(WINDOW)}>{customer}</div>
        </div>
        <div className="sc-layer">
          {ORDER.map((id) => {
            const p = props[id];
            if (!p?.show) return null;
            const lit = dragging && p.drop;
            return (
              <button key={id} type="button" aria-label={PROP_RECT[id].name} title={PROP_RECT[id].name}
                className={`sc-prop sc-prop-${id}${p.extraClass ? ` ${p.extraClass}` : ''}${lit ? ' drop-lit' : ''}${lit && dragZone === p.drop ? ' drop-over' : ''}`}
                style={pct(PROP_RECT[id])} data-drop={p.drop} onClick={p.onClick} {...p.handlers}>
                <img src={`/art/props/${id}.webp`} alt="" draggable={false} />
                {p.text && <span className="sc-sign-text">{p.text}</span>}
                {lit && p.dropLabel && <span className="sc-drop-label">{p.dropLabel}</span>}
              </button>
            );
          })}
        </div>
        <div className="sc-layer sc-fx">
          {BULBS.map((b, i) => <div key={i} className="sc-bulb" style={{ left: `${b.x}%`, top: `${b.y}%`, animationDelay: `${i * -1.3}s` }} />)}
          <div className="sc-lamp-cone on" style={{ left: `${LAMP.x}%`, top: `${LAMP.y}%` }} />
          <div className="sc-steam" style={{ left: '20%', top: '30%' }}><i /><i /><i /></div>
        </div>
        <div className="sc-layer sc-things">{children}</div>
      </div>
      <div className="sc-credits" title="信用点">
        <span className="sc-credits-label">信用点</span>
        <b key={credits} className="sc-credits-value">{credits.toLocaleString('zh-CN')}</b>
      </div>
      {overlay}
      {toast && <div className="sc-toast sc-toast-live">{toast}</div>}
    </div>
  );
}
