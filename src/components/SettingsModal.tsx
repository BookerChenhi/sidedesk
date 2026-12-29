import React, { useEffect, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  exportBackup,
  getAutostartEnabled,
  importBackup,
  importHolidaysJson,
  isTauri,
  openDataFolder,
  setAutostartEnabled,
  todayStr,
} from "../api";

interface SettingsModalProps {
  open: boolean;
  dataDir: string;
  alwaysOnTop: boolean;
  clickOutsideCollapse: boolean;
  autoHideEnabled: boolean;
  autoRollover: boolean;
  onToggleAlwaysOnTop: () => void;
  onToggleClickOutsideCollapse: (val: boolean) => void;
  onToggleAutoHide: (val: boolean) => void;
  onToggleAutoRollover: (val: boolean) => void;
  onOpenTheme: () => void;
  onReloadData: () => Promise<void>;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  dataDir,
  alwaysOnTop,
  clickOutsideCollapse,
  autoHideEnabled,
  autoRollover,
  onToggleAlwaysOnTop,
  onToggleClickOutsideCollapse,
  onToggleAutoHide,
  onToggleAutoRollover,
  onOpenTheme,
  onReloadData,
  onToast,
  onClose,
}) => {
  const [autostart, setAutostart] = useState(false);

  useEffect(() => {
    if (open && isTauri()) {
      void getAutostartEnabled().then(setAutostart);
    }
  }, [open]);

  if (!open) return null;

  const handleAutostartChange = async (checked: boolean) => {
    try {
      await setAutostartEnabled(checked);
      setAutostart(checked);
      onToast(checked ? "已开启开机自启" : "已关闭开机自启");
    } catch (err) {
      onToast(`设置开机自启失败: ${String(err)}`);
    }
  };

  const handleExportZip = async () => {
    try {
      const dest = await saveDialog({
        defaultPath: `SideDesk-备份-${todayStr()}.zip`,
        filters: [{ name: "ZIP 备份包", extensions: ["zip"] }],
      });
      if (!dest) return;
      await exportBackup(dest);
      onToast("已导出完整备份（含数据库与全部图片附件，不含 AI API Key）");
    } catch (err) {
      onToast(`导出失败: ${String(err)}`);
    }
  };

  const handleImportZip = async () => {
    try {
      const src = await openDialog({
        multiple: false,
        filters: [{ name: "ZIP 备份包", extensions: ["zip"] }],
      });
      if (!src || Array.isArray(src)) return;
      await importBackup(src);
      await onReloadData();
      onToast("备份已成功还原（旧数据已自动备份为 .bak）");
    } catch (err) {
      onToast(`恢复失败: ${String(err)}`);
    }
  };

  const handleImportHolidays = async () => {
    try {
      const src = await openDialog({
        multiple: false,
        filters: [{ name: "节假日 JSON 文件", extensions: ["json"] }],
      });
      if (!src || Array.isArray(src)) return;
      const count = await importHolidaysJson(src);
      await onReloadData();
      onToast(`已导入 ${count} 条节假日/调休数据`);
    } catch (err) {
      onToast(`导入失败: ${String(err)}`);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 backdrop-blur-xs p-4"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-5 shadow-2xl max-h-[88vh] overflow-y-auto sd-scroll"
        style={{ background: "var(--sd-card)", borderColor: "var(--sd-border)", color: "var(--sd-text)" }}
      >
        <h3 className="text-base font-semibold mb-3">设置与本地数据</h3>

        <div className="space-y-3 text-xs">
          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: "var(--sd-border)" }}>
            <div>
              <div className="font-medium text-sm">窗口固定置顶（始终在最前面）</div>
              <div style={{ color: "var(--sd-text-3)" }}>默认开启，也可直接在顶栏一键切换</div>
            </div>
            <input
              type="checkbox"
              checked={alwaysOnTop}
              onChange={onToggleAlwaysOnTop}
              className="w-4 h-4 cursor-pointer"
              style={{ accentColor: "var(--sd-proj)" }}
            />
          </div>

          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: "var(--sd-border)" }}>
            <div>
              <div className="font-medium text-sm">点击外部自动收起</div>
              <div style={{ color: "var(--sd-text-3)" }}>展开时点窗口外自动缩回侧栏（有弹窗/待确认内容时不误收起）</div>
            </div>
            <input
              type="checkbox"
              checked={clickOutsideCollapse}
              onChange={(e) => onToggleClickOutsideCollapse(e.target.checked)}
              className="w-4 h-4 cursor-pointer"
              style={{ accentColor: "var(--sd-proj)" }}
            />
          </div>

          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: "var(--sd-border)" }}>
            <div>
              <div className="font-medium text-sm">背景配色方案</div>
              <div style={{ color: "var(--sd-text-3)" }}>内置 6 组护眼配色，支持自选背景色</div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTheme();
              }}
              className="px-3 py-1.5 rounded-lg border font-medium hover:opacity-80 cursor-pointer"
              style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
            >
              🎨 切换配色
            </button>
          </div>

          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: "var(--sd-border)" }}>
            <div>
              <div className="font-medium text-sm">贴边自动隐藏</div>
              <div style={{ color: "var(--sd-text-3)" }}>默认关闭（常驻显示五色竖条）；开启后缩为细感应线</div>
            </div>
            <input
              type="checkbox"
              checked={autoHideEnabled}
              onChange={(e) => onToggleAutoHide(e.target.checked)}
              className="w-4 h-4 cursor-pointer"
              style={{ accentColor: "var(--sd-proj)" }}
            />
          </div>

          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: "var(--sd-border)" }}>
            <div>
              <div className="font-medium text-sm">未完成今日待办自动移到明天</div>
              <div style={{ color: "var(--sd-text-3)" }}>跨天或重启后自动结转并标「昨日未完成」</div>
            </div>
            <input
              type="checkbox"
              checked={autoRollover}
              onChange={(e) => onToggleAutoRollover(e.target.checked)}
              className="w-4 h-4 cursor-pointer"
              style={{ accentColor: "var(--sd-todo)" }}
            />
          </div>

          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: "var(--sd-border)" }}>
            <div>
              <div className="font-medium text-sm">开机自动启动</div>
              <div style={{ color: "var(--sd-text-3)" }}>登录 Windows 后自动常驻右侧</div>
            </div>
            <input
              type="checkbox"
              checked={autostart}
              onChange={(e) => void handleAutostartChange(e.target.checked)}
              className="w-4 h-4 cursor-pointer"
              style={{ accentColor: "var(--sd-proj)" }}
            />
          </div>

          <div className="flex items-center justify-between py-2 border-b" style={{ borderColor: "var(--sd-border)" }}>
            <div>
              <div className="font-medium text-sm">全局呼出快捷键</div>
              <div style={{ color: "var(--sd-text-3)" }}>随时一键展开 / 收起面板</div>
            </div>
            <kbd
              className="px-2 py-1 rounded border font-mono text-xs"
              style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
            >
              Alt + Q
            </kbd>
          </div>

          <div className="pt-1 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-sm">本地数据与备份（纯离线 SQLite）</span>
              <button
                type="button"
                onClick={() => void openDataFolder()}
                className="hover:underline cursor-pointer"
                style={{ color: "var(--sd-cal)" }}
              >
                打开目录
              </button>
            </div>
            <div
              className="px-2.5 py-1.5 rounded-lg border text-xs truncate select-text"
              style={{ background: "var(--sd-bg)", borderColor: "var(--sd-border)", color: "var(--sd-text-3)" }}
              title={dataDir}
            >
              {dataDir}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleExportZip()}
                className="py-2 rounded-lg border font-medium hover:opacity-85 cursor-pointer"
                style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
              >
                📦 导出完整 ZIP 备份
              </button>
              <button
                type="button"
                onClick={() => void handleImportZip()}
                className="py-2 rounded-lg border font-medium hover:opacity-85 cursor-pointer"
                style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
              >
                📥 导入备份恢复
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleImportHolidays()}
              className="w-full py-2 rounded-lg border font-medium hover:opacity-85 cursor-pointer"
              style={{ borderColor: "var(--sd-border)", background: "var(--sd-bg)" }}
            >
              📅 导入年度法定节假日 JSON（已内置 2025–2027）
            </button>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg text-white font-medium cursor-pointer hover:opacity-90"
              style={{ background: "var(--sd-proj)" }}
            >
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
