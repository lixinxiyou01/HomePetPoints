# 家庭积分激励系统（HomePetPoints）

面向小学生家庭的「积分激励 + 宠物养成」双端 Web 应用。家长通过加分/扣分规则引导孩子行为，孩子用积分在商城兑换奖励，并领养、互动、养成专属宠物。

## 技术栈

- **后端**：Node.js 22 + Express + mysql2（连接池 / Promise）
- **数据库**：MySQL 8.0（本机 `127.0.0.1:3366`，账号/密码 `root/root`，库名 `homepet_points`）
- **前端**：原生 HTML / CSS / JS 自适应 H5（无构建依赖），移动端底部 Tab、桌面端侧边导航，覆盖 375~1440px
- **鉴权**：无状态 Bearer JWT（避免 Cookie 带来的 CSRF）；家长密码 bcrypt（cost 10），孩子 PIN（4 位）
- **记账核心**：单事务「校验余额 → 写流水 → 乐观锁更新余额」；流水只追加；`idempotency_key` 唯一保证幂等；撤销用反向流水（`reversed_tx_id`）而非修改原记录

## 目录结构

```
HomePetPoints/
├── db/
│   ├── schema.sql        # 32 张表结构（utf8mb4 / InnoDB），字段与枚举均为最新
│   ├── seed.sql          # 初始数据：19 只宠物（12 生肖 + 独角兽 / 熊猫 / 月影灵狐 / 乌龟悠然 / 卡皮巴拉 / 布偶糯糯 / 松鼠蓬蓬）/ 57 形态 / 10 等级 / 26 个道具（与线上一致）
│   ├── migrations/       # 增量迁移（含题库数据 2026-11-21-quiz.sql）
│   └── archive/          # 历史迁移脚本（内容已合并进 schema+seed，仅留档备查）
├── server/
│   ├── app.js            # 入口：挂载路由、静态资源、对账定时任务
│   ├── config.js         # 端口、DB、JWT、宠物衰减等配置
│   ├── db.js             # mysql2 连接池
│   ├── middleware/auth.js
│   ├── services/         # account（记账/对账）、pet（衰减/互动/升级）
│   ├── routes/           # auth/families/members/rules/points/applies/
│   │                      rewards/redemptions/pets/items/stats/todos/quiz/platform
│   └── utils/            # response / id / audit / handler
├── public/               # 前端
│   ├── index.html            # 单页应用入口
│   ├── css/style.css         # 视觉主题 + 宠物/交互动效
│   ├── js/app.js             # 路由与双端页面
│   ├── js/zodiac.js          # 宠物 SVG 形象（16 种，3D 立绘缺失时的兜底）
│   ├── assets/pets/3d/       # 3D 立绘：<species>-1 | <species> | <species>-3（640 + @256）
│   ├── assets/pets/_sheet.png# 宠物总览图（19 只）
│   ├── assets/items/         # 道具图标：<code>.png(512) + <code>@128.png + _sheet.png
│   └── pets-preview.html     # 形象预览（19 只 × 三阶段，共 57 格）
├── _stagegen/            # 三阶段立绘的 AI 原始图（按 <species>-baby|adult 分目录）
├── _itemgen/             # 道具图标的 AI 原始图（按 <code> 分目录）
├── tools/                # 图片处理：_stage_pets.py（三阶段立绘）/ _suit_pets.py（套装立绘：rembg 抠图+对齐底图）/
│                         #   _item_icons.py（道具图标）/ stage-compare.js / refund-retired-items.js（下架道具折算退分）
├── tests/                # 全部测试脚本：24 个（23 个 e2e.*.test.js + smoke.test.js）
└── package.json
```

## 环境要求与初始化

1. 本地已运行 MySQL 8.0，监听 **3366** 端口，账号/密码均为 **root**（可改 `server/config.js`）。
2. 创建数据库并导入结构与初始数据：

```bash
# 进入项目根目录（server/ 的上一级）
mysql -h 127.0.0.1 -P 3366 -u root -p -e "CREATE DATABASE IF NOT EXISTS homepet_points CHARACTER SET utf8mb4;"
mysql -h 127.0.0.1 -P 3366 -u root -p homepet_points < db/schema.sql
mysql -h 127.0.0.1 -P 3366 -u root -p homepet_points < db/seed.sql
# 答题题库：成语填字 456 题 + 小学必背古诗 111 首 + 英语单词 611 词 + 识字组词 360 题（题目现场随机生成），均幂等可重复执行
mysql -h 127.0.0.1 -P 3366 -u root -p homepet_points < db/migrations/2026-11-21-quiz.sql
mysql -h 127.0.0.1 -P 3366 -u root -p homepet_points < db/migrations/2026-11-21-quiz-poem.sql
mysql -h 127.0.0.1 -P 3366 -u root -p homepet_points < db/migrations/2026-11-25-quiz-word.sql
mysql -h 127.0.0.1 -P 3366 -u root -p homepet_points < db/migrations/2026-11-25-quiz-word-expand.sql
```

> `schema.sql` 不包含 `DROP TABLE`，重复导入会报错。需要清空重置时，先执行
> `DROP DATABASE homepet_points;` 再重建后重新导入。

3. 安装后端依赖（安装到隔离目录，运行期通过 `NODE_PATH` 引用）：

```bash
NODE_DIR="$HOME/.workbuddy/binaries/node/workspace"
cd "$NODE_DIR" && node install express mysql2 bcryptjs jsonwebtoken
```

## 启动后端

```bash
NODE_PATH="$HOME/.workbuddy/binaries/node/workspace/node_modules" \
  node server/app.js
```

启动后监听 **http://localhost:3000**，控制台输出：

