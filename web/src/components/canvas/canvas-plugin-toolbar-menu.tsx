import { useState } from "react";
import { Button, Switch } from "antd";
import { Boxes, ChevronRight, PlugZap, Settings2 } from "lucide-react";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasExternalNodeDefinition, CanvasExternalPluginDescriptor } from "@/services/canvas-plugin-bridge";

export function CanvasPluginToolbarMenu({ plugins, definitions, onTogglePlugin, onAddNode, onOpenSettings }: { plugins: CanvasExternalPluginDescriptor[]; definitions: CanvasExternalNodeDefinition[]; onTogglePlugin: (pluginId: string, enabled: boolean) => void; onAddNode: (definition: CanvasExternalNodeDefinition) => void; onOpenSettings: (pluginId: string) => void }) {
    const [open, setOpen] = useState(false);
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    if (!plugins.length) return null;

    return (
        <div className="relative">
            <Button
                type="text"
                aria-label="工作流插件"
                title="工作流插件"
                className="!h-8 !w-8 !min-w-8 !p-0"
                style={{ color: open ? theme.toolbar.activeText : theme.toolbar.item, background: open ? theme.toolbar.activeBg : "transparent" }}
                icon={<PlugZap className="size-4.5" />}
                onClick={() => setOpen((value) => !value)}
            />
            {open ? (
                <div className="absolute bottom-11 left-1/2 z-[90] w-[300px] -translate-x-1/2 overflow-hidden rounded-xl border p-2 shadow-2xl backdrop-blur-xl" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
                    <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-semibold"><Boxes className="size-4" />工作流插件</div>
                    <div className="space-y-1">
                        {plugins.map((plugin) => {
                            const nodes = definitions.filter((definition) => definition.pluginId === plugin.id);
                            return (
                                <section key={plugin.id} className="rounded-lg border p-2" style={{ borderColor: theme.toolbar.border, background: theme.toolbar.itemHover }}>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="min-w-0">
                                            <strong className="block truncate text-xs">{plugin.name}</strong>
                                            <span className="block truncate text-[10px] opacity-55">v{plugin.version}{plugin.errorMessage ? ` · ${plugin.errorMessage}` : ""}</span>
                                        </span>
                                        <span className="flex items-center gap-1">
                                            <button type="button" className="grid size-7 place-items-center rounded-md opacity-55 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/8" title="Provider 设置" onClick={() => onOpenSettings(plugin.id)}><Settings2 className="size-3.5" /></button>
                                            <Switch size="small" checked={plugin.enabled} disabled={!plugin.healthy} onChange={(checked) => onTogglePlugin(plugin.id, checked)} />
                                        </span>
                                    </div>
                                    {plugin.enabled && plugin.healthy ? (
                                        <div className="mt-2 grid max-h-64 grid-cols-2 gap-1 overflow-y-auto">
                                            {nodes.map((definition) => (
                                                <button
                                                    key={definition.type}
                                                    type="button"
                                                    className="flex min-h-10 min-w-0 items-center justify-between gap-1 rounded-md px-2 py-1.5 text-left text-[11px] transition hover:brightness-95 active:scale-[0.98] dark:hover:brightness-110"
                                                    style={{ background: theme.node.panel }}
                                                    title={definition.description}
                                                    onClick={() => {
                                                        onAddNode(definition);
                                                        setOpen(false);
                                                    }}
                                                >
                                                    <span className="line-clamp-2 leading-4">{definition.toolbarLabel || definition.title}</span>
                                                    <ChevronRight className="size-3 shrink-0 opacity-45" />
                                                </button>
                                            ))}
                                        </div>
                                    ) : null}
                                </section>
                            );
                        })}
                    </div>
                </div>
            ) : null}
        </div>
    );
}
