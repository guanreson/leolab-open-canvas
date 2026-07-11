import { CanvasNodeType, type CanvasNodeData, type CanvasNodeMetadata, type LeoLabAssetAllocationKind, type LeoLabCustomNodeKind, type Position } from "@/types/canvas";

export type LeoLabCustomNodeDefinition = {
    kind: LeoLabCustomNodeKind;
    baseType: CanvasNodeType.Text | CanvasNodeType.Config;
    label: string;
    toolbarLabel: string;
    title: string;
    description: string;
    width: number;
    height: number;
    accent: string;
    contentTemplate: string;
    generationPrompt?: string;
};

export const LEOLAB_ASSET_ALLOCATION_KIND_OPTIONS: readonly { value: LeoLabAssetAllocationKind; label: string; description: string }[] = [
    { value: "character", label: "角色", description: "人物设定、造型、服装、表情动作" },
    { value: "scene", label: "场景", description: "空间结构、光影层次、关键物件" },
    { value: "prop", label: "道具", description: "材质细节、使用痕迹、多角度展示" },
];

export const DEFAULT_ASSET_ALLOCATION_KINDS: LeoLabAssetAllocationKind[] = ["character", "scene", "prop"];

const ASSET_ALLOCATION_PROMPT_PREFIX = [
    "请根据上游故事正文，自动分析并分配资产设定。",
    "",
    "输出要求：",
    "1. 只提取故事正文里真实出现或明确需要的资产，不要凭空添加。",
    "2. 只输出当前勾选的资产类型；没有勾选的类型禁止输出。",
    "3. 风格与画质必须跟随当前项目或上游文本指定的风格，不要固定成 3D 动画、电影质感或第几集。",
    "4. 不要输出 JSON，不要输出解释，不要写“示例”。",
    "5. 每一个资产必须单独成块，不允许把多个角色、多个场景或多个道具合并在同一个块里。",
    "6. 每个块的标题必须使用：### 角色：名称、### 场景：名称、### 道具：名称。名称必须来自故事正文。",
].join("\n");

const ASSET_ALLOCATION_KIND_PROMPTS: Record<LeoLabAssetAllocationKind, string> = {
    character: [
        "### 角色：名称",
        "每个角色单独成块，按故事里真实角色数量输出。",
        "- 角色名称：",
        "- 角色定位：",
        "- 年龄/性别/体型：",
        "- 面部特征：",
        "- 发型/服装/配饰：",
        "- 表情动作参考：",
        "- 气质总结：",
        "- 风格与画质：按当前项目或上游文本指定的风格生成，不要固定成某一种风格。",
    ].join("\n"),
    scene: [
        "### 场景：名称",
        "每个场景单独成块，按故事里真实地点数量输出。",
        "- 场景名称：",
        "- 空间层次：",
        "- 光影层次：",
        "- 关键物件：",
        "- 气氛关键词：",
        "- 风格与画质：按当前项目或上游文本指定的风格生成，不要固定成某一种风格。",
    ].join("\n"),
    prop: [
        "### 道具：名称",
        "每个道具单独成块，只提取具体物件，不要写“关键道具”这类泛称。",
        "- 道具名称：",
        "- 物理属性：",
        "- 材质细节：",
        "- 使用痕迹：",
        "- 多角度展示：正面、侧面、背面、细节特写。",
        "- 风格与画质：按当前项目或上游文本指定的风格生成，不要固定成某一种风格。",
    ].join("\n"),
};

const ASSET_ALLOCATION_TEMPLATE = [
    "连接上游故事文本后，在节点里勾选角色、场景或道具，再点击生成。",
    "生成内容只会返回当前勾选的资产类型。",
].join("\n");

