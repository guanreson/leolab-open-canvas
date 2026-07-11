import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button, Drawer, Input, InputNumber, Modal, Select, Switch } from "antd";
import { AlertTriangle, Check, CirclePause, Eye, GitBranch, Images, LoaderCircle, Pause, Play, RotateCcw, Settings2, Square } from "lucide-react";

import { CanvasResourceMentionTextarea } from "@/components/canvas/canvas-resource-mention-textarea";
import { canvasThemes } from "@/lib/canvas-theme";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import {
    listCanvasExternalAssets,
    registerCanvasExternalAsset,
    type CanvasExternalAssetReference,
    type CanvasExternalNodeDefinition,
    type CanvasExternalNodeUiField,
} from "@/services/canvas-plugin-bridge";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasExternalPluginNodeSnapshot, CanvasNodeData, CanvasPluginNodeStatus } from "@/types/canvas";

type TaskAction = "poll" | "pause" | "resume" | "retry" | "cancel";

type Props = {
    node: CanvasNodeData;
    definition?: CanvasExternalNodeDefinition;
    running: boolean;
    onChange: (patch: Partial<CanvasExternalPluginNodeSnapshot>) => void;
    onRun: () => void;
    onRunDownstream: () => void;
    onTaskAction: (action: TaskAction) => void;
};

const roleOptions = [
    ["reference", "普通参考"],
    ["character-reference", "角色参考"],
    ["scene-reference", "场景参考"],
    ["prop-reference", "道具参考"],
    ["first-frame", "首帧"],
    ["last-frame", "尾帧"],
    ["reference-video", "参考视频"],
    ["reference-audio", "参考音频"],
    ["previous-video", "上一段视频"],
].map(([value, label]) => ({ value, label }));

const categoryOptions = [
    ["recent", "最近"],
    ["character", "角色"],
    ["scene", "场景"],
    ["prop", "道具"],
    ["image", "图片"],
    ["video", "视频"],
    ["audio", "音频"],
] as const;

