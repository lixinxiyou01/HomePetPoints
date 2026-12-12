// HomePetPoints 后端配置
// 可通过环境变量覆盖（便于部署）。本地默认连接 3366 上的 homepet_points。
const config = {
  port: Number(process.env.PORT || 3000),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3366),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'homepet_points',
    connectionLimit: 10,
    waitForConnections: true,
    // 统一按 +08:00 处理 DATETIME（家庭默认 Asia/Shanghai，服务器也设为该时区）
    timezone: '+08:00',
  },
  jwtSecret: process.env.JWT_SECRET || 'homepet_points_dev_secret_change_me',
  jwtExpiresIn: '30d',
  // 平台超管：独立 Token（带 scope=admin），有效期比家长短，禁用超管账号后立即失效
  adminJwtExpiresIn: process.env.ADMIN_JWT_EXPIRES_IN || '12h',
  // 业务常量
  pinMaxAttempts: 5,          // 孩子 PIN 连续错误锁定阈值
  reverseWindowMinutes: 5,     // 流水可撤销窗口
  patDailyLimit: 6,           // 每日抚摸次数
  patMoodGain: 5,             // 每次抚摸加的心情（满 100 时按实际生效值记日志）
  petDecay: {                 // 宠物状态衰减（每小时）
    satiety: 2,
    mood: 3,
    clean: 1.5,
    min: 0,                   // 下限 0：可降到 0，但仍永不死亡/掉级
    maxHours: 72,             // 离线补算上限
  },
  // 满级（与 level_config 的最高级一致）。满级宠物不再消耗状态，也**不允许**再设为「培养中」：
  // 否则可以把满级宠物一直挂在培养位，让其他宠物的状态永远冻结（休息中不衰减）
  petMaxLevel: 10,
  invCodeLen: 6,
  // 每日答题：五类任务各自独立计分，一天每类只能入账一次（流水幂等键兜底）
  quiz: {
    math: { name: '口算', total: 10, pass: 9, score: 5, mode: 'input' },
    poem: { name: '古诗接句', total: 10, pass: 9, score: 5, mode: 'choice' },
    idiom: { name: '成语', total: 10, pass: 9, score: 5, mode: 'choice' },
    // 英语单词四选一：奇数题看英语选中文，偶数题看中文选英语（按孩子年级出词）
    word: { name: '英语单词', total: 10, pass: 9, score: 5, mode: 'choice' },
    // 识字组词：给词语挖掉一个字，从 4 个同音/形近字里选出正确的（按年级出题）
    wordcraft: { name: '识字组词', total: 10, pass: 9, score: 5, mode: 'choice' },
    // 阅读理解：一天 2 篇短文、每篇 5 题（字词/提取/推断/主旨各按固定顺序）
    // 同一篇的不同段落可以出不同题组，按题组排重，30 天内不重复
    read: { name: '阅读理解', total: 10, pass: 9, score: 5, mode: 'choice' },
    tokenMinutes: 120,          // 题目票据有效期（够孩子慢慢做完）
    secret: process.env.QUIZ_SECRET || 'hpp_quiz_seal_2026',
    // 错题本：每张卷子最多先塞几道待复测的错题（剩下的位置才出新题）
    retestMax: Number(process.env.QUIZ_RETEST_MAX || 6),
  },
};

module.exports = config;