```
[server] HomePetPoints API listening on http://localhost:3000
[db] MySQL 连接池就绪
[reconcile] 对账通过
```

前端为静态资源，由后端直接托管：浏览器访问 **http://localhost:3000/** 即可。
首次进入点登录页底部的「立即创建家庭」生成家庭码，之后用「家长登录」或「孩子登录」进入。

## 核心业务规则

- **记账幂等**：`grant / deduct / adjust / redeem / buy / adopt` 等写操作必须带 `idempotencyKey`；
  相同键重复提交直接返回首次结果（先于每日上限等校验，保证网络重试安全）。
- **不允许负余额**：扣分类操作扣至 0 并备注「应扣/实扣」差额。
- **兑换状态机**：`pending → approved(待发放) → completed`；拒绝/取消 → 退分 + 库存回补；
  `auto_approve_cost` 内金额自动通过。
- **宠物养成**：**只有正在培养（`is_active=1`）的宠物会衰减**，饱食/心情/清洁随时间下降（最低可降到 0、离线最多补算 72h、永不死亡）；**没在培养的宠物处于休息状态，三项属性完全冻结**；
  饱食 <40 时非喂食互动经验 ×0.5；**抚摸每次 +2 经验 +5 心情，每日上限 6 次**（心情封顶 100，已满不累加；心情加成配在 `server/config.js` 的 `patMoodGain`）；喂食/清洁/玩耍需消耗商城道具；**饱食/清洁/心情已满（100）时不能再用对应道具**（分别拒绝喂食/清洁/玩耍并提示，道具不扣），**抚摸不受此限制**。
  家长可勾选「法定节假日不衰减」，跳过**所有周六周日** + 国务院公布的放假日；**调休补班日（周末要上班/上学）仍照常衰减**（日历见 `server/services/holiday.js`）。
  **升级曲线只认 `level_config.exp_need`**（满级 10 归 0）：服务端升级判定与前端「EXP x/N」都取自这张表，`/pets/mine` 会随宠物下发 `exp_need`，改库即生效；前端只在拿不到该字段时退回 `40+20*(等级-1)` 兜底。
  **满级宠物不能再占培养位**（`config.petMaxLevel`）：满级本身不衰减，如果再让它挂在培养位，其他宠物就永远是「休息中」、状态全部冻结 —— 等于绕过了整个消耗设计。所以 `PATCH /pets/:id/active` 对满级宠物直接 409；养到满级那一刻自动结束培养；`/pets/mine` 也会把历史上「满级却还在培养」的数据顺手纠正成休息。
- **对账**：启动时及每 24h 校验 `account.balance` 与 `SUM(point_transaction.delta)` 是否一致。

## 每日答题（孩子端「答题」）

- **五类任务**，各自独立计分、每天每类只入账一次（流水幂等键 `quiz:{userId}:{type}:{日期}`），**可以无限次练习**：

  | 类型 | 题量 | 达标线 | 奖励 | 出题方式 |
  |------|------|--------|------|----------|
  | 口算 `math` | 10 | 9 | 5 分 | 按 `user.grade` 现场生成（1 年级 20 以内 → 6 年级百分数/小数），不占题库 |
  | 古诗接句 `poem` | 10 | 9 | 5 分 | 诗库 111 首（小学必背 75 首 ∪ 80 首 + 教材增补），每卷随机抽 10 首不同诗，再随机抽句、随机挖上句或下句做接句填空 |
  | 成语 `idiom` | 10 | 9 | 5 分 | 从 228 个常见成语随机挖字，四选一 |
  | 英语单词 `word` | 10 | 9 | 5 分 | 按 `user.grade` 从 `quiz_word`（611 词，1~6 年级各 100 词以上，依据人教版 PEP 常用词分组）抽词，**四选一、两个方向交替**：奇数题「看英语单词选中文意思」，偶数题「看中文意思选英语单词」；干扰项按同批词随机选，英文挡同根变形（play/player）、中文挡互相包含（苹果/苹果树），判分不区分大小写 |
  | 识字组词 `wordcraft` | 10 | 9 | 5 分 | 按 `user.grade` 从 `quiz_wordcraft`（360 题，1~6 年级各 60 题）抽词：词语挖掉一个字、四选一，如「花（ ）」→ 园；干扰项是同音/形近字，人工校对确保只有正确答案能组成该词 |

- **题目语音**（古诗 / 成语 / 识字组词 / 英语单词）：进入题目自动播报题干，题头「🔊 再听一遍」可重播，顶部喇叭按钮可整体关闭（存 `localStorage: hpp_quiz_voice`）。
  - 音频在**构建期**用 edge-tts 预生成到 `public/audio/quiz/`（`node tools/gen-quiz-tts.js` 枚举文本 → `python tools/gen-quiz-tts.py` 合成并压到 16kHz/16kbps），文件名 = `sha1(语言|文本)` 前 16 位 + 语言。
  - 服务端只下发**真实存在**的音频文件（`server/services/quizAudio.js` 的 `audioOf`），缺文件时题目不带 `audio` 字段，前端静默不播，不影响答题。
  - 题干里的空缺统一读作「什么」；英语按题目方向读单词（英文音）或中文意思（中文音）；口算不播。
  - Android WebView 不支持系统 TTS，必须走音频文件；壳里已设 `setMediaPlaybackRequiresUserGesture(false)`，否则自动播放会被拦（旧版 APK 需要重装）。
  - **浏览器自动播放策略**：桌面/手机浏览器在页面「还没被用户点过」时会拒绝 `play()`（刷新或深链直接落在答题页）。被拒时不报错，改为记下这段语音，等下一次 `pointerdown/touchstart/keydown` 补播一次；正常从登录→列表→答题的路径里页面早有用户激活，不受影响。
  - `/audio/` 下的文件是内容哈希命名、永不变化，`server/app.js` 对它单独下发 `Cache-Control: public, max-age=31536000, immutable`，重播零往返；其余静态资源仍是协商缓存。
