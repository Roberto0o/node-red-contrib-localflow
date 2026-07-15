"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const register = require("../runtime/nodes");

test("Localflow boundary nodes pass messages through unchanged", () => {
    const types = {};
    const RED = {
        nodes: {
            registerType(type, constructor) { types[type] = constructor; },
            createNode(node) {
                const emitter = new EventEmitter();
                node.on = emitter.on.bind(emitter);
                node.emit = emitter.emit.bind(emitter);
                node.error = (err) => { throw err; };
            }
        }
    };
    register(RED);

    for (const type of ["localflow in", "localflow out"]) {
        const node = new types[type]({ owner: "owner", port: 0, name: type });
        const message = { payload: type };
        let sent;
        let completed = false;
        node.emit("input", message, (value) => { sent = value; }, () => { completed = true; });
        assert.equal(sent, message);
        assert.equal(completed, true);
    }
});

test("the compact Localflow owner has no runtime routing behavior", () => {
    const types = {};
    const RED = {
        nodes: {
            registerType(type, constructor) { types[type] = constructor; },
            createNode() {}
        }
    };
    register(RED);
    const owner = new types.localflow({ name: "One", groupId: "group-one" });
    assert.equal(owner.name, "One");
    assert.equal(owner.groupId, "group-one");
    assert.equal(typeof owner.on, "undefined");
});
