(function(global) {
    "use strict";

    var LocalFlow = global.LocalFlow = global.LocalFlow || {};
    var model = LocalFlow.model;
    var state = LocalFlow.state;
    var eventHandlers = [];
    var originalCompleteNodeSet = null;
    var originalExportableNodeSet = null;
    var originalRedraw = null;
    var originalFilterNodes = null;
    var originalGroupAddToGroup = null;
    var originalDeleteActions = {};
    var startupTimer = null;
    var POSITION_HOOK = "localflow-owner-position";

    function notify(message, type) {
        try {
            RED.notify(message, { type: type || "success", timeout: 3500 });
        } catch (err) {
            RED.notify(message, type || "success");
        }
    }

    function typesReady() {
        return ["localflow", "localflow in", "localflow out", "link in", "link out"].every(function(type) {
            return !!RED.nodes.getType(type);
        });
    }

    function eachOwner(callback) {
        RED.nodes.eachNode(function(node) {
            if (node.type === "localflow") {
                callback(node);
            }
        });
    }

    function ownerForGroup(groupId) {
        var result = null;
        eachOwner(function(owner) {
            if (!result && owner.groupId === groupId) {
                result = owner;
            }
        });
        return result;
    }

    function groupContainsGroup(root, candidate) {
        var current = candidate;
        while (current) {
            if (current.id === root.id) {
                return true;
            }
            current = current.g && RED.nodes.group(current.g);
        }
        return false;
    }

    function relatedManagedOwner(group) {
        var result = null;
        eachOwner(function(owner) {
            var managed = owner.groupId && RED.nodes.group(owner.groupId);
            if (!result && managed && (
                groupContainsGroup(group, managed) || groupContainsGroup(managed, group)
            )) {
                result = owner;
            }
        });
        return result;
    }

    function recursiveObjects(group) {
        return LocalFlow.view.recursiveObjects(group);
    }

    function isMember(group, item) {
        if (!group || !item) {
            return false;
        }
        var groupId = item.type === "group" ? item.id : item.g;
        while (groupId) {
            if (groupId === group.id) {
                return true;
            }
            var parent = RED.nodes.group(groupId);
            groupId = parent && parent.g;
        }
        return false;
    }

    function setValues(target, values, options) {
        options = options || {};
        var changed = false;
        var moved = false;
        Object.keys(values).forEach(function(property) {
            var value = values[property];
            if (model.same(target[property], value)) {
                return;
            }
            target[property] = model.clone(value);
            if (property === "x" || property === "y") {
                moved = true;
            } else {
                changed = true;
            }
        });
        if (changed || moved) {
            target.dirty = true;
            if (!options.transient) {
                if (changed) {
                    target.changed = true;
                }
                if (moved) {
                    target.moved = true;
                }
                if (options.markDirty !== false) {
                    RED.nodes.dirty(true);
                }
            }
        }
        return changed || moved;
    }

    function rawMove(item, x, y) {
        if (!item) {
            return false;
        }
        var changed = false;
        if (Number.isFinite(Number(x))) {
            if (Number(item.x) !== Number(x)) {
                item.x = Number(x);
                changed = true;
            }
        }
        if (Number.isFinite(Number(y))) {
            if (Number(item.y) !== Number(y)) {
                item.y = Number(y);
                changed = true;
            }
        }
        if (changed) {
            item.dirty = true;
        }
        return changed;
    }

    function isLegacyBoundary(item) {
        return item && (item.type === "localflow in" || item.type === "localflow out");
    }

    function ownerBoundaryIds(owner) {
        return [].concat(
            owner && owner.inputNodes || [],
            owner && owner.outputNodes || [],
            owner && owner.inputProxyNodes || [],
            owner && owner.outputProxyNodes || []
        );
    }

    function proxyIds(owner) {
        return new Set([].concat(
            owner && owner.inputProxyNodes || [],
            owner && owner.outputProxyNodes || []
        ));
    }

    function isBoundary(item, owner) {
        return !!(item && owner && ownerBoundaryIds(owner).indexOf(item.id) !== -1);
    }

    function recoverLegacyParking(owner, group) {
        var center = model.groupCenter(group);
        if (center.x >= -50000 && center.y >= -50000) {
            return;
        }
        var dx = Number(owner.x) - center.x;
        var dy = Number(owner.y) - center.y;
        rawMove(group, Number(group.x) + dx, Number(group.y) + dy);
        recursiveObjects(group).forEach(function(item) {
            rawMove(item, Number(item.x) + dx, Number(item.y) + dy);
        });
    }

    function cloakGroup(owner) {
        var group = owner && owner.groupId && RED.nodes.group(owner.groupId);
        if (!group) {
            return null;
        }
        if (!group._localflowBounds) {
            recoverLegacyParking(owner, group);
            group._localflowBounds = {
                x: Number(group.x),
                y: Number(group.y),
                w: Number(group.w),
                h: Number(group.h)
            };
        }
        // Negative-sized model geometry makes Node-RED's hit-test interval
        // empty, so the hidden group cannot accept a drop even at the owner's
        // exact centre. Real bounds are restored for editing and serialization.
        if (Number(group.x) !== Number(owner.x) || Number(group.y) !== Number(owner.y) ||
                Number(group.w) !== -1 || Number(group.h) !== -1) {
            group.x = Number(owner.x);
            group.y = Number(owner.y);
            group.w = -1;
            group.h = -1;
            group.dirty = true;
        }
        group.groupMoved = false;
        return group;
    }

    function uncloakGroup(owner) {
        var group = owner && owner.groupId && RED.nodes.group(owner.groupId);
        if (!group) {
            return null;
        }
        var bounds = group._localflowBounds;
        if (bounds) {
            group.x = bounds.x;
            group.y = bounds.y;
            group.w = bounds.w;
            group.h = bounds.h;
            delete group._localflowBounds;
            group.dirty = true;
        } else {
            recoverLegacyParking(owner, group);
        }
        group.groupMoved = false;
        return group;
    }

    // Keep the older public names for compatibility with the separated
    // workspace module. They now cloak/uncloak without moving flow contents.
    function parkOwner(owner) {
        return cloakGroup(owner);
    }

    function revealGroup(owner) {
        return uncloakGroup(owner);
    }

    function workspaceObjects(workspaceId) {
        var result = [];
        if (typeof RED.nodes.filterNodes === "function") {
            result = result.concat(RED.nodes.filterNodes({ z: workspaceId }) || []);
        }
        if (typeof RED.nodes.groups === "function") {
            result = result.concat(RED.nodes.groups(workspaceId) || []);
        }
        if (typeof RED.nodes.junctions === "function") {
            result = result.concat(RED.nodes.junctions(workspaceId) || []);
        }
        return result;
    }

    function resizeRootGroup(group, owner) {
        var proxies = proxyIds(owner);
        var members = (group.nodes || []).filter(function(item) {
            if (proxies.has(item.id)) {
                return false;
            }
            if (item.type === "group") {
                return !!RED.nodes.group(item.id);
            }
            if (item.type === "junction") {
                return true;
            }
            return !!RED.nodes.node(item.id);
        });
        if (!members.length) {
            group.x = model.EDITOR_LEFT;
            group.y = model.EDITOR_TOP;
            group.w = 150;
            group.h = 100;
            group.dirty = true;
            return;
        }
        var left = Infinity;
        var top = Infinity;
        var right = -Infinity;
        var bottom = -Infinity;
        members.forEach(function(item) {
            if (item.type === "group") {
                left = Math.min(left, Number(item.x));
                top = Math.min(top, Number(item.y));
                right = Math.max(right, Number(item.x) + Number(item.w || 0));
                bottom = Math.max(bottom, Number(item.y) + Number(item.h || 0));
            } else {
                var width = Number(item.w || 0);
                var height = Number(item.h || 0);
                left = Math.min(left, Number(item.x) - width / 2);
                top = Math.min(top, Number(item.y) - height / 2);
                right = Math.max(right, Number(item.x) + width / 2);
                bottom = Math.max(bottom, Number(item.y) + height / 2);
            }
        });
        group.x = Math.floor(left - 25);
        group.y = Math.floor(top - 25);
        group.w = Math.ceil(right - left + 50);
        group.h = Math.ceil(bottom - top + 50);
        group.dirty = true;
    }

    function nativePairs(owner, isInput) {
        var group = owner && owner.groupId && RED.nodes.group(owner.groupId);
        if (!group) {
            return [];
        }
        var internalIds = isInput ? owner.inputNodes : owner.outputNodes;
        var proxyNodeIds = isInput ? owner.inputProxyNodes : owner.outputProxyNodes;
        internalIds = Array.isArray(internalIds) ? internalIds : [];
        proxyNodeIds = Array.isArray(proxyNodeIds) ? proxyNodeIds : [];
        var expectedInternalType = isInput ? "link in" : "link out";
        var expectedProxyType = isInput ? "link out" : "link in";
        var pairs = internalIds.map(function(id, index) {
            return {
                internal: RED.nodes.node(id),
                proxy: RED.nodes.node(proxyNodeIds[index])
            };
        }).filter(function(pair) {
            return pair.internal && pair.proxy &&
                isMember(group, pair.internal) &&
                pair.internal.type === expectedInternalType &&
                pair.proxy.type === expectedProxyType &&
                Array.isArray(pair.internal.links) &&
                pair.internal.links.indexOf(pair.proxy.id) !== -1 &&
                Array.isArray(pair.proxy.links) &&
                pair.proxy.links.indexOf(pair.internal.id) !== -1;
        });

        // Plain id arrays are intentionally not typed config references. If a
        // whole Localflow was copied, rebuild the ids from the native pair and
        // the real group membership. The hidden outside half carries the
        // persistent Localflow icon marker.
        var used = new Set(pairs.map(function(pair) { return pair.internal.id; }));
        recursiveObjects(group).forEach(function(internal) {
            if (pairs.length >= model.MAX_PORTS || used.has(internal.id) ||
                    internal.type !== expectedInternalType ||
                    !Array.isArray(internal.links)) {
                return;
            }
            var proxy = null;
            internal.links.some(function(id) {
                var candidate = RED.nodes.node(id);
                if (candidate && candidate.type === expectedProxyType &&
                        !isMember(group, candidate) &&
                        candidate.icon === (isInput
                            ? "font-awesome/fa-sign-in"
                            : "font-awesome/fa-sign-out") &&
                        Array.isArray(candidate.links) &&
                        candidate.links.indexOf(internal.id) !== -1) {
                    proxy = candidate;
                    return true;
                }
                return false;
            });
            if (proxy) {
                pairs.push({ internal: internal, proxy: proxy });
                used.add(internal.id);
            }
        });
        return pairs.slice(0, model.MAX_PORTS);
    }

    function boundaryObjects(owner, isInput) {
        return nativePairs(owner, isInput).map(function(pair) {
            return pair.internal;
        });
    }

    function snapshotBoundaries(group) {
        return recursiveObjects(group).filter(function(item) {
            return item.type === "localflow in" || item.type === "localflow out";
        }).map(function(item) {
            return {
                node: item,
                x: item.x,
                y: item.y,
                owner: item.owner,
                port: item.port,
                editorX: item.editorX,
                editorY: item.editorY,
                changed: !!item.changed,
                moved: !!item.moved
            };
        });
    }

    function conversionHistory(created, snapshots) {
        var events = [created.historyEvent];
        var moves = [];
        snapshots.forEach(function(snapshot) {
            var node = snapshot.node;
            var changes = {};
            ["owner", "port", "editorX", "editorY"].forEach(function(property) {
                if (!model.same(node[property], snapshot[property])) {
                    changes[property] = model.clone(snapshot[property]);
                }
            });
            if (Object.keys(changes).length) {
                events.push({
                    t: "edit",
                    node: node,
                    changes: changes,
                    changed: snapshot.changed
                });
            }
            if (Number(node.x) !== Number(snapshot.x) || Number(node.y) !== Number(snapshot.y)) {
                moves.push({
                    n: node,
                    ox: snapshot.x,
                    oy: snapshot.y,
                    moved: snapshot.moved
                });
            }
        });
        if (moves.length) {
            events.push({ t: "move", nodes: moves });
        }
        if (events.length === 1) {
            return created.historyEvent;
        }
        return {
            t: "multi",
            events: events,
            dirty: created.historyEvent.dirty
        };
    }

    function addToGroup(group, node) {
        group.nodes = group.nodes || [];
        if (group.nodes.indexOf(node) === -1) {
            group.nodes.push(node);
        }
        node.g = group.id;
    }

    function removeFromGroup(group, node) {
        if (!group || !Array.isArray(group.nodes)) {
            return;
        }
        var index = group.nodes.indexOf(node);
        if (index !== -1) {
            group.nodes.splice(index, 1);
        }
    }

    function detachProxyFromGroup(group, proxy) {
        if (!group || !proxy || proxy.g !== group.id) {
            return false;
        }
        removeFromGroup(group, proxy);
        delete proxy.g;
        proxy.changed = true;
        proxy.dirty = true;
        group.dirty = true;
        return true;
    }

    function styleNativeBoundary(node, isInput, isProxy) {
        if (!node || (node.type !== "link in" && node.type !== "link out")) {
            return;
        }
        var coreDefinition = RED.nodes.getType(node.type) || node._def;
        if (coreDefinition && (!node._def || !node._def._localflowBoundary)) {
            var definition = Object.create(coreDefinition);
            definition._localflowBoundary = true;
            definition.color = "#c7def1";
            definition.icon = isProxy ? "font-awesome/fa-link" : (isInput
                ? "font-awesome/fa-sign-in"
                : "font-awesome/fa-sign-out");
            // Match native Link semantics: labels are off by default and the
            // Appearance checkbox explicitly stores `l: true` when enabled.
            definition.showLabel = false;
            definition.label = function() {
                return this.name || model.defaultPortLabel(isInput, this._localflowPort || 0);
            };
            var coreEditPrepare = coreDefinition.oneditprepare;
            var coreEditSave = coreDefinition.oneditsave;
            var coreEditCancel = coreDefinition.oneditcancel;
            definition.oneditprepare = function() {
                if (typeof coreEditPrepare === "function") {
                    coreEditPrepare.apply(this, arguments);
                }
                setTimeout(function() {
                    var tray = $(".red-ui-tray:visible").last();
                    tray.addClass("localflow-managed-link-editor");
                    tray.find("#node-input-mode").closest(".form-row").hide();
                    tray.find("#node-input-link-target-filter").closest("div").hide();
                    tray.find(".node-input-link-row, .node-input-link-rows").hide();
                    RED.tray.resize();
                }, 0);
            };
            definition.oneditsave = function() {
                var result;
                try {
                    if (typeof coreEditSave === "function") {
                        result = coreEditSave.apply(this, arguments);
                    }
                } finally {
                    // The native Link editor rebuilds `links` from its target
                    // list. That list is intentionally hidden for Localflow
                    // ports, so restore the managed pair after every save.
                    repairManagedBoundary(this);
                }
                return result;
            };
            definition.oneditcancel = function() {
                var result;
                try {
                    if (typeof coreEditCancel === "function") {
                        result = coreEditCancel.apply(this, arguments);
                    }
                } finally {
                    repairManagedBoundary(this);
                }
                return result;
            };
            node._def = definition;
        }
        node._localflowBoundary = true;
        node._localflowInput = !!isInput;
        node._localflowProxy = !!isProxy;
        if (isProxy) {
            node.icon = isInput
                ? "font-awesome/fa-sign-in"
                : "font-awesome/fa-sign-out";
        }
    }

    function createNativeNode(type, x, y, z, name, group) {
        var created = RED.view.createNode(type, x, y, z);
        var node = created.node;
        node.name = name || "";
        node.links = [];
        if (type === "link out") {
            node.mode = "link";
        }
        if (group) {
            node.g = group.id;
        }
        node = RED.nodes.add(node, { source: "localflow-boundary" });
        if (group) {
            addToGroup(group, node);
        }
        RED.editor.validateNode(node);
        return { node: node, historyEvent: created.historyEvent };
    }

    function setPair(internal, proxy) {
        if (!internal || !proxy) {
            return false;
        }
        var changed = false;
        if (!model.same(internal.links, [proxy.id])) {
            internal.links = [proxy.id];
            internal.changed = true;
            internal.dirty = true;
            changed = true;
        }
        if (!model.same(proxy.links, [internal.id])) {
            proxy.links = [internal.id];
            proxy.changed = true;
            proxy.dirty = true;
            changed = true;
        }
        return changed;
    }

    function replaceWireEndpoint(link, property, replacement) {
        if (!link || !replacement || link[property] === replacement) {
            return;
        }
        if (typeof RED.nodes.removeLink === "function") {
            RED.nodes.removeLink(link);
        }
        link[property] = replacement;
        if (typeof RED.nodes.addLink === "function") {
            RED.nodes.addLink(link);
        }
    }

    function migrateLegacyBoundaries(owner) {
        var group = owner && owner.groupId && RED.nodes.group(owner.groupId);
        if (!group) {
            return false;
        }
        var legacy = recursiveObjects(group).filter(isLegacyBoundary);
        if (!legacy.length) {
            return false;
        }
        owner.inputNodes = (owner.inputNodes || []).filter(function(id) {
            var node = RED.nodes.node(id);
            return node && node.type === "link in";
        });
        owner.outputNodes = (owner.outputNodes || []).filter(function(id) {
            var node = RED.nodes.node(id);
            return node && node.type === "link out";
        });
        owner.inputProxyNodes = (owner.inputProxyNodes || []).filter(function(id) {
            var node = RED.nodes.node(id);
            return node && node.type === "link out";
        });
        owner.outputProxyNodes = (owner.outputProxyNodes || []).filter(function(id) {
            var node = RED.nodes.node(id);
            return node && node.type === "link in";
        });

        state.suppressEvents++;
        try {
            legacy.forEach(function(oldNode) {
                var isInput = oldNode.type === "localflow in";
                var ordinal = isInput ? owner.inputNodes.length : owner.outputNodes.length;
                var boundaryName = oldNode.name || model.defaultPortLabel(isInput, ordinal);
                var internalType = isInput ? "link in" : "link out";
                var proxyType = isInput ? "link out" : "link in";
                var internalX = Number.isFinite(Number(oldNode.editorX))
                    ? Number(oldNode.editorX) : Number(oldNode.x);
                var internalY = Number.isFinite(Number(oldNode.editorY))
                    ? Number(oldNode.editorY) : Number(oldNode.y);
                var internalCreated = createNativeNode(
                    internalType, internalX, internalY, owner.z, boundaryName, group
                );
                var proxyCreated = createNativeNode(
                    proxyType, Number(oldNode.x), Number(oldNode.y), owner.z, boundaryName, null
                );
                var internal = internalCreated.node;
                var proxy = proxyCreated.node;
                setPair(internal, proxy);

                if (typeof RED.nodes.eachLink === "function") {
                    var affected = [];
                    RED.nodes.eachLink(function(link) {
                        if (link.source === oldNode || link.target === oldNode) {
                            affected.push(link);
                        }
                    });
                    affected.forEach(function(link) {
                        if (link.target === oldNode) {
                            replaceWireEndpoint(link, "target", isInput ? proxy : internal);
                        }
                        if (link.source === oldNode) {
                            replaceWireEndpoint(link, "source", isInput ? internal : proxy);
                        }
                    });
                }

                if (isInput) {
                    owner.inputNodes.push(internal.id);
                    owner.inputProxyNodes.push(proxy.id);
                } else {
                    owner.outputNodes.push(internal.id);
                    owner.outputProxyNodes.push(proxy.id);
                }
                removeFromGroup(group, oldNode);
                RED.nodes.remove(oldNode.id);
            });
        } finally {
            state.suppressEvents--;
        }
        owner.boundaryVersion = 2;
        owner.changed = true;
        owner.dirty = true;
        group.dirty = true;
        RED.nodes.dirty(true);
        notify("Localflow ports were upgraded to native Link nodes. Deploy once to save the upgrade.", "success");
        return true;
    }

    function collapsedX(owner, boundary, isInput) {
        var ownerWidth = Number(owner.w) || RED.view.node_width || 100;
        var boundaryWidth = Number(boundary.w) || RED.view.node_width || 100;
        return Math.round(Number(owner.x) + (isInput ? -1 : 1) *
            ((ownerWidth - boundaryWidth) / 2));
    }

    function positionBoundary(owner, boundary, isInput, index, count, options) {
        options = options || {};
        if (isLegacyBoundary(boundary)) {
            if (options.storeExpanded) {
                setValues(boundary, {
                    editorX: Number(boundary.x),
                    editorY: Number(boundary.y)
                }, { markDirty: options.markDirty });
            } else if (!Number.isFinite(Number(boundary.editorX)) ||
                    !Number.isFinite(Number(boundary.editorY))) {
                setValues(boundary, {
                    editorX: Number(boundary.x),
                    editorY: Number(boundary.y)
                }, { markDirty: options.markDirty });
            }
        }

        var x = collapsedX(owner, boundary, isInput);
        var y = model.portY(owner, index, count);
        if (options.transientPositions) {
            return rawMove(boundary, x, y);
        } else {
            return setValues(boundary, { x: x, y: y }, { markDirty: options.markDirty });
        }
    }

    function syncOwner(owner, options) {
        options = options || {};
        if (!owner || owner.type !== "localflow") {
            return false;
        }
        var group = owner.groupId && RED.nodes.group(owner.groupId);
        if (!group) {
            owner._localflowMissingGroup = true;
            owner.dirty = true;
            LocalFlow.view.scheduleDecorate();
            return false;
        }
        delete owner._localflowMissingGroup;

        // The compact visual owner must never become a member of a group,
        // especially not its own hidden group after a drag/drop operation.
        var detachedOwner = false;
        if (owner.g) {
            removeFromGroup(RED.nodes.group(owner.g), owner);
            delete owner.g;
            owner.changed = true;
            owner.dirty = true;
            detachedOwner = true;
        }

        migrateLegacyBoundaries(owner);
        var inputPairs = nativePairs(owner, true);
        var outputPairs = nativePairs(owner, false);
        var proxyDetached = false;
        inputPairs.concat(outputPairs).forEach(function(pair) {
            proxyDetached = detachProxyFromGroup(group, pair.proxy) || proxyDetached;
        });
        var inputs = inputPairs.map(function(pair) { return pair.internal; });
        var outputs = outputPairs.map(function(pair) { return pair.internal; });
        var inputState = model.boundaryState(inputs, owner.inputNodes, true);
        var outputState = model.boundaryState(outputs, owner.outputNodes, false);
        var inputPairMap = new Map(inputPairs.map(function(pair) {
            return [pair.internal.id, pair.proxy];
        }));
        var outputPairMap = new Map(outputPairs.map(function(pair) {
            return [pair.internal.id, pair.proxy];
        }));
        var inputProxies = inputState.nodes.map(function(node) {
            return inputPairMap.get(node.id);
        });
        var outputProxies = outputState.nodes.map(function(node) {
            return outputPairMap.get(node.id);
        });
        var changed = setValues(owner, {
            inputCount: inputState.nodes.length,
            outputCount: outputState.nodes.length,
            inputNodes: inputState.ids,
            outputNodes: outputState.ids,
            inputProxyNodes: inputProxies.map(function(node) { return node.id; }),
            outputProxyNodes: outputProxies.map(function(node) { return node.id; }),
            portInputLabels: inputState.labels,
            portOutputLabels: outputState.labels,
            boundaryVersion: 2
        }, { markDirty: options.markDirty }) || proxyDetached || detachedOwner;

        owner.inputs = 0;
        owner.outputs = 0;
        var desiredHeight = model.ownerHeight(owner);
        if (owner.h !== desiredHeight) {
            owner.h = desiredHeight;
            owner.dirty = true;
        }

        inputState.nodes.forEach(function(boundary, index) {
            var proxy = inputProxies[index];
            boundary._localflowPort = index;
            proxy._localflowPort = index;
            styleNativeBoundary(boundary, true, false);
            styleNativeBoundary(proxy, true, true);
            changed = setValues(proxy, { name: boundary.name || "" }, {
                markDirty: options.markDirty
            }) || changed;
            changed = setPair(boundary, proxy) || changed;
            positionBoundary(owner, proxy, true, index, inputState.nodes.length, options);
        });
        outputState.nodes.forEach(function(boundary, index) {
            var proxy = outputProxies[index];
            boundary._localflowPort = index;
            proxy._localflowPort = index;
            styleNativeBoundary(boundary, false, false);
            styleNativeBoundary(proxy, false, true);
            changed = setValues(proxy, { name: boundary.name || "" }, {
                markDirty: options.markDirty
            }) || changed;
            changed = setPair(boundary, proxy) || changed;
            positionBoundary(owner, proxy, false, index, outputState.nodes.length, options);
        });

        owner.dirty = true;
        group.dirty = true;
        if (changed && options.markDirty !== false) {
            RED.nodes.dirty(true);
        }
        LocalFlow.view.scheduleDecorate();
        return changed;
    }

    function scheduleOwner(ownerId, reason) {
        if (!ownerId) {
            return;
        }
        if (state.syncTimers.has(ownerId)) {
            return;
        }
        var timer = setTimeout(function() {
            state.syncTimers.delete(ownerId);
            var owner = RED.nodes.node(ownerId);
            if (owner && owner.type === "localflow") {
                if (state.activeOwnerId !== owner.id) {
                    parkOwner(owner, { markDirty: true });
                }
                syncOwner(owner, { markDirty: true });
                RED.view.redraw(true);
            }
        }, 0);
        state.syncTimers.set(ownerId, timer);
    }

    function positionOwnerProxies(owner) {
        if (state.activeOwnerId !== owner.id) {
            cloakGroup(owner);
        }
        var inputs = nativePairs(owner, true);
        var outputs = nativePairs(owner, false);
        var changed = false;
        inputs.forEach(function(pair, index) {
            changed = positionBoundary(owner, pair.proxy, true, index, inputs.length, {
                transientPositions: true,
                markDirty: false
            }) || changed;
        });
        outputs.forEach(function(pair, index) {
            changed = positionBoundary(owner, pair.proxy, false, index, outputs.length, {
                transientPositions: true,
                markDirty: false
            }) || changed;
        });
        inputs.concat(outputs).forEach(function(pair) {
            var element = global.document && global.document.getElementById(pair.proxy.id);
            if (element) {
                element.setAttribute("transform", "translate(" +
                    (Number(pair.proxy.x) - Number(pair.proxy.w || 0) / 2) + "," +
                    (Number(pair.proxy.y) - Number(pair.proxy.h || 0) / 2) + ")");
            }
        });
        return changed;
    }

    function isManagedLinkNode(node) {
        var managed = false;
        if (!node) {
            return false;
        }
        eachOwner(function(owner) {
            if (!managed && ownerBoundaryIds(owner).indexOf(node.id) !== -1) {
                managed = true;
            }
        });
        return managed;
    }

    function installFilterPatch() {
        if (originalFilterNodes || !RED.nodes ||
                typeof RED.nodes.filterNodes !== "function") {
            return;
        }
        originalFilterNodes = RED.nodes.filterNodes;
        RED.nodes.filterNodes = function(filter) {
            var result = originalFilterNodes.apply(RED.nodes, arguments);
            var keys = filter && Object.keys(filter);
            if (Array.isArray(result) && keys && keys.length === 1 &&
                    (filter.type === "link in" || filter.type === "link out")) {
                return result.filter(function(node) { return !isManagedLinkNode(node); });
            }
            return result;
        };
    }

    function restoreFilterPatch() {
        if (originalFilterNodes) {
            RED.nodes.filterNodes = originalFilterNodes;
            originalFilterNodes = null;
        }
    }

    function installRedrawPatch() {
        if (originalRedraw || !RED.view || typeof RED.view.redraw !== "function") {
            return;
        }
        originalRedraw = RED.view.redraw;
        RED.view.redraw = function() {
            eachOwner(positionOwnerProxies);
            return originalRedraw.apply(RED.view, arguments);
        };
    }

    function restoreRedrawPatch() {
        if (originalRedraw) {
            RED.view.redraw = originalRedraw;
            originalRedraw = null;
        }
    }

    function installPositionHook() {
        if (!RED.hooks || typeof RED.hooks.add !== "function") {
            return;
        }
        try {
            RED.hooks.add("viewRedrawNode." + POSITION_HOOK, function(event) {
                if (event && event.node && event.node.type === "localflow") {
                    positionOwnerProxies(event.node);
                }
            });
        } catch (err) {
            console.warn("[localflow] Unable to install owner position hook", err);
        }
    }

    function restorePositionHook() {
        try {
            if (RED.hooks && typeof RED.hooks.remove === "function") {
                RED.hooks.remove("*." + POSITION_HOOK);
            }
        } catch (err) {}
    }

    function installGroupPatch() {
        if (originalGroupAddToGroup || !RED.group ||
                typeof RED.group.addToGroup !== "function") {
            return;
        }
        originalGroupAddToGroup = RED.group.addToGroup;
        RED.group.addToGroup = function(group, items) {
            var list = Array.isArray(items) ? items : [items];
            var managedOwner = group && relatedManagedOwner(group);

            // A collapsed Localflow is only a visual node. Its hidden backing
            // group must not catch drops from the normal canvas. Localflow
            // owners also remain top-level visual objects in every case.
            list = list.filter(function(item) {
                if (!item || item.type === "localflow") {
                    return false;
                }
                if (managedOwner && state.activeOwnerId !== managedOwner.id) {
                    return false;
                }
                return !managedOwner || !proxyIds(managedOwner).has(item.id);
            });
            if (!list.length) {
                return;
            }
            return originalGroupAddToGroup.call(RED.group, group,
                Array.isArray(items) ? list : list[0]);
        };
    }

    function restoreGroupPatch() {
        if (originalGroupAddToGroup) {
            RED.group.addToGroup = originalGroupAddToGroup;
            originalGroupAddToGroup = null;
        }
    }

    function ownerForBoundary(boundary) {
        var managed = null;
        eachOwner(function(candidate) {
            if (!managed && boundary && ownerBoundaryIds(candidate).indexOf(boundary.id) !== -1) {
                managed = candidate;
            }
        });
        if (managed) {
            return managed;
        }
        var groupId = boundary && boundary.g;
        var owner;
        while (groupId) {
            owner = ownerForGroup(groupId);
            if (owner) {
                return owner;
            }
            var group = RED.nodes.group(groupId);
            groupId = group && group.g;
        }
        owner = boundary && boundary.owner && RED.nodes.node(boundary.owner);
        if (owner && owner.type === "localflow") {
            var managedGroup = owner.groupId && RED.nodes.group(owner.groupId);
            if (managedGroup && isMember(managedGroup, boundary)) {
                return owner;
            }
        }
        return null;
    }

    function repairManagedBoundary(boundary) {
        var owner = ownerForBoundary(boundary);
        if (!owner) {
            return false;
        }
        var repaired = false;
        [
            { internals: owner.inputNodes || [], proxies: owner.inputProxyNodes || [] },
            { internals: owner.outputNodes || [], proxies: owner.outputProxyNodes || [] }
        ].some(function(direction) {
            var index = direction.internals.indexOf(boundary.id);
            if (index === -1) {
                index = direction.proxies.indexOf(boundary.id);
            }
            if (index === -1) {
                return false;
            }
            var internal = RED.nodes.node(direction.internals[index]);
            var proxy = RED.nodes.node(direction.proxies[index]);
            repaired = !!(internal && proxy && setPair(internal, proxy));
            return true;
        });
        syncOwner(owner, { markDirty: true, transientPositions: true });
        LocalFlow.view.scheduleDecorate();
        return repaired;
    }

    function scheduleBoundary(boundary) {
        var previousOwner = ownerForBoundary(boundary);
        var previousOwnerId = previousOwner && previousOwner.id || boundary && boundary.owner;
        setTimeout(function() {
            var owner = ownerForBoundary(boundary);
            if (previousOwnerId && (!owner || owner.id !== previousOwnerId)) {
                scheduleOwner(previousOwnerId, "previous-boundary");
            }
            if (owner) {
                scheduleOwner(owner.id, "boundary");
            }
        }, 0);
    }

    function uniqueName(flowId) {
        var used = new Set();
        var count = 0;
        eachOwner(function(owner) {
            if (owner.z === flowId) {
                count++;
                used.add(String(owner.name || "").toLowerCase());
            }
        });
        var index = count + 1;
        var name = "Localflow " + index;
        while (used.has(name.toLowerCase())) {
            index++;
            name = "Localflow " + index;
        }
        return name;
    }

    function canConvertGroup(group, silent) {
        var message = "";
        if (!group || group.type !== "group") {
            message = "Select a group first.";
        } else if (RED.workspaces.isLocked && RED.workspaces.isLocked()) {
            message = "The current flow is locked.";
        } else if (!Array.isArray(group.nodes) || !group.nodes.length) {
            message = "An empty group cannot be converted to a Localflow.";
        } else if (relatedManagedOwner(group)) {
            message = "This group is already part of a Localflow. Nested Localflows are not supported.";
        }
        if (message && !silent) {
            notify(message, "warning");
        }
        return !message;
    }

    function convertGroup(group) {
        if (!canConvertGroup(group, false)) {
            return null;
        }
        var snapshots = snapshotBoundaries(group);
        var owner = null;
        try {
            RED.view.redraw(true, true);
            var center = model.groupCenter(group);
            var created = RED.view.createNode("localflow", center.x, center.y, group.z);
            owner = created.node;
            owner.name = uniqueName(group.z);
            group.name = owner.name;
            owner.groupId = group.id;
            owner.color = model.DEFAULT_COLOR;
            owner.inputNodes = [];
            owner.outputNodes = [];
            owner.inputProxyNodes = [];
            owner.outputProxyNodes = [];
            owner.boundaryVersion = 2;
            owner.layoutInitialized = false;
            owner.portInputLabels = [];
            owner.portOutputLabels = [];
            owner.inputs = 0;
            owner.outputs = 0;
            owner = RED.nodes.add(owner, { source: "localflow" });
            RED.editor.validateNode(owner);
            syncOwner(owner, { markDirty: true, storeExpanded: true });
            parkOwner(owner, { force: true, markDirty: true });
            syncOwner(owner, { markDirty: true });

            RED.history.push(conversionHistory(created, snapshots));
            RED.nodes.dirty(true);
            RED.view.select({ nodes: [owner] });
            RED.view.redraw(true);
            LocalFlow.view.scheduleDecorate();
            notify("Localflow created from group " + (group.name || group.id) + ".", "success");
            return owner;
        } catch (err) {
            if (owner && RED.nodes.node(owner.id) && typeof RED.nodes.remove === "function") {
                RED.nodes.remove(owner.id);
            }
            snapshots.forEach(function(snapshot) {
                ["x", "y", "owner", "port", "editorX", "editorY"].forEach(function(property) {
                    snapshot.node[property] = model.clone(snapshot[property]);
                });
                snapshot.node.changed = snapshot.changed;
                snapshot.node.moved = snapshot.moved;
                snapshot.node.dirty = true;
            });
            console.error("[localflow] Unable to convert group", err);
            notify("The group could not be converted to a Localflow.", "error");
            return null;
        }
    }

    function objectBounds(objects) {
        var left = Infinity;
        var top = Infinity;
        (objects || []).forEach(function(item) {
            if (!Number.isFinite(Number(item.x)) || !Number.isFinite(Number(item.y))) {
                return;
            }
            if (item.type === "group") {
                left = Math.min(left, Number(item.x));
                top = Math.min(top, Number(item.y));
            } else {
                left = Math.min(left, Number(item.x) - Number(item.w || 0) / 2);
                top = Math.min(top, Number(item.y) - Number(item.h || 0) / 2);
            }
        });
        return {
            left: Number.isFinite(left) ? left : 0,
            top: Number.isFinite(top) ? top : 0
        };
    }

    function setWorkspaceContentsChanged(workspaceId, changed) {
        var workspace = workspaceId && RED.nodes.workspace(workspaceId);
        if (workspace) {
            workspace.contentsChanged = !!changed;
        }
    }

    function enterWorkspace(owner, workspace, originalWorkspaceId) {
        if (!owner || !workspace) {
            return null;
        }
        var group = uncloakGroup(owner);
        if (!group) {
            notify("The original Localflow group no longer exists.", "error");
            return null;
        }
        syncOwner(owner, { markDirty: true });
        var proxies = proxyIds(owner);
        var objects = recursiveObjects(group).filter(function(item) {
            return !proxies.has(item.id);
        });
        var firstLayout = owner.layoutInitialized !== true;
        var bounds = objectBounds(objects);
        var dx = firstLayout ? model.EDITOR_LEFT - bounds.left : 0;
        var dy = firstLayout ? model.EDITOR_TOP - bounds.top : 0;
        var snapshots = {};
        var originalWorkspace = RED.nodes.workspace(originalWorkspaceId);
        var session = {
            ownerId: owner.id,
            groupId: group.id,
            workspaceId: workspace.id,
            originalWorkspaceId: originalWorkspaceId,
            originalContentsChanged: !!(originalWorkspace && originalWorkspace.contentsChanged),
            dx: dx,
            dy: dy,
            snapshots: snapshots
        };

        state.activeOwnerId = owner.id;
        state.suppressEvents++;
        try {
            objects.forEach(function(item) {
                snapshots[item.id] = {
                    x: Number(item.x),
                    y: Number(item.y),
                    expectedX: Number(item.x) + dx,
                    expectedY: Number(item.y) + dy,
                    z: item.z,
                    g: item.g,
                    changed: !!item.changed,
                    moved: !!item.moved,
                    boundary: isBoundary(item, owner)
                };
                rawMove(item, Number(item.x) + dx, Number(item.y) + dy);
                if (typeof RED.nodes.moveNodeToTab === "function") {
                    RED.nodes.moveNodeToTab(item, workspace.id);
                } else {
                    item.z = workspace.id;
                }
                // Moving between the real flow and the visual Localflow tab
                // removes the old SVG element. Every projected object must be
                // repainted even when it has no unsaved model changes.
                item.dirty = true;
            });
        } finally {
            state.suppressEvents--;
        }
        if (firstLayout) {
            owner.layoutInitialized = true;
            owner.changed = true;
            owner.dirty = true;
            RED.nodes.dirty(true);
        }
        // Moving objects to the visual editor tab is not itself a flow edit.
        // Preserve any real pre-existing dirty state on the source flow and
        // only mark the Localflow tab when a contained object was already
        // genuinely changed or moved.
        setWorkspaceContentsChanged(originalWorkspaceId, session.originalContentsChanged);
        setWorkspaceContentsChanged(workspace.id, objects.some(function(item) {
            return !!(item.changed || item.moved);
        }));
        if (RED.workspaces && typeof RED.workspaces.refresh === "function") {
            RED.workspaces.refresh();
        }
        RED.view.select();
        RED.view.redraw(true, true);
        LocalFlow.view.scheduleDecorate();
        return session;
    }

    function leaveWorkspace(session) {
        var owner = session && RED.nodes.node(session.ownerId);
        var group = session && RED.nodes.group(session.groupId);
        if (!owner || !group) {
            state.activeOwnerId = null;
            return false;
        }
        var objects = workspaceObjects(session.workspaceId);

        state.suppressEvents++;
        try {
            objects.forEach(function(item) {
                if (typeof RED.nodes.moveNodeToTab === "function") {
                    RED.nodes.moveNodeToTab(item, session.originalWorkspaceId);
                } else {
                    item.z = session.originalWorkspaceId;
                }
                if (!item.g) {
                    addToGroup(group, item);
                }
            });
            if (typeof RED.nodes.eachConfig === "function") {
                RED.nodes.eachConfig(function(config) {
                    if (config.z === session.workspaceId) {
                        config.z = session.originalWorkspaceId;
                        config.dirty = true;
                    }
                });
            }
            resizeRootGroup(group, owner);
            cloakGroup(owner);
        } finally {
            state.suppressEvents--;
        }

        state.activeOwnerId = null;
        syncOwner(owner, { markDirty: true, transientPositions: true });
        RED.view.select();
        RED.view.redraw(true, true);
        LocalFlow.view.scheduleDecorate();
        return true;
    }

    function expand(owner) {
        if (typeof owner === "string") {
            owner = RED.nodes.node(owner);
        }
        if (!owner || owner.type !== "localflow" || !LocalFlow.workspace) {
            return false;
        }
        return LocalFlow.workspace.open(owner);
    }

    function collapse(owner) {
        if (!LocalFlow.workspace) {
            return false;
        }
        return owner
            ? LocalFlow.workspace.closeOwner(owner.id)
            : LocalFlow.workspace.closeActive();
    }

    function collapseActive() {
        return LocalFlow.workspace ? LocalFlow.workspace.closeActive() : false;
    }

    function ownerDeleted(owner) {
        if (!owner || !owner.groupId || state.deletingOwner) {
            return;
        }
        if (owner._localflowCompleteDelete) {
            var restoredMembers = (owner._localflowCompleteDeleteIds || []).some(function(id) {
                return !!RED.nodes.node(id) ||
                    (typeof RED.nodes.junction === "function" && !!RED.nodes.junction(id));
            });
            if (!restoredMembers) {
                return;
            }
            delete owner._localflowCompleteDelete;
            delete owner._localflowCompleteDeleteIds;
        }
        // `oneditdelete` runs after Node-RED has removed the compact owner from
        // its model. Any delete path that bypassed our action wrapper must
        // still remove the complete backing implementation; revealing the
        // group here would leak broken internals onto the main flow.
        deleteLocalflow(owner, { ownerAlreadyRemoved: true, silent: true });
    }

    function createBoundary(owner, isInput) {
        var activeSession = LocalFlow.workspace && LocalFlow.workspace.activeSession();
        var group = owner && owner.groupId && RED.nodes.group(owner.groupId);
        var current = boundaryObjects(owner, isInput);
        if (!activeSession || activeSession.ownerId !== owner.id || !group ||
                current.length >= model.MAX_PORTS) {
            return null;
        }
        var x = isInput ? 220 : 820;
        var y = 120 + current.length * 60;
        var candidates = workspaceObjects(activeSession.workspaceId);
        function overlaps(item) {
            if (!item || !Number.isFinite(Number(item.x)) || !Number.isFinite(Number(item.y))) {
                return false;
            }
            var halfWidth = Math.max(Number(item.w) || 100, 100) / 2 + 70;
            var halfHeight = Math.max(Number(item.h) || 30, 30) / 2 + 20;
            return Math.abs(Number(item.x) - x) < halfWidth &&
                Math.abs(Number(item.y) - y) < halfHeight;
        }
        var attempts = 0;
        while (candidates.some(overlaps) && attempts++ < 100) {
            y += 60;
        }
        var defaultName = model.defaultPortLabel(isInput, current.length);
        var internalCreated = createNativeNode(
            isInput ? "link in" : "link out",
            x, y, activeSession.workspaceId, defaultName, group
        );
        var proxyCreated = createNativeNode(
            isInput ? "link out" : "link in",
            owner.x, owner.y, activeSession.originalWorkspaceId, defaultName, null
        );
        var boundary = internalCreated.node;
        var proxy = proxyCreated.node;
        setPair(boundary, proxy);
        if (isInput) {
            owner.inputNodes = (owner.inputNodes || []).concat(boundary.id);
            owner.inputProxyNodes = (owner.inputProxyNodes || []).concat(proxy.id);
        } else {
            owner.outputNodes = (owner.outputNodes || []).concat(boundary.id);
            owner.outputProxyNodes = (owner.outputProxyNodes || []).concat(proxy.id);
        }
        RED.group.markDirty(group);
        RED.history.push({
            t: "multi",
            dirty: RED.nodes.dirty(),
            events: [internalCreated.historyEvent, proxyCreated.historyEvent]
        });
        RED.nodes.dirty(true);
        syncOwner(owner, { markDirty: true });
        RED.view.select({ nodes: [boundary] });
        RED.view.redraw(true);
        LocalFlow.view.scheduleDecorate();
        return boundary;
    }

    function removeBoundaryNodes(entries) {
        entries = (entries || []).filter(function(entry) {
            return entry && entry.owner && entry.node && RED.nodes.node(entry.node.id);
        });
        if (!entries.length) {
            return false;
        }
        var startDirty = RED.nodes.dirty();
        var owners = new Set();
        var pairs = [];
        var seen = new Set();
        entries.forEach(function(entry) {
            if (seen.has(entry.node.id)) {
                return;
            }
            seen.add(entry.node.id);
            owners.add(entry.owner);
            var boundaryIds = entry.isInput ? entry.owner.inputNodes : entry.owner.outputNodes;
            var proxyIdsForDirection = entry.isInput
                ? entry.owner.inputProxyNodes : entry.owner.outputProxyNodes;
            var portIndex = (boundaryIds || []).indexOf(entry.node.id);
            pairs.push({
                boundary: entry.node,
                proxy: portIndex === -1 ? null : RED.nodes.node(proxyIdsForDirection[portIndex])
            });
        });
        var removedNodes = [];
        var removedLinks = [];
        var savedNativeLinks = [];

        // Break every native Link pair in-memory before removing either half.
        // This prevents Node-RED from validating/redrawing a half-deleted pair
        // on the main canvas. The values are restored on the removed history
        // objects so undo can reconstruct the Localflow ports normally.
        pairs.forEach(function(pair) {
            [pair.boundary, pair.proxy].filter(Boolean).forEach(function(node) {
                savedNativeLinks.push({ node: node, links: (node.links || []).slice() });
                node.links = [];
            });
        });

        state.suppressEvents++;
        try {
            pairs.forEach(function(pair) {
                var parent = pair.boundary.g && RED.nodes.group(pair.boundary.g);
                removeFromGroup(parent, pair.boundary);
                [pair.boundary, pair.proxy].filter(Boolean).forEach(function(node) {
                    if (!RED.nodes.node(node.id)) {
                        return;
                    }
                    var removed = RED.nodes.remove(node.id);
                    removedNodes.push(node);
                    removedNodes = removedNodes.concat(removed && removed.nodes || []);
                    removedLinks = removedLinks.concat(removed && removed.links || []);
                });
            });
        } finally {
            state.suppressEvents--;
            savedNativeLinks.forEach(function(saved) {
                saved.node.links = saved.links;
            });
        }
        RED.history.push({
            t: "delete",
            nodes: uniqueItems(removedNodes),
            links: uniqueItems(removedLinks),
            groups: [],
            junctions: [],
            dirty: startDirty
        });
        RED.nodes.dirty(true);
        owners.forEach(function(owner) {
            syncOwner(owner, { markDirty: true });
        });
        RED.view.select();
        RED.view.redraw(true);
        LocalFlow.view.scheduleDecorate();
        return true;
    }

    function removeBoundaryNode(owner, isInput, boundary) {
        return removeBoundaryNodes([{ owner: owner, isInput: isInput, node: boundary }]);
    }

    function removeBoundary(owner, isInput) {
        var boundaries = boundaryObjects(owner, isInput);
        return removeBoundaryNode(owner, isInput, boundaries[boundaries.length - 1]);
    }

    function adoptPastedBoundaries(owner, entries) {
        var session = LocalFlow.workspace && LocalFlow.workspace.activeSession();
        var group = owner && owner.groupId && RED.nodes.group(owner.groupId);
        if (!owner || !group || !session || !session.projection ||
                session.ownerId !== owner.id || !Array.isArray(entries)) {
            return 0;
        }
        var inputCount = nativePairs(owner, true).length;
        var outputCount = nativePairs(owner, false).length;
        var historyEvents = [];
        var adopted = 0;

        state.suppressEvents++;
        try {
            entries.forEach(function(entry) {
                var node = entry && entry.node;
                var isInput = !!(entry && entry.isInput);
                var expectedType = isInput ? "link in" : "link out";
                var count = isInput ? inputCount : outputCount;
                if (!node || node.type !== expectedType || !isMember(group, node) ||
                        count >= model.MAX_PORTS) {
                    return;
                }
                node.links = [];
                if (!node.name) {
                    node.name = model.defaultPortLabel(isInput, count);
                }
                var proxyCreated = createNativeNode(
                    isInput ? "link out" : "link in",
                    Number(owner.x), Number(owner.y), owner.z, node.name || "", null
                );
                var proxy = proxyCreated.node;
                setPair(node, proxy);
                if (isInput) {
                    owner.inputNodes = (owner.inputNodes || []).concat(node.id);
                    owner.inputProxyNodes = (owner.inputProxyNodes || []).concat(proxy.id);
                    inputCount++;
                } else {
                    owner.outputNodes = (owner.outputNodes || []).concat(node.id);
                    owner.outputProxyNodes = (owner.outputProxyNodes || []).concat(proxy.id);
                    outputCount++;
                }
                historyEvents.push(proxyCreated.historyEvent);
                adopted++;
            });
        } finally {
            state.suppressEvents--;
        }
        if (!adopted) {
            return 0;
        }
        RED.history.push({
            t: "multi",
            dirty: RED.nodes.dirty(),
            events: historyEvents
        });
        RED.nodes.dirty(true);
        RED.group.markDirty(group);
        syncOwner(owner, { markDirty: true });
        RED.view.redraw(true);
        LocalFlow.view.scheduleDecorate();
        return adopted;
    }

    function uniqueItems(items) {
        var seen = new Set();
        return items.filter(function(item) {
            if (!item || seen.has(item)) {
                return false;
            }
            seen.add(item);
            return true;
        });
    }

    function deleteLocalflow(owner, options) {
        options = options || {};
        if (typeof owner === "string") {
            owner = RED.nodes.node(owner);
        }
        if (!owner || owner.type !== "localflow") {
            return false;
        }
        var ownerInModel = !!RED.nodes.node(owner.id);
        var editorSession = LocalFlow.workspace && LocalFlow.workspace.sessionForOwner(owner.id);
        if (editorSession) {
            LocalFlow.workspace.closeOwner(owner.id, {
                skipRestore: options.ownerAlreadyRemoved || !ownerInModel
            });
        }
        var group = owner.groupId && RED.nodes.group(owner.groupId);
        var contents = group ? recursiveObjects(group).slice() : [];
        var groups = group ? [group].concat(contents.filter(function(item) {
            return item.type === "group";
        })) : [];
        var junctions = contents.filter(function(item) { return item.type === "junction"; });
        var nodes = contents.filter(function(item) {
            return item.type !== "group" && item.type !== "junction";
        });
        ownerBoundaryIds(owner).forEach(function(id) {
            var boundary = RED.nodes.node(id);
            if (boundary && nodes.indexOf(boundary) === -1) {
                nodes.push(boundary);
            }
        });
        if (ownerInModel) {
            nodes.push(owner);
        }
        var removedNodes = [];
        var removedLinks = [];
        var startDirty = RED.nodes.dirty();
        // This private marker survives Node-RED's in-memory undo/redo object.
        // It prevents redo from treating a deliberate complete deletion as an
        // undo of the original group-to-Localflow conversion.
        owner._localflowCompleteDelete = true;
        owner._localflowCompleteDeleteIds = nodes.filter(function(node) {
            return node !== owner;
        }).concat(junctions).map(function(node) { return node.id; });

        state.suppressEvents++;
        state.deletingOwner = true;
        try {
            nodes.forEach(function(node) {
                if (!RED.nodes.node(node.id)) {
                    return;
                }
                var removed = RED.nodes.remove(node.id);
                removedNodes.push(node);
                removedNodes = removedNodes.concat(removed.nodes || []);
                removedLinks = removedLinks.concat(removed.links || []);
            });
            junctions.forEach(function(junction) {
                if (typeof RED.nodes.removeJunction === "function") {
                    var removed = RED.nodes.removeJunction(junction);
                    removedLinks = removedLinks.concat(removed.links || []);
                }
            });
            for (var index = groups.length - 1; index >= 0; index--) {
                if (RED.nodes.group(groups[index].id)) {
                    RED.nodes.removeGroup(groups[index]);
                }
            }
        } finally {
            state.deletingOwner = false;
            state.suppressEvents--;
            state.activeOwnerId = null;
        }
        RED.history.push({
            t: "delete",
            nodes: uniqueItems(removedNodes),
            links: uniqueItems(removedLinks),
            groups: groups,
            junctions: junctions,
            dirty: startDirty
        });
        RED.nodes.dirty(true);
        RED.view.select();
        RED.view.redraw(true);
        LocalFlow.view.scheduleDecorate();
        if (!options.silent) {
            notify("Localflow and all of its contents were deleted.", "success");
        }
        return true;
    }

    function confirmDelete(owner, onComplete) {
        var name = owner && (owner.name || "Localflow");
        if (!global.$ || !RED.notify) {
            var deleted = deleteLocalflow(owner);
            if (deleted && onComplete) {
                onComplete();
            }
            return;
        }
        var message = $("<div>");
        $("<p>").text("Delete " + name + " and every node inside it?").appendTo(message);
        $("<p>", { text: "This can be undone from the editor history." }).appendTo(message);
        var notification = RED.notify(message, {
            modal: true,
            fixed: true,
            buttons: [
                {
                    text: "Cancel",
                    click: function() { notification.close(); }
                },
                {
                    text: "Delete",
                    class: "primary",
                    click: function() {
                        notification.close();
                        if (deleteLocalflow(owner) && onComplete) {
                            onComplete();
                        }
                    }
                }
            ]
        });
    }

    function reconcileAll(reason) {
        if (!typesReady()) {
            return;
        }
        eachOwner(function(owner) {
            if (state.activeOwnerId !== owner.id) {
                parkOwner(owner, { markDirty: true });
            }
            syncOwner(owner, { markDirty: true });
        });
        RED.view.redraw(true);
        LocalFlow.view.scheduleDecorate();
    }

    function withUncloakedGroups(callback, owners) {
        var targets = [];
        if (Array.isArray(owners)) {
            targets = owners.filter(function(owner) {
                return owner && owner.type === "localflow";
            });
        } else {
            eachOwner(function(owner) { targets.push(owner); });
        }
        var recloak = [];
        targets.forEach(function(owner) {
            var group = owner.groupId && RED.nodes.group(owner.groupId);
            var shouldRecloak = state.activeOwnerId !== owner.id;
            if (group && shouldRecloak) {
                uncloakGroup(owner);
                recloak.push(owner);
            }
        });
        try {
            return callback();
        } finally {
            recloak.forEach(cloakGroup);
        }
    }

    function requestExpand(ownerId) {
        state.pendingExpandId = ownerId;
    }

    function eventOn(name, handler) {
        RED.events.on(name, handler);
        eventHandlers.push({ name: name, handler: handler });
    }

    function installEvents() {
        eventOn("flows:loaded", function() { reconcileAll("load"); });
        eventOn("nodes:add", function(node) {
            if (!node || state.suppressEvents) {
                return;
            }
            if (node.type === "localflow") {
                scheduleOwner(node.id, "load");
            } else if (isLegacyBoundary(node) ||
                    ((node.type === "link in" || node.type === "link out") &&
                        ownerForBoundary(node))) {
                scheduleBoundary(node);
            }
            LocalFlow.view.scheduleDecorate();
        });
        eventOn("nodes:change", function(node) {
            if (!node || state.suppressEvents) {
                return;
            }
            if (node.type === "localflow") {
                scheduleOwner(node.id, "owner");
            } else if (isLegacyBoundary(node) ||
                    ((node.type === "link in" || node.type === "link out") &&
                        ownerForBoundary(node))) {
                scheduleBoundary(node);
            }
            LocalFlow.view.scheduleDecorate();
        });
        eventOn("nodes:remove", function(node) {
            if (state.suppressEvents) {
                return;
            }
            if (node && (isLegacyBoundary(node) ||
                    ((node.type === "link in" || node.type === "link out") &&
                        ownerForBoundary(node)))) {
                scheduleBoundary(node);
            }
            LocalFlow.view.scheduleDecorate();
        });
        eventOn("groups:change", function(group) {
            var owner = group && (ownerForGroup(group.id) || relatedManagedOwner(group));
            if (owner) {
                scheduleOwner(owner.id, "group");
            }
            LocalFlow.view.scheduleDecorate();
        });
        eventOn("groups:remove", function(group) {
            var owner = group && ownerForGroup(group.id);
            if (owner) {
                owner._localflowMissingGroup = true;
                owner.dirty = true;
                notify("A Localflow group was removed. Its compact node has been left visible for recovery.", "warning");
            }
            LocalFlow.view.scheduleDecorate();
        });
        eventOn("links:add", LocalFlow.view.scheduleDecorate);
        eventOn("links:remove", LocalFlow.view.scheduleDecorate);
        eventOn("workspace:change", function() {
            if (!state.activeOwnerId) {
                setTimeout(function() { reconcileAll("audit"); }, 0);
            }
            LocalFlow.view.scheduleDecorate();
        });
        eventOn("editor:save", function(node) {
            if (node && state.pendingExpandId === node.id) {
                state.pendingExpandId = null;
                setTimeout(function() { expand(node.id); }, 30);
            }
        });
        eventOn("deploy", function() {
            state.pendingExpandId = null;
            LocalFlow.view.scheduleDecorate();
        });
    }

    function removeEvents() {
        if (RED.events && typeof RED.events.off === "function") {
            eventHandlers.forEach(function(entry) {
                RED.events.off(entry.name, entry.handler);
            });
        }
        eventHandlers = [];
    }

    function installSerializationPatch() {
        if (originalCompleteNodeSet || typeof RED.nodes.createCompleteNodeSet !== "function") {
            return;
        }
        originalCompleteNodeSet = RED.nodes.createCompleteNodeSet;
        RED.nodes.createCompleteNodeSet = function() {
            var args = arguments;
            var serialize = function() {
                reconcileAll("serialize");
                return withUncloakedGroups(function() {
                    var result = originalCompleteNodeSet.apply(RED.nodes, args);
                    var temporaryIds = new Set(LocalFlow.workspace
                        ? LocalFlow.workspace.workspaceIds() : []);
                    return Array.isArray(result) ? result.filter(function(item) {
                        return !item || !temporaryIds.has(item.id);
                    }) : result;
                });
            };
            return LocalFlow.workspace
                ? LocalFlow.workspace.withSuspendedSessions(serialize)
                : serialize();
        };
    }

    function installDeleteActionPatch() {
        if (!RED.actions || typeof RED.actions.get !== "function" ||
                Object.keys(originalDeleteActions).length) {
            return;
        }
        ["core:delete-selection", "core:delete-selection-and-reconnect"].forEach(function(name) {
            var original;
            try {
                original = RED.actions.get(name);
            } catch (err) {
                return;
            }
            if (typeof original !== "function") {
                return;
            }
            originalDeleteActions[name] = original;
            RED.actions.remove(name);
            RED.actions.add(name, function() {
                var selection = RED.view.selection();
                var selectedNodes = selection && selection.nodes || [];
                var activeLocalflow = LocalFlow.workspace &&
                    LocalFlow.workspace.activeSession();
                var managedSelections = selectedNodes.map(function(selected) {
                    var managedOwner = ownerForBoundary(selected);
                    var inputIndex = managedOwner
                        ? (managedOwner.inputNodes || []).indexOf(selected.id) : -1;
                    var outputIndex = managedOwner
                        ? (managedOwner.outputNodes || []).indexOf(selected.id) : -1;
                    return managedOwner && activeLocalflow && activeLocalflow.projection &&
                        activeLocalflow.ownerId === managedOwner.id &&
                        (inputIndex !== -1 || outputIndex !== -1) ? {
                        owner: managedOwner,
                        isInput: inputIndex !== -1,
                        node: selected
                    } : null;
                }).filter(Boolean);
                if (managedSelections.length) {
                    var managedIds = new Set(managedSelections.map(function(entry) {
                        return entry.node.id;
                    }));
                    removeBoundaryNodes(managedSelections);
                    var remainingSelection = {
                        nodes: selectedNodes.filter(function(node) {
                            return !managedIds.has(node.id) && !!RED.nodes.node(node.id);
                        }),
                        groups: (selection.groups || []).filter(function(group) {
                            return !!RED.nodes.group(group.id);
                        }),
                        junctions: (selection.junctions || []).filter(function(junction) {
                            return !RED.nodes.junction || !!RED.nodes.junction(junction.id);
                        }),
                        links: []
                    };
                    var activeLinks = new Set();
                    if (typeof RED.nodes.eachLink === "function") {
                        RED.nodes.eachLink(function(link) { activeLinks.add(link); });
                    }
                    remainingSelection.links = (selection.links || []).filter(function(link) {
                        return activeLinks.has(link);
                    });
                    if (remainingSelection.nodes.length || remainingSelection.groups.length ||
                            remainingSelection.junctions.length || remainingSelection.links.length) {
                        RED.view.select(remainingSelection);
                        return original.apply(null, arguments);
                    }
                    return;
                }
                var owners = selectedNodes.filter(function(node) {
                    return node.type === "localflow";
                });
                if (!owners.length) {
                    return original.apply(null, arguments);
                }
                if (owners.length !== 1 || selectedNodes.length !== 1) {
                    notify("Delete Localflows one at a time so their complete contents can be removed safely.", "warning");
                    return;
                }
                confirmDelete(owners[0]);
            });
        });
    }

    function restoreDeleteActionPatch() {
        if (!RED.actions) {
            originalDeleteActions = {};
            return;
        }
        Object.keys(originalDeleteActions).forEach(function(name) {
            RED.actions.remove(name);
            RED.actions.add(name, originalDeleteActions[name]);
        });
        originalDeleteActions = {};
    }

    function expandExportSelection(set) {
        if (!Array.isArray(set)) {
            return set;
        }
        var expanded = set.slice();
        var included = new Set(expanded.map(function(item) { return item && item.id; }));
        set.forEach(function(item) {
            if (!item || item.type !== "localflow") {
                return;
            }
            var group = item.groupId && RED.nodes.group(item.groupId);
            if (group && !included.has(group.id)) {
                included.add(group.id);
                expanded.push(group);
            }
            [].concat(item.inputProxyNodes || [], item.outputProxyNodes || []).forEach(
                function(id) {
                    var proxy = RED.nodes.node(id);
                    if (proxy && !included.has(proxy.id)) {
                        included.add(proxy.id);
                        expanded.push(proxy);
                    }
                }
            );
        });
        return expanded;
    }

    function installExportPatch() {
        if (originalExportableNodeSet ||
                typeof RED.nodes.createExportableNodeSet !== "function") {
            return;
        }
        originalExportableNodeSet = RED.nodes.createExportableNodeSet;
        RED.nodes.createExportableNodeSet = function(set) {
            if (!Array.isArray(set)) {
                return originalExportableNodeSet.apply(RED.nodes, arguments);
            }
            var args = Array.prototype.slice.call(arguments);
            args[0] = expandExportSelection(set);
            var owners = set.filter(function(item) {
                return item && item.type === "localflow";
            });
            return withUncloakedGroups(function() {
                return originalExportableNodeSet.apply(RED.nodes, args);
            }, owners);
        };
    }

    function restoreSerializationPatch() {
        if (originalCompleteNodeSet) {
            RED.nodes.createCompleteNodeSet = originalCompleteNodeSet;
            originalCompleteNodeSet = null;
        }
    }

    function restoreExportPatch() {
        if (originalExportableNodeSet) {
            RED.nodes.createExportableNodeSet = originalExportableNodeSet;
            originalExportableNodeSet = null;
        }
    }

    function startWhenReady(attempt) {
        if (!state.started) {
            return;
        }
        var ready = typesReady() && RED.group && RED.contextMenu && RED.view &&
            global.document.getElementById("red-ui-workspace-chart");
        if (!ready) {
            if (attempt < 100) {
                startupTimer = setTimeout(function() {
                    startupTimer = null;
                    startWhenReady(attempt + 1);
                }, 100);
            } else {
                console.warn("[localflow] Editor APIs did not become ready");
            }
            return;
        }
        LocalFlow.view.start();
        LocalFlow.explorer.start();
        LocalFlow.context.start();
        LocalFlow.workspace.start();
        installRedrawPatch();
        installPositionHook();
        installGroupPatch();
        installFilterPatch();
        installEvents();
        installSerializationPatch();
        installExportPatch();
        installDeleteActionPatch();
        LocalFlow.clipboard.start();
        reconcileAll("load");
    }

    function start() {
        if (state.started) {
            return;
        }
        state.started = true;
        startWhenReady(0);
    }

    function stop() {
        state.started = false;
        if (startupTimer) {
            clearTimeout(startupTimer);
            startupTimer = null;
        }
        LocalFlow.workspace.stop();
        LocalFlow.clipboard.stop();
        state.syncTimers.forEach(clearTimeout);
        state.syncTimers.clear();
        removeEvents();
        restoreSerializationPatch();
        restoreExportPatch();
        restoreDeleteActionPatch();
        restoreRedrawPatch();
        restorePositionHook();
        restoreGroupPatch();
        restoreFilterPatch();
        LocalFlow.context.stop();
        LocalFlow.explorer.stop();
        LocalFlow.view.stop();
    }

    LocalFlow.controller = {
        start: start,
        stop: stop,
        typesReady: typesReady,
        canConvertGroup: canConvertGroup,
        convertGroup: convertGroup,
        syncOwner: syncOwner,
        scheduleOwner: scheduleOwner,
        scheduleBoundary: scheduleBoundary,
        getBoundaryNodes: boundaryObjects,
        getOwnerForGroup: ownerForGroup,
        isMember: isMember,
        expand: expand,
        collapse: collapse,
        collapseActive: collapseActive,
        ownerDeleted: ownerDeleted,
        enterWorkspace: enterWorkspace,
        leaveWorkspace: leaveWorkspace,
        parkOwner: parkOwner,
        revealGroup: revealGroup,
        createBoundary: createBoundary,
        removeBoundaryNodes: removeBoundaryNodes,
        removeBoundary: removeBoundary,
        adoptPastedBoundaries: adoptPastedBoundaries,
        deleteLocalflow: deleteLocalflow,
        confirmDelete: confirmDelete,
        reconcileAll: reconcileAll,
        withUncloakedGroups: withUncloakedGroups,
        positionOwnerProxies: positionOwnerProxies,
        requestExpand: requestExpand,
        uniqueName: uniqueName,
        expandExportSelection: expandExportSelection
    };

    RED.plugins.registerPlugin("localflow-editor", {
        type: "localflow-editor",
        name: "Localflow",
        onadd: start,
        onremove: stop
    });
})(window);