- **答案不下发**：题干 + 正确答案一起用 AES-256-GCM 密封进票据（`server/services/quiz.js` 的 `seal/unseal`），客户端只拿密文，判分全在服务端；票据绑定 userId、题型、自然日，120 分钟过期。
- **答题进度会保存**（2026-11-26）：每答一题往 `quiz_draft` 写一次（孩子+题型+自然日唯一，存题面票据 + 已填答案 + 当前题号），
  中途退出后重进 App、甚至换了设备，点「继续 3/10」接的还是同一张卷子（题目、选项、已答判定都不变）。
  草稿里存的是密封票据，票据过了 120 分钟有效期也能解出原题、**原样重签**一张新有效期，孩子无感；跨天的草稿自动丢弃。
  交卷成功 / 点「换一批题」会清掉草稿。接口：`POST /quiz/progress`（存进度）、`POST /quiz/start`（默认续答，`{fresh:true}` 换一批）。
- **防重复**：每张卷子带 `token_id`，重复提交（网络重试/刷新）直接回放首次结果，不重复计次、不重复发分。
- **发分**：走 `postTransaction`（`type='bonus'`、`rule_name_snapshot='每日口算/古诗接句/成语/英语单词/识字组词'`），账本、统计、徽章全部自动生效；不依赖 `point_rule`，老家庭无需额外配置。
- **错题本**（2026-11-21）：答错的题自动入库 `quiz_wrong`（同题型 + 归一化题干去重，`qkey=sha1(type|prompt)`），
  之后出题**优先塞进卷子前面**（每卷最多 `config.quiz.retestMax=6` 道，题面带「错题复测」标），复测答对 → `status=fixed`（已复测），
  不再占用优先名额；又错一次 → 自动回到待复测且 `wrong_count+1`。选择题按入库时的选项原样重出；口算按原题重做；英语单词优先按存下的选项重出（旧版填空题错题仍以填空形式复测，不作废）。
  孩子端答题页有「📕 错题本」卡（待复测/已复测两页，带正确答案与释义），家长端概览的今日答题卡也有入口。
- **打开应用的任务提醒**：孩子每次打开 App 检查今日任务，没做完弹一张提醒卡（列出五项完成情况 + 去答题）；
  同一个孩子 **5 分钟内最多弹一次**（时间戳存 `localStorage: hpp_quiz_nudge_<userId>`），切路由 / 回前台不会重复弹，全做完则不弹。
- **家长端**：概览页「📚 今日答题」卡片显示每个孩子五项状态（+N 分 / N/M 题 / 未开始），点「明细」看当天每次作答的逐题对错；
  明细弹窗**按口算题 / 古诗接句 / 成语填字 / 英语单词 / 识字组词五个分类分页**，每类显示练习次数与最佳成绩，每次作答点开即可看全部题目（对的也给答案，错的给出孩子填的答案与正确答案），默认展开每题型的最近一次。
- **题库**：成语在 `quiz_bank`（456 题，`db/migrations/2026-11-21-quiz.sql`）；古诗在 `quiz_poem`（111 首，`db/migrations/2026-11-21-quiz-poem.sql`）；
  英语单词在 `quiz_word`（611 词，按 1~6 年级分组，`db/migrations/2026-11-25-quiz-word.sql` + `2026-11-25-quiz-word-expand.sql`），取词顺序为「本年级 → 不高于本年级 → 全库」，不会给低年级出高年级词；一张卷里两个方向各 5 题，同一个单词和同一条中文释义都不会重复出现；
  识字组词在 `quiz_wordcraft`（360 题，按 1~6 年级各 60 题分组，`db/migrations/2026-11-28-quiz-wordcraft.sql`），题库字段为「词语 + 挖掉的字 + 3 个同音/形近干扰字 + 释义」，取词顺序同样是「本年级 → 不高于本年级 → 全库」。
  古诗题目不落库、每次 `buildQuiz` 现场生成：随机诗 → 随机分句 → 随机挖空，干扰项取「同字数、不同诗」的分句，所以同一首诗每次考的空位都可能不同。
  110 首原文取自 chinese-poetry 并按人教版/部编版教材逐首校对过异文（如「柳色新」「玉门关」「秋收万颗子」「青箬笠」「西北望长安」），另 20 首（词、乐府、清人诗）为人工录入。
- **题目下方有释义**（2026-11-21）：古诗取 `quiz_poem.note`（111 首一句大意，**全部用现代汉语改写、刻意避开原句**，
  构建时用「释义与原文是否有 ≥4 字连续重合」脚本校验过，0 命中；运行时若大意里出现答案整句则整条不显示，兜底防泄题）；
  成语从 `quiz_bank.explain` 现算——去掉开头的「词：」、丢掉「旷开阔／怡愉快」这类逐字注释，只留最后那段真释义，
  再把答案那个字遮成 **○**（否则释义里直接写着答案，等于送分）。识字组词的释义直接来自 `quiz_wordcraft.meaning`，同样把答案字遮成 **○**；口算没有释义。
- 年级未填时按 2 年级出题，孩子端会提示去家长端补填。

## 宠物形象（19 只 · 3D 立绘）

