import { CanvasNodeType, type CanvasExternalPluginNodeSnapshot, type CanvasNodeData, type CanvasPluginNodeStatus, type Position } from "@/types/canvas";

export type CanvasExternalPluginDescriptor = {
    id: string;
    name: string;
    version: string;
    compatibilityVersion: number;
    enabled: boolean;
    healthy: boolean;
    errorMessage?: string;
};

export type CanvasExternalNodeDefinition = {
    pluginId: string;
    pluginVersion: string;
    compatibilityVersion: number;
    nodeSchemaVersion: number;
    type: string;
    title: string;
    toolbarLabel: string;
    description: string;
    category: string;
    width: number;
    height: number;
    minWidth?: number;
    maxWidth?: number;
    inputPorts?: { id: string; label: string; accepts?: string[] }[];
    outputPorts?: { id: string; label: string; schema?: string }[];
    statusValues?: CanvasPluginNodeStatus[];
    ui?: CanvasExternalNodeUiSchema;
};

export type CanvasExternalNodeUiField = {
    key: string;
    label: string;
    control: "text" | "number" | "switch" | "select" | "multi-select" | "json";
    min?: number;
    max?: number;
    defaultValue?: unknown;
    options?: { value: string | number; label: string }[];
};

export type CanvasExternalNodeUiSchema = {
    inputKind?: "text" | "json";
    supportsRunDownstream?: boolean;
    supportsMentions?: boolean;
    assetRoles?: boolean;
    taskControls?: boolean;
    fields?: CanvasExternalNodeUiField[];
};

export type CanvasExternalAssetReference = {
    mediaId: string;
    assetId: string;
    name: string;
    label: string;
    type: string;
    role: string;
    order: number;
    version: number;
    checksum: string;
    localPath?: string;
    remoteUrl?: string;
    providerAssetId?: string;
    previewUrl?: string;
    thumbnailUrl?: string;
    metadata?: Record<string, unknown>;
    createdAt?: string;
    updatedAt?: string;
};

export type CanvasExternalVideoTask = {
    id: string;
    taskId: string;
    status: "queued" | "running" | "completed" | "failed" | "paused" | "cancelled";
    progress?: number;
    result?: unknown;
    media?: CanvasExternalAssetReference;
    lastError?: string;
};

export type CanvasExternalNodeRunResult = {
    status: "success" | "failed";
    runId: string;
    output?: unknown;
    error?: { code?: string; message: string };
};

export type LeoLabCanvasPluginBridge = {
    listPlugins: () => Promise<CanvasExternalPluginDescriptor[]>;
    listNodeDefinitions: (pluginId: string) => Promise<CanvasExternalNodeDefinition[]>;
    listAssets?: (pluginId: string, options?: { query?: string; type?: string }) => Promise<CanvasExternalAssetReference[]>;
    registerAssetReference?: (pluginId: string, reference: CanvasExternalAssetReference) => Promise<CanvasExternalAssetReference>;
    setFeatureEnabled: (pluginId: string, enabled: boolean) => Promise<CanvasExternalPluginDescriptor>;
    executeNode: (payload: {
        pluginId: string;
        nodeType: string;
        nodeId: string;
        workflowId: string;
        input: unknown;
        config: Record<string, unknown>;
    }) => Promise<CanvasExternalNodeRunResult>;
    getProviderSettings?: (pluginId: string) => Promise<Record<string, unknown>>;
    saveProviderSettings?: (pluginId: string, settings: Record<string, unknown>) => Promise<Record<string, unknown>>;
    saveWorkflow?: (pluginId: string, workflow: CanvasExternalWorkflowMirror) => Promise<CanvasExternalWorkflowMirror>;
    loadWorkflow?: (pluginId: string, workflowId: string) => Promise<CanvasExternalWorkflowMirror | null>;
    listWorkflows?: (pluginId: string) => Promise<CanvasExternalWorkflowMirror[]>;
    secretStatus?: (secretRef: string) => Promise<{ secretRef: string; saved: boolean }>;
    saveSecret?: (secretRef: string, secretValue: string) => Promise<{ secretRef: string; saved: boolean }>;
    deleteSecret?: (secretRef: string) => Promise<{ secretRef: string; deleted: boolean }>;
    pollTask?: (pluginId: string, runId: string) => Promise<CanvasExternalVideoTask>;
    pauseTask?: (pluginId: string, runId: string) => Promise<CanvasExternalVideoTask>;
    resumeTask?: (pluginId: string, runId: string) => Promise<CanvasExternalVideoTask>;
    retryTask?: (pluginId: string, runId: string) => Promise<CanvasExternalVideoTask>;
    cancelTask?: (pluginId: string, runId: string) => Promise<CanvasExternalVideoTask>;
};

export type CanvasExternalWorkflowMirror = {
    id: string;
    title: string;
    workflowVersion: string;
    pluginId: string;
    canvasNodes: CanvasNodeData[];
    connections: { id: string; fromNodeId: string; toNodeId: string }[];
    updatedAt?: string;
};

declare global {
    interface Window {
        leolabCanvasPluginBridge?: LeoLabCanvasPluginBridge;
    }
}

export function isCanvasPluginBridgeAvailable() {
    return typeof window !== "undefined" && typeof window.leolabCanvasPluginBridge?.listPlugins === "function";
}

