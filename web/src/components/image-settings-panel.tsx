import { type ReactNode } from "react";
import { ConfigProvider } from "antd";

import { type CanvasTheme } from "@/lib/canvas-theme";
import type { AiConfig } from "@/stores/use-config-store";

const resolutionOptions = [
    { value: "standard", label: "1K", detail: "默认" },
    { value: "2k", label: "2K", detail: "高清" },
    { value: "4k", label: "4K", detail: "超清" },
];

const aspectOptions = [
    { value: "1:1", label: "1:1", width: 1, height: 1 },
    { value: "16:9", label: "16:9", width: 16, height: 9 },
    { value: "9:16", label: "9:16", width: 9, height: 16 },
    { value: "3:2", label: "3:2", width: 3, height: 2 },
    { value: "2:3", label: "2:3", width: 2, height: 3 },
    { value: "4:3", label: "4:3", width: 4, height: 3 },
    { value: "3:4", label: "3:4", width: 3, height: 4 },
    { value: "21:9", label: "21:9", width: 21, height: 9 },
    { value: "3:1", label: "3:1", width: 3, height: 1 },
    { value: "1:3", label: "1:3", width: 1, height: 3 },
];

type ImageSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "quality" | "size" | "count" | "imageResolution", value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
    maxCount?: number;
    quickCount?: number;
};

export function ImageSettingsPanel({ config, onConfigChange, theme, showTitle = true, className = "w-[320px] space-y-4 rounded-2xl px-1 py-0.5" }: ImageSettingsPanelProps) {
    const activeSize = normalizeImageRatio(config.size || "1:1");
    const resolution = normalizeImageResolution(config.imageResolution || "standard", config.size);
    const selectResolution = (value: string) => {
        onConfigChange("imageResolution", value);
        onConfigChange("quality", "mid");
    };

    return (
        <ImageSettingsTheme theme={theme}>
            <div
                className={className}
                style={{ color: theme.node.text }}
                onMouseDown={(event) => {
                    event.stopPropagation();
                    if (event.target instanceof HTMLInputElement) return;
                    if (document.activeElement instanceof HTMLInputElement && event.currentTarget.contains(document.activeElement)) document.activeElement.blur();
                }}
            >
                {showTitle ? <div className="text-lg font-semibold">图像设置</div> : null}

                <div className="space-y-2.5">
                    <SettingTitle color={theme.node.muted}>清晰度</SettingTitle>
                    <div className="grid grid-cols-3 gap-2">
                        {resolutionOptions.map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                className="flex h-12 cursor-pointer flex-col items-center justify-center rounded-xl border bg-transparent text-sm font-semibold transition hover:opacity-85"
                                style={{
                                    borderColor: resolution === item.value ? theme.node.activeStroke : theme.node.stroke,
                                    background: resolution === item.value ? theme.toolbar.activeBg : "transparent",
                                    color: resolution === item.value ? theme.node.activeStroke : theme.node.text,
                                }}
                                onMouseDown={(event) => event.stopPropagation()}
                                onClick={() => selectResolution(item.value)}
                            >
                                <span>{item.label}</span>
                                <span className="text-[10px] font-medium opacity-55">{item.detail}</span>
                            </button>
                        ))}
                    </div>
                </div>

                <div className="space-y-2.5">
                    <SettingTitle color={theme.node.muted}>画面比例</SettingTitle>
                    <div className="grid grid-cols-5 gap-2">
                        {aspectOptions.map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                className="flex h-[62px] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border bg-transparent text-sm transition hover:opacity-85"
                                style={{
                                    borderColor: activeSize === item.value ? theme.node.activeStroke : theme.node.stroke,
                                    background: activeSize === item.value ? theme.toolbar.activeBg : "transparent",
                                    color: activeSize === item.value ? theme.node.activeStroke : theme.node.text,
                                }}
                                onMouseDown={(event) => event.stopPropagation()}
                                onClick={() => onConfigChange("size", item.value)}
                            >
                                <AspectIcon width={item.width} height={item.height} color={activeSize === item.value ? theme.node.activeStroke : theme.node.text} />
                                <span>{item.label}</span>
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </ImageSettingsTheme>
    );
}

export function ImageSettingsTheme({ theme, children }: { theme: CanvasTheme; children: ReactNode }) {
    return (
        <ConfigProvider
            theme={{
                token: { colorBgContainer: theme.toolbar.panel, colorBgElevated: theme.toolbar.panel, colorBorder: theme.node.stroke, colorPrimary: theme.node.activeStroke, colorText: theme.node.text, colorTextLightSolid: theme.node.panel },
                components: { Button: { defaultBg: theme.toolbar.panel, defaultBorderColor: theme.node.stroke, defaultColor: theme.node.text } },
            }}
        >
            {children}
        </ConfigProvider>
    );
}

export function imageResolutionLabel(value: string) {
    return resolutionOptions.find((item) => item.value === normalizeImageResolution(value))?.label || "1K";
}

export function imageQualityLabel() {
    return "mid";
}

export function imageSizeLabel(size: string) {
    return aspectOptions.find((item) => item.value === normalizeImageRatio(size))?.label || normalizeImageRatio(size);
}

export function normalizeImageResolution(value: string, size?: string) {
    const normalized = String(value || "").trim().toLowerCase();
    if (normalized === "4k") return "4k";
    if (normalized === "2k") return "2k";
    const sizeValue = String(size || "").trim().toLowerCase();
    if (/-4k$/.test(sizeValue) || readMaxDimension(sizeValue) >= 3000) return "4k";
    if (/-2k$/.test(sizeValue) || readMaxDimension(sizeValue) >= 1500) return "2k";
    return "standard";
}

export function normalizeImageRatio(value: string) {
    const raw = String(value || "").trim().toLowerCase();
    const ratio = raw.split("-")[0];
    if (aspectOptions.some((item) => item.value === ratio)) return ratio;
    const dimensions = raw.match(/^(\d{2,5})x(\d{2,5})$/i);
    if (dimensions) {
        const width = Number(dimensions[1]);
        const height = Number(dimensions[2]);
        const matched = aspectOptions.find((item) => Math.abs(width / height - item.width / item.height) < 0.035);
        if (matched) return matched.value;
    }
    return "1:1";
}

function AspectIcon({ width, height, color }: { width: number; height: number; color: string }) {
    const ratio = width / Math.max(1, height);
    const boxWidth = ratio >= 1 ? 24 : Math.max(8, 24 * ratio);
    const boxHeight = ratio >= 1 ? Math.max(8, 24 / ratio) : 24;
    return (
        <span className="grid h-7 w-9 place-items-center">
            <span className="border-2" style={{ width: boxWidth, height: boxHeight, borderColor: color }} />
        </span>
    );
}

function SettingTitle({ children, color }: { children: string; color: string }) {
    return (
        <div className="text-xs font-medium" style={{ color }}>
            {children}
        </div>
    );
}

function readMaxDimension(value: string) {
    const match = value.match(/^(\d{2,5})x(\d{2,5})$/i);
    return match ? Math.max(Number(match[1]), Number(match[2])) : 0;
}