- **物种**：十二生肖（子鼠/丑牛/寅虎/卯兔/辰龙/巳蛇/午马/未羊/申猴/酉鸡/戌狗/亥猪）+ 星光独角兽（unicorn）+ 熊猫（panda）+ 月影灵狐（moonfox）+ 乌龟悠然（turtle）+ 卡皮巴拉（capybara）+ 布偶糯糯（ragdoll）+ 松鼠蓬蓬（squirrel），共 **19 只**。
- **3D 立绘**：`public/assets/pets/3d/` 下每只生肖有 3 张独立立绘（见下方三阶段），均为 640×640 透明 PNG + `@256.png` 缩略图。
  由 AI 生成后经 rembg 抠图、边缘清理、统一留白处理，画风为呆萌毛绒 / 柔性体积光。
  源图与处理脚本：`_stagegen/`（AI 原始图 png/jpg，按 `<species>-baby|teen|adult` 分目录）、`tools/_stage_pets.py`（抠图 + 分阶段留白）、`tools/stage-compare.js`（三阶段对照图）、`_stagegen/_sheets.py`（重建 `_stages.png` / `_sheet.png` 总览）。
- **三阶段（每阶段是真实不同的立绘，不是同一张图缩放）**：

  | 阶段 | 等级 | 文件 | 形态特征 |
  |------|------|------|----------|
  | 幼年 | Lv.1–4 | `<species>-1.png` | 坐姿、头占身长 ~50%、四肢短小、圆肚、眼睛更大更圆、脸颊圆润 |
  | 少年 | Lv.5–9 | `<species>.png` | 站立、比例匀称、神态活泼 |
  | 成年 | Lv.10+ | `<species>-3.png` | 头身比约 1:3、四肢修长、胸肩结实、物种成熟特征（大角 / 高冠 / 展翼 / 盘角 / 长鬃 / 獠牙）、眼神沉稳 |

  - 主体在画布中的占比随阶段递增（0.78 / 0.86 / 0.92），配合形态差异形成「越小越缩、越大越撑」的观感；CSS `.pet-3d-wrap.stage-N` 只做 ±5% 补充缩放。
  - 前端映射集中在 `petArt()`：`STAGE_SUF = { 1: '-1', 2: '', 3: '-3' }`；预览页与切换栏缩略图共用同一套规则。
  - 生成成年态时**必须显式禁止四足姿态**（`BIPEDAL ... FORBIDDEN: quadruped`），否则 AI 会把马、虎、狗、羊画成四足动物，造成「少年直立、成年变兽」的断层。
- **成年特效**：成年态（stage-3）额外叠加金色光环 `pet-aura` 与暖色发光描边，跨阶段时触发全屏「进化啦！」演出。
- **SVG 兜底**：`public/js/zodiac.js` 仍保留参数化 SVG 生成，位图 404 时自动回退（捕获阶段监听 `error`），
  因此断图不会出现空舞台。
- **交互动效**：抚摸 → 爱心 + 挤压弹跳；喂食 → 咀嚼律动 + 飘 EXP；清洁 → 摇摆 + 泡泡；玩耍 → 跳跃；
  平时呼吸浮动；跨阶段触发全屏「进化啦！」演出。
- **预览页**：`/pets-preview.html` 展示 19 只 × 3 阶段（57 格，每格是独立立绘），点击触发抚摸动效；三阶段总览图 `/assets/pets/3d/_stages.png`（3 行 × 19 列）。
- **多宠物与切换**：`user_pet` 中同一孩子可拥有多只，`is_active` 标记当前正在培养的那只（同一时刻至多一只）。界面文案统一叫「培养」，字段名仍是 `is_active`。
  - 宠物页在拥有 ≥2 只时显示「切换宠物」入口（右上角按钮带数量徽标），点开是九宫格弹窗（缩略图 + 名字 + 等级 + 培养中/休息中角标），当前培养的那只高亮，点击即调用 `PATCH /api/pets/:id/active`。
  - 商城领养成功后会询问「是否立即开始培养」，选否则仅收藏、之后在宠物页切换。
  - **只有正在培养的宠物衰减**：换下前先把原来那只按培养时长结算一次（不会「临切换洗状态」），新接手的把 `last_calc_at` 拉到当下，**休息期间不补算**；每只宠物的等级/经验/状态仍独立保存。
- **套装穿戴**（单槽位 `body`：每只宠物同时只能穿 1 套）
  - 套装是「衣服 + 配饰」整体出图：商城「装扮」分类购买后进入背包，**穿戴从背包扣 1 件**；卸下/换装自动**退回背包**。
  - 三个入口：宠物页「🦺 套装」（点空槽选套装、点已穿询问卸下）、商城「我的背包」每条装扮旁的「穿戴」、接口 `POST /api/pets/:id/equip`、`DELETE /api/pets/:id/equip/:slot`。
  - **换装即替换**：同一宠物换新套装时，旧套装在事务内自动退回背包（库存行锁 `SELECT ... FOR UPDATE`），不存在「叠穿」。
  - **槽位与分类以服务端道具定义为准**（`category=wear` / `slot=body`），不信任客户端传值；**幼年期不可穿**（Lv.1–4 直接拒绝，与立绘资产覆盖范围一致）。
  - **套装立绘**：`public/assets/pets/3d/` 下每只宠物 × 每阶段有独立穿套装立绘，命名 `<species><STAGE_SUF>-<suitKey>.png`（如 `rat-winter.png` 少年冬装、`tiger-3-astronaut.png` 成年宇航服）。
    前端只换 `<img>` 的 `src`（`petFigure()`），**零叠加、零滤镜**——衣服颜色烤在图里，不存在错位，也不会被染色滤镜染花。
  - 立绘缺失时 `error` 捕获自动回退该阶段裸宠立绘（`petArt()`），不会出现空舞台。

### 套装立绘怎么生成的（6 套 / 192 张）

以该阶段的**裸宠立绘为底图**做 AI 图生图（锁脸 / 锁双足 / 白底 / 禁四足），保证「还是同一只宠物」；再经 rembg 抠图、按底图包围盒 1.02 倍缩放、底边与水平居中对齐，合成到 640×640 画布：

