"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

test("editor definitions keep the proxy visual-only and group references remappable", () => {
    const definitions = {};
    global.window = global;
    delete global.LocalFlow;
    delete require.cache[require.resolve("../resources/localflow-model")];
    require("../resources/localflow-model");
    LocalFlow.editor = { prepareOwner() {}, saveOwner() {} };
    LocalFlow.controller = { scheduleBoundary() {}, ownerDeleted() {} };
    global.RED = {
        nodes: {
            getType(type) {
                return definitions[type];
            },
            getNodeSet() {
                return { id: "node-red-contrib-localflow/localflow" };
            },
            registerType(type, definition) {
                definitions[type] = definition;
            }
        }
    };

    delete require.cache[require.resolve("../resources/localflow-nodes")];
    require("../resources/localflow-nodes");

    assert.equal(definitions.localflow.category, undefined);
    assert.equal(definitions.localflow.inputs, 0);
    assert.equal(definitions.localflow.outputs, 0);
    assert.equal(definitions.localflow.defaults.groupId.type, "group");
    assert.equal(definitions.localflow.defaults.parked, undefined);
    assert.equal(definitions.localflow.defaults.inputNodes.type, undefined);
    assert.equal(definitions.localflow.defaults.outputNodes.type, undefined);
    assert.equal(definitions.localflow.defaults.inputProxyNodes.type, undefined);
    assert.equal(definitions.localflow.defaults.outputProxyNodes.type, undefined);
    assert.equal(definitions["localflow in"].category, undefined);
    assert.equal(definitions["localflow out"].category, undefined);
    assert.equal(definitions["localflow in"].inputs, 1);
    assert.equal(definitions["localflow in"].outputs, 1);
    assert.equal(definitions["localflow out"].inputs, 1);
    assert.equal(definitions["localflow out"].outputs, 1);
    assert.equal(definitions["localflow in"].inputLabels.call({ name: "Request" }), "Request");
    assert.equal(definitions["localflow out"].outputLabels.call({ name: "Reply" }), "Reply");
});

test("editor definitions wait until the plugin loading context has cleared", async () => {
    const definitions = {};
    global.window = global;
    delete global.LocalFlow;
    delete require.cache[require.resolve("../resources/localflow-model")];
    require("../resources/localflow-model");
    LocalFlow.editor = { prepareOwner() {}, saveOwner() {} };
    LocalFlow.controller = { scheduleBoundary() {}, ownerDeleted() {} };
    global.RED = {
        _loadingModule: "node-red-contrib-localflow/localflow-editor",
        nodes: {
            getType(type) {
                return definitions[type];
            },
            getNodeSet() {
                return { id: "node-red-contrib-localflow/localflow" };
            },
            registerType(type, definition) {
                definitions[type] = definition;
            }
        }
    };

    delete require.cache[require.resolve("../resources/localflow-nodes")];
    require("../resources/localflow-nodes");
    assert.deepEqual(Object.keys(definitions), []);

    RED._loadingModule = null;
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(Object.keys(definitions).sort(), [
        "localflow",
        "localflow in",
        "localflow out"
    ]);
});