export function CanvasExternalPluginNode({ node, definition, running, onChange, onRun, onRunDownstream, onTaskAction }: Props) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const snapshot = node.metadata?.externalPlugin;
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [assetsOpen, setAssetsOpen] = useState(false);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [assets, setAssets] = useState<CanvasExternalAssetReference[]>([]);
    const [assetBusy, setAssetBusy] = useState(false);
    const [assetQuery, setAssetQuery] = useState("");
    const [assetCategory, setAssetCategory] = useState<(typeof categoryOptions)[number][0]>("recent");
    const [assetRole, setAssetRole] = useState("reference");
    const [taskBusy, setTaskBusy] = useState(false);
    const taskActionRef = useRef(onTaskAction);

    useEffect(() => {
        taskActionRef.current = onTaskAction;
    }, [onTaskAction]);

    useEffect(() => {
        if (!snapshot || (!definition?.ui?.supportsMentions && !assetsOpen)) return;
        let cancelled = false;
        setAssetBusy(true);
        void listCanvasExternalAssets(snapshot.pluginId)
            .then((items) => {
                if (!cancelled) setAssets(items);
            })
            .finally(() => {
                if (!cancelled) setAssetBusy(false);
            });
        return () => {
            cancelled = true;
        };
    }, [assetsOpen, definition?.ui?.supportsMentions, snapshot?.pluginId]);

    useEffect(() => {
        if (!snapshot?.taskRunId || !["queued", "running"].includes(snapshot.taskStatus || "")) return;
        const timer = window.setTimeout(() => taskActionRef.current("poll"), 2500);
        return () => window.clearTimeout(timer);
    }, [snapshot?.taskProgress, snapshot?.taskRunId, snapshot?.taskStatus]);

    if (!snapshot) return null;
    if (!definition) {
        return (
            <div data-canvas-plugin-node="missing" data-plugin-id={snapshot.pluginId} data-plugin-node-type={snapshot.nodeType} className="flex h-full min-h-0 flex-col justify-center gap-2 px-4 py-3 text-xs" style={{ color: theme.node.muted }}>
                <span className="inline-flex items-center gap-2 font-semibold" style={{ color: theme.node.text }}>
                    <AlertTriangle className="size-4 text-amber-500" />插件未加载
                </span>
                <p className="line-clamp-3 leading-5">节点类型 {snapshot.nodeType} 的数据、参数和连线已完整保留。恢复插件后可继续执行。</p>
            </div>
        );
    }

    const status = running ? "running" : snapshot.status;
    const text = inputText(snapshot.nodeInput);
    const selectedReferences = inputReferences(snapshot.nodeInput);
    const mentionReferences = assets.map(toMentionReference);
    const filteredAssets = filterAssets(assets, assetQuery, assetCategory);
    const taskActive = snapshot.taskStatus === "queued" || snapshot.taskStatus === "running";
    const taskPaused = snapshot.taskStatus === "paused";
    const canRetryTask = snapshot.taskStatus === "failed" || snapshot.taskStatus === "cancelled";

    const patchInput = (nextText: string, references = selectedReferences) => onChange({ nodeInput: { text: nextText, references } });
    const insertAsset = async (asset: CanvasExternalAssetReference, role = assetRole) => {
        setAssetBusy(true);
        try {
            const registered = await registerCanvasExternalAsset(snapshot.pluginId, asset, role);
            const nextReferences = [...selectedReferences.filter((item) => item.assetId !== registered.assetId || item.role !== role), { ...registered, role, order: selectedReferences.length }];
            const token = `@${registered.assetId}`;
            patchInput(text.includes(token) ? text : `${text}${text && !/\s$/.test(text) ? " " : ""}${token} `, nextReferences);
            setAssets((previous) => [registered, ...previous.filter((item) => item.assetId !== registered.assetId)]);
        } finally {
            setAssetBusy(false);
        }
    };
    const handleTaskAction = (action: TaskAction) => {
        if (taskBusy) return;
        setTaskBusy(true);
        try {
            onTaskAction(action);
        } finally {
            window.setTimeout(() => setTaskBusy(false), 450);
        }
    };

    return (
        <div data-canvas-plugin-node="true" data-plugin-id={snapshot.pluginId} data-plugin-node-type={snapshot.nodeType} className="flex h-full min-h-0 flex-col gap-2 px-3 py-2.5 text-xs" style={{ color: theme.node.text }}>
            <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                    <strong className="truncate font-semibold">{definition.title}</strong>
                    <span className="shrink-0 rounded bg-blue-500/12 px-1 py-0.5 text-[9px] font-semibold text-blue-500">S2</span>
                </span>
                <span className="flex items-center gap-1">
                    {definition.ui?.supportsMentions ? <IconButton title="素材引用" onClick={() => setAssetsOpen(true)}><Images className="size-3.5" /></IconButton> : null}
                    {(definition.ui?.fields || []).length ? <IconButton title="节点参数" onClick={() => setSettingsOpen(true)}><Settings2 className="size-3.5" /></IconButton> : null}
                    <StatusBadge status={status} />
                </span>
            </div>

            <CanvasResourceMentionTextarea
                value={text}
                references={mentionReferences}
                placeholder="输入当前节点内容，按 @ 引用素材"
                className="thin-scrollbar min-h-0 flex-1 resize-none rounded-lg border bg-transparent px-2.5 py-2 text-xs leading-5 outline-none transition focus:ring-2"
                style={{ borderColor: theme.node.stroke, color: theme.node.text }}
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
                onChange={patchInput}
                onReferenceInsert={(reference) => {
                    const asset = assets.find((item) => item.assetId === reference.id);
                    if (asset) void insertAsset(asset, "reference");
                }}
                onDragOver={(event) => {
                    if (event.dataTransfer.types.includes("application/x-leolab-seedance-asset")) event.preventDefault();
                }}
                onDrop={(event) => {
                    const id = event.dataTransfer.getData("application/x-leolab-seedance-asset");
                    const asset = assets.find((item) => item.assetId === id);
                    if (asset) {
                        event.preventDefault();
                        void insertAsset(asset);
                    }
                }}
            />

            {selectedReferences.length ? (
                <div className="thin-scrollbar flex max-h-9 gap-1 overflow-x-auto" onWheel={(event) => event.stopPropagation()}>
                    {selectedReferences.slice(0, 8).map((item) => <span key={`${item.assetId}-${item.role}`} className="shrink-0 rounded-md px-1.5 py-1 text-[10px]" style={{ background: theme.toolbar.itemHover, color: theme.node.muted }}>@{item.assetId}</span>)}
                </div>
            ) : null}

            {snapshot.nodeOutput != null ? (
                <button type="button" title="查看完整内容" className="flex min-h-8 min-w-0 items-center gap-2 overflow-hidden rounded-md px-2 py-1.5 text-left leading-4" style={{ background: theme.toolbar.itemHover, color: theme.node.muted }} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setPreviewOpen(true); }}>
                    <Eye className="size-3.5 shrink-0" /><span className="line-clamp-2 min-w-0 break-all">{outputText(snapshot.nodeOutput)}</span>
                </button>
            ) : null}
            {snapshot.errorMessage ? <p className="line-clamp-2 text-[11px] leading-4 text-red-500">{snapshot.errorMessage}</p> : null}
            {snapshot.taskRunId ? <TaskProgress snapshot={snapshot} /> : null}

            <div className="flex items-center justify-between gap-1.5">
                <span className="min-w-0 truncate text-[10px]" style={{ color: theme.node.muted }}>{snapshot.nodeType}</span>
                <span className="flex shrink-0 items-center gap-1">
                    {definition.ui?.taskControls && snapshot.taskRunId ? (
                        <>
                            {taskActive ? <IconButton title="暂停任务" disabled={taskBusy} onClick={() => handleTaskAction("pause")}><Pause className="size-3.5" /></IconButton> : null}
                            {taskPaused ? <IconButton title="继续任务" disabled={taskBusy} onClick={() => handleTaskAction("resume")}><Play className="size-3.5" /></IconButton> : null}
                            {(taskActive || taskPaused) ? <IconButton title="取消任务" disabled={taskBusy} onClick={() => handleTaskAction("cancel")}><Square className="size-3.5" /></IconButton> : null}
                            {canRetryTask ? <IconButton title="重试任务" disabled={taskBusy} onClick={() => handleTaskAction("retry")}><RotateCcw className="size-3.5" /></IconButton> : null}
                        </>
                    ) : null}
                    {definition.ui?.supportsRunDownstream !== false ? <IconButton title="运行下游" disabled={running} onClick={onRunDownstream}><GitBranch className="size-3.5" /></IconButton> : null}
                    <button
                        type="button"
                        disabled={running}
                        className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold text-white transition active:scale-[0.97] disabled:opacity-60"
                        style={{ background: "#2563eb" }}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={(event) => { event.stopPropagation(); onRun(); }}
                    >
                        {running ? <LoaderCircle className="size-3 animate-spin" /> : status === "failed" ? <RotateCcw className="size-3" /> : <Play className="size-3 fill-current" />}
                        {running ? "运行中" : status === "failed" ? "重试" : "运行"}
                    </button>
                </span>
            </div>

            <NodeSettingsDrawer open={settingsOpen} definition={definition} snapshot={snapshot} onChange={onChange} onClose={() => setSettingsOpen(false)} />
            <AssetPickerModal open={assetsOpen} loading={assetBusy} assets={filteredAssets} query={assetQuery} category={assetCategory} role={assetRole} onQueryChange={setAssetQuery} onCategoryChange={setAssetCategory} onRoleChange={setAssetRole} onInsert={(asset) => void insertAsset(asset)} onClose={() => setAssetsOpen(false)} />
            <Modal open={previewOpen} title={`${definition.title} · 输出`} footer={null} width={760} onCancel={() => setPreviewOpen(false)} destroyOnHidden>
                <pre className="thin-scrollbar max-h-[68vh] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/5 p-4 text-xs leading-5 dark:bg-white/5">{prettyOutput(snapshot.nodeOutput)}</pre>
            </Modal>
        </div>
    );
}

