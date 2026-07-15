(function(global) {
    "use strict";

    var LocalFlow = global.LocalFlow = global.LocalFlow || {};
    var originals = {};
    var records = new Map();
    var pasteContext = null;
    var tokenCounter = 0;
    var ownerCopy = false;
    var COPY_ICON_PREFIX = "localflow-copy-marker-";

    function descriptor(node) {
        if (!node) {
            return null;
        }
        var result = null;
        RED.nodes.eachNode(function(owner) {
            if (result || owner.type !== "localflow") {
                return;
            }
            var inputIndex = (owner.inputNodes || []).indexOf(node.id);
            var outputIndex = (owner.outputNodes || []).indexOf(node.id);
            if (inputIndex !== -1) {
                result = { ownerId: owner.id, isInput: true, index: inputIndex };
            } else if (outputIndex !== -1) {
                result = { ownerId: owner.id, isInput: false, index: outputIndex };
            }
        });
        return result;
    }

    function selectedManagedNodes() {
        var selection = RED.view.selection && RED.view.selection();
        return (selection && selection.nodes || []).map(function(node) {
            return { node: node, descriptor: descriptor(node) };
        }).filter(function(entry) { return !!entry.descriptor; });
    }

    function copyWithSanitizedLinks(original, args) {
        records.clear();
        ownerCopy = false;
        var selection = RED.view.selection && RED.view.selection();
        var selected = selection && selection.nodes || [];
        var selectedOwners = selected.filter(function(node) {
            return node && node.type === "localflow";
        });
        if (selectedOwners.length) {
            ownerCopy = true;
            var expanded = selected.slice();
            var included = new Set(expanded.map(function(item) { return item && item.id; }));
            function include(item) {
                if (item && !included.has(item.id)) {
                    included.add(item.id);
                    expanded.push(item);
                }
            }
            selectedOwners.forEach(function(owner) {
                var group = owner.groupId && RED.nodes.group(owner.groupId);
                include(group);
                if (group && RED.group && typeof RED.group.getNodes === "function") {
                    (RED.group.getNodes(group, true) || []).forEach(include);
                }
                [].concat(owner.inputProxyNodes || [], owner.outputProxyNodes || [])
                    .forEach(function(id) { include(RED.nodes.node(id)); });
            });
            // The normal clipboard only sees the visual owner. Select the
            // complete backing implementation for the duration of the copy,
            // then put the user's selection back without altering the model.
            RED.view.select({ nodes: expanded });
            try {
                var copied = LocalFlow.controller && LocalFlow.controller.withUncloakedGroups
                    ? LocalFlow.controller.withUncloakedGroups(function() {
                        return original.apply(null, args);
                    }, selectedOwners)
                    : original.apply(null, args);
                RED.notify(RED._("clipboard.nodeCopied", { count: selected.length }), {
                    id: "clipboard"
                });
                return copied;
            } finally {
                RED.view.select(selection);
            }
        }
        var managed = selectedManagedNodes();
        managed.forEach(function(entry) {
            var marker = COPY_ICON_PREFIX + (++tokenCounter);
            records.set(marker, {
                name: entry.node.name || "",
                isInput: entry.descriptor.isInput,
                hadIcon: Object.prototype.hasOwnProperty.call(entry.node, "icon"),
                icon: entry.node.icon
            });
            entry.marker = marker;
            entry.hadIcon = Object.prototype.hasOwnProperty.call(entry.node, "icon");
            entry.icon = entry.node.icon;
            entry.links = Array.isArray(entry.node.links) ? entry.node.links.slice() : [];
            entry.node.icon = marker;
            entry.node.links = [];
        });
        try {
            return original.apply(null, args);
        } finally {
            managed.forEach(function(entry) {
                entry.node.links = entry.links;
                if (entry.hadIcon) {
                    entry.node.icon = entry.icon;
                } else {
                    delete entry.node.icon;
                }
            });
        }
    }

    function prepareAdded(item, session) {
        if (ownerCopy && item && item.type === "localflow" &&
                LocalFlow.controller && LocalFlow.controller.uniqueName) {
            item.name = LocalFlow.controller.uniqueName(item.z);
            var copiedGroup = item.groupId && RED.nodes.group(item.groupId);
            if (copiedGroup) {
                copiedGroup.name = item.name;
                copiedGroup.dirty = true;
            }
        }
        if (!item || typeof item.icon !== "string" ||
                item.icon.indexOf(COPY_ICON_PREFIX) !== 0) {
            return;
        }
        var marker = item.icon;
        var record = records.get(marker);
        if (!record) {
            // Never leave an internal clipboard marker visible.
            delete item.icon;
            item.links = [];
            return;
        }
        item.name = record.name;
        item.links = [];
        if (record.hadIcon) {
            item.icon = record.icon;
        } else {
            delete item.icon;
        }
        if (pasteContext && session && pasteContext.ownerId === session.ownerId) {
            pasteContext.items.push({ node: item, isInput: record.isInput });
        }
    }

    function pasteWithContext(original, args) {
        var session = LocalFlow.workspace && LocalFlow.workspace.activeSession();
        var completeOwnerPaste = ownerCopy;
        if (ownerCopy && session && session.projection) {
            RED.notify("A complete Localflow cannot be nested inside another Localflow.", {
                type: "warning",
                timeout: 4000
            });
            return;
        }
        pasteContext = session && session.projection ? {
            ownerId: session.ownerId,
            items: []
        } : null;
        try {
            return original.apply(null, args);
        } finally {
            var completed = pasteContext;
            pasteContext = null;
            if (completed && completed.items.length && LocalFlow.controller) {
                LocalFlow.controller.adoptPastedBoundaries(
                    RED.nodes.node(completed.ownerId), completed.items
                );
            }
            if (completeOwnerPaste) {
                RED.notify(
                    "<p>" + RED._("clipboard.nodesImported") + "</p>" +
                    "<ul><li>" + RED._("clipboard.node", { count: 1 }) + "</li></ul>",
                    { id: "clipboard" }
                );
            }
        }
    }

    function cutSafely() {
        // Node-RED's built-in cut calls its private delete function directly,
        // bypassing the Localflow pair-aware delete action. Route it through
        // the public actions so a managed link and its hidden half stay atomic.
        RED.actions.invoke("core:copy-selection-to-internal-clipboard");
        RED.actions.invoke("core:delete-selection");
    }

    function wrap(name, wrapper) {
        if (originals[name] || !RED.actions || typeof RED.actions.get !== "function") {
            return;
        }
        var original;
        try {
            original = RED.actions.get(name);
        } catch (err) {
            return;
        }
        if (typeof original !== "function") {
            return;
        }
        originals[name] = original;
        RED.actions.remove(name);
        RED.actions.add(name, function() {
            return wrapper(original, arguments);
        });
    }

    function start() {
        wrap("core:copy-selection-to-internal-clipboard", copyWithSanitizedLinks);
        wrap("core:paste-from-internal-clipboard", pasteWithContext);
        wrap("core:cut-selection-to-internal-clipboard", function() {
            return cutSafely();
        });
    }

    function stop() {
        if (RED.actions) {
            Object.keys(originals).forEach(function(name) {
                RED.actions.remove(name);
                RED.actions.add(name, originals[name]);
            });
        }
        originals = {};
        records.clear();
        pasteContext = null;
        ownerCopy = false;
    }

    LocalFlow.clipboard = {
        start: start,
        stop: stop,
        prepareAdded: prepareAdded
    };
})(window);
