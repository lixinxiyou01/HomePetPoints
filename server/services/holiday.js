// 法定节假日判定（国务院办公厅放假调休安排）
// 数据来源：
//   2025: https://www.gov.cn/zhengce/content/202411/content_6986382.htm
//   2026: https://www.gov.cn/gongbao/2025/issue_12406/202511/content_7048922.html
// 每年国务院公布次年安排后，在 CALENDAR 里补一段即可，无需改库、无需改业务代码。
//
// off  = 放假日期区间（含首尾，含连休覆盖的周末）
// work = 调休补班日（周末但要上班/上课）
// 判定口径：官方放假日期 + 所有周六周日都算「免衰减日」；
// 但 work（调休补班日）照常衰减 —— 那一天孩子要上学、家长要上班，按工作日算。
// 未收录年份（安排尚未公布）按「周末免衰减、工作日衰减」近似判定，
// 避免功能静默失效；公布后请补数据。

const CALENDAR = {
  2025: {
    off: [
      ['2025-01-01', '2025-01-01'], // 元旦 1 天
      ['2025-01-28', '2025-02-04'], // 春节 8 天
      ['2025-04-04', '2025-04-06'], // 清明 3 天
      ['2025-05-01', '2025-05-05'], // 劳动节 5 天
      ['2025-05-31', '2025-06-02'], // 端午 3 天
      ['2025-10-01', '2025-10-08'], // 国庆+中秋 8 天
    ],
    work: ['2025-01-26', '2025-02-08', '2025-04-27', '2025-09-28', '2025-10-11'],
  },
  2026: {
    off: [
      ['2026-01-01', '2026-01-03'], // 元旦 3 天
      ['2026-02-15', '2026-02-23'], // 春节 9 天
      ['2026-04-04', '2026-04-06'], // 清明 3 天
      ['2026-05-01', '2026-05-05'], // 劳动节 5 天
      ['2026-06-19', '2026-06-21'], // 端午 3 天
      ['2026-09-25', '2026-09-27'], // 中秋 3 天
      ['2026-10-01', '2026-10-07'], // 国庆 7 天
    ],
    work: ['2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10'],
  },
};

const TZ_OFFSET_MS = 8 * 3600000; // 与 config.db.timezone '+08:00' 保持一致
const pad = (n) => String(n).padStart(2, '0');

// 时间戳 -> 北京时间日期 YYYY-MM-DD
function beijingDay(ts) {
  const d = new Date(ts + TZ_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// 时间戳所在北京时间日期的下一天 00:00（绝对时间戳）
function nextBeijingDay(ts) {
  const d = new Date(ts + TZ_OFFSET_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - TZ_OFFSET_MS;
}

// 某日是否为「免衰减」的法定放假日
function isHoliday(day) {
  const year = Number(day.slice(0, 4));
  const cal = CALENDAR[year];
  // 调休补班日排在最前：即便落在周六周日也按工作日衰减（要上学、要上班）
  if (cal && cal.work.indexOf(day) >= 0) return false;
  // 周六周日一律免衰减
  const dow = new Date(`${day}T04:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) return true;
  if (!cal) return false;                      // 未公布年份：工作日无假期数据，按衰减处理
  return cal.off.some(([from, to]) => day >= from && day <= to);
}

function hasCalendar(year) {
  return Object.prototype.hasOwnProperty.call(CALENDAR, String(year));
}

// 统计 [last, now] 区间内真正需要衰减的小时数。
// 离线补算窗口仍是 maxHours（取最近 maxHours 小时），窗口内按北京时间逐日切片，跳过假期。
function countDecayHours(lastMs, nowMs, { holidayOff, maxHours }) {
  const capMs = maxHours * 3600000;
  let start = lastMs;
  if (nowMs - start > capMs) start = nowMs - capMs;
  if (start >= nowMs) return 0;
  if (!holidayOff) return (nowMs - start) / 3600000;

  let ms = 0;
  let cursor = start;
  let guard = 0;
  while (cursor < nowMs && guard++ < 1000) {
    const day = beijingDay(cursor);
    const end = Math.min(nowMs, nextBeijingDay(cursor));
    if (!isHoliday(day)) ms += end - cursor;
    cursor = end;
  }
  return ms / 3600000;
}

module.exports = { isHoliday, beijingDay, hasCalendar, countDecayHours, CALENDAR };
