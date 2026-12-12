# 卡奴：软件需求规格说明（SRS）

> 版本 2026-11-17（同步 DESIGN：真伪鉴定和品相评级两条线、新数值、每周兑换上限、软赛季和卡永久保留）。游戏规则和数值以 [DESIGN.md](DESIGN.md) 为准，本文件只规定**怎么实现**。
> 需求编号形如 `FR-PACK-3`；标 **MVP** 的是第一阶段必须做的，其余按 DESIGN 第 12 节的阶段逐步实现。

## 1. 引言

### 1.1 目的

本文件给开发者（包括 Claude Code）一个可以直接动手的规格：系统由哪几部分组成、每部分要做什么、它们之间怎么通信、什么算做完。

### 1.2 范围

《卡奴》由三部分组成：

1. **卡奴 Activity**：在 Discord 里打开的网页小程序（Discord Activity），玩家所有操作都在这里完成。
2. **卡奴服务器**：Activity 的后端，持有全部游戏状态和规则，负责 Discord 登录、定时任务、频道通知。
3. **旺财钱包的一个新接口**：在现有 oceania-bot（旺财）里加 `POST /wallet/cardshop-redeem`，让信用点能兑成服务器金币。

不在范围内：旺财的其他功能、旺财牌局、付费内容。

### 1.3 术语

| 术语 | 含义 |
| --- | --- |
| Activity | Discord 的嵌入式网页应用，在 iframe 里运行，通过 Embedded App SDK 和 Discord 通信 |
| URL Mapping | Developer Portal 里的代理映射。Activity 只能访问 `https://<client_id>.discordsays.com/...`，由 Discord 代理到映射的目标地址 |
| 旺财 | 服务器现有的 oceania-bot，唯一能写金币钱包的程序 |
| 信用点 | 卡奴游戏内货币，跨赛季保留（软赛季） |
| 金币 | 服务器全局货币，存在旺财钱包 |
| 悉尼日 | 按 Australia/Sydney 时区的日历日；现在只用于金币兑换的每周上限等现实时间口径 |
| 营业日 | 玩家自己推进的游戏天：当天的顾客（8–12 位，一位一位进门）接待完就打烊进入下一天（2026-11-17 改）。限购、房租都按营业日算 |
| 幂等 key | 每次写操作带的唯一字符串，同一个 key 重复请求只生效一次 |

### 1.4 参考