function IconButton({ title, disabled, onClick, children }: { title: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
    return <button type="button" title={title} disabled={disabled} className="grid size-7 place-items-center rounded-md opacity-60 transition hover:bg-black/5 hover:opacity-100 active:scale-95 disabled:opacity-30 dark:hover:bg-white/8" onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onClick(); }}>{children}</button>;
}

function NodeSettingsDrawer({ open, definition, snapshot, onChange, onClose }: { open: boolean; definition: CanvasExternalNodeDefinition; snapshot: CanvasExternalPluginNodeSnapshot; onChange: (patch: Partial<CanvasExternalPluginNodeSnapshot>) => void; onClose: () => void }) {
    const patchConfig = (key: string, value: unknown) => onChange({ nodeConfig: { ...snapshot.nodeConfig, [key]: value } });
    return (
        <Drawer open={open} title={`${definition.title} · 节点参数`} width={360} onClose={onClose} destroyOnHidden extra={<Button size="small" onClick={onClose}>完成</Button>}>
            <div className="space-y-4">
                {(definition.ui?.fields || []).map((field) => <ConfigField key={field.key} field={field} value={snapshot.nodeConfig[field.key]} onChange={(value) => patchConfig(field.key, value)} />)}
                <div className="rounded-lg bg-black/4 px-3 py-2 text-[11px] leading-5 text-black/45 dark:bg-white/5 dark:text-white/45">复杂参数仅保存在当前插件节点的 nodeConfig 中，不会写入旧节点或全局画布配置。</div>
            </div>
        </Drawer>
    );
}