export function normalizeAssetAllocationKinds(value: unknown): LeoLabAssetAllocationKind[] {
    if (!Array.isArray(value)) return [...DEFAULT_ASSET_ALLOCATION_KINDS];
    const allowed = new Set(DEFAULT_ASSET_ALLOCATION_KINDS);
    const kinds = value.filter((item): item is LeoLabAssetAllocationKind => typeof item === "string" && allowed.has(item as LeoLabAssetAllocationKind));
    return kinds.length ? Array.from(new Set(kinds)) : [...DEFAULT_ASSET_ALLOCATION_KINDS];
}

export function buildLeoLabAssetAllocationPrompt(value: unknown) {
    const kinds = normalizeAssetAllocationKinds(value);
    const selectedLabels = kinds.map((kind) => LEOLAB_ASSET_ALLOCATION_KIND_OPTIONS.find((option) => option.value === kind)?.label || kind).join("、");
    return [ASSET_ALLOCATION_PROMPT_PREFIX, "", `当前勾选资产类型：${selectedLabels}`, "", ...kinds.map((kind) => ASSET_ALLOCATION_KIND_PROMPTS[kind])].join("\n\n");
}

export const LEOLAB_CUSTOM_NODE_DEFINITIONS: readonly LeoLabCustomNodeDefinition[] = [
    {
        kind: "asset_allocation",
        baseType: CanvasNodeType.Config,
        label: "分配",
        toolbarLabel: "角色/场景/道具分配",
        title: "角色/场景/道具分配",
        description: "从上游故事自动分配角色、场景和道具",
        width: 360,
        height: 250,
        accent: "#2563eb",
        contentTemplate: ASSET_ALLOCATION_TEMPLATE,
        generationPrompt: buildLeoLabAssetAllocationPrompt(DEFAULT_ASSET_ALLOCATION_KINDS),
    },
];

const definitionByKind = new Map(LEOLAB_CUSTOM_NODE_DEFINITIONS.map((definition) => [definition.kind, definition]));

export function isLeoLabCustomNodeKind(value: unknown): value is LeoLabCustomNodeKind {
    return typeof value === "string" && definitionByKind.has(value as LeoLabCustomNodeKind);
}

export function getLeoLabCustomNodeDefinition(kind?: string | null) {
    return isLeoLabCustomNodeKind(kind) ? definitionByKind.get(kind) : undefined;
}

export function isLeoLabCustomNode(node: Pick<CanvasNodeData, "metadata"> | null | undefined) {
    return Boolean(getLeoLabCustomNodeDefinition(node?.metadata?.customNodeKind));
}

export function buildLeoLabCustomNodeMetadata(kind: LeoLabCustomNodeKind, metadata?: CanvasNodeMetadata): CanvasNodeMetadata {
    const definition = getLeoLabCustomNodeDefinition(kind);
    if (!definition) return metadata || {};

    const allocationKinds = definition.kind === "asset_allocation" ? normalizeAssetAllocationKinds(metadata?.assetAllocationKinds) : undefined;

    return {
        ...metadata,
        content: definition.contentTemplate,
        prompt: definition.kind === "asset_allocation" ? buildLeoLabAssetAllocationPrompt(allocationKinds) : definition.generationPrompt || definition.contentTemplate,
        status: "idle",
        fontSize: 13,
        generationMode: "text",
        customNodeKind: definition.kind,
        customNodeLabel: definition.label,
        customNodeVersion: 3,
        assetAllocationKinds: allocationKinds,
    };
}

export function createLeoLabCustomNode(kind: LeoLabCustomNodeKind, position: Position, metadata?: CanvasNodeMetadata): CanvasNodeData {
    const definition = getLeoLabCustomNodeDefinition(kind);
    if (!definition) throw new Error(`Unknown LeoLab custom node kind: ${kind}`);

    const id = `leolab-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return {
        id,
        type: definition.baseType,
        title: definition.title,
        position: {
            x: position.x - definition.width / 2,
            y: position.y - definition.height / 2,
        },
        width: definition.width,
        height: definition.height,
        metadata: buildLeoLabCustomNodeMetadata(kind, metadata),
    };
}
