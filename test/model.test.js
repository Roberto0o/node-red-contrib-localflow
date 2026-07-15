"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const model = require("../resources/localflow-model");

test("boundary order preserves existing ports and appends new nodes by position", () => {
    const nodes = [
        { id: "new-low", x: 100, y: 80, name: "" },
        { id: "second", x: 100, y: 300, name: "B" },
        { id: "first", x: 100, y: 200, name: "A" },
        { id: "new-high", x: 100, y: 120, name: "C" }
    ];
    const state = model.boundaryState(nodes, ["first", "second"], true);

    assert.deepEqual(state.ids, ["first", "second", "new-low", "new-high"]);
    assert.deepEqual(state.labels, ["A", "B", "Input 3", "C"]);
});

test("owner geometry follows the larger derived boundary count", () => {
    assert.equal(model.ownerHeight({ inputCount: 1, outputCount: 1 }), 30);
    assert.equal(model.ownerHeight({ inputCount: 2, outputCount: 4 }), 60);
    assert.equal(model.portY({ y: 100 }, 0, 3), 87);
    assert.equal(model.portY({ y: 100 }, 2, 3), 113);
});
