// 正式柜台页（场景版）走一遍交易：npm run shots:counter-live（先 npm run dev）。
// 测试账号登录 → 柜台 → 点卡册 → 打开一本 → 把符合的卡拖到柜台上 → 平板整体 +10% → 开价。截图存 .scratch/counter-live/。
const path = require('path');
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(__dirname, '..', '.scratch', 'pw');
const fs = require('fs');
const { chromium } = require(path.resolve(__dirname, '../../wangcai-cards/node_modules/playwright-core'));

const OUT = path.join(__dirname, '..', '.scratch', 'counter-live');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const exe = path.join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1243', 'chrome-win64', 'chrome.exe');
  const browser = await chromium.launch({ executablePath: exe });
  // VIEWPORT=2560x1100 可以测大屏整体放大（ui-zoom.ts）
  const [W, H] = (process.env.VIEWPORT || '1280x720').split('x').map(Number);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: Math.min(W, 1920), height: Math.round(Math.min(W, 1920) * H / W) } } });
  const page = await ctx.newPage();
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  await page.goto('http://localhost:5173/');
  await page.fill('.dev-login input', 'layout-check');
  await page.click('.dev-login button');
  await page.waitForSelector('.tabs button');
  const close = page.locator('.float-window.booklet button[aria-label="关闭"]');
  if (await close.count()) await close.click();
  // 任务栏收起来，让场景大一点
  const quest = page.locator('.quest-bar.open .quest-head');
  if (await quest.count()) await quest.first().click();
  await page.getByRole('button', { name: '柜台', exact: true }).click();
  await page.waitForSelector('.sc-live');
  await page.waitForTimeout(1200);
  await shot('01-柜台');

  // 普通客人才有卡册：送货员 / 卡贩 / 主播就请走，直到来一位要卡的
  for (let i = 0; i < 12; i += 1) {
    if (await page.locator('.sc-tablet-hint', { hasText: '卡册' }).count()) break;
    const leave = page.getByRole('button', { name: /请他离开|拒收/ });
    if (!(await leave.count())) break;
    await leave.first().click();
    await page.waitForTimeout(700);
  }
  await shot('02-要卡的客人');
  await page.locator('.sc-prop-binder').click();
  await page.waitForTimeout(500);
  await page.locator('.float-window .binder-item').first().click();
  await page.waitForTimeout(800);
  await shot('03-卡册打开');
  const card = page.locator('.float-window .binder-page .cell.match').first();
  if (await card.count()) {
    const b = await card.boundingBox();
    const zone = await page.locator('.sc-counter-drop').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(zone.x + zone.width * 0.3, zone.y + zone.height / 2, { steps: 25 });
    await page.waitForTimeout(250);
    await shot('04-拖卡黄色格子');
    await page.mouse.up();
    await page.waitForTimeout(500);
    // 关掉卡册浮窗
    while (await page.locator('.float-window button[aria-label="关闭"]').count()) { await page.locator('.float-window button[aria-label="关闭"]').first().click(); await page.waitForTimeout(150); }
    await page.waitForTimeout(300);
    await shot('05-平板讲价');
    await page.getByRole('button', { name: '+10%' }).click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: /^开价/ }).click();
    await page.waitForTimeout(900);
    await shot('06-开价结果');
  } else {
    console.log('卡册里没有符合的卡');
  }
  const video = page.video();
  await ctx.close();
  fs.renameSync(await video.path(), path.join(OUT, '柜台场景.webm'));
  await browser.close();
  console.log(`截图和录像：${OUT}`);
})().catch((e) => { console.error(e); process.exit(1); });