function ConfigField({ field, value, onChange }: { field: CanvasExternalNodeUiField; value: unknown; onChange: (value: unknown) => void }) {
    const current = value ?? field.defaultValue;
    return (
        <label className="block space-y-1.5">
            <span className="text-xs font-medium text-black/65 dark:text-white/65">{field.label}</span>
            {field.control === "switch" ? <Switch checked={Boolean(current)} onChange={onChange} /> : null}
            {field.control === "number" ? <InputNumber className="w-full" min={field.min} max={field.max} value={typeof current === "number" ? current : undefined} onChange={onChange} /> : null}
            {field.control === "select" ? <Select className="w-full" allowClear value={current as string | number | undefined} options={field.options} onChange={onChange} /> : null}
            {field.control === "multi-select" ? <Select className="w-full" mode="multiple" value={Array.isArray(current) ? current : []} options={field.options} onChange={onChange} /> : null}
            {field.control === "json" ? <Input.TextArea rows={6} value={jsonDraft(current)} onChange={(event) => onChange(parseJsonDraft(event.target.value))} /> : null}
            {field.control === "text" ? <Input value={typeof current === "string" ? current : ""} onChange={(event) => onChange(event.target.value)} /> : null}
        </label>
    );
}

function AssetPickerModal({ open, loading, assets, query, category, role, onQueryChange, onCategoryChange, onRoleChange, onInsert, onClose }: { open: boolean; loading: boolean; assets: CanvasExternalAssetReference[]; query: string; category: (typeof categoryOptions)[number][0]; role: string; onQueryChange: (value: string) => void; onCategoryChange: (value: (typeof categoryOptions)[number][0]) => void; onRoleChange: (value: string) => void; onInsert: (asset: CanvasExternalAssetReference) => void; onClose: () => void }) {
    return (
        <Modal open={open} title="Seedance 素材引用" footer={null} width={820} onCancel={onClose} destroyOnHidden>
            <div className="mb-3 grid grid-cols-[1fr_180px] gap-2">
                <Input.Search value={query} allowClear placeholder="搜索素材、编号或名称" onChange={(event) => onQueryChange(event.target.value)} />
                <Select value={role} options={roleOptions} onChange={onRoleChange} />
            </div>
            <div className="mb-3 flex flex-wrap gap-1.5">
                {categoryOptions.map(([value, label]) => <button key={value} type="button" className={`h-7 rounded-md px-2.5 text-xs transition ${category === value ? "bg-blue-500/12 text-blue-600" : "bg-black/4 text-black/50 hover:bg-black/7 dark:bg-white/5 dark:text-white/50"}`} onClick={() => onCategoryChange(value)}>{label}</button>)}
            </div>
            <div className="thin-scrollbar grid max-h-[56vh] grid-cols-4 gap-2 overflow-y-auto">
                {assets.map((asset) => (
                    <article key={`${asset.assetId}-${asset.mediaId}`} draggable className="group overflow-hidden rounded-lg border border-black/8 bg-black/[0.02] dark:border-white/10 dark:bg-white/[0.03]" onDragStart={(event) => { event.dataTransfer.setData("application/x-leolab-seedance-asset", asset.assetId); event.dataTransfer.effectAllowed = "copy"; }}>
                        <AssetPreview asset={asset} />
                        <div className="space-y-1 p-2">
                            <strong className="block truncate text-xs">{asset.name}</strong>
                            <span className="block truncate text-[10px] text-black/45 dark:text-white/45">@{asset.assetId} · {asset.type}</span>
                            <Button size="small" block loading={loading} onClick={() => onInsert(asset)}>引用为{roleOptions.find((item) => item.value === role)?.label}</Button>
                        </div>
                    </article>
                ))}
                {!assets.length ? <div className="col-span-4 py-16 text-center text-sm text-black/35 dark:text-white/35">{loading ? "正在读取素材…" : "没有匹配的素材"}</div> : null}
            </div>
        </Modal>
    );
}