- [DESIGN.md](DESIGN.md)：游戏设计
- Discord 文档：[Activities 概览](https://docs.discord.com/developers/activities/overview)、[Building an Activity](https://docs.discord.com/developers/activities/building-an-activity)、[How Activities Work](https://docs.discord.com/developers/activities/how-activities-work)
- 官方模板：[discord/getting-started-activity](https://github.com/discord/getting-started-activity)、[embedded-app-sdk-examples / discord-activity-starter](https://github.com/discord/embedded-app-sdk-examples/tree/main/discord-activity-starter)
- oceania-bot：`src/wallet-core.js`、`src/control-server.js`（`handleWallet`）、`docs/CODE-MAP.md`
- 旺财牌局客户端仓库：已经跑通 Activity 登录、隧道部署和钱包对接，开工前先读一遍，能抄就抄

## 2. 总体描述

### 2.1 系统结构

```mermaid
flowchart LR
    subgraph Discord
        U[玩家的 Discord 客户端<br/>桌面 / 网页 / 手机]
        P[Discord 代理<br/>client_id.discordsays.com]
    end
    subgraph 同一台服务器
        T[cloudflared 隧道]
        S[卡奴服务器<br/>Node.js + SQLite]
        W[旺财 oceania-bot<br/>control-server 127.0.0.1]
    end
    U -- iframe 加载 Activity --> P
    P -- URL Mapping 根路径 --> T --> S
    S -- /wallet/* Bearer secret --> W
    S -- Bot REST：频道播报、私信 --> DAPI[Discord API]
    S -- OAuth2 换 token --> DAPI
```

- 玩家在 Discord 里启动 Activity，Discord 在 iframe 里加载卡奴前端。前端的所有请求都发往同源的相对路径（`/api/...`），由 Discord 代理转到卡奴服务器。
- 卡奴服务器和旺财部署在同一台机器上。旺财的 control-server 只监听 127.0.0.1，卡奴服务器用 Bearer secret 调它的 `/wallet/*`。
- Activity 自己不能在频道里发消息。开包播报、日报、催租私信都由卡奴服务器用**同一个 Discord 应用的 Bot token** 走 REST API 发送，不需要常驻 Gateway 连接。

### 2.2 用户类型

| 用户 | 能做什么 |
| --- | --- |
| 玩家 | 服务器成员，在 Activity 里玩全部内容 |
| 管理员 | 白名单里的 Discord 用户或持有指定身份组的人，可以用管理页发卡、改数值、发新闻、开关赛季、查日志 |

### 2.3 运行环境

- 客户端：Discord 桌面版、网页版、iOS、Android 里的 Activity iframe。**横屏是主要场景**（2026-11-17 改，版式学旺财牌局）：手机横屏约 844 × 390、电脑 16:9；方屏 / 竖屏（最窄 360 px）和画中画（高 ≤ 300）各有一套退路。进游戏时用 SDK `setOrientationLockState` 请 Discord 锁横屏，锁不上照常能玩。
- 服务器：和旺财同一台 Linux 机器，Node.js 22，pm2 管理进程（旺财已经在用 `ecosystem.config.cjs`），cloudflared 隧道对外。

### 2.4 约束

- **C-1** 前端只能访问 URL Mapping 里配置过的地址。卡面图、字体等静态资源全部由卡奴服务器自己提供，不引用外部 CDN；确实要用外部服务时，先在 Developer Portal 加映射，并在前端调用 SDK 的 `patchUrlMappings`。
- **C-2** 金币只能由旺财写。卡奴不直接读写 `wallet.json`，只通过 `/wallet/*` 接口。
- **C-3** 游戏里的"每天"按营业日（玩家打烊推进）；只有和旺财钱包有关的现实时间口径（金币兑换的每周上限）按悉尼时间。
- **C-4** 游戏数值全部集中在 `packages/shared/src/balance.ts`，服务器、模拟脚本、前端展示共用同一份，不在别处写死。

### 2.5 假设

- 玩家已经在旺财开户（进服满 3 天自动开户）才能兑换金币；没开户的玩家可以正常玩，只是兑换时会被拒绝。
- 同时在线玩家不超过 200 人，单进程 + SQLite 足够。

## 3. 技术选型与仓库结构

| 部分 | 选型 | 理由 |
| --- | --- | --- |
| 语言 | TypeScript | 前后端和数值配置共用类型 |
| 前端 | Vite + React，`@discord/embedded-app-sdk` | 官方模板就是 Vite；React 方便做卡牌、柜台这类组件 |
| 后端 | Node.js 22 + Fastify（或 Express） | 和旺财同一个运行时，方便同一个人维护 |
| 数据库 | SQLite，用 better-sqlite3 | 同步 API，事务写起来简单，单机足够；文件好备份 |
| 测试 | Vitest | 纯逻辑单元测试 + 接口测试 |
| 部署 | pm2 + cloudflared 隧道 | 沿用旺财和旺财牌局现有的部署方式 |

```
kanu/
├── CLAUDE.md
├── docs/
│   ├── DESIGN.md
│   └── SRS.md
├── package.json            # npm workspaces
├── packages/
│   ├── shared/src/
│   │   ├── balance.ts      # 全部数值（DESIGN 里的每张表都在这里）
│   │   └── types.ts        # 前后端共用的类型、接口的请求和响应
│   ├── server/src/
│   │   ├── index.ts        # 启动、路由注册
│   │   ├── auth/           # OAuth2 换 token、会话
│   │   ├── game/           # 纯函数游戏逻辑：开包、鉴定、顾客、租金……不碰数据库和时钟
│   │   ├── db/             # 建表、迁移、查询
│   │   ├── routes/         # HTTP 接口，只做参数校验 + 调 game + 写库
│   │   ├── jobs/           # 定时任务
│   │   ├── wallet/         # 调旺财 /wallet/* 的客户端
│   │   └── notify/         # Bot REST：频道播报、私信
│   └── client/src/
│       ├── discord.ts      # SDK 初始化、登录
│       ├── api.ts          # 调 /api 的封装，自动带会话和幂等 key
│       └── pages/          # 店铺、开包、库存、柜台、兑换、管理
├── scripts/
│   └── sim.ts              # 经济模拟（DESIGN 9.5）
└── data/                   # SQLite 文件、备份（不进 git）
```

`game/` 学旺财 `wallet-core.js` 的写法：纯函数，输入当前状态、随机数源和时间，输出新状态和事件。这样单元测试和模拟脚本都能直接调用，不需要起服务器。

## 4. 功能需求

### 4.1 登录与账户（AUTH）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-AUTH-1 | 前端启动时调用 `discordSdk.ready()`，再用 `commands.authorize`（scope 至少 `identify`、`guilds`）拿到授权码 | MVP |
| FR-AUTH-2 | 前端把授权码发给 `POST /api/auth/token`；服务器用 client secret 向 Discord 换 access token，再用 access token 调 `GET /users/@me` 确认用户身份 | MVP |
| FR-AUTH-3 | 服务器签发自己的会话 token（HMAC 签名，24 小时有效），连同 access token 返回；前端用 access token 调 `commands.authenticate`，之后所有 `/api` 请求带 `Authorization: Bearer <会话 token>` | MVP |
| FR-AUTH-4 | 服务器**只认会话 token 里的用户 id**，不接受请求体里传来的用户 id | MVP |
| FR-AUTH-5 | 第一次登录自动建档：开局 1,500 信用点，信誉 50，摊位费从第 1 周算起 | MVP |
| FR-AUTH-6 | 只允许本服务器（`GUILD_ID`）的成员进入；别的服务器启动 Activity 时显示提示页 | MVP |
| FR-AUTH-7 | 店铺首页同时显示信用点和旺财金币余额（调 `GET /wallet/<discordId>`，失败时显示"金币暂时查不到"，不影响游戏） | MVP |

### 4.2 进卡（PACK）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-PACK-1 | 开正规卡包：扣 300 信用点，按 DESIGN 4 的概率表生成 5 张卡，按 3.4 随机外层风格，按 5.2 的分布随机真实品相（含黑标） | MVP |
| FR-PACK-2 | 卡牌实例的全部隐藏属性在**生成时**确定并存库，之后不再随机 | MVP |
| FR-PACK-3 | 每个营业日限购：正规 5 包、黑市 3 包，打烊后重新计 | MVP（黑市在第二阶段） |
| FR-PACK-4 | 保底：正规卡包计数到 10 包未出 SSR 及以上时，第 10 包必出一张 SSR（风格随机但排除编号限定）；出 SSR 及以上时计数清零 | MVP |
| FR-PACK-5 | 编号限定：每个卡牌模板全服最多 50 张，序列号从 1 递增，用数据库事务保证不重号；发完后该模板不再出编号限定，改按标准框 | MVP |
| FR-PACK-6 | 开包先撕包（2026-11-25 用户定）：卡包放大，鼠标在顶部锯齿封口上横着滑过（手机按住拖过）滑过 75% 撕开，封口飞走后才请求服务器拆包，失败封口复原、卡包不消耗；留"直接撕开"按钮。之后卡牌从包里飞出、有翻牌动画；出 UR 及以上或编号限定时，通过 Bot 在播报频道发一条消息（玩家名、卡名、稀有度、风格） | MVP |
| FR-PACK-7 | 黑市卡包：扣 200，按黑市概率表生成，每张独立判定 25% 假卡、20% 赃物；需要黑市派系"熟脸" | 第二阶段 |
| FR-PACK-9 | 黑市卡包（DESIGN 4，2026-11-26）：`GET /api/black`（解锁进度、价格、爆率、假卡 / 赃物比例、今天还能买几包）、`POST /api/black/buy { count }`（幂等）。解锁条件：黑市关系到熟脸（FACTIONS.knownMin，2026-11-27 起；之前临时用"和中间人成交 6 次"）；每个营业日最多 BLACK_MARKET.perDay 包，和电脑订货分开算。卡包挂在没有卡的系列 BLK 下（迁移 20，sealed_packs.source = black），拆的时候按 PACKS.black 的爆率从所有系列里抽，fakePpm 假卡、stolenPpm 赃物，不计保底，acquired = black 公开标"黑"，图鉴不点亮 | 第二阶段 |
| FR-PACK-8 | 柜台收卡：卡贩顾客出售单张卡，玩家出价，成交价由卡贩的心理价位判定 | 第二阶段 |
| FR-PACK-9 | 所有随机数在服务器用 `crypto.randomInt` 生成，前端不参与 | MVP |

### 4.3 库存（INV）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-INV-1 | 库存页分页显示自己的卡，可按稀有度、系列、标签、鉴定状态、是否封壳筛选 | MVP |
| FR-INV-2 | 每张卡**只显示玩家已经知道的信息**：未鉴定的属性显示"?"；服务器响应里也不能带未揭示的真实值 | MVP |
| FR-INV-3 | 卡牌图片 = 卡面图 + 外层风格图层，前端叠加显示 | MVP |
| FR-INV-4 | 卡的位置字段：库存 / 珍藏柜 / 藏匿室 / 抵押中 / 挂单中 / 交易锁定，不同位置决定能做什么操作 | MVP（前两项） |
| FR-INV-5 | 普通图鉴：每张卡模板有过一张真卡就点亮（卖掉也算），按系列显示进度；卡和图鉴永久保留，赛季结束不清空（DESIGN 3.6） | MVP |
| FR-INV-12 | 大师图鉴（DESIGN 3.6，2026-11-17 提前到 MVP）：collection_styles 表记每张卡每种外层风格有过没有（真卡才记，卖掉也算；迁移 10 按现有真卡补记）；`GET /api/collection` 每张卡附可能出的风格（stylesFor）、各自有过没有和手上几张、是否集齐，每个系列附集齐张数。前端五本图鉴册（浮窗），点卡看各种卡面 | MVP |
| FR-INV-11 | 珍藏柜解锁、升级和展示分（DESIGN 8.1）：开局 0 级，`POST /api/showcase/upgrade` 按 SHOWCASE.levels 解锁 / 升级（幂等、写流水），`GET /api/showcase` 返回等级、格数、展示分、加成；展示分只按公开的稀有度和风格算；顾客进门时按当时的展示分抬高预算、心理价位（乘进隐藏的 float）和耐心；破产保留等级 | MVP |
| FR-INV-6 | 珍藏柜：格数按等级（FR-INV-11，科技树 S1 再 +2），放进去的卡能在柜台卖（柜台翻卡册列表里单独一项"珍藏柜"），不能抵押，从头开始时保留（DESIGN 7）；不占卡册格子，取出时放回有空位的卡册或桌面，都满了不让取 | MVP |
| FR-INV-7 | 卡册（DESIGN 4.5）：开局送一本；用品店买卡册；新卡自动放进有空位的卡册，满了散放在桌面（最多 20 张），卡册和桌面都放不下一包时不让拆；买卡册后自动收起散卡；`GET /api/binders`、`GET /api/binders/:id?page=`、`POST /api/binders/buy`、`POST /api/binders/organize` | MVP |
| FR-INV-8 | 散放磨损：打烊时每张散卡按 LOOSE.wearPpm 概率品相掉 1 分（只改隐藏的 grade，日志只记张数）；卡牌响应只带公开的 looseSinceDay，前端按天数画磨损 | MVP |
| FR-INV-9 | 卡册效果：防潮收藏册里的卡卖给收藏家心理价位 +5%；典藏皮面册里的卡卖给任何顾客 +5%，拥有时每个营业日多来 1 位收藏家 | MVP |
| FR-UI-2 | 道具浮窗：卡册、新手手册等道具打开后是浮窗，拖标题栏移到屏幕任意位置（每种浮窗的位置记在本机），不挡后面的页面操作。库存页可以把卡从卡册浮窗 / 桌面拖进珍藏柜，或从珍藏柜拖回去（鼠标直接拖，手指长按后拖） | MVP |
| FR-UI-3 | 柜台台面：最多摆 COUNTER.tableSlots 样；要卖的卡 / 卡包从柜台的卡册浮窗（符合的才能拖）或卡包列表拖到台面上（轻点也行），拖到台面外面就是拿回来；点一样选中，再按按钮开价 / 接受还价 / 快速出售；换客人时台面上的东西留着，不符合的变暗；台面留客人一侧给以后的收卡 | MVP |
| FR-UI-4 | 任务栏 / 新手指引：`GET /api/quests` 按 balance.QUESTS 的顺序返回进度（从流水和库存里数，不另记计数），`POST /api/quests/:id/claim` 领奖（幂等、做完才能领、每条一次、写流水）；迁移 11 加 quest_claims。前端固定窗口，三角收起 / 展开（记在本机），显示前 QUEST_BAR.visible 条没领奖的，点任务跳页面；任何写操作成功后自动刷新 | MVP |
| FR-UI-1 | 新手手册：顶栏 📖 打开，第一次进游戏自动打开（本机记住看过）；左右翻页 / 手指滑动；数字全部读 balance.ts，只讲公开规则 | MVP |
| FR-INV-10 | 柜台翻卡册：`GET /api/counter/:id/cards` 附每本卡册和桌面的符合张数；`GET /api/counter/:id/binder/:binderId?page=&matchFirst=`（0 = 桌面散放）一页 9 张，标出 match 和快卖价（不符合的为 null），matchFirst 默认开 | MVP |

### 4.4 鉴定（APPR）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-APPR-1 | 鉴定（DESIGN 5，2026-11-17 用户重定）只有两样：放大镜（柜台道具）和送评（电话里的星港评级社），没有鉴定机构。放大镜查验每张卡**最多一次**，结论存库，之后一直显示同一个结论（防止反复查验刷出真相） | MVP |
| FR-APPR-2 | 放大镜（`POST /api/cards/:id/inspect`，免费）：一次给出"看起来真不真"（高仿有 40% 概率漏看，漏看说"看起来是真的"）、品相相邻两档、是否认出错版（APPRAISAL.errataDetect）；结论只给主人看、不改卡价。前端：柜台上的 🔍 拖到台面上的卡或卡册浮窗里的卡 | MVP |
| FR-APPR-3 | 电话（PHONE.price，`GET /api/phone`、`POST /api/phone/buy` 幂等）：买了才能送评；里面还有批发商（FR-PACK-8）。前端：侧栏 📞 打开浮窗，卡从各页面拖到电话的评级社上 | MVP |
| FR-PACK-8 | 电话批发（DESIGN 4，WHOLESALE）：`POST /api/phone/wholesale { seriesId }`（要电话、幂等、每个营业日 perDay 次）下单（wholesale_orders，不扣钱，上一盒没送到不能再订）；deliveryDays 天后送货员（courier）作为当天第一位顾客来柜台、占一个名额，`POST /api/counter/:id/receive`（幂等）货到付款一盒 boxPacks 包、每包电脑订货价 × discount，进库存为没拆的卡包（source = phone，同盒一个 box_id），请走送货员 = 拒收（订单 refused、不扣钱）；拆的时候每张按 fakePpm 出假卡，卡上记公开的 acquired = wholesale，图鉴不点亮；`GET /api/phone` 返回报价和今天还能订几盒 | MVP |
| FR-APPR-8 | 放大镜镜片和假卡识别手册（前端，2026-11-18）：拖着放大镜时镜片显示被看那张卡的放大卡面；停 0.3 秒触发查验；细节只按查验结论（looks / gradeRange / errataFound）和卡编号算位置，不读任何隐藏属性；细节贴图集中在 style.css"放大镜细节：美术接入点"。手册是柜台上的道具浮窗，用同一套贴图拼示例 | MVP |
| FR-APPR-6 | 错版卡（ERRATA）：开包时按概率抽（隐藏属性 misprint，不出服务器）；放大镜能认出；送评封壳时公开认定（slab.errata），公开价再 × ERRATA.mult；没封壳的不读 | MVP |
| FR-APPR-7 | 图鉴点亮只看公开信息：电脑订货保证正品，拆出来就点亮；来路不明的卡（电话批发、卡贩）送评封壳后才点亮，不能按隐藏的真伪决定 | MVP |
| FR-APPR-4 | 送评（`POST /api/cards/:id/grade`，要电话、幂等）：扣费后卡进入"送评中"（location = grading），过 APPRAISAL.grading.days 个营业日在打烊时出结果：真卡封壳（评分、四个分项、错版认定公开，点亮图鉴）；假卡拒评退回、打公开的"拒评"标记、扣信誉（数值在 balance.ts）；赃物是否没收按 DESIGN 5.2 的待定项实现，先做成 balance.ts 里的开关。封壳卡不能再送评 | MVP |
| FR-APPR-5 | 卡的所有报价（库存显示、抵押、顾客心理价位）只用公开信息算：没封壳的一律按未评级系数，**不读真实品相**；要有测试断言两张真实品相不同的未封壳卡报价相同 | MVP |

### 4.5 柜台（CTR）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-CTR-1 | 每个营业日来 8–12 位顾客（按 COUNTER.customersPerDayDist 随机，平均 10），第一次打开柜台时决定人数（存 players.day_customer_count，不发给玩家）。顾客一位一位进门：一次只有一位在等，上一位走了才生成下一位（需求参照当时的库存）。9 类常规顾客按 CUSTOMER 表，怀旧老顾客点名要某张卡，开箱主播要没拆的卡包 | MVP |
| FR-CTR-2 | 顾客都接待完（成交、走人或请走）才能打烊（`POST /api/day/end`，要幂等 key），打烊后进入下一个营业日，上一天的顾客作废 | MVP |
| FR-CTR-3 | 顾客生成时就确定类型、需求、心理价位（隐藏）、耐心值；按 DESIGN 6 的概率抽类型 | MVP |
| FR-CTR-4 | 出价流程按 DESIGN 6 的五步实现；"高出不多"和"高出太多"的阈值放 balance.ts | MVP |
| FR-CTR-5 | 成交后对假卡做识破判定，识破则退款、卡退回、扣信誉 | MVP |
| FR-CTR-6 | 便衣、举报、卖赃卡被抓 | 第二阶段 |
| FR-CTR-7 | 顾客台词从台词表随机抽取，台词表是可编辑的 JSON 文件 | MVP |
| FR-CTR-9 | 卡贩（柜台收卡，DESIGN 4 / 6，2026-11-26）：点了科技树 G2 卡贩门路后，每位客人有 G2 的 dealerPpm（18%）概率换成卡贩，带 DEALER.cards 张卡摆在台面客人那一侧（卡挂在玩家名下、location = offered，不算库存、不能卖 / 抵押 / 送评，放大镜能看；卡贩走了就删）。卡属性全未知（fakePpm 假卡、stolenPpm 赃物），每张显示市场价；他心里的底价是市场价 × askPct（隐藏，不发给玩家）。`POST /api/counter/:id/buy { cardId, price }`（幂等）：够底价成交（扣信用点、进卡册 / 桌面、acquired = dealer 公开标"收"、图鉴不点亮），不够他还价、耐心减 1，用完就走；请走卡贩没收的卡他带走 | 第二阶段 |
| FR-CTR-10 | 便衣（DESIGN 6，2026-11-26）：每位普通客人有 POLICE.undercoverPpm 概率是便衣，伪装成那一类客人（customers.undercover 隐藏，绝不发给玩家），开口有 tellPpm 概率说露破绽的台词。赃卡卖给便衣：卡没收、不给钱、罚款 max(fineMin, 市场价 × fineMult)（最多罚到 0）、信誉 −bustRepLoss，offer 返回 outcome = busted；卖别的卡照常 | 第二阶段 |
| FR-CTR-11 | 举报卡贩（`POST /api/counter/:id/report`，幂等）：他台面上的货里有赃物就对了（奖金 = 赃卡市场价合计 × reportBonusPct，信誉 +reportRepGain，赃卡没收），没有就是错举（信誉 −falseReportRepLoss）；举报完他都会走 | 第二阶段 |
| FR-CTR-12 | 治安巡查（DESIGN 8.3）：每次打烊都掷一次（POLICE.patrolPpm，不管有没有赃卡，免得泄露），库存和珍藏柜里每张赃卡 detectPpm 被查出（抵押、送评、卡贩台面上的不查）。查出就建 patrols 记录，柜台不放客人进门，玩家 `POST /api/patrol/:id/resolve { choice }`（幂等）：surrender 没收、信誉 −surrenderRepLoss；bribe 付市场价合计 × bribePct、卡留下。迁移 19。藏匿室见 FR-TECH-6，隐藏的治安关系见 FR-FAC-1 | 第二阶段 |
| FR-CTR-13 | 柜台场景版（2026-12-01，美术 2026-11-27 定稿的 2.5D 分层）：主画面放得下至少 560 px 宽的 16:9 场景时，柜台页换成场景（scene/SceneFrame.tsx + live.css），放不下（方屏、竖屏、画中画、任务栏展开的手机横屏）还是原来的版式。功能入口都是场景里的实物：卡册 / 珍藏柜打开卡册浮窗（默认开在场景左边），左边纸箱是没拆的卡包，左边台面摆桌上的散卡，营业翻牌点了确认打烊，座机打开电话、卡拖上去送评，放大镜拖到卡上查验，手册打开假卡识别手册，黑市盟友的登记表夹板（拖卡上去确认后查），黑市追杀时窗框塞纸条（点了去店铺页）。卡拖到柜台 COUNTER.tableSlots 个卡位上，拖动时所有能放的地方亮黄色格子；右边讲价平板：每样单独加减、整体加减 / ±10% / 按市场价，客人一次只买一张（点一行选中再开价 / 接受还价 / 快速出售），调用原来的 offer / quick 接口。送货员、卡贩、巡查、欠租、打烊时原来的界面放进平板。信用点在左上角铁皮牌 | 第二阶段 |
| FR-CTR-8 | 大藏家（DESIGN 8.1）：珍藏柜展示分 ≥ GRAND_COLLECTOR.minScore 时，每位进门的顾客有 min(maxPpm, 展示分 × ppmPerPoint) 的几率换成大藏家；只要 UR 以上，价格系数 2.8（富人 2 倍），耐心 2，识假很强 | MVP |

### 4.6 房租、破产、买店（RENT）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-RENT-1 | 每 7 个营业日在打烊时扣摊位费，金额按 DESIGN 7 的公式（第 8 次封顶），按玩家自己的营业日算，不跟现实时间和赛季走（从头开始后从 1 重算） | MVP |
| FR-RENT-2 | 打烊扣租时余额不足进入欠租（players.rent_due / rent_week）：柜台不开门、不能打烊进下一天，玩家自己挑卡抵押，凑够后 `POST /api/rent/pay` 补交，补交后完成这次打烊、进入下一天。欠租时柜台已经没有客人，所以"卖掉"就是抵押后不赎回 | MVP |
| FR-RENT-3 | 抵押（`POST /api/rent/pawn`，任何时候都能押）按市场价 50% 折算（未封壳按未评级价，见 FR-APPR-5），7 个营业日内可以按 60% 赎回（`POST /api/rent/redeem/:id`，要有空位）；过了赎回期在打烊时转给房东（删除）。珍藏柜和送评中的卡不能抵押（2026-11-17 用户定） | MVP |
| FR-RENT-4 | 欠租时可以一键"按顺序抵押"（`POST /api/rent/pawn-all`：从市场价最低的卡开始，珍藏柜不动，凑够就停，一个事务里完成，写 events_log）。所有卡都抵押完还不够、或玩家主动申请破产（`POST /api/rent/bankrupt { confirm: true }`），才从头开始：按 DESIGN 7 的表保留和清空（珍藏柜以外的卡、没拆的卡包、没送到的批发订单、店铺），用 1,200 信用点重开，players.run_start_day 重设，摊位费从第 1 周算 | MVP |
| FR-RENT-5 | 任何时候可以花 31,000 买下店铺（`POST /api/shop/buy`，欠租时不行），之后不再扣摊位费 | MVP |
| FR-RENT-6 | 首页显示下次扣租的时间和金额（`GET /api/me` 的 rent、`GET /api/rent`）；店铺页有房租面板：下次摊位费、买店、欠租处理、抵押和赎回、从头开始 | MVP |

### 4.7 金币兑换（EXCH）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-EXCH-1 | 兑换页显示汇率、本周剩余额度（含下次重置时间）、要扣的信用点，玩家确认后才兑。实现：店铺页的"换旺财金币"面板（`GET /api/exchange`），二次确认后 `POST /api/exchange { coins }`（幂等），下面列最近的兑换单（已到账 / 正在到账 / 没换成已退回） | MVP |
| FR-EXCH-2 | 只能信用点 → 金币；汇率和每周上限按 DESIGN 11；"一周"从悉尼时间周一 00:00 起算 | MVP |
| FR-EXCH-3 | 欠租中不能兑换；兑换只能动超过下次租金的那部分信用点（租金保证金，DESIGN 7），换蓝图同理。店主不用留 | MVP |
| FR-EXCH-4 | 兑换流程按 6.3 节实现，保证不会"扣了信用点没到账"，也不会"两边都拿到"。实现：迁移 18 加 exchanges 表；旺财 key = `cardshop:<兑换单 id>-<建单时间>`；每人每周上限卡奴这边也查一遍（pending 和到账的都算）；只有旺财回 `retryable: false` 才退信用点，错误码翻成中文；pending 每 EXCHANGE.retryMinutes 分钟用同一个 key 重试，超过 EXCHANGE.alertHours 写 events_log（exchange_alert）和服务器错误日志、停止自动重试（管理员频道报警等 FR-ADMIN 做好后接上） | MVP |
| FR-EXCH-5 | 资产榜把累计已兑出的信用点计入 | 第三阶段 |

### 4.8 管理（ADMIN）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-ADMIN-1 | 管理员身份由 `ADMIN_USER_IDS` 或 `ADMIN_ROLE_ID` 判定，管理页对其他人不可见、接口返回 403。2026-11-26 实现：先只认 `ADMIN_USER_IDS`（登录时没申请读成员身份组的权限，`ADMIN_ROLE_ID` 要加 guilds.members.read 后再接）；`GET /api/me` 的 isAdmin 控制前端管理标签 | MVP |
| FR-ADMIN-2 | 给玩家发信用点或指定卡（带原因，写日志）。`POST /api/admin/grant`（幂等）：信用点可正可负（不能扣成负数），卡可指定风格、品相、真伪、张数（1～50） | MVP |
| FR-ADMIN-3 | 查玩家：信用点、库存（含真实隐藏属性）、最近 100 条日志。`GET /api/admin/players?q=`、`GET /api/admin/players/:id`；带隐藏属性的查询只在管理接口里用 | MVP |
| FR-ADMIN-4 | 导入和更新卡牌模板（从 JSON 文件）。`POST /api/admin/reload-content` 重新导入 content/series/*.json（upsert，内容有错整批不导） | MVP |
| FR-ADMIN-5 | 开启、结束赛季；内测时可以把一周缩短成 1 天，方便快速测试。2026-11-26：营业日由玩家打烊推进，内测改成跳到第几个营业日（`POST /api/admin/players/:id/day`）快速测房租；赛季系统是第三阶段，到时再做开启 / 结束 | MVP |
| FR-ADMIN-6 | 手动发布新闻 | 第二阶段 |
| FR-ADMIN-7 | 查看兑换单，手动重试或关闭卡住的单子。`GET /api/admin/exchanges`、`POST /api/admin/exchanges/:id/retry`（同一个 key）、`POST /api/admin/exchanges/:id/close { outcome: done | refund, reason }`：先查旺财流水，有这笔标到账，没有才退信用点 | MVP |

### 4.9 通知（NOTIFY）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-NOTIFY-1 | 播报频道：出 UR 及以上、编号限定、有人买下店铺 | MVP |
| FR-NOTIFY-2 | 私信：催租、宽限期最后 2 小时、破产、鉴定和送评结果；私信失败不重试，在 Activity 里补提示 | MVP |
| FR-NOTIFY-3 | 播报有节流：同一频道每分钟最多 5 条，多了合并成一条 | MVP |
| FR-NOTIFY-4 | 每日 08:00 空间站日报 | 第二阶段 |

### 4.10 科技树（TECH，docs/TECH-TREE.md）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-TECH-1 | 节点表放 balance.TECH_NODES（id、分支、层、前置 requires / 任一前置 anyOf / 二选一 exclusive、价格、额外条件、结构化效果、soon 第几阶段开放）；效果由 game/tech.ts 的纯函数 techEffects 读表合成，路由不写 if。MVP 6 个节点：C1 霓虹招牌（耐心 +1）、C2 二号柜台（每天顾客 +1，成交 10 笔）、A1 好放大镜（错版 80% → 90%）、G1 批发证（电脑订货限购 +1）、S1 保险柜（珍藏柜 +2 格，要先解锁珍藏柜）、P1 零号台熟人（批发 8 折 → 7.5 折） | MVP |
| FR-TECH-2 | `GET /api/tech`：五条分支、每个节点的前置、条件进度、点过没有、能不能点；`POST /api/tech/buy { nodeId }`（幂等）：校验前置和额外条件，价格按蓝图算，蓝图先用、不够的部分按 BLUEPRINT.perCredit 用信用点换，一个事务里扣钱、写 tech_owned、写流水（why = blueprints）和 tech_buy 事件。迁移 16 加 tech_owned、players.blueprints、players.tech_tracked。节点永久保留，破产不清空 | MVP |
| FR-TECH-3 | `POST /api/tech/track { nodeId | null }`：在任务栏追踪一个节点；`GET /api/quests` 返回 tracked（没点过的那个节点的条件进度），点亮后自动不再显示 | MVP |
| FR-TECH-4 | 前端（2026-11-18 用户定）：单独的"科技"页，画成真正的树——根节点"卡奴小店"往下分五条分支，每层一行，二选一的节点左右并排；同分支前置实线、跨分支前置虚线（选中节点时才画）；整棵树 32 个节点都显示，没开放的标"第 N 阶段开放"、不能点。点节点在旁边看详情（效果、台词、前置、条件进度），按钮"点亮 / 追踪"；背景按住拖动平移。任务栏最上面显示追踪的节点，点它跳到科技页 | MVP |
| FR-TECH-6 | 店面路线（2026-11-26，TECH-TREE 3.5）：开放 S2 装修（按时交租 1 次；每 7 个营业日信誉 +2，到 80 为止）、S3a 挂牌营业 / S3b 后门生意（二选一）、S4a 治安备案、S4b 地下仓。S3a：巡查来的概率减半，卖真卡给客人信誉 +1（每天最多 +3）；S3b：藏匿室 3 格（里面的赃卡查出率 20%），中间人按基准价 50% 收；S4a：每周（这一轮第 1–7、8–14……天）第一次被巡查查出，交出不扣信誉；S4b：藏匿室 6 格、查出率 10%。新里程碑从流水里数：rentPaid 按时交租（补交不算）、middlemanSales 和中间人成交、inspections 放大镜查验。藏匿室：`GET /api/hideout`、`POST /api/inventory/:id/hideout { on }`，location = hideout，不能卖、抵押、送评 | 第二阶段 |
| FR-TECH-5 | 租金保证金（换蓝图只能动超过下次租金的部分）、"改换门庭"洗点、第二阶段节点（路线选择、卡贩 G2 等） | 第二阶段 |

### 4.10.1 派系（FAC，DESIGN 8.4，2026-11-27）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-FAC-1 | 迁移 21：players 加 rep_guild、rep_black、rep_collectors、rep_police（隐藏，绝不发给玩家）。纯函数 game/factions.ts：tierOf、applyFaction（按 FACTIONS.deltas 加减、夹在 −100～100）、policeMult。src/factions.ts 的 bumpFaction 在业务事务里改值并写 faction_<行为> 事件。接入点：柜台成交（middlemanSale、realSale 每天 FACTIONS.realSalePerDay 次、collectorHighGrade）、买黑市包、举报对了、巡查交出 / 打点、便衣抓到。巡查和便衣概率乘 policeMult | 第二阶段 |
| FR-FAC-2 | `GET /api/factions`：三个派系的关系值、等级、怎么涨、对立面、奖励是否生效、黑市盟友这周还能查几次登记表；不返回治安关系 | 第二阶段 |
| FR-FAC-3 | 奖励：黑市熟脸解锁黑市卡包（FR-PACK-9）；商会盟友电脑订货 × FACTIONS.guildAlly.storeDiscount、限购 + storePacks；黑市盟友 `POST /api/factions/registry { cardId }`（幂等）查一张自己名下的卡（含卡贩台面上的货）在不在失窃登记表上，返回 onRegistry，每周 FACTIONS.registryPerWeek 次（registry_check 事件计数） | 第二阶段 |
| FR-FAC-4 | 前端：店铺页派系面板（徽记、等级、关系条、奖励）；库存页"失窃登记表"拖放区（黑市盟友才有），拖卡上去、按钮确认；手册加"派系"一节 | 第二阶段 |
| FR-FAC-6 | 黑市追杀：game/factions.ts vendettaOf（warn / ultimatum / hunted，门槛在 FACTIONS.vendetta）。finishDay 在评级社之后、巡查之前掷 hitPpm，命中就 wipeForRestart + restartRun（等同破产），黑市关系设为 afterHit，写 black_hit 流水和事件，跳过巡查；EndDayResponse.vendetta 带阶段或 hit。`GET /api/factions` 返回 vendetta { stage, tribute, hitPct }；`POST /api/factions/tribute`（幂等）在最后通牒以后交摆平费（当前周摊位费 × tributeRentMult），黑市关系回到 tributeTo，写 black_tribute 流水 | 第二阶段 |
| FR-FAC-5 | 以后做：收藏家协会每周高价收卡委托、"完成套装"加好感、商会专属新系列先发、黑市专属 UR 卡包、派系联系人头像和台词 | 第四阶段 |

### 4.10.2 新闻（NEWS，DESIGN 8.2，2026-11-27）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-NEWS-1 | 迁移 22：news 表（date 悉尼日、模板、kind、target、文案、source official / rumor、real 隐藏、mult、start_date / end_date、manual）。纯函数 game/news.ts：rollNews（按 NEWS.kindPpm 抽种类、按模板替换系列名 / 标签、rumorPpm × rumorFakePpm 定真假）、newsEffects（同系列价格相乘、标签去重、巡查取最大） | 第二阶段 |
| FR-NEWS-2 | src/news.ts newsTick：每个请求（onRequest）和每分钟的定时器调用；deps.news 开着、悉尼时间 ≥ NEWS.hour、今天还没有自动日报就在事务里发一条并播报到频道；换日或发新闻后刷新 repo 里的效果缓存。效果：toCardView 的市场价 × 系列新闻系数；rollCustomer 的 hotTags；巡查和便衣 × policeMult。测试默认不开自动日报 | 第二阶段 |
| FR-NEWS-3 | `GET /api/news`：最近 NEWS.keepDays 天的新闻，只给 id、日期、标题、正文、来源、影响日期，不给真假和数值。前端顶栏 📰 日报浮窗 | 第二阶段 |
| FR-ADMIN-6 | `GET /api/admin/news`（带真假和数值、模板、系列、标签）、`POST /api/admin/news { templateId?, target?, real?, source? }` 手动发一条并播报（已上线，管理页按钮以后加） | 第二阶段 |

### 4.10.3 特殊事件（EVT，DESIGN 8.6，2026-12-01）

| 编号 | 需求 | MVP |
| --- | --- | --- |
| FR-EVT-1 | 事件是配置数据：content/events.json（id、ppm、条件 when：minDay / maxDay / minRep / maxRep / tech / dates、效果 effects、标题和说明，文案可用 {tag} {series}）。纯函数 game/events.ts：eligible、rollEvent（按 ppm × 科技倍数加权掷一次，最多一件）、resolve（随机标签 / 系列定下来）、dayEffects、tagMindMult | 第二阶段 |
| FR-EVT-2 | 迁移 23 day_events（owner、营业日、事件、抽中结果）。柜台开门（当天第一次定客人数）时 startDayEvents：deps.events 开着才掷（线上开，测试默认关）；多来的客人加进当天人数、按顺序强制类型；特殊客人插入后 float × floatMult；送的卡包 insertSealed(source = store)；写 day_event / event_gift 事件。卖卡心理价位乘 tagMindMult；电话批发报价乘 wholesaleMult | 第二阶段 |
| FR-EVT-3 | `GET /api/counter` 返回 events（id、标题、说明）；前端原版式柜台顶部横幅、场景版窗口上方纸条。管理接口 reload-content 同时重新读事件表 | 第二阶段 |

### 4.11 后续阶段（只列范围，开工前再细化）

- 第二阶段：黑市卡包、卡贩、便衣与举报、治安巡查、藏匿室、派系（第一版，见 4.10.1）、信誉对顾客分布的影响、新闻（4.10.2）、特殊事件（4.10.3）。
- 第三阶段：以卡换卡的担保交易和换卡集市（不涉及信用点，DESIGN 10.1、10.2）、全服市场价、排行榜、赛季系统（赛季积分、赛季成就、星冕 / 星尘卡包、S 系列限定卡）和身份组发放（需要 Bot 有管理身份组权限）。
- 第四阶段：图鉴与套装加成、派系的后续奖励（FR-FAC-5）、合成、执照、第二个系列、鉴定小游戏、限时活动。

## 5. 数据需求

MVP 需要的表（字段为主要字段，类型和索引在实现时定）：

| 表 | 主要字段 |
| --- | --- |
| players | discord_id（主键）、display_name、avatar、credits、reputation、week_no、grace_until、shop_owned、pity_count、bankrupt_count、created_at |
| daily_usage | discord_id、day_key（营业日，写成 g12）、packs_normal、packs_black |
| weekly_usage | discord_id、sydney_week（该周周一的日期）、coins_exchanged |
| card_templates | id（如 NEO-017）、name、series、rarity、tags（JSON）、base_price、flavor_text、image |
| card_instances | id、template_id、owner_id、authenticity（real / low_fake / high_fake）、condition（1–10，隐藏）、black_label、subgrades（JSON，送评时生成）、certified（已验真）、graded（是否封壳）、grade_rejected（被评级社拒评）、origin（legit / unknown / stolen）、style、serial_no、location、created_at |
| appraisals | instance_id、track（auth / grade）、method（eye / loupe / lab）、result（JSON，玩家被告知的结论）、status、done_at |
| serials | template_id、next_serial |
| customers | id、owner_id、sydney_day、slot、type、demand（JSON）、mind_price、patience、undercover、status |
| pawns | instance_id、owner_id、loan、redeem_price、expires_at |
| exchanges | id、key、discord_id、credits、coins、status（pending / done / failed）、attempts、last_error、created_at、updated_at |
| seasons | id、starts_at、ends_at、status、week_length_ms |
| idempotency | key、discord_id、response（JSON）、created_at（保留 48 小时） |
| job_runs | job、run_key（如 `rent:2026-11-22`）、ran_at；同一个 run_key 只执行一次 |
| events_log | id、at、discord_id、kind、data（JSON） |

要求：

- **DR-1** 所有涉及信用点或卡牌变动的操作在一个数据库事务里完成。
- **DR-2** 每次信用点变动都写一条 events_log（金额、原因、余额），出了问题能对账。
- **DR-3** 每天自动备份 SQLite 文件，保留 14 天。

## 6. 接口需求

### 6.1 前端 ↔ 卡奴服务器

全部走 `/api`，JSON 格式。写操作都要带请求头 `Idempotency-Key`（前端每次点击生成一个 UUID），服务器在 idempotency 表里查到同一个 key 就直接返回上次的结果。

| 方法 | 路径 | 作用 | MVP |
| --- | --- | --- | --- |
| POST | /api/auth/token | 用授权码换 token 和会话 | MVP |
| GET | /api/me | 玩家状态：信用点、金币余额、周数、下次扣租、保底计数、今日剩余限购、本周剩余兑换额度 | MVP |
| POST | /api/packs/open | `{ packType }` 开包，返回 5 张卡（只含已知信息） | MVP |
| GET | /api/inventory | 分页和筛选参数（`rarity`、`location`、`page`），返回库存 | MVP |
| POST | /api/inventory/:id/showcase | `{ on }` 放进 / 取出珍藏柜（设成目标状态，天然幂等，不要求幂等 key） | MVP |
| GET | /api/collection | 普通图鉴：每个系列的点亮进度、每张卡有没有过、现在有几张 | MVP |
| POST | /api/appraise | `{ instanceId, track, method }`，track 是 `auth`（真伪）或 `grade`（品相） | MVP |
| GET | /api/counter | 当前时段的顾客 | MVP |
| POST | /api/counter/:id/offer | `{ instanceId, price }`，返回成交、还价或离开 | MVP |
| POST | /api/counter/:id/dismiss | 请顾客离开 | MVP |
| POST | /api/rent/pawn | `{ instanceIds }` 抵押 | MVP |
| POST | /api/rent/redeem | `{ instanceId }` 赎回 | MVP |
| POST | /api/shop/buy | 买下店铺 | MVP |
| POST | /api/exchange | `{ coins }` 兑换金币 | MVP |
| GET | /api/exchange | 自己的兑换记录 | MVP |
| * | /api/admin/* | 管理接口 | MVP |

错误统一返回 `{ ok: false, code, message }`，`message` 是给玩家看的中文。

### 6.2 卡奴服务器 ↔ Discord

- OAuth2：`POST https://discord.com/api/oauth2/token`（authorization_code）、`GET https://discord.com/api/users/@me`。
- 成员校验：用 access token 的 `guilds` scope，或用 Bot token 查 `GET /guilds/{GUILD_ID}/members/{user_id}`（后者同时能拿到身份组，判断管理员更方便）。
- 发消息：Bot token 调 `POST /channels/{id}/messages`；私信先 `POST /users/@me/channels` 拿到 DM 频道。

### 6.3 卡奴服务器 ↔ 旺财钱包

> 2026-12-12 服主回复：合规和同机拓扑确认没问题；旺财侧基于现网最新版 oceania-bot 由服主那边改好上线，部署完把 `CARDSHOP_SECRET` 发给卡奴联调。之前我们提的 PR（BobZhu99/oceania-bot#6，`weeklyCap: 2000`、48 小时 TTL 的写法）以服主这版为准。下面是定下来的口径和契约。

**试运行口径**（后续视数据可调）：汇率 10 信用点 = 1 金币，单向；每人每周 1,000 金币（悉尼周一 00:00 刷新）；全服每周 25,000 金币（旺财兜底）；不设等级和入服天数门槛，在本 Discord 服务器里开户即可兑换。

**鉴权**：同机走 127.0.0.1。卡奴用服主单独配的 `CARDSHOP_SECRET`（`Authorization: Bearer <CARDSHOP_SECRET>`），只放行 `GET /wallet/<discordId>` 和 `POST /wallet/cardshop-redeem`，别的路由回 403。

**卡奴侧的调用**

```
POST http://127.0.0.1:${WANGCAI_CONTROL_PORT}/wallet/cardshop-redeem
Authorization: Bearer ${CARDSHOP_SECRET}
{ "key": "cardshop:<兑换单 id>-<建单时间>", "userId": "<discord id>", "coins": 50 }
```

key 只能用 `[\w:.-]`、长度 1～80；旺财自动加命名空间并**持久去重**（不再有 48 小时 TTL），同一个 key 重试多少次都只入账一次。

**响应契约**

| 情况 | 响应 | 卡奴怎么处理 |
| --- | --- | --- |
| 成功 / 幂等重放 | HTTP 200 `{ ok: true, coins, bal, weekCoins, weeklyCap, remaining, replay?: true }` | 标记 done |
| 终态拒绝 | HTTP 200 `{ ok: false, retryable: false, error }`，`error` 是 `DISABLED`（开关关闭 / 维护中）、`INVALID_PARAMS`、`NO_ACCOUNT`（不在服务器或未开户）、`USER_WEEKLY_CAP`（附 `weekCoins, weeklyCap, remaining`）、`GLOBAL_WEEKLY_CAP`（附 `globalWeekCoins, globalWeeklyCap`） | 一个事务里退信用点、标记 failed，错误码翻成中文给玩家看（`rejectMessage`） |
| 可重试 | HTTP 200 `{ ok: false, retryable: true }`（`WALLET_NOT_READY`、`MEMBER_FETCH_FAILED`），或 HTTP 非 200（403 / 404 / 5xx）、超时、连不上 | 保持 pending、不退，用同一个 key 重试；旺财不把这类失败记进已兑表 |

`ok: false` 但没写 `retryable` 的也按"可重试"处理：只有旺财明说 `retryable: false` 才退信用点（CLAUDE.md 第 7 条）。

**兑换流程（FR-EXCH-4）**

1. 在一个事务里：检查额度和宽限期 → 扣信用点 → 插入 exchanges 记录（status = pending）。卡奴自己也按每人每周上限查一遍（pending 和到账的都算）；全服上限只有旺财知道，卡奴不预查。
2. 调旺财接口。
3. 成功（包括 `replay: true`）→ 标记 done。
4. 终态拒绝 → 在一个事务里退回信用点，标记 failed，写 events_log（带错误码），把原因展示给玩家。
5. 可重试 → 保持 pending，不退信用点。定时任务每 10 分钟用**同一个 key** 重试所有 pending 单子。
6. pending 超过 24 小时，报警并停止自动重试，由管理员处理：先查旺财流水，或在管理页点"重试"（同一个 key 持久去重，不限时），再决定核实到账还是退信用点。

**余额查询**：`GET /wallet/<discordId>`，只读，用于首页显示。

### 6.4 跨仓库协作

卡奴和旺财是两个仓库、两个进程，只通过运行时的 HTTP 接口交互，代码上互不依赖。

- **不 import 旺财的代码**：不用 npm 依赖、git submodule 或复制 `wallet-core.js` 的方式引入。旺财的钱包状态在旺财进程的内存和 `data/wallet.json` 里，卡奴拿到函数也改不了真账，自己改只会把账弄乱。卡奴侧只写一个调 `/wallet/*` 的小客户端（`packages/server/src/wallet/`）。
- **本地开发目录**：两个仓库放在同一个父目录下，用 Claude Code 时一起打开：
    ```
    ~/projects/
    ├── oceania-bot/   # 旺财，github.com/BobZhu99/oceania-bot
    └── kanu/          # 卡奴
    ```
    改旺财的部分提交到 oceania-bot，改卡奴的部分提交到 kanu，不要混在一个提交里。
- **权限**：oceania-bot 属于 BobZhu99。`/wallet/cardshop-redeem` 由服主那边实现上线（2026-12-12 定）；以后卡奴需要旺财侧改动，仍以 Pull Request 提交，由他审核合并，改完必须跑 `npm run check`（包含 `wallet-drill` 和 `wallet-flow-drill`）。
- **上线顺序**：先部署旺财的 `/wallet/cardshop-redeem`、拿到 `CARDSHOP_SECRET`，再开放卡奴的兑换功能。顺序反了也不会丢钱：卡奴调用会拿到 403 / 404，兑换单保持 pending，旺财上线后由重试任务自动补到账，只是会延迟（超过 24 小时会报警，转管理员手动重试）。
- **本地联调**：旺财的 `scripts/wallet-flow-drill.mjs --serve` 可以起一个真的 control-server 给外部程序联调（旺财牌局就是这么用的），卡奴开发兑换功能时用它，不要连生产钱包。

## 7. 定时任务

服务器进程内的调度器每分钟检查一次，按悉尼时间判断要不要执行；每个任务带 `run_key` 写进 job_runs，重启后会补跑漏掉的，但不会重复执行。

| 时间（悉尼） | 任务 | MVP |
| --- | --- | --- |
| 每 10 分钟 | 兑换单重试 | MVP |
| 每小时 | 鉴定机构和送评到期的出结果 | MVP |
| 每天 03:00 | 备份数据库；清理 48 小时前的幂等记录 | MVP |
| 每天 08:00 | 新闻（2026-11-27 上线：每分钟检查一次 + 每个请求顺便检查） | 第二阶段 |
| 每天 23:59 | 市场价收市 | 第三阶段 |
| 赛季末 | 按赛季积分发星冕 / 星尘卡包和身份组；不清空任何数据 | 第三阶段 |

## 8. 非功能需求

### 8.1 安全与防作弊

- **NFR-SEC-1** 服务器权威：所有规则判断、随机数、价格计算都在服务器做，前端只负责显示和发请求。
- **NFR-SEC-2** 隐藏属性（真伪、真实品相、来源、心理价位、便衣身份）永远不出现在给玩家的响应里，包括错误信息和调试字段。
- **NFR-SEC-3** 密钥（client secret、bot token、会话密钥、旺财 secret）只放服务器 `.env`，不进 git，不发给前端。
- **NFR-SEC-4** 每个玩家的写接口限流：每秒最多 5 次（balance.RATE_LIMIT），超过返回 429（code = rate_limited）。按真实时钟算，内存计数，重启清零。
- **NFR-SEC-5** 所有写接口必须带幂等 key，防止连点和网络重试造成重复扣款或重复发卡。

### 8.2 性能

- **NFR-PERF-1** 接口 p95 延迟小于 300 ms（不含调旺财的兑换接口）。
- **NFR-PERF-2** 手机上从点开 Activity 到看到店铺首页小于 3 秒；图片用 WebP，场景背景单张不超过 300 KB，其余不超过 150 KB（docs/ART.md）。

### 8.3 可用性

- **NFR-UX-1** 界面全中文。
- **NFR-UX-2** 手机横屏（高约 390 px）是主画面；竖屏 360 px 宽也能完整操作；画中画只显示信息。按钮不小于 40 px（横屏矮屏）/ 44 px（竖屏）。
- **NFR-UX-3** 每个会扣信用点的操作都显示要扣多少，并要求确认（开包除外，开包按钮上直接写价格）。

### 8.4 可维护性

- **NFR-MAINT-1** `game/` 里的纯逻辑单元测试覆盖率不低于 80%。
- **NFR-MAINT-2** 改了 `balance.ts` 必须重跑模拟脚本，把结果贴进提交说明。
- **NFR-MAINT-3** 和旺财一样，一键关闭开关：`KANU_DISABLED=1` 时所有写接口返回 503，Activity 显示维护中。
- **NFR-MAINT-4** 数据库备份（M7）：服务器启动时备份一次，之后每 BACKUP.everyHours 小时一次，better-sqlite3 在线备份（不停服、不锁库），放 `BACKUP_DIR`（默认 data/backups），文件名带悉尼日期时间，只留最近 BACKUP.keep 份（只清自己生成的 kanu-*.sqlite）。恢复：停服，把备份复制成 DB_PATH 的文件（删掉旧的 -wal / -shm），再启动。

### 8.5 设计档案没给、需要在 balance.ts 里先填的数

以下数值 DESIGN 没有明确规定，先按建议值实现，内测后再调：

| 数值 | 建议初值 |
| --- | --- |
| 顾客识破假卡的概率（低仿 / 高仿） | 居民 30% / 10%，收藏家 80% / 50%，富人 10% / 5% |
| 还价阈值 | 开价 ≤ 心理价位 × 1.15 算"高出不多"，以上算"太多" |
| 顾客耐心值 | 居民 4，收藏家 2，富人 3 |
| 卖假卡被识破扣的信誉 | 5 |
| 假卡送评被拒扣的信誉 | 5 |
| 卖赃卡给便衣的罚款 | 卡的市场价 × 100%，并没收 |
| 顾客需求生成规则 | 居民从 N/R 里按标签出需求；收藏家从玩家图鉴缺口或随机 SSR 以上出需求 |

## 9. 开发顺序与验收

| 里程碑 | 内容 | 做完的标准 |
| --- | --- | --- |
| M0 跑通 | Developer Portal 建应用、开 Activities、配 URL Mapping；仓库脚手架；登录；首页显示"你好，<名字>"、信用点和旺财金币余额 | 在服务器的语音频道里启动 Activity，桌面和手机都能看到自己的名字和金币余额 |
| M1 数值 | `balance.ts` 写全 DESIGN 的表；`game/` 里实现开包、品相、风格的纯函数；`sim.ts` 能跑"只走正规"策略 | 模拟 1,000 个赛季，输出破产率和买店周数分布 |
| M2 开包与库存 | 卡牌模板导入、开包、保底、编号限定、库存页、开包播报 | 开 100 包，统计的稀有度分布在概率表误差范围内；隐藏属性不出现在任何响应里 |
| M3 鉴定 | 真伪鉴定和品相评级两条线、鉴定机构和送评的定时任务、封壳 | 同一张卡重复鉴定拿到相同结果；赃物送鉴定机构被没收；假卡送评扣信誉；未封壳卡的报价和真实品相无关 |
| M4 柜台 | 顾客生成、出价、还价、识破、打烊 | 一个营业日能完整接待当天的顾客并打烊；打烊后旧顾客作废 |
| M5 房租 | 扣租、宽限期、抵押、破产、买店 | 管理员把一周缩成 1 天，能完整走完一次破产和一次买店 |
| M6 兑换 | 旺财侧接口 + 卡奴侧兑换流程 | 断开旺财时兑换保持 pending，恢复后自动到账且只到一次 |
| M7 内测 | 管理页、日志、备份、限流、维护开关 | 10 到 20 人内测跑 4 周 |

## 10. 环境变量

| 变量 | 用途 |
| --- | --- |
| `DISCORD_CLIENT_ID` | 应用 id（前端构建时也要，用 `VITE_DISCORD_CLIENT_ID` 暴露） |
| `DISCORD_CLIENT_SECRET` | OAuth2 换 token，只在服务器 |
| `DISCORD_BOT_TOKEN` | 发播报和私信、查成员身份组 |
| `GUILD_ID` | 只允许这个服务器的成员 |
| `ANNOUNCE_CHANNEL_ID` | 开包播报频道 |
| `ADMIN_ALERT_CHANNEL_ID` | 兑换卡单等报警 |
| `ADMIN_USER_IDS` / `ADMIN_ROLE_ID` | 管理员 |
| `PORT` | 服务器端口（隧道指向它） |
| `SESSION_SECRET` | 会话 token 签名 |
| `WANGCAI_CONTROL_PORT` / `CARDSHOP_SECRET` | 调旺财 `/wallet/*`：端口和旺财的 `CONTROL_PORT` 一致；secret 是服主给卡奴单独配的，只放行两个钱包路由（SRS 6.3） |
| `DB_PATH` | SQLite 文件路径 |
| `KANU_DISABLED` | 维护开关 |

## 11. 待定

- 生产域名：建议沿用旺财牌局的隧道，加一条路由（如 `kanu.<现有域名>`），URL Mapping 根路径指向它。需要管隧道的人确认。
- 用新的 Discord 应用还是复用旺财牌局的应用：建议**新建**一个"卡奴"应用，Activity 列表里显示独立的名字和图标。
- 时区按悉尼时间：待确认（见 DESIGN 13）。