```bash
python tools/_suit_pets.py   # 抠图断点续跑（已有 _cut.png 跳过），合成与总览每次全量重建
```

- **一图一目录、严格串行**：并行调用 ImageGen 会 output_dir 串目录 + 同秒同名互相覆盖（已两次踩坑），务必串行。
- **必须先裁主体、再均匀缩放**：抠图是 1024×1024 画布，主体只占其中一部分。
  直接 `resize((sw*k, sh*k))` 是把正方形画布缩成非正方形——等于横向挤压 `sw/sh` 倍，
  成品长宽比变成主体长宽比的**平方**（龙 0.71²≈0.50，马 0.49²≈0.24），宠物明显被压扁。
  正确顺序：`crop(主体bbox)` → `resize((sw*k, sh*k))`（此时尺寸与内容同比，才是真均匀缩放）。
- **画布必须透明**：底图只用来取包围盒做对齐参考，绝不垫在套装图下面当背景——
  抠图的半透明边缘和轮廓差会露出底下的裸宠，形成重影/双宠。
- 总览图在 `public/assets/pets/_gear-preview/_suits-<suit>.png`（现有冬装/英雄/宇航/公主 4 套的旧版 12 物种并排图，尚未重出 16 物种版）用于与裸宠并排验收身份一致性；
  排版时**行号必须含阶段**（`(idx//cols)*2 + j`），漏乘 j 会让少年图和成年图叠进同一格，双重曝光酷似重影。
- 长宽比审计：`python tools/_fit_audit.py` 对比每张套装图与底图的长宽比偏差，
  修复压扁 bug 后偏差应收敛到 ±25% 内（hero 披风飘逸偏宽属画风正常）。
- 旧「单件配饰 SVG 叠加层」方案（gear.js / 锚点标定工具链）因错位无法修复已废弃，存档在 `tools/deprecated/`。

## 外观类道具（染色剂）

染色是「花积分改变宠物外观」的道具，在宠物页生效，**必须持有道具**才会扣：

| 道具 | 价格 | 行为 |
|------|------|------|
| 染色剂 | 20 分 | 首次使用某个配色 → 扣 1 个，记录到 `pet_color_unlock`；之后同一根宠物**切换已解锁配色免费**；「原色」永久免费 |

- 配色共 8 种（原色 / 樱花粉 / 柠檬黄 / 薄荷绿 / 天空蓝 / 葡萄紫 / 烈焰红 / 星空灰），表在 `server/services/petColor.js` 与 `public/js/app.js`（两份需同步）。
- 上色用 `hue-rotate + saturate` 注入 CSS 变量 `--ph/--ps`，**只作用于立绘 `<img>`**；变量写在 `.pet-3d` 的 `filter` 里，避免覆盖掉原有投影。
- 接口：`POST /api/pets/:id/color`（`colorKey` 传 `original` 即恢复原色）。
- **染色 × 套装互斥**：套装颜色烤在图里，CSS 滤镜会把衣服染花。穿套装时配色板禁用（`.color-dots.disabled`）+ 点击 toast 拦截；后端仍允许写 `color_key`（脱下套装后颜色继续生效，不会被套装覆盖丢失）。

## 商城与领养定价

- **默认价 = 全局模板价**：`item_template.price` / `pet_template.price` 就是「新建家庭的初始化价格」。
  新建家庭不复制任何覆盖行，直接读到全局价；家长改价只写 `family_item_setting` / `family_pet_setting`，
  覆盖列 `NULL` = 跟随全局、无行 = 全部跟随。所以改默认价 = 用迁移按 `code` 逐条改全局模板，**不要按 id 批量回写**。
- **2026-12-02 起默认价以「樱桃园🍒」家庭设定的价格为准**（迁移 `db/migrations/2026-12-02-shop-default-price.sql`）：

  | 类别 | 默认价 |
  |------|--------|
  | 宠物 common（子鼠/丑牛/巳蛇/未羊/酉鸡/戌狗/亥猪/松鼠） | 20 分 |
  | 宠物 rare（寅虎/卯兔/午马/申猴/熊猫/乌龟/布偶猫） | 30 分 |
  | 宠物 legend（辰龙/独角兽/月影灵狐/卡皮巴拉） | 50 分 |
  | 道具（樱桃园调低的 6 件） | 红苹果 4 / 玩具球 2 / 小窝 8 / 毛线球 3 / 飞盘 5 / 音乐盒 10 |
  | 其余道具 | 保持原价（食品 2~20 / 清洁 2~15 / 玩具 2~10 / 套装 50·75·100 / 染色剂 20） |

- 樱桃园此前用覆盖行把老生肖从 200/300/500 压到 20/30/50；定版后已把这些覆盖价清空（属性、描述的自定义保留），
  该家庭看到的价格一字未变，只是从「家庭自定义」变成「跟随全局」，以后统一调价它会一起生效。

## 商城道具图标（卡通）

- 26 个在售道具各一张卡通图标（食品 9 / 清洁用品 5 / 玩具 5 / 套装 6 / 染色剂 1）：`public/assets/items/<code>.png`（512×512，透明底）+ `<code>@128.png`（商城/背包实际引用尺寸）。
- 统一视觉：3D 搪胶 / 黏土质感、马卡龙配色、白底抠图为透明底，与宠物立绘同一套视觉语言。
- 数据侧靠 `item_template.avatar_key` 关联图标（当前全部填为 `code`）：
  - `GET /api/items`、`GET /api/items/inventory`、`GET /api/pets/mine` 返回的 `equipment` 三处都带 `avatar_key`；
  - 前端 `itemIcon(it, cls)` 统一渲染，**只认 `avatar_key`、不用 code 兜底**——否则未配图的道具会先发一次 404 再回退，回退逻辑形同虚设；
  - `avatar_key` 为空或图片缺失时回退 emoji（food 🍖 / clean 🫧 / toy 🧸 / wear 🎀 / appearance ✨），由捕获阶段的 `error` 监听替换。
