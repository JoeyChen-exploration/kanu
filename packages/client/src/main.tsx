import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { CounterSceneDemo } from './scene/CounterScene.tsx';
import { installSafeArea } from './safe-area.ts';
import './style.css';

installSafeArea();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* 柜台场景小样（2026-11-27）：?demo=counter，不登录、不连服务器 */}
    {new URLSearchParams(location.search).get('demo') === 'counter' ? <CounterSceneDemo /> : <App />}
  </StrictMode>,
);
