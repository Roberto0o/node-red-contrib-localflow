(function() {
    "use strict";

    var LocalFlow = window.LocalFlow;
    var model = LocalFlow.model;
    var NODE_SET_ID = "node-red-contrib-localflow/localflow";
    var registrationTimer = null;
    var registrationAttempts = 0;

    function boundarySaved() {
        if (LocalFlow.controller) {
            LocalFlow.controller.scheduleBoundary(this);
        }
    }

    function registerDefinitions() {
        if (!RED.nodes.getType("localflow")) {
            RED.nodes.registerType("localflow", {
                category: undefined,
                color: model.DEFAULT_COLOR,
                defaults: {
                    name: { value: "" },
                    // The reference type lets Node-RED remap the group id when
                    // a complete Localflow is copied and pasted.
                    groupId: { value: "", required: true, type: "group" },
                    inputCount: { value: 0 },
                    outputCount: { value: 0 },
                    // These are regular-node ids, not config-node references.
                    // Giving them a `type` makes Node-RED validate the whole
                    // array as one config id and causes a false config error.
                    inputNodes: { value: [] },
                    outputNodes: { value: [] },
                    inputProxyNodes: { value: [] },
                    outputProxyNodes: { value: [] },
                    portInputLabels: { value: [] },
                    portOutputLabels: { value: [] },
                    color: { value: model.DEFAULT_COLOR },
                    boundaryVersion: { value: 2 },
                    layoutInitialized: { value: false }
                },
                inputs: 0,
                outputs: 0,
                icon: model.DEFAULT_ICON,
                paletteLabel: "Localflow",
                label: function() {
                    return this.name || "Localflow";
                },
                oneditprepare: function() {
                    LocalFlow.editor.prepareOwner(this);
                },
                oneditsave: function() {
                    return LocalFlow.editor.saveOwner(this);
                },
                oneditdelete: function() {
                    if (LocalFlow.controller) {
                        LocalFlow.controller.ownerDeleted(this);
                    }
                }
            });
        }

        if (!RED.nodes.getType("localflow in")) {
            RED.nodes.registerType("localflow in", {
                category: undefined,
                color: "#c7def1",
                defaults: {
                    name: { value: "" },
                    owner: { value: "" },
                    port: { value: 0 },
                    editorX: { value: null },
                    editorY: { value: null }
                },
                inputs: 1,
                outputs: 1,
                align: "left",
                icon: "font-awesome/fa-sign-in",
                paletteLabel: "Localflow in",
                label: function() {
                    return this.name || model.defaultPortLabel(true, this.port || 0);
                },
                inputLabels: function() {
                    return this.name || model.defaultPortLabel(true, this.port || 0);
                },
                outputLabels: function() { return this.name || "To localflow"; },
                oneditsave: boundarySaved,
                oneditdelete: boundarySaved
            });
        }

        if (!RED.nodes.getType("localflow out")) {
            RED.nodes.registerType("localflow out", {
                category: undefined,
                color: "#c7def1",
                defaults: {
                    name: { value: "" },
                    owner: { value: "" },
                    port: { value: 0 },
                    editorX: { value: null },
                    editorY: { value: null }
                },
                inputs: 1,
                outputs: 1,
                align: "right",
                icon: "font-awesome/fa-sign-out",
                paletteLabel: "Localflow out",
                label: function() {
                    return this.name || model.defaultPortLabel(false, this.port || 0);
                },
                inputLabels: function() { return this.name || "From localflow"; },
                outputLabels: function() {
                    return this.name || model.defaultPortLabel(false, this.port || 0);
                },
                oneditsave: boundarySaved,
                oneditdelete: boundarySaved
            });
        }
    }

    function nodeSetReady() {
        // Plugins are loaded before Node-RED installs the node-set metadata.
        // Registering before that metadata exists produces the three
        // "Unknown error" notifications seen on startup.
        if (RED._loadingModule) {
            return false;
        }
        if (typeof RED.nodes.getNodeSet !== "function") {
            return true;
        }
        return !!RED.nodes.getNodeSet(NODE_SET_ID);
    }

    function registerWhenReady() {
        registrationTimer = null;
        if (nodeSetReady()) {
            registerDefinitions();
            return;
        }
        registrationAttempts++;
        if (registrationAttempts >= 200) {
            console.error("[localflow] Node definitions could not be registered: node set was not ready");
            return;
        }
        registrationTimer = setTimeout(registerWhenReady, 25);
    }

    // Register synchronously when this file is evaluated outside the plugin
    // loading context (including tests). Otherwise yield until Node-RED has
    // finished installing its node-set metadata.
    if (nodeSetReady()) {
        registerDefinitions();
    } else {
        registrationTimer = setTimeout(registerWhenReady, 0);
    }
})();
