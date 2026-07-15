"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

test("separate groups become independent zero-port Localflows and reconcile idempotently", () => {
    const nodeTypes = {
        localflow: { inputs: 0, outputs: 0, defaults: {} },
        "localflow in": { inputs: 1, outputs: 1, defaults: {} },
        "localflow out": { inputs: 1, outputs: 1, defaults: {} },
        "link in": {
            inputs: 0, outputs: 1, defaults: {},
            oneditsave() { this.links = []; }
        },
        "link out": {
            inputs: 1, outputs: 0, defaults: {},
            oneditsave() { this.links = []; }
        }
    };
    const nodes = [];
    const links = [];
    const groups = new Map();
    const workspaces = new Map([
        ["flow-one", { id: "flow-one", type: "tab", contentsChanged: false }]
    ]);
    const history = [];
    let nextId = 0;
    let dirty = false;

    global.window = global;
    delete global.LocalFlow;
    delete require.cache[require.resolve("../resources/localflow-model")];
    require("../resources/localflow-model");
    LocalFlow.view = {
        recursiveObjects(group) { return group.nodes.slice(); },
        scheduleDecorate() {},
        start() {},
        stop() {}
    };
    LocalFlow.context = { start() {}, stop() {} };

    global.RED = {
        nodes: {
            id() { return "generated-" + (++nextId); },
            getType(type) { return nodeTypes[type]; },
            add(node) {
                node.w = node.w || 100;
                node.h = node.h || 30;
                nodes.push(node);
                return node;
            },
            node(id) { return nodes.find((node) => node.id === id) || null; },
            group(id) { return groups.get(id) || null; },
            workspace(id) {
                if (!workspaces.has(id)) {
                    workspaces.set(id, { id, contentsChanged: false });
                }
                return workspaces.get(id);
            },
            groups(z) { return [...groups.values()].filter((group) => group.z === z); },
            junctions() { return []; },
            filterNodes(filter) { return nodes.filter((node) => node.z === filter.z); },
            moveNodeToTab(node, z) {
                const source = this.workspace(node.z);
                const destination = this.workspace(z);
                source.contentsChanged = true;
                destination.contentsChanged = !!(destination.contentsChanged ||
                    node.changed || node.moved);
                node.z = z;
            },
            remove(id) {
                const index = nodes.findIndex((node) => node.id === id);
                if (index !== -1) { nodes.splice(index, 1); }
                return { nodes: [], links: [] };
            },
            removeGroup(group) { groups.delete(group.id); },
            removeJunction() { return { links: [] }; },
            eachNode(callback) { nodes.slice().forEach(callback); },
            eachLink(callback) { links.slice().forEach(callback); },
            removeLink(link) {
                const index = links.indexOf(link);
                if (index !== -1) { links.splice(index, 1); }
            },
            addLink(link) {
                if (!links.includes(link)) { links.push(link); }
            },
            dirty(value) {
                if (value !== undefined) { dirty = !!value; }
                return dirty;
            },
            createCompleteNodeSet() { return []; }
        },
        view: {
            node_width: 100,
            createNode(type, x, y, z) {
                return {
                    node: { id: RED.nodes.id(), type, x, y, z, w: 100, h: 30 },
                    historyEvent: { t: "add", nodes: [] }
                };
            },
            redraw() {},
            select() {},
            focus() {},
            scale() { return 1; }
        },
        editor: { validateNode() {} },
        history: { push(event) { history.push(event); } },
        group: {
            getNodes(group) { return group.nodes.slice(); },
            markDirty(group) { group.dirty = true; }
        },
        workspaces: { isLocked() { return false; }, refresh() {} },
        notify() {},
        events: { on() {}, off() {} },
        plugins: { registerPlugin() {} },
        contextMenu: {},
        utils: {}
    };

    function makeGroup(id, x, y) {
        const input = {
            id: id + "-in", type: "localflow in", g: id, z: "flow-one",
            x: x + 20, y: y + 40, w: 100, h: 30, name: "Request"
        };
        const worker = {
            id: id + "-worker", type: "function", g: id, z: "flow-one",
            x: x + 150, y: y + 80, w: 100, h: 30
        };
        const output = {
            id: id + "-out", type: "localflow out", g: id, z: "flow-one",
            x: x + 280, y: y + 120, w: 100, h: 30, name: "Response"
        };
        nodes.push(input, worker, output);
        const group = {
            id, type: "group", z: "flow-one", name: id,
            x, y, w: 400, h: 220, nodes: [input, worker, output]
        };
        groups.set(id, group);
        return { group, input, output };
    }

    const first = makeGroup("first-group", 100, 100);
    const second = makeGroup("second-group", 700, 100);
    const third = makeGroup("third-group", 1300, 100);
    const source = { id: "source", type: "inject", z: "flow-one", x: 10, y: 100 };
    const sink = { id: "sink", type: "debug", z: "flow-one", x: 600, y: 100 };
    nodes.push(source, sink);
    const incoming = { source, sourcePort: 0, target: first.input };
    const insideInput = { source: first.input, sourcePort: 0, target: first.group.nodes[1] };
    const insideOutput = { source: first.group.nodes[1], sourcePort: 0, target: first.output };
    const outgoing = { source: first.output, sourcePort: 0, target: sink };
    links.push(incoming, insideInput, insideOutput, outgoing);

    delete require.cache[require.resolve("../resources/localflow-controller")];
    require("../resources/localflow-controller");

    const firstOwner = LocalFlow.controller.convertGroup(first.group);
    const secondOwner = LocalFlow.controller.convertGroup(second.group);
    const thirdOwner = LocalFlow.controller.convertGroup(third.group);
    const firstInput = RED.nodes.node(firstOwner.inputNodes[0]);
    const firstInputProxy = RED.nodes.node(firstOwner.inputProxyNodes[0]);
    const firstOutput = RED.nodes.node(firstOwner.outputNodes[0]);
    const firstOutputProxy = RED.nodes.node(firstOwner.outputProxyNodes[0]);
    const secondInput = RED.nodes.node(secondOwner.inputNodes[0]);
    const secondOutput = RED.nodes.node(secondOwner.outputNodes[0]);

    assert.ok(firstOwner);
    assert.ok(secondOwner);
    assert.notEqual(firstOwner.id, secondOwner.id);
    assert.notEqual(firstOwner.groupId, secondOwner.groupId);
    assert.equal(firstOwner.inputs, 0);
    assert.equal(firstOwner.outputs, 0);
    assert.equal(secondOwner.inputs, 0);
    assert.equal(secondOwner.outputs, 0);
    assert.equal(firstInput.type, "link in");
    assert.equal(firstInputProxy.type, "link out");
    assert.equal(firstOutput.type, "link out");
    assert.equal(firstOutputProxy.type, "link in");
    assert.deepEqual(firstInput.links, [firstInputProxy.id]);
    assert.deepEqual(firstInputProxy.links, [firstInput.id]);
    assert.equal(firstInputProxy.g, undefined);
    assert.equal(firstOutputProxy.g, undefined);
    assert.equal(firstInput._def.showLabel, false);
    assert.equal(firstInputProxy._def.icon, "font-awesome/fa-link");
    assert.equal(firstInputProxy.icon, "font-awesome/fa-sign-in");
    firstInput.name = "Renamed input";
    firstInput.l = true;
    firstInput._def.oneditsave.call(firstInput);
    assert.deepEqual(firstInput.links, [firstInputProxy.id]);
    assert.deepEqual(firstInputProxy.links, [firstInput.id]);
    assert.equal(firstInputProxy.name, "Renamed input");
    assert.equal(firstInput.l, true);
    firstInput.name = "Request";
    firstInput.l = false;
    firstInput._def.oneditsave.call(firstInput);
    assert.equal(first.group.nodes.includes(firstInputProxy), false);
    // A copied Localflow imports its plain owner id arrays with stale ids.
    // Native reciprocal links plus the serialized proxy icon must rebuild them.
    firstOwner.inputNodes = ["copied-old-input"];
    firstOwner.inputProxyNodes = ["copied-old-input-proxy"];
    firstOwner.outputNodes = ["copied-old-output"];
    firstOwner.outputProxyNodes = ["copied-old-output-proxy"];
    LocalFlow.controller.syncOwner(firstOwner, { markDirty: true });
    assert.deepEqual(firstOwner.inputNodes, [firstInput.id]);
    assert.deepEqual(firstOwner.inputProxyNodes, [firstInputProxy.id]);
    assert.deepEqual(firstOwner.outputNodes, [firstOutput.id]);
    assert.deepEqual(firstOwner.outputProxyNodes, [firstOutputProxy.id]);
    assert.equal(incoming.target, firstInputProxy);
    assert.equal(insideInput.source, firstInput);
    assert.equal(insideOutput.target, firstOutput);
    assert.equal(outgoing.source, firstOutputProxy);
    assert.equal(firstInputProxy.x, firstOwner.x);
    assert.equal(firstOutputProxy.x, firstOwner.x);
    assert.equal(firstInput.name, "Request");
    assert.equal(secondInput.name, "Request");
    assert.equal(firstOwner.name, "Localflow 1");
    assert.equal(secondOwner.name, "Localflow 2");
    assert.equal(first.group.x, firstOwner.x);
    assert.equal(first.group.y, firstOwner.y);
    assert.equal(first.group.w, -1);
    assert.equal(first.group.h, -1);
    assert.ok(first.group._localflowBounds);
    assert.ok(second.group._localflowBounds);
    assert.notEqual(first.group.x, second.group.x);
    assert.equal(history.length, 3);

    const savedBounds = LocalFlow.controller.withUncloakedGroups(() => ({
        x: first.group.x, y: first.group.y, w: first.group.w, h: first.group.h
    }), [firstOwner]);
    assert.deepEqual(savedBounds, { x: 100, y: 100, w: 400, h: 220 });
    assert.equal(first.group.w, -1);
    const transforms = new Map();
    global.document = {
        getElementById(id) {
            return {
                setAttribute(name, value) {
                    if (name === "transform") { transforms.set(id, value); }
                }
            };
        }
    };
    firstOwner.x += 120;
    firstOwner.y += 40;
    assert.equal(LocalFlow.controller.positionOwnerProxies(firstOwner), true);
    assert.equal(firstInputProxy.x, firstOwner.x);
    assert.equal(firstInputProxy.y, firstOwner.y);
    assert.equal(first.group.x, firstOwner.x);
    assert.equal(first.group.y, firstOwner.y);
    assert.match(transforms.get(firstInputProxy.id), /^translate\(/);

    dirty = false;
    firstOwner.g = first.group.id;
    first.group.nodes.push(firstOwner);
    LocalFlow.controller.syncOwner(firstOwner, { markDirty: true });
    LocalFlow.controller.syncOwner(secondOwner, { markDirty: true });
    assert.equal(firstOwner.g, undefined);
    assert.equal(first.group.nodes.includes(firstOwner), false);
    assert.equal(dirty, true);
    dirty = false;
    first.group.nodes.forEach((node) => {
        node.changed = false;
        node.moved = false;
        node.dirty = false;
    });
    workspaces.get("flow-one").contentsChanged = false;

    const session = LocalFlow.controller.enterWorkspace(
        firstOwner,
        { id: "localflow-edit-" + firstOwner.id },
        "flow-one"
    );
    assert.ok(session);
    assert.equal(firstInput.z, session.workspaceId);
    assert.equal(firstInput.dirty, true);
    assert.equal(firstInput.x, session.snapshots[firstInput.id].expectedX);
    assert.equal(firstInputProxy.z, "flow-one");
    assert.equal(workspaces.get("flow-one").contentsChanged, false);
    assert.equal(workspaces.get(session.workspaceId).contentsChanged, false);
    LocalFlow.workspace = {
        activeSession() {
            return {
                ownerId: firstOwner.id,
                workspaceId: session.workspaceId,
                originalWorkspaceId: "flow-one",
                projection: session
            };
        },
        sessionForOwner() { return null; }
    };
    const spawnBlocker = RED.nodes.add({
        id: "spawn-blocker", type: "function", g: first.group.id,
        z: session.workspaceId, x: 220, y: 180, w: 100, h: 30
    });
    first.group.nodes.push(spawnBlocker);
    const defaultInput = LocalFlow.controller.createBoundary(firstOwner, true);
    assert.equal(defaultInput.name, "Input 2");
    assert.equal(defaultInput.x, 220);
    assert.ok(defaultInput.y > 180);
    const defaultInputIndex = firstOwner.inputNodes.indexOf(defaultInput.id);
    const defaultInputProxy = RED.nodes.node(firstOwner.inputProxyNodes[defaultInputIndex]);
    assert.equal(defaultInputProxy.name, "Input 2");
    first.group.nodes[1].changed = true;
    assert.equal(LocalFlow.controller.leaveWorkspace(session), true);
    assert.equal(firstInput.z, "flow-one");
    assert.equal(firstInput.x, session.snapshots[firstInput.id].expectedX);
    assert.equal(firstInputProxy.x, firstOwner.x);
    assert.equal(first.group.nodes[1].changed, true);
    assert.equal(dirty, true);
    const savedEditorX = firstInput.x;
    const savedEditorY = firstInput.y;
    const secondSession = LocalFlow.controller.enterWorkspace(
        firstOwner,
        { id: "localflow-edit-again-" + firstOwner.id },
        "flow-one"
    );
    assert.equal(secondSession.dx, 0);
    assert.equal(secondSession.dy, 0);
    assert.equal(firstInput.x, savedEditorX);
    assert.equal(firstInput.y, savedEditorY);
    assert.equal(LocalFlow.controller.leaveWorkspace(secondSession), true);
    assert.equal(firstInput.x, savedEditorX);
    assert.equal(firstInput.y, savedEditorY);
    assert.equal(LocalFlow.controller.canConvertGroup(first.group, true), false);
    assert.equal(LocalFlow.controller.canConvertGroup(second.group, true), false);

    const pastedInput = RED.nodes.add({
        id: "pasted-input", type: "link in", g: first.group.id, z: "flow-one",
        x: 200, y: 200, w: 100, h: 30, name: "Copied input", links: []
    });
    first.group.nodes.push(pastedInput);
    LocalFlow.workspace = {
        activeSession() {
            return { ownerId: firstOwner.id, projection: {} };
        },
        sessionForOwner() { return null; }
    };
    assert.equal(LocalFlow.controller.adoptPastedBoundaries(firstOwner, [
        { node: pastedInput, isInput: true }
    ]), 1);
    const pastedIndex = firstOwner.inputNodes.indexOf(pastedInput.id);
    const pastedProxy = RED.nodes.node(firstOwner.inputProxyNodes[pastedIndex]);
    assert.ok(pastedProxy);
    assert.equal(pastedProxy.type, "link out");
    assert.equal(pastedProxy.g, undefined);
    assert.deepEqual(pastedInput.links, [pastedProxy.id]);

    const exportSelection = LocalFlow.controller.expandExportSelection([firstOwner]);
    assert.deepEqual(new Set(exportSelection.map((item) => item.id)), new Set([
        firstOwner.id, first.group.id, firstInputProxy.id, defaultInputProxy.id, pastedProxy.id,
        firstOutputProxy.id
    ]));

    const historyBeforeBatchDelete = history.length;
    assert.equal(LocalFlow.controller.removeBoundaryNodes([
        { owner: secondOwner, isInput: true, node: secondInput },
        { owner: secondOwner, isInput: false, node: secondOutput }
    ]), true);
    assert.equal(history.length, historyBeforeBatchDelete + 1);
    second.group.nodes.slice().forEach((item) => {
        if (item.type !== "group") {
            RED.nodes.remove(item.id);
        }
    });
    second.group.nodes = [];
    LocalFlow.controller.syncOwner(secondOwner, { markDirty: true });
    assert.equal(secondOwner.inputCount, 0);
    assert.equal(secondOwner.outputCount, 0);
    assert.deepEqual(secondOwner.inputNodes, []);
    assert.deepEqual(secondOwner.outputNodes, []);
    const emptySession = LocalFlow.controller.enterWorkspace(
        secondOwner,
        { id: "localflow-empty-" + secondOwner.id },
        "flow-one"
    );
    assert.ok(emptySession);
    assert.equal(LocalFlow.controller.leaveWorkspace(emptySession), true);
    assert.ok(RED.nodes.group(second.group.id));
    assert.equal(second.group._localflowBounds.w, 150);
    assert.equal(second.group._localflowBounds.h, 100);

    assert.equal(LocalFlow.controller.deleteLocalflow(secondOwner), true);
    assert.equal(RED.nodes.node(secondOwner.id), null);
    assert.equal(RED.nodes.group(second.group.id), null);
    assert.equal(RED.nodes.node(secondInput.id), null);
    assert.equal(history.at(-1).t, "delete");
    assert.deepEqual(history.at(-1).groups.map((group) => group.id), [second.group.id]);

    const thirdMemberIds = third.group.nodes.map((node) => node.id).concat(
        thirdOwner.inputProxyNodes, thirdOwner.outputProxyNodes
    );
    RED.nodes.remove(thirdOwner.id);
    LocalFlow.controller.ownerDeleted(thirdOwner);
    assert.equal(RED.nodes.group(third.group.id), null);
    thirdMemberIds.forEach((id) => assert.equal(RED.nodes.node(id), null));
});
