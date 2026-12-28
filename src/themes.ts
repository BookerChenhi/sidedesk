export interface BgTheme {
  id: string;
  name: string;
  desc: string;
  isDark: boolean;
  bg: string;
  card: string;
  dock: string;
  border: string;
  subtle: string;
  text: string;
  text2: string;
  text3: string;
  weekend: string;
}

export const BG_THEMES: BgTheme[] = [
  {
    id: "paper",
    name: "暖纸柔白",
    desc: "温润米白纸感 · 默认全天护眼",
    isDark: false,
    bg: "#F5F4F0",
    card: "#FDFCFA",
    dock: "rgba(253, 252, 250, 0.94)",
    border: "#E6E4DD",
    subtle: "#EFECE6",
    text: "#2C2E33",
    text2: "#5E626A",
    text3: "#858992",
    weekend: "#F8F7F3",
  },
  {
    id: "sage",
    name: "豆沙浅绿",
    desc: "经典护眼豆绿 · 久盯屏幕最轻松",
    isDark: false,
    bg: "#EDF4EE",
    card: "#F9FCF9",
    dock: "rgba(249, 252, 249, 0.94)",
    border: "#D8E6DB",
    subtle: "#E5EFE7",
    text: "#26322B",
    text2: "#526358",
    text3: "#7B8D81",
    weekend: "#F1F7F2",
  },
  {
    id: "mist",
    name: "晴雾浅蓝",
    desc: "清爽淡雾灰蓝 · 平静专注高效",
    isDark: false,
    bg: "#EDF2F7",
    card: "#FAFBFD",
    dock: "rgba(250, 251, 253, 0.94)",
    border: "#DCE4EE",
    subtle: "#E7EEF6",
    text: "#242D38",
    text2: "#526072",
    text3: "#7C8A9B",
    weekend: "#F2F6FA",
  },
  {
    id: "apricot",
    name: "奶杏微暖",
    desc: "柔和奶油暖调 · 温柔松弛治愈",
    isDark: false,
    bg: "#F7F1E8",
    card: "#FFFCF8",
    dock: "rgba(255, 252, 248, 0.94)",
    border: "#EAE0D2",
    subtle: "#F2EAE0",
    text: "#332C26",
    text2: "#665B51",
    text3: "#918579",
    weekend: "#FAF5EE",
  },
  {
    id: "lilac",
    name: "烟灰微紫",
    desc: "极淡丁香灰紫 · 优雅静谧高级",
    isDark: false,
    bg: "#F2F0F6",
    card: "#FCFBFD",
    dock: "rgba(252, 251, 253, 0.94)",
    border: "#E4DFEC",
    subtle: "#ECE8F3",
    text: "#2D2A35",
    text2: "#5E586B",
    text3: "#878196",
    weekend: "#F6F4FA",
  },
  {
    id: "charcoal",
    name: "柔炭深色",
    desc: "柔和炭灰暗色 · 夜间加班不刺眼",
    isDark: true,
    bg: "#1A1B1E",
    card: "#222429",
    dock: "rgba(34, 36, 41, 0.94)",
    border: "#31343C",
    subtle: "#282B32",
    text: "#E6E5E0",
    text2: "#A6A8B0",
    text3: "#82858E",
    weekend: "rgba(255, 255, 255, 0.025)",
  },
];

export const SOFT_COLORS = [
  { id: "blue", color: "#487BB8", bg: "#E4EEF9", label: "雾蓝" },
  { id: "green", color: "#4E934A", bg: "#E4F3E1", label: "豆绿" },
  { id: "teal", color: "#2D8894", bg: "#DCEFF1", label: "水青" },
  { id: "purple", color: "#7561AC", bg: "#EBE5F8", label: "柔紫" },
  { id: "amber", color: "#CC7E32", bg: "#FAEAD6", label: "暖杏" },
  { id: "rose", color: "#B86E7C", bg: "#F9F0F2", label: "藕粉" },
];

export function getSoftColor(id: string) {
  return SOFT_COLORS.find((c) => c.id === id) || SOFT_COLORS[4];
}

export function applyPresetTheme(themeId: string): boolean {
  const t = BG_THEMES.find((x) => x.id === themeId) || BG_THEMES[0];
  const root = document.documentElement;
  root.classList.toggle("sd-dark", t.isDark);
  root.style.setProperty("--sd-bg", t.bg);
  root.style.setProperty("--sd-card", t.card);
  root.style.setProperty("--sd-input-bg", t.isDark ? "#1D1F24" : t.card);
  root.style.setProperty("--sd-dock", t.dock);
  root.style.setProperty("--sd-border", t.border);
  root.style.setProperty("--sd-border-subtle", t.subtle);
  root.style.setProperty("--sd-text", t.text);
  root.style.setProperty("--sd-text-2", t.text2);
  root.style.setProperty("--sd-text-3", t.text3);
  root.style.setProperty("--sd-weekend", t.weekend);
  return t.isDark;
}

export function applyCustomBgTheme(hex: string): boolean {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const isDark = lum < 0.45;

  const root = document.documentElement;
  root.classList.toggle("sd-dark", isDark);
  root.style.setProperty("--sd-bg", hex);
  root.style.setProperty(
    "--sd-card",
    isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(255, 255, 255, 0.86)"
  );
  root.style.setProperty(
    "--sd-input-bg",
    isDark ? "rgba(0, 0, 0, 0.25)" : "rgba(255, 255, 255, 0.94)"
  );
  root.style.setProperty(
    "--sd-dock",
    isDark ? "rgba(30, 32, 38, 0.92)" : "rgba(255, 255, 255, 0.92)"
  );
  root.style.setProperty(
    "--sd-border",
    isDark ? "rgba(255, 255, 255, 0.12)" : "rgba(44, 46, 51, 0.11)"
  );
  root.style.setProperty(
    "--sd-border-subtle",
    isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(44, 46, 51, 0.06)"
  );
  root.style.setProperty("--sd-text", isDark ? "#ECEBE6" : "#2A2C30");
  root.style.setProperty("--sd-text-2", isDark ? "#B2B4BC" : "#585C64");
  root.style.setProperty("--sd-text-3", isDark ? "#8B8E98" : "#7D828C");
  root.style.setProperty(
    "--sd-weekend",
    isDark ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.02)"
  );
  return isDark;
}
