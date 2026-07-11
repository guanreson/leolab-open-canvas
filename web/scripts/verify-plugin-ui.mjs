import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const baseUrl = valueAfter("--url") || "http://localhost:4320/";
const screenshotRoot = path.resolve(valueAfter("--screenshots") || path.join("artifacts", "plugin-ui"));
const browserPath = valueAfter("--browser") || findBrowser();
const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), "leolab-canvas-plugin-ui-"));
const port = await freePort();
fs.mkdirSync(screenshotRoot, { recursive: true });

const browser = spawn(browserPath, [
    "--headless=new",
    "--disable-gpu",
    "--disable-background-networking",
    "--disable-component-update",
    "--no-first-run",
    "--remote-debugging-address=127.0.0.1",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataPath}`,
    "about:blank",
], { stdio: "ignore" });

try {
    await waitForEndpoint(`http://127.0.0.1:${port}/json/version`);
    const pageInfo = await createPage(port);
    const cdp = new CdpClient(pageInfo.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    const runtimeErrors = [];
    cdp.on("Runtime.exceptionThrown", (event) => runtimeErrors.push(event.exceptionDetails?.exception?.description || event.exceptionDetails?.text || "Runtime exception"));
    cdp.on("Log.entryAdded", (event) => {
        if (event.entry?.level === "error") runtimeErrors.push(event.entry.text);
    });
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${installMockBridge.toString()})()` });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: `${baseUrl.replace(/\/$/, "")}/#/canvas?mode=new` });
    await waitFor(cdp, `location.hash.includes('/canvas/') && document.querySelector('button[title="工作流插件"]')`);

    const projectId = await cdp.evaluate(`location.hash.split('/canvas/')[1]?.split('?')[0]`);
    assert.ok(projectId, "Canvas project route was not created.");
    assert.equal(await cdp.evaluate(`window.__mockCanvasPlugin.enabled`), false, "Plugin must be disabled by default.");

    await click(cdp, `button[title="工作流插件"]`);
    assert.equal(await cdp.evaluate(`document.querySelectorAll('[data-plugin-node-type]').length`), 0);
    await click(cdp, `.ant-switch`);
    await waitFor(cdp, `window.__mockCanvasPlugin.enabled && [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === '故事输入')`);
    assert.equal(await cdp.evaluate(`window.__mockCanvasPlugin.definitions.length`), 14);

    await clickByText(cdp, "button", "故事输入");
    await waitFor(cdp, `document.querySelector('[data-plugin-node-type="seedance.story-input"]')`);
    await panCanvas(cdp, -420, 0);
    await click(cdp, `button[title="工作流插件"]`);
    await clickByText(cdp, "button", "故事分析");
    await waitFor(cdp, `document.querySelectorAll('[data-canvas-plugin-node="true"]').length === 2`);

    const nodeIds = await cdp.evaluate(`[...document.querySelectorAll('[data-canvas-plugin-node="true"]')].map((item) => item.closest('[data-node-id]').dataset.nodeId)`);
    assert.equal(nodeIds.length, 2);
    const spacedNodes = await cdp.evaluate(`${JSON.stringify(nodeIds)}.map((id)=>{const r=document.querySelector('[data-node-id="'+id+'"]').getBoundingClientRect();return {id,x:r.left,y:r.top}})`);
    assert.ok(Math.abs(spacedNodes[1].x - spacedNodes[0].x) > 250, `Node drag did not separate nodes: ${JSON.stringify(spacedNodes)}`);
    await connectNodes(cdp, nodeIds[0], nodeIds[1]);
    await waitFor(cdp, `window.__mockCanvasPlugin.lastSaved?.connections?.length === 1`);

    await setTextarea(cdp, `[data-node-id="${nodeIds[0]}"] textarea`, "林辰在王宫大殿发现镇北兵符，并揭穿黑衣人的阴谋。");
    await clickWithin(cdp, `[data-node-id="${nodeIds[0]}"]`, `button[title="运行下游"]`);
    await waitFor(cdp, `document.querySelector('[data-node-id="${nodeIds[1]}"] button[title="查看完整内容"]') || document.querySelector('[data-node-id="${nodeIds[1]}"] button svg')`);
    await sleep(900);
    const downstreamState = await cdp.evaluate(`({ calls: window.__mockCanvasPlugin.executeCalls.map((item) => item.nodeType), connections: window.__mockCanvasPlugin.lastSaved?.connections, nodeIds: ${JSON.stringify(nodeIds)} })`);
    assert.ok(downstreamState.calls.includes("seedance.story-analysis"), `Run downstream did not reach story analysis: ${JSON.stringify(downstreamState)}`);

    await clickWithin(cdp, `[data-node-id="${nodeIds[0]}"]`, `button[title="节点参数"]`);
    await waitFor(cdp, `[...document.querySelectorAll('.ant-drawer-title')].some((item) => item.textContent.includes('故事输入'))`);
    assert.ok(await cdp.evaluate(`[...document.querySelectorAll('.ant-drawer-body label')].some((item) => item.textContent.includes('目标时长'))`));
    await click(cdp, `.ant-drawer-close`);
    await sleep(450);

    await clickWithin(cdp, `[data-node-id="${nodeIds[0]}"]`, `button[title="素材引用"]`);
    await waitFor(cdp, `[...document.querySelectorAll('.ant-modal-title')].some((item) => item.textContent.includes('Seedance 素材引用'))`);
    await sleep(500);
    const assetPickerState = await cdp.evaluate(`({ cards: document.querySelectorAll('[role="dialog"] article').length, text: [...document.querySelectorAll('[role="dialog"]')].map((item)=>item.innerText).join(' | '), titles: [...document.querySelectorAll('.ant-modal-title')].map((item)=>item.textContent), dialogs: document.querySelectorAll('[role="dialog"]').length, nodePresent: Boolean(document.querySelector('[data-node-id="${nodeIds[0]}"]')), assetButton: Boolean(document.querySelector('[data-node-id="${nodeIds[0]}"] button[title="素材引用"]')), bridgeAssets: window.__mockCanvasPlugin.assets.length })`);
    assert.ok(assetPickerState.cards >= 3, `Asset picker did not render cards: ${JSON.stringify(assetPickerState)} errors=${JSON.stringify(runtimeErrors)}`);
    const dragged = await cdp.evaluate(`(()=>{const card=document.querySelector('[role="dialog"] article');const textarea=document.querySelector('[data-node-id="${nodeIds[0]}"] textarea');if(!card||!textarea)return false;const transfer=new DataTransfer();card.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:transfer}));textarea.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:transfer}));textarea.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));return true})()`);
    assert.equal(dragged, true, "Asset drag target was not available.");
    await waitFor(cdp, `window.__mockCanvasPlugin.registeredAssets.length === 1`);
    assert.ok(await cdp.evaluate(`document.querySelector('[data-node-id="${nodeIds[0]}"] textarea')?.value.includes('@C01')`), "Dragged asset was not inserted into the Prompt.");
    const roleSelectState = await cdp.evaluate(`({ comboboxes: document.querySelectorAll('[role="combobox"]').length, html: document.querySelector('[role="combobox"]')?.parentElement?.parentElement?.outerHTML })`);
    assert.ok(roleSelectState.comboboxes > 0, `Asset role selector disappeared after drag: ${JSON.stringify(roleSelectState)}`);
    await cdp.evaluate(`document.querySelector('.ant-select')?.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,view:window}))`);
    await waitFor(cdp, `document.body.innerText.includes('角色参考') && [...document.querySelectorAll('div')].some((item)=>item.textContent.trim()==='首帧')`);
    await clickByText(cdp, "div", "首帧");
    await waitFor(cdp, `[...document.querySelectorAll('[role="dialog"] button')].some((button)=>button.textContent.includes('引用为首帧'))`);
    await clickByText(cdp, "[role=dialog] button", "引用为首帧");
    await waitFor(cdp, `window.__mockCanvasPlugin.registeredAssets.length === 2`);
    await click(cdp, `.ant-modal-close`);
    await sleep(350);
    await appendTextarea(cdp, `[data-node-id="${nodeIds[0]}"] textarea`, " @S");
    await waitFor(cdp, `document.querySelector('[data-canvas-resource-mention-menu="true"] button')`);
    await click(cdp, `[data-canvas-resource-mention-menu="true"] button`);
    await sleep(500);
    const mentionState = await cdp.evaluate(`({ registered: window.__mockCanvasPlugin.registeredAssets.map((item)=>item.assetId), value: document.querySelector('[data-node-id="${nodeIds[0]}"] textarea')?.value, savedInput: window.__mockCanvasPlugin.lastSaved?.canvasNodes?.find((node)=>node.id===${JSON.stringify(nodeIds[0])})?.metadata?.externalPlugin?.nodeInput })`);
    assert.ok(mentionState.registered.length >= 3, `@ mention did not register the selected asset: ${JSON.stringify(mentionState)}`);
    assert.ok(await cdp.evaluate(`window.__mockCanvasPlugin.registeredAssets.some((item)=>item.role==='first-frame')`), "Asset role selection did not persist the first-frame role.");
    await panCanvas(cdp, 0, -320);

    await click(cdp, `button[title="工作流插件"]`);
    await clickByText(cdp, "button", "Seedance 视频");
    await waitFor(cdp, `document.querySelector('[data-plugin-node-type="seedance.video-generation"]')`);
    const videoNodeId = await cdp.evaluate(`document.querySelector('[data-plugin-node-type="seedance.video-generation"]').closest('[data-node-id]').dataset.nodeId`);
    await clickRunButton(cdp, videoNodeId);
    await waitFor(cdp, `document.querySelector('[data-node-id="${videoNodeId}"] button[title="暂停任务"]')`);
    await clickWithin(cdp, `[data-node-id="${videoNodeId}"]`, `button[title="暂停任务"]`);
    await waitFor(cdp, `document.querySelector('[data-node-id="${videoNodeId}"] button[title="继续任务"]')`);
    await waitFor(cdp, `!document.querySelector('[data-node-id="${videoNodeId}"] button[title="继续任务"]').disabled`);
    await clickWithin(cdp, `[data-node-id="${videoNodeId}"]`, `button[title="继续任务"]`);
    await sleep(7000);
    const taskState = await cdp.evaluate(`({ progress: window.__mockCanvasPlugin.taskProgress, actions: window.__mockCanvasPlugin.taskActions, text: document.querySelector('[data-node-id="${videoNodeId}"]')?.innerText })`);
    assert.ok(taskState.progress >= 100, `Video task did not finish polling: ${JSON.stringify(taskState)}`);

    await screenshot(cdp, path.join(screenshotRoot, "canvas-plugin-desktop.png"));
    assert.ok(fs.statSync(path.join(screenshotRoot, "canvas-plugin-desktop.png")).size > 25000, "Desktop screenshot appears blank.");

    await waitFor(cdp, `window.__mockCanvasPlugin.lastSaved?.canvasNodes?.length >= 3`);
    await cdp.evaluate(`window.__mockCanvasPlugin.clearCorePluginNodes(${JSON.stringify(projectId)})`);
    await cdp.evaluate(`localStorage.setItem('__mockPluginHealthy', '0')`);
    await cdp.send("Page.reload", { ignoreCache: true });
    await waitFor(cdp, `document.querySelector('[data-canvas-plugin-node="missing"]') && window.__mockCanvasPlugin.loadCount > 0`, 12000);
    assert.ok(await cdp.evaluate(`document.body.innerText.includes('插件未加载')`));
    assert.ok(await cdp.evaluate(`window.__mockCanvasPlugin.lastLoaded?.connections?.length === 1`), "Workflow mirror did not preserve its connection.");

    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 900, height: 700, deviceScaleFactor: 1, mobile: false });
    await screenshot(cdp, path.join(screenshotRoot, "canvas-plugin-narrow.png"));
    assert.ok(fs.statSync(path.join(screenshotRoot, "canvas-plugin-narrow.png")).size > 18000, "Narrow screenshot appears blank.");

    const relevantErrors = runtimeErrors.filter((message) => !/ResizeObserver loop|favicon|net::ERR_UNKNOWN_URL_SCHEME/i.test(message));
    assert.deepEqual(relevantErrors, [], `Browser errors: ${relevantErrors.join("\n")}`);
    const coreWithoutPlugin = await verifyCanvasWithoutPlugin(port, baseUrl, screenshotRoot);
    console.log(JSON.stringify({ ok: true, projectId, nodes: 3, definitions: 14, coreWithoutPlugin, screenshots: screenshotRoot }, null, 2));
    cdp.close();
} finally {
    browser.kill();
    await new Promise((resolve) => browser.once("exit", resolve)).catch(() => {});
    fs.rmSync(userDataPath, { recursive: true, force: true });
}

