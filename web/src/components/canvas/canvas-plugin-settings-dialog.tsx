import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { App, Button, Input, InputNumber, Modal, Select } from "antd";

import type { CanvasExternalPluginDescriptor } from "@/services/canvas-plugin-bridge";

type ProviderKind = "text" | "image" | "video" | "audio";
type ProviderConfig = {
    kind?: string;
    baseUrl?: string;
    model?: string;
    secretRef?: string;
    createPath?: string;
    statusPath?: string;
    cancelPath?: string;
    resultPath?: string;
    uploadMode?: string;
    timeout?: number;
    retryCount?: number;
    concurrency?: number;
    headers?: Record<string, string>;
    capabilities?: string[];
    requestTemplate?: Record<string, unknown>;
    responseMapping?: Record<string, unknown>;
};

const kinds: { value: ProviderKind; label: string }[] = [
    { value: "text", label: "文字" },
    { value: "image", label: "图片" },
    { value: "video", label: "视频" },
    { value: "audio", label: "音频" },
];

export function CanvasPluginSettingsDialog({ plugin, onClose }: { plugin: CanvasExternalPluginDescriptor | null; onClose: () => void }) {
    const { message } = App.useApp();
    const [active, setActive] = useState<ProviderKind>("text");
    const [settings, setSettings] = useState<Record<ProviderKind, ProviderConfig>>(emptySettings());
    const [jsonDrafts, setJsonDrafts] = useState<Record<ProviderKind, ProviderJsonDraft>>(emptyDrafts());
    const [busy, setBusy] = useState(false);
    const [secretValue, setSecretValue] = useState("");
    const [secretSaved, setSecretSaved] = useState(false);
    const config = settings[active] || {};
    const custom = config.kind !== "leolab" && config.kind !== "unconfigured";

    useEffect(() => {
        setSecretValue("");
        const secretRef = String(settings[active]?.secretRef || "").trim();
        if (!secretRef || !window.leolabCanvasPluginBridge?.secretStatus) {
            setSecretSaved(false);
            return;
        }
        void window.leolabCanvasPluginBridge.secretStatus(secretRef).then((result) => setSecretSaved(result.saved)).catch(() => setSecretSaved(false));
    }, [active, settings]);

    useEffect(() => {
        if (!plugin) return;
        const bridge = window.leolabCanvasPluginBridge;
        if (!bridge?.getProviderSettings) return;
        setBusy(true);
        bridge
            .getProviderSettings(plugin.id)
            .then((value) => {
                const next = normalizeSettings(value);
                setSettings(next);
                setJsonDrafts(draftsFromSettings(next));
            })
            .catch((error) => message.error(error instanceof Error ? error.message : "读取插件设置失败"))
            .finally(() => setBusy(false));
    }, [message, plugin]);

    const providerOptions = useMemo(() => {
        const common = [
            { value: "unconfigured", label: "未配置" },
            { value: "openai-compatible", label: "OpenAI 兼容" },
            { value: "custom", label: "自定义接口" },
        ];
        return active === "text" || active === "image" ? [{ value: "leolab", label: "LeoLab 一键云端" }, ...common] : common;
    }, [active]);

    const patch = (value: Partial<ProviderConfig>) => setSettings((previous) => ({ ...previous, [active]: { ...previous[active], ...value } }));

    const save = async () => {
        if (!plugin || !window.leolabCanvasPluginBridge?.saveProviderSettings) return;
        try {
            setBusy(true);
            const next = { ...settings };
            for (const kind of kinds.map((item) => item.value)) {
                next[kind] = {
                    ...next[kind],
                    requestTemplate: parseObject(jsonDrafts[kind].requestTemplate, `${kind} requestTemplate`),
                    responseMapping: parseObject(jsonDrafts[kind].responseMapping, `${kind} responseMapping`),
                    headers: parseObject(jsonDrafts[kind].headers, `${kind} headers`) as Record<string, string>,
                    capabilities: parseStringArray(jsonDrafts[kind].capabilities, `${kind} capabilities`),
                };
            }
            await window.leolabCanvasPluginBridge.saveProviderSettings(plugin.id, next);
            message.success("插件 Provider 设置已保存");
            onClose();
        } catch (error) {
            message.error(error instanceof Error ? error.message : "插件 Provider 设置保存失败");
        } finally {
            setBusy(false);
        }
    };

    const saveSecret = async () => {
        const secretRef = String(config.secretRef || "").trim();
        if (!secretRef || !secretValue || !window.leolabCanvasPluginBridge?.saveSecret) return;
        try {
            setBusy(true);
            await window.leolabCanvasPluginBridge.saveSecret(secretRef, secretValue);
            setSecretValue("");
            setSecretSaved(true);
            message.success("密钥已写入系统加密存储");
        } catch (error) {
            message.error(error instanceof Error ? error.message : "密钥保存失败");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal open={Boolean(plugin)} title={plugin ? `${plugin.name} · Provider 设置` : "Provider 设置"} width={640} okText="保存" cancelText="取消" confirmLoading={busy} onOk={() => void save()} onCancel={onClose} destroyOnHidden>
            <div className="grid grid-cols-[96px_1fr] gap-3 pt-2">
                <nav className="space-y-1">
                    {kinds.map((item) => (
                        <button key={item.value} type="button" className={`h-9 w-full rounded-lg px-3 text-left text-xs font-medium transition ${active === item.value ? "bg-blue-500/12 text-blue-600" : "text-black/55 hover:bg-black/5 dark:text-white/55 dark:hover:bg-white/5"}`} onClick={() => setActive(item.value)}>
                            {item.label}
                        </button>
                    ))}
                </nav>
                <div className="min-w-0 space-y-3 rounded-xl border border-black/8 p-4 dark:border-white/10">
                    <Field label="Provider">
                        <Select className="w-full" value={config.kind || "unconfigured"} options={providerOptions} onChange={(value) => patch({ kind: value })} />
                    </Field>
                    {config.kind === "leolab" ? <p className="rounded-lg bg-blue-500/8 px-3 py-2 text-xs leading-5 text-blue-600">API 调度、密令池、服务器优先级和扣费全部由 LeoLab 后台处理。</p> : null}
                    {config.kind === "unconfigured" ? <p className="rounded-lg bg-amber-500/8 px-3 py-2 text-xs leading-5 text-amber-600">未配置时不会提交真实任务。</p> : null}
                    {custom ? (
                        <>
                            <div className="grid grid-cols-2 gap-3">
                                <Field label="Base URL"><Input value={config.baseUrl} placeholder="https://api.example.com/v1" onChange={(event) => patch({ baseUrl: event.target.value })} /></Field>
                                <Field label="Model"><Input value={config.model} placeholder="model-name" onChange={(event) => patch({ model: event.target.value })} /></Field>
                            </div>
                            <Field label="Secret Ref"><Input value={config.secretRef} placeholder="leolab-secret:seedance-video" onChange={(event) => patch({ secretRef: event.target.value })} /></Field>
                            <div className="-mt-1 grid grid-cols-[1fr_auto] gap-2">
                                <Input.Password value={secretValue} autoComplete="new-password" placeholder={secretSaved ? "已有加密密钥，输入可替换" : "输入密钥（不写入设置 JSON）"} onChange={(event) => setSecretValue(event.target.value)} />
                                <Button disabled={!config.secretRef?.trim() || !secretValue} onClick={() => void saveSecret()}>{secretSaved ? "替换密钥" : "加密保存"}</Button>
                            </div>
                            <p className="-mt-2 text-[11px] leading-4 text-black/40 dark:text-white/40">Provider 设置只保存 secretRef；真实 Key 仅进入 Electron 系统加密存储，前端无读取接口。</p>
                            <div className="grid grid-cols-2 gap-3">
                                <Field label="Create Path"><Input value={config.createPath} placeholder={active === "video" ? "videos/tasks" : `${active}/generations`} onChange={(event) => patch({ createPath: event.target.value })} /></Field>
                                <Field label="Status Path"><Input value={config.statusPath} placeholder="videos/tasks/{taskId}" onChange={(event) => patch({ statusPath: event.target.value })} /></Field>
                                <Field label="Cancel Path"><Input value={config.cancelPath} placeholder="videos/tasks/{taskId}/cancel" onChange={(event) => patch({ cancelPath: event.target.value })} /></Field>
                                <Field label="Result Path"><Input value={config.resultPath} placeholder="videos/tasks/{taskId}/result" onChange={(event) => patch({ resultPath: event.target.value })} /></Field>
                                <Field label="Upload Mode"><Select className="w-full" value={config.uploadMode || "url"} options={["url", "multipart", "base64", "assetId", "file"].map((value) => ({ value, label: value }))} onChange={(value) => patch({ uploadMode: value })} /></Field>
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                                <Field label="Timeout ms"><InputNumber className="w-full" min={1000} value={config.timeout || 120000} onChange={(value) => patch({ timeout: Number(value || 120000) })} /></Field>
                                <Field label="Retry"><InputNumber className="w-full" min={0} max={10} value={config.retryCount || 0} onChange={(value) => patch({ retryCount: Number(value || 0) })} /></Field>
                                <Field label="Concurrency"><InputNumber className="w-full" min={1} max={20} value={config.concurrency || 1} onChange={(value) => patch({ concurrency: Number(value || 1) })} /></Field>
                            </div>
                            <details className="rounded-lg border border-black/8 px-3 py-2 dark:border-white/10">
                                <summary className="cursor-pointer text-xs font-medium">高级请求模板与响应映射</summary>
                                <div className="mt-3 grid grid-cols-2 gap-3">
                                    <Field label="Headers JSON（禁止填写密钥）"><Input.TextArea rows={5} value={jsonDrafts[active].headers} onChange={(event) => setJsonDrafts((previous) => ({ ...previous, [active]: { ...previous[active], headers: event.target.value } }))} /></Field>
                                    <Field label="Capabilities JSON"><Input.TextArea rows={5} value={jsonDrafts[active].capabilities} onChange={(event) => setJsonDrafts((previous) => ({ ...previous, [active]: { ...previous[active], capabilities: event.target.value } }))} /></Field>
                                    <Field label="Request Template JSON"><Input.TextArea rows={7} value={jsonDrafts[active].requestTemplate} onChange={(event) => setJsonDrafts((previous) => ({ ...previous, [active]: { ...previous[active], requestTemplate: event.target.value } }))} /></Field>
                                    <Field label="Response Mapping JSON"><Input.TextArea rows={7} value={jsonDrafts[active].responseMapping} onChange={(event) => setJsonDrafts((previous) => ({ ...previous, [active]: { ...previous[active], responseMapping: event.target.value } }))} /></Field>
                                </div>
                            </details>
                        </>
                    ) : null}
                </div>
            </div>
        </Modal>
    );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
    return <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-black/48 dark:text-white/48">{label}</span>{children}</label>;
}

function emptySettings(): Record<ProviderKind, ProviderConfig> {
    return { text: { kind: "leolab" }, image: { kind: "leolab" }, video: { kind: "unconfigured" }, audio: { kind: "unconfigured" } };
}

function normalizeSettings(value: Record<string, unknown>): Record<ProviderKind, ProviderConfig> {
    const fallback = emptySettings();
    return Object.fromEntries(kinds.map(({ value: kind }) => [kind, value?.[kind] && typeof value[kind] === "object" ? value[kind] : fallback[kind]])) as Record<ProviderKind, ProviderConfig>;
}

type ProviderJsonDraft = { requestTemplate: string; responseMapping: string; headers: string; capabilities: string };

function emptyDrafts(): Record<ProviderKind, ProviderJsonDraft> {
    return Object.fromEntries(kinds.map(({ value }) => [value, { requestTemplate: "{}", responseMapping: "{}", headers: "{}", capabilities: "[]" }])) as Record<ProviderKind, ProviderJsonDraft>;
}

function draftsFromSettings(settings: Record<ProviderKind, ProviderConfig>) {
    return Object.fromEntries(kinds.map(({ value }) => [value, {
        requestTemplate: JSON.stringify(settings[value].requestTemplate || {}, null, 2),
        responseMapping: JSON.stringify(settings[value].responseMapping || {}, null, 2),
        headers: JSON.stringify(settings[value].headers || {}, null, 2),
        capabilities: JSON.stringify(settings[value].capabilities || [], null, 2),
    }])) as Record<ProviderKind, ProviderJsonDraft>;
}

function parseStringArray(value: string, label: string) {
    const parsed = JSON.parse(value || "[]");
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) throw new Error(`${label} 必须是字符串数组`);
    return parsed;
}

function parseObject(value: string, label: string) {
    const parsed = JSON.parse(value || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${label} 必须是 JSON 对象`);
    return parsed;
}
