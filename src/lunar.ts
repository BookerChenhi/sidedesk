/**
 * Offline Chinese Lunar Calendar (1900 - 2100) + 24 Solar Terms + Traditional Festivals.
 * Zero external dependencies; verified against astronomical Chinese calendar dates.
 */

const LUNAR_INFO: number[] = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x055c0, 0x0ab60, 0x096d5, 0x092e0,
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
  0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
  0x0d520,
];

const SOLAR_TERM_INFO: number[] = [
  0, 21208, 42467, 63836, 85337, 107014, 128867, 150921, 173149, 195551, 218072, 240693,
  263343, 285989, 308563, 331033, 353350, 375494, 397447, 419210, 440795, 462224, 483532, 504758,
];

const SOLAR_TERM_NAMES = [
  "小寒", "大寒", "立春", "雨水", "惊蛰", "春分",
  "清明", "谷雨", "立夏", "小满", "芒种", "夏至",
  "小暑", "大暑", "立秋", "处暑", "白露", "秋分",
  "寒露", "霜降", "立冬", "小雪", "大雪", "冬至",
];

const GAN = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
const ZHI = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
const ZODIAC = ["鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"];

const MONTH_CN = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"];
const DAY_PREFIX = ["初", "十", "廿", "三"];
const DAY_NUM = ["日", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

function leapMonth(year: number): number {
  return LUNAR_INFO[year - 1900] & 0xf;
}

function leapDays(year: number): number {
  if (leapMonth(year)) {
    return (LUNAR_INFO[year - 1900] & 0x10000) !== 0 ? 30 : 29;
  }
  return 0;
}

function monthDays(year: number, month: number): number {
  return (LUNAR_INFO[year - 1900] & (0x10000 >> month)) !== 0 ? 30 : 29;
}

function lunarYearDays(year: number): number {
  let sum = 348;
  for (let i = 0x8000; i > 0x8; i >>= 1) {
    sum += (LUNAR_INFO[year - 1900] & i) !== 0 ? 1 : 0;
  }
  return sum + leapDays(year);
}

function formatLunarDay(day: number): string {
  if (day === 10) return "初十";
  if (day === 20) return "二十";
  if (day === 30) return "三十";
  return DAY_PREFIX[Math.floor(day / 10)] + DAY_NUM[day % 10];
}

function getSolarTermDay(year: number, n: number): number {
  // Base epoch: 1900-01-06 02:05 UTC
  const ms = 31556925974.7 * (year - 1900) + SOLAR_TERM_INFO[n] * 60000 + Date.UTC(1900, 0, 6, 2, 5);
  // Convert to UTC+8 (China Standard Time)
  const cst = new Date(ms + 8 * 3600 * 1000);
  return cst.getUTCDate();
}

function getSolarTermName(year: number, month: number, day: number): string {
  const idx1 = (month - 1) * 2;
  const idx2 = idx1 + 1;
  if (getSolarTermDay(year, idx1) === day) return SOLAR_TERM_NAMES[idx1];
  if (getSolarTermDay(year, idx2) === day) return SOLAR_TERM_NAMES[idx2];
  return "";
}

function getLunarFestival(
  year: number,
  month: number,
  day: number,
  isLeap: boolean
): string {
  if (isLeap) return "";
  if (month === 1 && day === 1) return "春节";
  if (month === 1 && day === 15) return "元宵";
  if (month === 2 && day === 2) return "龙抬头";
  if (month === 5 && day === 5) return "端午";
  if (month === 7 && day === 7) return "七夕";
  if (month === 7 && day === 15) return "中元";
  if (month === 8 && day === 15) return "中秋";
  if (month === 9 && day === 9) return "重阳";
  if (month === 12 && day === 8) return "腊八";
  if (month === 12 && day === 23) return "小年";
  if (month === 12 && day === monthDays(year, 12)) return "除夕";
  return "";
}

export interface LunarInfo {
  lunarYear: number;
  lunarMonth: number;
  lunarDay: number;
  isLeap: boolean;
  monthText: string; // e.g. "正月", "闰六月", "冬月"
  dayText: string; // e.g. "初一", "廿二"
  monthDay: string; // e.g. "十一月廿二" or "闰六月初五"
  ganZhiYear: string; // e.g. "丙午年"
  zodiac: string; // e.g. "马"
  festival: string; // e.g. "春节" / "中秋" / ""
  solarTerm: string; // e.g. "清明" / "冬至" / ""
  shortText: string; // Compact text for calendar cells
  isHighlight: boolean; // True for traditional festivals or 24 solar terms
  fullText: string; // e.g. "丙午(马)年 冬月廿二"
}

const lunarCache = new Map<string, LunarInfo>();

export function getLunarInfo(dateStr: string): LunarInfo | null {
  if (!dateStr || dateStr.length < 10) return null;
  const cached = lunarCache.get(dateStr);
  if (cached) return cached;

  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  if (!year || year < 1900 || year > 2100 || !month || !day) return null;

  const baseUtc = Date.UTC(1900, 0, 31);
  const targetUtc = Date.UTC(year, month - 1, day);
  let offset = Math.round((targetUtc - baseUtc) / 86400000);
  if (offset < 0) return null;

  let lunarYear = 1900;
  let daysInYear = 0;
  for (lunarYear = 1900; lunarYear <= 2100 && offset > 0; lunarYear++) {
    daysInYear = lunarYearDays(lunarYear);
    if (offset < daysInYear) break;
    offset -= daysInYear;
  }

  const leap = leapMonth(lunarYear);
  let isLeap = false;
  let leapVisited = false;
  let lunarMonth = 1;
  let daysInMonth = 0;

  for (lunarMonth = 1; lunarMonth <= 12 && offset >= 0; lunarMonth++) {
    if (leap > 0 && lunarMonth === leap + 1 && !leapVisited) {
      --lunarMonth;
      isLeap = true;
      leapVisited = true;
      daysInMonth = leapDays(lunarYear);
    } else {
      isLeap = false;
      daysInMonth = monthDays(lunarYear, lunarMonth);
    }
    if (offset < daysInMonth) break;
    offset -= daysInMonth;
  }

  const lunarDay = offset + 1;
  const monthPrefix = isLeap ? "闰" : "";
  const monthName = MONTH_CN[lunarMonth - 1] || String(lunarMonth);
  const monthText = `${monthPrefix}${monthName}月`;
  const dayText = formatLunarDay(lunarDay);
  const monthDay = `${monthText}${dayText}`;

  const gzOffset = (lunarYear - 1900 + 36) % 60;
  const ganZhiYear = `${GAN[gzOffset % 10]}${ZHI[gzOffset % 12]}年`;
  const zodiac = ZODIAC[gzOffset % 12];

  const festival = getLunarFestival(lunarYear, lunarMonth, lunarDay, isLeap);
  const solarTerm = getSolarTermName(year, month, day);

  const shortText = festival || solarTerm || (lunarDay === 1 ? monthText : dayText);
  const isHighlight = Boolean(festival || solarTerm);
  const fullText = `${ganZhiYear.slice(0, 2)}(${zodiac})年 ${monthDay}`;

  const info: LunarInfo = {
    lunarYear,
    lunarMonth,
    lunarDay,
    isLeap,
    monthText,
    dayText,
    monthDay,
    ganZhiYear,
    zodiac,
    festival,
    solarTerm,
    shortText,
    isHighlight,
    fullText,
  };
  lunarCache.set(dateStr, info);
  return info;
}
