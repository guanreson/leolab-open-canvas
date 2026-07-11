import type { NodeGenerationContext } from "@/components/canvas/canvas-node-generation";
import type { AiConfig } from "@/stores/use-config-store";
import type { CanvasConnection, CanvasGenerationMode, CanvasNodeData } from "@/types/canvas";

export type LeoLabCanvasTaskMode = CanvasGenerationMode;

export type LeoLabCanvasTaskOutput = {
    type?: LeoLabCanvasTaskMode;
    content?: string;
    text?: string;
    dataUrl?: string;
    url?: string;
    storageKey?: string;
    mimeType?: string;
    width?: number;
    height?: number;
    bytes?: number;
    durationMs?: number;
};

export type LeoLabCanvasTaskPayload = {
    canvasId: string;
    nodeId: string;
    targetNodeId?: string;
    sourceNodeId?: string;
    mode: LeoLabCanvasTaskMode;
    prompt: string;
    config: Record<string, unknown>;
    context: {
        prompt: string;
        textCount: number;
        imageCount: number;
        videoCount: number;
        audioCount: number;
        referenceImages: unknown[];
        referenceVideos: unknown[];
        referenceAudios: unknown[];
    };
    nodes: unknown[];
    connections: CanvasConnection[];
    metadata?: Record<string, unknown>;
};

export type LeoLabCanvasTaskResult = {
    status: "completed" | "queued" | "failed";
    taskId?: string;
    message?: string;
    content?: string;
    text?: string;
    dataUrl?: string;
    url?: string;
    storageKey?: string;
    mimeType?: string;
    width?: number;
    height?: number;
    bytes?: number;
    durationMs?: number;
    outputs?: LeoLabCanvasTaskOutput[];
    errorMessage?: string;
};

export type LeoLabCanvasBridge = {
    submitTask: (payload: LeoLabCanvasTaskPayload, options?: { signal?: AbortSignal }) => Promise<LeoLabCanvasTaskResult> | LeoLabCanvasTaskResult;
    getDefaults?: (mode?: LeoLabCanvasTaskMode) => Promise<Record<string, unknown>> | Record<string, unknown>;
    returnHome?: () => Promise<unknown> | unknown;
};

declare global {
    interface Window {
        leolabCanvasBridge?: LeoLabCanvasBridge;
    }
}

export function isLeoLabBridgeMode() {
    if (typeof window === "undefined") return false;
    const search = new URLSearchParams(window.location.search);
    return Boolean(window.leolabCanvasBridge) || search.get("host") === "leolab" || search.get("bridge") === "leolab" || search.get("leolabBridge") === "1";
}

export function isLeoLabBridgeAvailable() {
    return typeof window !== "undefined" && typeof window.leolabCanvasBridge?.submitTask === "function";
}

export async function submitLeoLabCanvasTask(payload: LeoLabCanvasTaskPayload, options?: { signal?: AbortSignal }) {
    const bridge = typeof window === "undefined" ? undefined : window.leolabCanvasBridge;
    if (!bridge?.submitTask) throw new Error("LeoLab Canvas Bridge is not available.");
    if (options?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const result = await bridge.submitTask(payload, options);
    if (options?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (!result || typeof result !== "object") throw new Error("LeoLab Canvas Bridge returned an empty result.");
    if (result.status === "failed") throw new Error(result.errorMessage || result.message || "LeoLab generation failed.");
    return result;
}

export function buildLeoLabCanvasTaskPayload(input: {
    canvasId: string;
    nodeId: string;
    targetNodeId?: string;
    sourceNodeId?: string;
    mode: LeoLabCanvasTaskMode;
    prompt: string;
    config: AiConfig;
    context: NodeGenerationContext;
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    metadata?: Record<string, unknown>;
}): LeoLabCanvasTaskPayload {
    return {
        canvasId: input.canvasId,
        nodeId: input.nodeId,
        targetNodeId: input.targetNodeId,
        sourceNodeId: input.sourceNodeId,
        mode: input.mode,
        prompt: input.prompt,
        config: sanitizeGenerationConfig(input.config),
        context: {
            prompt: input.context.prompt,
            textCount: input.context.textCount,
            imageCount: input.context.imageCount,
            videoCount: input.context.videoCount,
            audioCount: input.context.audioCount,
            referenceImages: input.context.referenceImages,
            referenceVideos: input.context.referenceVideos,
            referenceAudios: input.context.referenceAudios,
        },
        nodes: input.nodes.map(compactNode),
        connections: input.connections,
        metadata: input.metadata,
    };
}

export function firstLeoLabCanvasOutput(result: LeoLabCanvasTaskResult): LeoLabCanvasTaskOutput {
    return result.outputs?.[0] || result;
}

export function isLeoLabCanvasQueued(result: LeoLabCanvasTaskResult) {
    return result.status === "queued";
}

export function leoLabQueuedMessage(result: LeoLabCanvasTaskResult) {
    return result.message || "Submitted to LeoLab queue.";
}

function sanitizeGenerationConfig(config: AiConfig) {
    const { apiKey: _apiKey, channels, ...safe } = config;
    return {
        ...safe,
        channels: channels.map(({ apiKey: channelApiKey, ...channel }) => ({
            ...channel,
            hasApiKey: Boolean(channelApiKey),
        })),
    };
}

function compactNode(node: CanvasNodeData) {
    const content = node.metadata?.content || "";
    return {
        id: node.id,
        type: node.type,
        title: node.title,
        position: node.position,
        width: node.width,
        height: node.height,
        metadata: {
            ...node.metadata,
            content: node.type === "text" ? String(content).slice(0, 8000) : undefined,
            hasContent: Boolean(content),
        },
    };
}
