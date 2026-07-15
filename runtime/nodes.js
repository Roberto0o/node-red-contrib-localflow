"use strict";

module.exports = function registerLocalflowNodes(RED) {
    function LocalflowNode(config) {
        RED.nodes.createNode(this, config);
        this.name = config.name;
        this.groupId = config.groupId;
    }

    function createBoundaryNode(config) {
        RED.nodes.createNode(this, config);
        const node = this;
        node.name = config.name;
        node.owner = config.owner;
        node.port = Number(config.port) || 0;

        node.on("input", function passThrough(msg, send, done) {
            try {
                send = send || node.send.bind(node);
                send(msg);
                done?.();
            } catch (err) {
                if (done) {
                    done(err);
                } else {
                    node.error(err, msg);
                }
            }
        });
    }

    RED.nodes.registerType("localflow", LocalflowNode);
    RED.nodes.registerType("localflow in", createBoundaryNode);
    RED.nodes.registerType("localflow out", createBoundaryNode);
};