- 展示位置：商城道具卡片网格（分类分组 + 稀有度描边 + 价格与购买）、背包每行、宠物页套装槽、喂食/清洁的物品选择弹窗。
- 换图：覆盖 `assets/items/<code>.png` 与 `@128.png` 即可；新增道具填好 `avatar_key` 并放图，不填则自动用 emoji。

> 换阶段立绘：把新的 `<species>-1.png` / `<species>-3.png`（及 `@256`）覆盖进 `3d/` 即可，文件和映射规则不用改。
> 旧库升级：`db/archive/migrate-zodiac.sql`（会重建宠物模板/形态，并给现有孩子补一只宠物）。
> 新建库直接导入 `schema.sql` + `seed.sql` 即可，无需再跑任何迁移脚本。

## API 概览（前缀 `/api`）

| 模块 | 主要接口 |
|------|----------|
| 认证 | `POST /auth/register`、`/auth/login`、`/auth/child-login`、`/auth/child-profiles`、`/auth/logout` |
| 家庭 | `GET/POST /families/`、`GET/PATCH /families/current`、`POST /families/join` |
| 成员 | `GET /members`、`POST /members/child`、`PATCH /members/:id`、`POST /members/:id/disable` |
| 规则 | `GET/POST /rules`、`PATCH/DELETE /rules/:id`、`POST /rules/import-template`、`PATCH /rules/sort` |
| 积分 | `POST /points/grant|deduct|adjust`、`POST /points/:txId/reverse`、`GET /points/transactions|summary` |
| 申请 | `POST /applies`、`GET /applies`、`POST /applies/:id/approve|reject` |
| 奖励 | `GET/POST /rewards`、`PATCH/DELETE /rewards/:id` |
| 兑换 | `POST /redemptions`、`GET /redemptions`、`POST /redemptions/:id/approve|reject|complete|cancel` |
| 宠物 | `GET /pets/templates|mine`、`POST /pets/adopt`、`PATCH /pets/:id/active|name`、`POST /pets/:id/interact|equip|color` |
| 道具 | `GET /items`、`POST /items/:id/buy`、`GET /items/inventory` |
| 统计 | `GET /stats/overview|trend|rules-top` |
| 待办 | `GET /todos` |
| 答题 | 孩子：`GET /quiz/status`、`POST /quiz/start|progress|check|help|submit`、`GET /quiz/wrong`；家长：`GET /quiz/family|detail`、`GET /quiz/wrong?childId=` |
| 平台 | 超管：`POST /platform/login|change-password`、`GET /platform/me|stats|families|families/:id|logs`、`PATCH /platform/families/:id`、`POST /platform/families/:id/reset-owner-password` |

统一返回结构：`{ code: 0, msg, data }`（`code=0` 表示成功）。

## 平台管理端（超级管理员）

运维用的独立后台，入口 **`/admin.html`**，与家长端/孩子端完全隔离（独立表、独立 Token、独立页面）。

- **内置账号**：`administrator` / `Aa111111`（bcrypt 存哈希，迁移 `db/migrations/2026-12-02-platform-admin.sql` 里写入）。
  **首次登录后请立刻在右上角「修改密码」改掉**；密码规则：至少 8 位且同时含字母和数字。
- **能做什么**：
  - 概览：家庭总数 / 正常 / 已禁用 / 家长账号 / 孩子账号 / 宠物总数 / 今日新增；
  - 已注册家庭列表：家庭名、家庭码、主家长、成员数、宠物数、积分合计、状态、注册时间，支持按**家庭名 / 家庭码 / 主家长昵称**搜索和状态筛选、分页；
  - 家庭详情：成员（含余额、宠物数、是否停用）、宠物（等级/经验/饱食/心情/清洁）、最近 10 条积分流水、该家庭的平台操作记录；
  - **禁用 / 启用家庭**：禁用后该家庭**所有账号立即无法登录**（已登录的 Token 也会被 `authenticate` 拒掉），孩子登录、查孩子列表一并拒绝；数据不删，随时可恢复；
  - **重置主家长密码**：留空则生成 10 位随机密码（保证含字母和数字），也可手动指定；明文**只在这次响应里返回一次**，平台不留存，关闭弹窗后不可再查；
  - 操作日志：谁在什么时候禁用了哪个家庭 / 重置了谁的密码，写 `platform_log`。
- **安全设计**：
  - 超管账号存 `platform_admin`，不属于任何家庭；Token 带 `scope=admin`，家庭端 `authenticate` 拒收，平台端 `authenticateAdmin` 也只认带 scope 的 Token，两套身份互不通用；
  - 平台接口每次请求回查管理员状态，停用后立即失效；Token 有效期 12h（`config.adminJwtExpiresIn`）；
  - 登录失败 5 次锁 5 分钟（按用户名，内存计数，重启重置）；账号不存在与密码错误给**同一句提示**，不暴露账号是否存在；
  - 重置密码用 bcrypt(cost=10) 重新哈希，旧密码立即失效；操作日志只记「谁重置了谁」，不记明文。
- **前端**：`public/admin.html` + `js/admin.js` + `css/admin.css`，纯原生脚本，无构建步骤；页面带 `noindex,nofollow`。

## 登录与退出

### 登录页

登录页只有「家长登录 / 孩子登录」两个标签，「创建家庭」移到底部链接（点进去是独立子页，带「← 返回登录」）。