export async function loadCanvasExternalPlugins() {
    const bridge = typeof window === "undefined" ? undefined : window.leolabCanvasPluginBridge;
    if (!bridge) return { plugins: [] as CanvasExternalPluginDescriptor[], definitions: [] as CanvasExternalNodeDefinition[] };
    try {
        const plugins = await bridge.listPlugins();
        const definitions = (
            await Promise.all(
                plugins
                    .filter((plugin) => plugin.enabled && plugin.healthy)
                    .map(async (plugin) => {
                        try {
                            return await bridge.listNodeDefinitions(plugin.id);
                        } catch {
                            return [];
                        }
                    }),
            )
        ).flat();
        return { plugins, definitions };
    } catch {
        return { plugins: [], definitions: [] };
    }
}

export function isCanvasExternalPluginNode(node: Pick<CanvasNodeData, "metadata"> | null | undefined) {
    return Boolean(node?.metadata?.externalPlugin?.pluginId && node.metadata.externalPlugin.nodeType);
}

export function createCanvasExternalPluginNode(definition: CanvasExternalNodeDefinition, position: Position, workflowVersion = "1.0.0"): CanvasNodeData {
    const width = clamp(definition.width || 320, definition.minWidth || 260, definition.maxWidth || 340);
    const height = Math.max(180, definition.height || 220);
    const snapshot: CanvasExternalPluginNodeSnapshot = {
        pluginId: definition.pluginId,
        pluginVersion: definition.pluginVersion,
        nodeType: definition.type,
        nodeSchemaVersion: definition.nodeSchemaVersion || 1,
        nodeConfig: Object.fromEntries((definition.ui?.fields || []).filter((field) => field.defaultValue !== undefined).map((field) => [field.key, field.defaultValue])),
        nodeInput: null,
        nodeOutput: null,
        workflowVersion,
        status: "waiting",
    };
    return {
        id: `plugin-${definition.type.replace(/[^a-zA-Z0-9_-]/g, "-")}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: CanvasNodeType.Config,
        title: definition.title,
        position: { x: position.x - width / 2, y: position.y - height / 2 },
        width,
        height,
        metadata: {
            content: definition.description,
            status: "idle",
            generationMode: "text",
            externalPlugin: snapshot,
        },
    };
}

export async function listCanvasExternalAssets(pluginId: string, options?: { query?: string; type?: string }) {
    const bridge = typeof window === "undefined" ? undefined : window.leolabCanvasPluginBridge;
    if (!bridge?.listAssets) return [];
    return bridge.listAssets(pluginId, options);
}

export async function registerCanvasExternalAsset(pluginId: string, reference: CanvasExternalAssetReference, role: string) {
    const bridge = typeof window === "undefined" ? undefined : window.leolabCanvasPluginBridge;
    const next = { ...reference, role };
    return bridge?.registerAssetReference ? bridge.registerAssetReference(pluginId, next) : next;
}

export async function runCanvasExternalTaskAction(pluginId: string, runId: string, action: "poll" | "pause" | "resume" | "retry" | "cancel") {
    const bridge = typeof window === "undefined" ? undefined : window.leolabCanvasPluginBridge;
    const handler = action === "poll" ? bridge?.pollTask : action === "pause" ? bridge?.pauseTask : action === "resume" ? bridge?.resumeTask : action === "retry" ? bridge?.retryTask : bridge?.cancelTask;
    if (!handler) throw new Error("当前 LeoLab 版本不支持插件任务控制。");
    return handler(pluginId, runId);
}

export async function executeCanvasExternalPluginNode(node: CanvasNodeData, workflowId: string) {
    const snapshot = node.metadata?.externalPlugin;
    const bridge = typeof window === "undefined" ? undefined : window.leolabCanvasPluginBridge;
    if (!snapshot || !bridge?.executeNode) throw new Error("插件未加载，节点数据已保留。");
    return bridge.executeNode({
        pluginId: snapshot.pluginId,
        nodeType: snapshot.nodeType,
        nodeId: node.id,
        workflowId,
        input: snapshot.nodeInput,
        config: snapshot.nodeConfig,
    });
}

export async function saveCanvasExternalPluginWorkflows(canvasId: string, title: string, plugins: CanvasExternalPluginDescriptor[], nodes: CanvasNodeData[], connections: { id: string; fromNodeId: string; toNodeId: string }[]) {
    const bridge = typeof window === "undefined" ? undefined : window.leolabCanvasPluginBridge;
    if (!bridge?.saveWorkflow) return;
    for (const plugin of plugins.filter((item) => item.healthy)) {
        const canvasNodes = nodes.filter((node) => node.metadata?.externalPlugin?.pluginId === plugin.id);
        const ids = new Set(canvasNodes.map((node) => node.id));
        const relatedConnections = connections.filter((connection) => ids.has(connection.fromNodeId) || ids.has(connection.toNodeId));
        await bridge.saveWorkflow(plugin.id, { id: canvasId, title, workflowVersion: "1.0.0", pluginId: plugin.id, canvasNodes, connections: relatedConnections });
    }
}

export async function loadCanvasExternalPluginWorkflows(canvasId: string, plugins: CanvasExternalPluginDescriptor[]) {
    const bridge = typeof window === "undefined" ? undefined : window.leolabCanvasPluginBridge;
    if (!bridge?.loadWorkflow) return [];
    const workflows = await Promise.all(plugins.map(async (plugin) => {
        try { return await bridge.loadWorkflow!(plugin.id, canvasId); } catch { return null; }
    }));
    return workflows.filter((workflow): workflow is CanvasExternalWorkflowMirror => Boolean(workflow));
}

function clamp(value: number, min: number, max: number) {
    return Math.min(Math.max(value, min), max);
}