function installMockBridge() {
    const definitions = [
        ["story-input", "故事输入"], ["story-analysis", "故事分析"], ["script", "剧本"], ["episode-plan", "分集与时长"],
        ["asset-extract", "资产提取"], ["asset-prompt", "资产提示词"], ["image-generation", "资产生图"], ["asset-bind", "资产绑定"],
        ["storyboard", "分镜导演"], ["quality-check", "质量检查"], ["video-generation", "Seedance 视频"], ["continuation", "视频续接"],
        ["audio-design", "音频设计"], ["review-export", "预览与导出"],
    ].map(([suffix, title]) => ({
        pluginId: "leolab.seedance2.storyboard", pluginVersion: "0.1.0", compatibilityVersion: 1, nodeSchemaVersion: 1,
        type: `seedance.${suffix}`, title, toolbarLabel: title, description: `${title} Mock 节点`, category: "Seedance 2.0", width: 320, height: 240, minWidth: 260, maxWidth: 340,
        inputPorts: [{ id: "input", label: "输入" }], outputPorts: [{ id: "output", label: "输出" }], statusValues: ["waiting", "running", "success", "failed", "paused", "cancelled"],
        ui: {
            inputKind: "text", supportsRunDownstream: true, supportsMentions: ["story-input", "image-generation", "asset-bind", "storyboard", "video-generation", "continuation", "audio-design"].includes(suffix),
            assetRoles: ["asset-bind", "video-generation", "continuation"].includes(suffix), taskControls: ["video-generation", "continuation"].includes(suffix),
            fields: suffix === "story-input" ? [{ key: "title", label: "标题", control: "text" }, { key: "targetDurationSec", label: "目标时长", control: "number", min: 5, max: 3600 }, { key: "style", label: "项目风格", control: "text" }] : [{ key: "model", label: "模型", control: "text" }],
        },
    }));
    const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP4z8DAwMDAxMDAwMAAAAwBAQDJ/pLvAAAAAElFTkSuQmCC";
    const assets = [
        { mediaId: "m-c01", assetId: "C01", name: "林辰", label: "@C01", type: "character", role: "character-reference", order: 0, version: 1, checksum: "c01", previewUrl: pixel, thumbnailUrl: pixel, remoteUrl: pixel, updatedAt: "2026-07-11T00:00:03Z" },
        { mediaId: "m-s01", assetId: "S01", name: "王宫大殿", label: "@S01", type: "scene", role: "scene-reference", order: 0, version: 1, checksum: "s01", previewUrl: pixel, thumbnailUrl: pixel, remoteUrl: pixel, updatedAt: "2026-07-11T00:00:02Z" },
        { mediaId: "m-v01", assetId: "V01", name: "上一段视频", label: "@V01", type: "video", role: "previous-video", order: 0, version: 1, checksum: "v01", remoteUrl: "data:video/mp4;base64,", updatedAt: "2026-07-11T00:00:01Z" },
    ];
    const state = {
        definitions, assets, executeCalls: [], registeredAssets: [], taskActions: [], taskProgress: 0, loadCount: 0,
        enabled: localStorage.getItem("__mockPluginEnabled") === "1", lastSaved: JSON.parse(localStorage.getItem("__mockWorkflow") || "null"), lastLoaded: null,
    };
    window.__mockCanvasPlugin = state;
    window.leolabCanvasBridge = { submitTask: async () => ({ ok: true }), getDefaults: async () => ({}), returnHome: async () => true };
    window.leolabCanvasPluginBridge = {
        listPlugins: async () => [{ id: "leolab.seedance2.storyboard", name: "Seedance 2.0 故事分镜", version: "0.1.0", compatibilityVersion: 1, enabled: state.enabled, healthy: localStorage.getItem("__mockPluginHealthy") !== "0", ...(localStorage.getItem("__mockPluginHealthy") === "0" ? { errorMessage: "Mock plugin missing" } : {}) }],
        listNodeDefinitions: async () => state.enabled && localStorage.getItem("__mockPluginHealthy") !== "0" ? definitions : [],
        setFeatureEnabled: async (_id, enabled) => { state.enabled = enabled; localStorage.setItem("__mockPluginEnabled", enabled ? "1" : "0"); return { id: "leolab.seedance2.storyboard", enabled, healthy: true }; },
        executeNode: async (payload) => {
            state.executeCalls.push(payload);
            if (payload.nodeType === "seedance.video-generation") {
                const task = { id: "video-run-1", taskId: "video-task-1", status: "queued", progress: 0 };
                return { status: "success", runId: `run-${Date.now()}`, output: { type: "VideoTask", task, input: payload.input } };
            }
            const typeMap = { "seedance.story-input": "StorySpec", "seedance.story-analysis": "StoryAnalysis" };
            return { status: "success", runId: `run-${Date.now()}`, output: { type: typeMap[payload.nodeType] || "MockOutput", nodeType: payload.nodeType, content: payload.input } };
        },
        listAssets: async () => state.assets,
        registerAssetReference: async (_id, reference) => { const next = { ...reference, version: Number(reference.version || 1) + 1 }; state.registeredAssets.push(next); return next; },
        getProviderSettings: async () => ({ text: { kind: "leolab" }, image: { kind: "leolab" }, video: { kind: "unconfigured" }, audio: { kind: "unconfigured" } }),
        saveProviderSettings: async (_id, value) => value,
        secretStatus: async (secretRef) => ({ secretRef, saved: false }), saveSecret: async (secretRef) => ({ secretRef, saved: true }), deleteSecret: async (secretRef) => ({ secretRef, deleted: true }),
        saveWorkflow: async (_id, workflow) => { state.lastSaved = workflow; localStorage.setItem("__mockWorkflow", JSON.stringify(workflow)); return workflow; },
        loadWorkflow: async () => { state.loadCount += 1; state.lastLoaded = JSON.parse(localStorage.getItem("__mockWorkflow") || "null"); return state.lastLoaded; },
        listWorkflows: async () => state.lastSaved ? [state.lastSaved] : [],
        pollTask: async () => taskUpdate("poll"), pauseTask: async () => taskUpdate("pause"), resumeTask: async () => taskUpdate("resume"), retryTask: async () => taskUpdate("retry"), cancelTask: async () => taskUpdate("cancel"),
    };
    function taskUpdate(action) {
        state.taskActions.push(action);
        if (action === "pause") return { id: "video-run-1", taskId: "video-task-1", status: "paused", progress: state.taskProgress };
        if (action === "resume") return { id: "video-run-1", taskId: "video-task-1", status: "running", progress: state.taskProgress };
        if (action === "cancel") return { id: "video-run-1", taskId: "video-task-1", status: "cancelled", progress: state.taskProgress };
        if (action === "retry") state.taskProgress = 0;
        state.taskProgress = Math.min(100, state.taskProgress + 55);
        return { id: "video-run-1", taskId: "video-task-1", status: state.taskProgress >= 100 ? "completed" : "running", progress: state.taskProgress, media: state.taskProgress >= 100 ? assets[2] : undefined };
    }
    state.clearCorePluginNodes = async (projectId) => {
        const databases = typeof indexedDB.databases === "function" ? await indexedDB.databases() : [];
        for (const info of databases) {
            if (!info.name) continue;
            await new Promise((resolve) => {
                const request = indexedDB.open(info.name);
                request.onerror = () => resolve();
                request.onsuccess = () => {
                    const db = request.result;
                    const stores = [...db.objectStoreNames];
                    if (!stores.length) { db.close(); resolve(); return; }
                    let pending = stores.length;
                    const done = () => { pending -= 1; if (!pending) { db.close(); resolve(); } };
                    for (const storeName of stores) {
                        const transaction = db.transaction(storeName, "readwrite");
                        const store = transaction.objectStore(storeName);
                        const cursorRequest = store.openCursor();
                        cursorRequest.onerror = done;
                        cursorRequest.onsuccess = () => {
                            const cursor = cursorRequest.result;
                            if (!cursor) { done(); return; }
                            const original = cursor.value;
                            let value = original;
                            let serialized = false;
                            try { if (typeof value === "string") { value = JSON.parse(value); serialized = true; } } catch {}
                            if (value && typeof value === "object") {
                                const mutate = (target) => {
                                    if (!target || typeof target !== "object") return;
                                    if (Array.isArray(target.projects)) {
                                        target.projects = target.projects.map((project) => project?.id === projectId ? { ...project, nodes: (project.nodes || []).filter((node) => !node?.metadata?.externalPlugin), connections: (project.connections || []).filter((edge) => !String(edge?.fromNodeId || "").startsWith("plugin-") && !String(edge?.toNodeId || "").startsWith("plugin-")) } : project);
                                    }
                                    for (const child of Object.values(target)) if (child && typeof child === "object") mutate(child);
                                };
                                mutate(value);
                                cursor.update(serialized ? JSON.stringify(value) : value);
                            }
                            cursor.continue();
                        };
                    }
                };
            });
        }
    };
}