- **家长登录**：家庭码 + 昵称 + 密码；家庭码与昵称会记住并预填，只有密码每次输入。
- **孩子登录**：输入家庭码后按 `GET /auth/child-profiles` 查出**这个家庭真实存在的孩子**（不再从 15 个通用头像里猜），点谁就以谁的身份进。
  - **单孩子家庭：自动选中**，按钮直接变成「以「小明」进入」，一次点击完成。
  - **多孩子家庭：选中一次后记住**（`localStorage.hpp_last`），下次进来自动选中上次那个孩子。
  - **没设 PIN 的孩子不显示 PIN 框**；设了才出现，且必须填（`child-profiles` 返回 `has_pin`）。
- **家庭码**统一转大写、只允许字母数字：**4~12 位**，注册时可自定义，留空则自动生成 6 位（排除易混字符 0/O/1/I/L）。
  孩子登录页输满 4 位即自动查询孩子，所以自定义码（4~12 位）同样能查。
- **自定义家庭码**（`POST /auth/register` 的 `inviteCode`，可选）：
  - 规则：4~12 位字母/数字，后端统一转大写入库；空格、符号、中文一律拒绝；
  - 全局唯一，被占用返回 `code=409`「家庭码 XXX 已被占用」，前端就地提示、不创建家庭；
  - 并发撞码由 `family.uk_invite_code` 兜底（捕获 `ER_DUP_ENTRY` 转成同样的友好提示）；
  - 家长端注册页有「家庭码（可选）」输入框，实时转大写并过滤非法字符；`POST /families/` 也支持同样参数。

`POST /auth/child-login` 的入参优先级：`childId`（推荐，精确到人）→ `avatarKey`（兼容旧调用）→ 都不传时：该家庭只有 1 个孩子直接放行，多个则返回「这个家庭有多个孩子，请选择是谁」。跨家庭的 `childId` 会被拒。

退出入口（双端均已提供）：

- **家长端**：桌面版左侧导航底部「🚪 退出登录」；移动端（≤768px 时侧边栏隐藏）进入「⚙️ 设置」页底部「账号」卡片内的「退出登录」。
- **孩子端**：「👤 我的」页底部「🚪 退出登录」。
- **形象预览页**（`/pets-preview.html`）：顶部固定栏含「← 返回应用」与「🚪 退出登录」。

点击后流程：二次确认 → 清除浏览器本地会话（`localStorage.hpp_store` 中的 token/user/family）→ 关闭弹窗、复位到「家长登录」标签 → 回到登录页并提示「已退出登录」；同时异步调用 `POST /auth/logout` 写入审计日志（`audit_log.action = user.logout`）。

实现要点（避免"点了没反应"）：

- 退出按钮统一用 `data-logout` **事件委托**，不依赖各页面单独绑定；孩子端「我的」页把退出卡片放在数据加载之外，接口异常也能退出。
- 跳转用 `history.replaceState` + 主动 `render()`，不依赖 `hashchange`（部分移动端 WebView 不触发），也不产生可回退的已登录历史。
- 全局 `error` / `unhandledrejection` 兜底提示；登录页底部显示**前端版本号**，用于确认浏览器加载的是最新脚本。

> Token 为无状态 JWT，服务端不维护会话、不做吊销，退出以客户端清除凭证为准。若需要「退出即让旧 Token 立刻失效」，需额外引入 token 版本号（`user.token_version`）或黑名单表。

## 前端回归测试（jsdom E2E）

```bash
# 需先启动后端；jsdom 仅用于测试环境
npm i -D jsdom
NODE_PATH=<node_modules 路径> node tests/e2e.login.test.js
NODE_PATH=<node_modules 路径> node tests/e2e.logout.test.js
NODE_PATH=<node_modules 路径> node tests/e2e.refresh.test.js
NODE_PATH=<node_modules 路径> node tests/e2e.pet-switch.test.js
NODE_PATH=<node_modules 路径> node tests/e2e.equip.test.js
NODE_PATH=<node_modules 路径> node tests/e2e.appearance.test.js
NODE_PATH=<node_modules 路径> node tests/e2e.stage-art.test.js
NODE_PATH=<node_modules 路径> node tests/e2e.item-icons.test.js
NODE_PATH=<node_modules 路径> node tests/e2e.items-more.test.js
```

> **测试会污染数据库**——每个 e2e 都会注册一个新家庭，几十个用例跑完会堆积数百个测试家庭。
> 跑完务必清理，默认只保留「樱桃树」家庭及其全部关联数据：
>
> ```bash
> node tools/run-e2e.js                     # 推荐：跑全部用例，结束时自动清理
> node tools/cleanup-test-data.js           # 只清理（默认保留「樱桃树」）
> node tools/cleanup-test-data.js --dry-run # 只看各表数量，不删
> node tools/cleanup-test-data.js --list    # 列出当前所有家庭
> node tools/cleanup-test-data.js --keep 某家庭名
> ```
>
> 清理前建议先备份：`mysqldump -h 127.0.0.1 -P 3366 -u root -proot homepet_points > db/backup/xxx.sql`

