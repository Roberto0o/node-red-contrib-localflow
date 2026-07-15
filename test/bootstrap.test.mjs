import test from "node:test";
import assert from "node:assert/strict";

test("bootstrap loads editor modules in order and registers after node metadata arrives", async () => {
    const definitions = {};
    const plugins = {};
    let nodeSetReady = false;

    globalThis.window = globalThis;
    delete globalThis.LocalFlow;
    globalThis.RED = {
        _loadingModule: "node-red-contrib-localflow/localflow-editor",
        nodes: {
            getType(type) {
                return definitions[type];
            },
            getNodeSet() {
                return nodeSetReady ? { id: "node-red-contrib-localflow/localflow" } : null;
            },
            registerType(type, definition) {
                definitions[type] = definition;
            }
        },
        plugins: {
            registerPlugin(id, definition) {
                plugins[id] = definition;
            }
        },
        notify() {}
    };

    await import("../resources/localflow-bootstrap.mjs");
    assert.ok(globalThis.LocalFlow.model);
    assert.ok(globalThis.LocalFlow.view);
    assert.ok(globalThis.LocalFlow.explorer);
    assert.ok(globalThis.LocalFlow.clipboard);
    assert.ok(globalThis.LocalFlow.editor);
    assert.ok(globalThis.LocalFlow.context);
    assert.ok(globalThis.LocalFlow.workspace);
    assert.ok(globalThis.LocalFlow.controller);
    assert.ok(plugins["localflow-editor"]);
    assert.deepEqual(Object.keys(definitions), []);

    delete RED._loadingModule;
    nodeSetReady = true;
    await new Promise((resolve) => setTimeout(resolve, 75));
    assert.deepEqual(Object.keys(definitions).sort(), [
        "localflow",
        "localflow in",
        "localflow out"
    ]);
});