function AssetPreview({ asset }: { asset: CanvasExternalAssetReference }) {
    const source = asset.thumbnailUrl || asset.previewUrl || asset.remoteUrl;
    if (asset.type === "video" && source) return <video src={source} muted controls preload="metadata" className="aspect-video w-full bg-black object-cover" />;
    if (source) return <img src={source} alt={asset.name} className="aspect-video w-full bg-black/5 object-cover" />;
    return <div className="grid aspect-video place-items-center bg-black/5 text-xs text-black/35 dark:bg-white/5 dark:text-white/35">{asset.type}</div>;
}

function TaskProgress({ snapshot }: { snapshot: CanvasExternalPluginNodeSnapshot }) {
    const progress = Math.max(0, Math.min(100, Number(snapshot.taskProgress || 0)));
    return (
        <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] opacity-55"><span>{snapshot.taskId || "视频任务"}</span><span>{snapshot.taskStatus} · {progress}%</span></div>
            <div className="h-1 overflow-hidden rounded-full bg-black/8 dark:bg-white/10"><div className="h-full rounded-full bg-blue-500 transition-[width]" style={{ width: `${progress}%` }} /></div>
        </div>
    );
}

function StatusBadge({ status }: { status: CanvasPluginNodeStatus }) {
    const map = {
        waiting: { label: "等待", icon: null, className: "bg-black/6 text-black/55 dark:bg-white/10 dark:text-white/55" },
        running: { label: "运行中", icon: <LoaderCircle className="size-3 animate-spin" />, className: "bg-blue-500/12 text-blue-500" },
        success: { label: "完成", icon: <Check className="size-3" />, className: "bg-emerald-500/12 text-emerald-500" },
        failed: { label: "失败", icon: <AlertTriangle className="size-3" />, className: "bg-red-500/12 text-red-500" },
        paused: { label: "已暂停", icon: <CirclePause className="size-3" />, className: "bg-amber-500/12 text-amber-500" },
        cancelled: { label: "已取消", icon: null, className: "bg-black/6 text-black/45 dark:bg-white/10 dark:text-white/45" },
    }[status];
    return <span className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[10px] font-medium ${map.className}`}>{map.icon}{map.label}</span>;
}

function inputText(value: unknown) {
    if (typeof value === "string") return value;
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        if (typeof record.text === "string") return record.text;
        if (typeof record.content === "string") return record.content;
        if (typeof record.input === "string") return record.input;
    }
    return "";
}

function inputReferences(value: unknown): CanvasExternalAssetReference[] {
    if (!value || typeof value !== "object") return [];
    const references = (value as { references?: unknown }).references;
    return Array.isArray(references) ? references.filter((item): item is CanvasExternalAssetReference => Boolean(item && typeof item === "object" && (item as CanvasExternalAssetReference).assetId)) : [];
}

function toMentionReference(asset: CanvasExternalAssetReference): CanvasResourceReference {
    const kind = asset.type === "video" ? "video" : asset.type === "audio" ? "audio" : "image";
    return { id: asset.assetId, nodeId: asset.assetId, kind, label: `@${asset.assetId}`, title: asset.name, previewUrl: asset.thumbnailUrl || asset.previewUrl || asset.remoteUrl, text: `${asset.name} ${asset.role}`, active: true };
}

function filterAssets(assets: CanvasExternalAssetReference[], query: string, category: (typeof categoryOptions)[number][0]) {
    const keyword = query.trim().toLowerCase();
    return assets
        .filter((asset) => category === "recent" || asset.type === category)
        .filter((asset) => !keyword || `${asset.assetId} ${asset.name} ${asset.label} ${asset.type} ${asset.role}`.toLowerCase().includes(keyword))
        .slice(0, category === "recent" && !keyword ? 24 : 120);
}

function outputText(value: unknown) {
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
}

function prettyOutput(value: unknown) {
    if (typeof value === "string") return value;
    try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function jsonDraft(value: unknown) {
    if (value == null) return "{}";
    try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function parseJsonDraft(value: string) {
    try { return JSON.parse(value); } catch { return value; }
}