- `e2e.login.test.js`（51 项）：登录页只剩 2 个标签且创建家庭在底部、注册子页可进可返且不影响 hash、孩子列表取自真实数据、单孩子自动选中、多孩子须选人且记住上次选择、PIN 按需显示、家庭码自动大写、家长码/昵称预填，以及后端 `child-login` 的四种入参与跨家庭拦截。
- `e2e.logout.test.js`（22 项）：家长端设置页退出、孩子端「我的」退出、数据接口失败时仍可退出、连点防抖、退出不新增可回退历史、预览页返回/退出。
- `e2e.refresh.test.js`（16 项）：在 `#/c/pet`、`#/c/mine`、`#/p/overview` 直接刷新都能正常渲染；无会话或 token 失效时回落登录页并清理脏数据；带有效会话访问根路径直达首页（不闪登录页）。
- `e2e.pet-switch.test.js`（37 项）：拥有多只宠物时渲染切换入口、高亮当前培养的那只、培养中/休息中角标、点击切换后前后端 `is_active` 同步且始终只有 1 只；仅 1 只时不显示切换入口；**满级宠物不能再占培养位**（设满级后自动退出培养、切回去被 409 拒绝、弹窗标「已满级」且禁用、养到满级那一刻自动结束培养）。
- `e2e.equip.test.js`（41 项）：未购买不能穿、幼年期（Lv<5）被服务端拒绝、穿戴扣背包且落 `body` 单槽、宠物页「套装」槽亮起、立绘换成套装图（`<species>-winter.png`，`data-suit` 标记）且不再有叠加层、穿套装时配色板禁用；换装旧款自动退包、点槽位卸下后退回背包并还原裸宠立绘、成年态（stage 3）走 `-3` 后缀资产、商城背包「穿戴」入口生效、穿套装时点配色被 toast 拦截且 `color_key` 不变。
- `e2e.appearance.test.js`（36 项）：没有染色剂不能染色、购买后解锁并扣道具、未解锁配色仍需道具、已解锁免费切换、恢复原色保留解锁记录、后端不因穿套装而拒绝染色；宠物页 8 色板 + 套装态禁用 + 点禁用色 toast 拦截 + 脱下后恢复可点、点未解锁色弹确认并真正写入且立绘挂 `--ph` 变量、背包外观道具「去使用」入口。
- `e2e.badges.test.js`（33 项）：徽章定义/进度/领取口径、家长自定义阶段目标、可见性与跨家庭隔离。
- `e2e.stage-art.test.js`（13 项）：19 物种 × 3 阶段 × 2 尺寸资产齐全且三阶段文件互不相同；宠物页按 `stage` 加载 `-1` / 原图 / `-3` 且包装层 class 同步；预览页 57 格逐格按阶段取图。
- `e2e.item-icons.test.js`（25 项）：26 个道具图标资产齐全；`/items`、`/items/inventory` 均返回 `avatar_key` 且能对上文件；商城渲染 26 张卡片且每张带图标、按分类分组、epic 有描边；背包带图标；`avatar_key` 为空时回退 emoji 且不发图片请求。
- `e2e.items-more.test.js`（60 项）：食品 9 种 / 用品 10 种的**每一件**都能买、能喂食或清洁玩耍、用完背包扣 1（上轮染色剂之所以成死道具，就是因为商城有 N 个分类只测了 3 个）；效果字段必须落在后端支持范围内；**饱食/清洁/心情已满（100）时对应道具被拒且不扣库存，抚摸不受此限制**；价格高低两端都有覆盖；装扮分类恰为 6 套套装、下架的单件配饰 code 不再出现在商城；**192 张套装立绘（16 物种 × 少年/成年 × 6 套装）资产齐全且非空**（sharp 抽验证证主体像素占比在合理区间）。

> **刷新卡「加载中…」的成因**（已修复）：`location.hash = 相同值` 不会触发 `hashchange`。旧 `boot()` 仅调用 `navTo()` 且仅在 `hash` 为空时才手动 `render()`，因此当浏览器 URL 已停留在某个子路由时（如刷新 `#/c/pet`），`render()` 永不执行，页面停在 `index.html` 里硬编码的「加载中…」。现 `navTo()` 对同值直接渲染，`boot()` 改为「先渲染、再异步校验 token」，并给所有请求加了 12s 超时 + 8s 加载兜底重试按钮。

## 冒烟测试

```bash
node tests/smoke.test.js
```

按序跑通：注册→建家庭→导入默认规则→建孩子（首只宠物由孩子自选）→grant（含幂等校验）→调账→孩子登录→建奖励→兑换→审批→领养付费宠物→抚摸升级→商城购买→喂食→撤销流水→统计→待办聚合。

## Android 安装包（WebView 壳）

App 本体就是这个 H5，APK 只是个 WebView 外壳（`com.hpp.webapp`，约 17 KB），打开后加载固定服务器地址。

- 工程在工程目录外的 `D:/workspace/mine/hpp-android`（`app/src/main/java/com/hpp/webapp/MainActivity.java`）。
- 服务器地址写死在 `MainActivity.DEFAULT_URL`（当前 `http://61.149.4.34:3003`）；换服务器要改这里重新打包。
- 打包（不依赖 Gradle，直接用 SDK 的 aapt2 / d8 / apksigner）：

```bash
cd /d/workspace/mine/hpp-android
node build-apk.js            # versionCode 4 / versionName 1.3
node build-apk.js 5 1.4      # 指定新版本号
```

  产物 `HomePetPoints-v<版本>-61.149.4.34.apk`。用的是标准 Android Debug 签名（`~/.android/debug.keystore`），
  与历史版本签名一致，可覆盖安装升级；换签名会导致必须卸载重装。
- 官网下载按钮读 `public/download/` 下的文件：把产物复制成 `public/download/shenshou-<版本>.apk`，
  并同步 `public/site/index.src.html` 里 `SITE.downloadUrl / version / size`，再跑一次 `node tools/build-site.js`。

## 说明

- 项目路径在本机含一个不可见字符（零宽连字符），在终端/脚本中请直接使用已验证过的绝对路径，避免手工输入路径时遗漏。
- 前端为单页 H5，按 `location.hash` 路由；家长端 7 个页面（桌面侧栏全展示，移动端底部 4 个主 Tab），孩子端 4 个页面。
