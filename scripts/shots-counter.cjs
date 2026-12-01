// 柜台场景小样录屏 + 截图：npm run shots:counter（先 npm run dev）。
// 借旺财牌局的 playwright-core + Chromium（只读），录像和截图存到 .scratch/counter-demo/（不进 git）。
const path = require('path');
// 录像要的 ffmpeg 版本和本机装的不一样：从 D 盘 .scratch/pw/ 找（把 ffmpeg-1011 复制成 ffmpeg-1010 放那里），不往 C 盘装东西
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(__dirname, '..', '.scratch', 'pw');
const fs = require('fs');
const { chromium } = require(path.resolve(__dirname, '../../wangcai-cards/node_modules/playwright-core'));

const OUT = path.join(__dirname, '..', '.scratch', 'counter-demo');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const exe = path.join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1243', 'chrome-win64', 'chrome.exe');
  const browser = await chromium.launch({ executablePath: exe });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 780 }, recordVideo: { dir: OUT, size: { width: 1280, height: 780 } } });
  const page = await ctx.newPage();
  await page.goto('http://localhost:5173/?demo=counter');
  await page.waitForSelector('.sc-prop-phone img');
  await page.waitForTimeout(1500);
  const stage = await page.locator('.sc-stage').boundingBox();
  const at = (x, y) => ({ x: stage.x + (stage.width * x) / 100, y: stage.y + (stage.height * y) / 100 });
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const glide = async (from, to, steps = 25) => { await page.mouse.move(at(...from).x, at(...from).y); await page.mouse.move(at(...to).x, at(...to).y, { steps }); };

  await shot('01-底图和道具');
  // 悬停每样道具
  for (const id of ['cabinet', 'sign', 'phone', 'magnifier', 'binder', 'manual']) {
    const b = await page.locator(`.sc-prop-${id}`).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
    await page.waitForTimeout(700);
    if (id === 'phone') await shot('03-悬停座机');
  }
  // 点翻牌：打烊
  await page.locator('.sc-prop-sign').click();
  await page.waitForTimeout(700);
  await shot('04-翻牌打烊');
  await page.locator('.sc-prop-sign').click({ force: true }); // 悬停时道具在轻轻晃，playwright 的"静止"检查过不了
  // 解锁纸条、登记表夹板："放上去"
  await page.getByLabel('纸条').check();
  await page.waitForTimeout(250);
  await shot('05-纸条放上去');
  await page.getByLabel('失窃登记表夹板').check();
  await page.waitForTimeout(900);
  // 来电
  await page.getByRole('button', { name: '来电' }).click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: '挂断' }).click();
  // 放大镜：按住拖到散卡上
  const m = await page.locator('.sc-prop-magnifier').boundingBox();
  await page.mouse.move(m.x + m.width * 0.7, m.y + m.height / 2);
  await page.mouse.down();
  await page.mouse.move(at(18, 78).x, at(18, 78).y, { steps: 30 });
  await page.waitForTimeout(300);
  await shot('06-拿着放大镜');
  await page.mouse.up();
  // 轻点散卡：拿起来看；再放回去
  await page.locator('.sc-loose').nth(1).click();
  await page.waitForTimeout(600);
  await shot('07-卡拿起来');
  await page.getByRole('button', { name: '放回去' }).click();
  await page.waitForTimeout(300);
  // 拖卡交易：散卡拖到柜台上 = 想卖给客人，再按开价
  const dragTo = async (x, y, name) => {
    const c = await page.locator('.sc-loose').first().boundingBox();
    await page.mouse.move(c.x + c.width / 2, c.y + c.height * 0.7);
    await page.mouse.down();
    await page.mouse.move(at(x, y).x, at(x, y).y, { steps: 30 });
    await page.waitForTimeout(250);
    if (name) await shot(name);
    await page.mouse.up();
    await page.waitForTimeout(400);
  };
  await dragTo(40, 70, '08-拖卡时的黄色格子');
  await dragTo(49, 70);
  await shot('08b-开价单');
  // 整体 +10%、单张加价，开价；客人还价就接受
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: '+10%' }).click();
  await page.locator('.sc-stepper button[aria-label="加价"]').first().click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: /^开价/ }).click();
  await page.waitForTimeout(500);
  await shot('08c-客人还价');
  const accept = page.getByRole('button', { name: '接受还价' });
  if (await accept.count()) await accept.click();
  else if (await page.getByRole('button', { name: /^开价/ }).count()) await page.getByRole('button', { name: /^开价/ }).click();
  await page.waitForTimeout(800);
  // 信用点进账、台灯开关
  await page.getByRole('button', { name: '模拟进账 +300' }).click();
  await page.waitForTimeout(150);
  await shot('10-信用点进账');
  await page.getByRole('button', { name: '模拟进账 +300' }).click();
  await page.locator('.sc-lamp-hit').click();
  await page.waitForTimeout(800);
  await shot('09-台灯关');
  await page.locator('.sc-lamp-hit').click();
  await page.waitForTimeout(1500);

  const video = page.video();
  await ctx.close();
  const file = await video.path();
  const named = path.join(OUT, '柜台小样.webm');
  fs.renameSync(file, named);
  await browser.close();
  console.log(`录像：${named}\n截图：${OUT}`);
})().catch((e) => { console.error(e); process.exit(1); });