function CdpClient(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.connect = () => new Promise((resolve, reject) => { this.socket = new WebSocket(this.url); this.socket.onopen = resolve; this.socket.onerror = reject; this.socket.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id && this.pending.has(message.id)) { const { resolve: done, reject: fail } = this.pending.get(message.id); this.pending.delete(message.id); message.error ? fail(new Error(message.error.message)) : done(message.result); return; } for (const listener of this.listeners.get(message.method) || []) listener(message.params); }; });
    this.send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++this.id; this.pending.set(id, { resolve, reject }); this.socket.send(JSON.stringify({ id, method, params })); });
    this.on = (method, listener) => { this.listeners.set(method, [...(this.listeners.get(method) || []), listener]); };
    this.evaluate = async (expression) => { const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text); return result.result.value; };
    this.close = () => this.socket?.close();
}

async function click(cdp, selector) { assert.ok(await cdp.evaluate(`(()=>{const item=document.querySelector(${JSON.stringify(selector)});if(!item)return false;item.click();return true})()`), `Missing selector: ${selector}`); await sleep(120); }
async function clickByText(cdp, selector, text) { assert.ok(await cdp.evaluate(`(()=>{const item=[...document.querySelectorAll(${JSON.stringify(selector)})].find((node)=>node.textContent.trim()===${JSON.stringify(text)});if(!item)return false;item.click();return true})()`), `Missing text: ${text}`); await sleep(180); }
async function clickWithin(cdp, parent, child) { assert.ok(await cdp.evaluate(`(()=>{const item=document.querySelector(${JSON.stringify(parent)})?.querySelector(${JSON.stringify(child)});if(!item)return false;item.click();return true})()`), `Missing nested selector: ${parent} ${child}`); await sleep(150); }
async function clickRunButton(cdp, nodeId) { assert.ok(await cdp.evaluate(`(()=>{const item=[...document.querySelectorAll('[data-node-id=${JSON.stringify(nodeId)}] button')].find((button)=>button.textContent.trim()==='运行');if(!item)return false;item.click();return true})()`)); }
async function setTextarea(cdp, selector, value) { assert.ok(await cdp.evaluate(`(()=>{const item=document.querySelector(${JSON.stringify(selector)});if(!item)return false;const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;setter.call(item,${JSON.stringify(value)});item.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)); await sleep(120); }
async function appendTextarea(cdp, selector, value) { assert.ok(await cdp.evaluate(`(()=>{const item=document.querySelector(${JSON.stringify(selector)});if(!item)return false;item.focus();const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;const next=item.value+${JSON.stringify(value)};setter.call(item,next);item.setSelectionRange(next.length,next.length);item.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)); await sleep(120); }
async function connectNodes(cdp, sourceId, targetId) {
    const sourceNode = `[data-node-id="${sourceId}"]`;
    const targetNode = `[data-node-id="${targetId}"]`;
    const sourceCenter = await rect(cdp, sourceNode);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: sourceCenter.x + 10, y: sourceCenter.y + 10, button: "left", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: sourceCenter.x + 10, y: sourceCenter.y + 10, button: "left", clickCount: 1 });
    await sleep(120);
    const source = await handleRect(cdp, sourceId, "source");
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: source.x, y: source.y, button: "left", clickCount: 1 });
    await sleep(100);
    const target = await handleRect(cdp, targetId, "target");
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: target.x, y: target.y, button: "left", buttons: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: target.x, y: target.y, button: "left", clickCount: 1 });
}
async function panCanvas(cdp, dx, dy) { const x = 800; const y = 820; await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }); for (let step = 1; step <= 5; step += 1) { await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + dx * step / 5, y: y + dy * step / 5, button: "left", buttons: 1 }); await sleep(35); } await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + dx, y: y + dy, button: "left", clickCount: 1 }); await sleep(180); }
async function rect(cdp, selector) { const value = await cdp.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();return r?{x:r.left+r.width/2,y:r.top+r.height/2,width:r.width,height:r.height}:null})()`); assert.ok(value, `Missing rect: ${selector}`); return value; }
async function handleRect(cdp, nodeId, side) { const value = await cdp.evaluate(`(()=>{const node=document.querySelector('[data-node-id=${JSON.stringify(nodeId)}]');const handles=node?[...node.children].filter((item)=>item.classList.contains('cursor-crosshair')).map((item)=>({item,rect:item.getBoundingClientRect()})).sort((left,right)=>left.rect.left-right.rect.left):[];const item=node?.querySelector('[data-canvas-connection-handle=${JSON.stringify(side)}]')||handles[${side === "source" ? "handles.length - 1" : "0"}]?.item;const r=item?.getBoundingClientRect();return r?{x:r.left+r.width/2,y:r.top+r.height/2,width:r.width,height:r.height,handles:handles.length}:null})()`); assert.ok(value, `Missing ${side} handle for ${nodeId}`); return value; }
async function waitFor(cdp, expression, timeout = 8000) { const started = Date.now(); while (Date.now() - started < timeout) { try { if (await cdp.evaluate(`Boolean(${expression})`)) return; } catch {} await sleep(100); } throw new Error(`Timed out: ${expression}`); }
async function screenshot(cdp, file) { const result = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }); fs.writeFileSync(file, Buffer.from(result.data, "base64")); }
async function createPage(port) { const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }); return response.json(); }

async function verifyCanvasWithoutPlugin(port, url, screenshots) {
    const pageInfo = await createPage(port);
    const cdp = new CdpClient(pageInfo.webSocketDebuggerUrl);
    const errors = [];
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    cdp.on("Runtime.exceptionThrown", (event) => errors.push(event.exceptionDetails?.exception?.description || event.exceptionDetails?.text || "Runtime exception"));
    cdp.on("Log.entryAdded", (event) => { if (event.entry?.level === "error") errors.push(event.entry.text); });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: `${url.replace(/\/$/, "")}/#/canvas?mode=new&pluginRegression=1` });
    await waitFor(cdp, `location.hash.includes('/canvas/') && document.querySelector('button[aria-label="文本"]')`, 12000);
    assert.equal(await cdp.evaluate(`Boolean(window.leolabCanvasPluginBridge)`), false, "No-plugin page unexpectedly received a plugin bridge.");
    assert.equal(await cdp.evaluate(`Boolean(document.querySelector('button[title="工作流插件"]'))`), false, "Plugin toolbar must not appear without installed plugins.");
    for (const label of ["文本", "图片", "视频", "音频", "生成配置"]) await click(cdp, `button[aria-label=${JSON.stringify(label)}]`);
    await waitFor(cdp, `document.querySelectorAll('[data-node-id]').length >= 5`);
    assert.equal(await cdp.evaluate(`document.querySelectorAll('[data-canvas-plugin-node]').length`), 0);
    const nativeText = await cdp.evaluate(`[...document.querySelectorAll('[data-node-id]')].map((node)=>node.textContent).join(String.fromCharCode(10))`);
    for (const label of ["双击编辑文字", "空图片节点", "空视频节点", "空音频节点", "生成配置"]) assert.match(nativeText, new RegExp(label));
    await sleep(900);
    await cdp.send("Page.reload", { ignoreCache: true });
    await waitFor(cdp, `document.querySelectorAll('[data-node-id]').length >= 5`, 12000);
    assert.equal(await cdp.evaluate(`document.querySelectorAll('[data-canvas-plugin-node]').length`), 0);
    await screenshot(cdp, path.join(screenshots, "canvas-core-without-plugin.png"));
    assert.ok(fs.statSync(path.join(screenshots, "canvas-core-without-plugin.png")).size > 18000, "Core Canvas screenshot appears blank.");
    const relevantErrors = errors.filter((message) => !/ResizeObserver loop|favicon|net::ERR_UNKNOWN_URL_SCHEME|net::ERR_CONNECTION_REFUSED/i.test(message));
    assert.deepEqual(relevantErrors, [], `Core Canvas errors without plugin: ${relevantErrors.join("\n")}`);
    cdp.close();
    return { loaded: true, nativeNodeTypesCreated: ["text", "image", "video", "audio", "config"], nativeWorkflowReloaded: true, pluginToolbarAbsent: true };
}
async function waitForEndpoint(url) { for (let i = 0; i < 100; i += 1) { try { const response = await fetch(url); if (response.ok) return; } catch {} await sleep(100); } throw new Error("Browser debugging endpoint did not start."); }
function freePort() { return new Promise((resolve, reject) => { const server = net.createServer(); server.unref(); server.on("error", reject); server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); }); }); }
function findBrowser() { const candidates = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"]; const found = candidates.find(fs.existsSync); if (!found) throw new Error("Edge or Chrome was not found. Pass --browser."); return found; }
function valueAfter(flag) { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : ""; }
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
