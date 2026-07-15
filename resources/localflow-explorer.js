(function(global) {
    "use strict";

    var LocalFlow = global.LocalFlow = global.LocalFlow || {};
    var handlers = [];
    var observer = null;
    var pending = false;
    var observerTimer = null;

    function treeData() {
        var tree = $(".red-ui-info-outline .red-ui-treeList").first();
        if (!tree.length || typeof tree.treeList !== "function") {
            return [];
        }
        try {
            return tree.treeList("data") || [];
        } catch (err) {
            return [];
        }
    }

    function indexItems(items, index) {
        (items || []).forEach(function(item) {
            if (item && item.id) {
                index.set(item.id, item);
            }
            if (item && Array.isArray(item.children)) {
                indexItems(item.children, index);
            }
        });
    }

    function mergedLabel(owner) {
        var element = $("<div>", {
            class: "red-ui-node-list-item red-ui-info-outline-item " +
                "localflow-explorer-localflow"
        });
        RED.utils.createNodeIcon(owner, true).appendTo(element);
        var color = owner.color || LocalFlow.model.DEFAULT_COLOR;
        var icon = element.find(".red-ui-node-icon");
        icon.css("background-color", color);
        try {
            icon.css("border-color", RED.utils.getDarkerColor(color));
        } catch (err) {
            icon.css("border-color", color);
        }
        element.find(".red-ui-node-label").addClass("red-ui-info-outline-item-label");
        element.data("localflow-owner-id", owner.id);
        element.data("localflow-signature", [
            owner.name || "Localflow",
            owner.color || LocalFlow.model.DEFAULT_COLOR,
            owner._def && owner._def.icon || LocalFlow.model.DEFAULT_ICON
        ].join("|"));
        element.on("click.localflow", function() {
            setTimeout(function() {
                if (RED.nodes.node(owner.id)) {
                    RED.view.reveal(owner.id);
                }
            }, 0);
        });
        element.on("dblclick.localflow", function(event) {
            event.preventDefault();
            event.stopPropagation();
            if (RED.nodes.node(owner.id)) {
                RED.editor.edit(owner);
            }
        });
        return element;
    }

    function boundaryLabel(node, isInput, index) {
        var element = $("<div>", {
            class: "red-ui-node-list-item red-ui-info-outline-item " +
                "localflow-explorer-boundary"
        });
        RED.utils.createNodeIcon(node, true).appendTo(element);
        element.find(".red-ui-node-icon").css({
            "background-color": "#c7def1",
            "border-color": "#8aa9c2"
        });
        element.find(".red-ui-node-label")
            .addClass("red-ui-info-outline-item-label")
            .text(node.name || LocalFlow.model.defaultPortLabel(isInput, index));
        element.data("localflow-boundary-signature", [
            node.id, node.name || "", isInput ? "input" : "output", index, node.icon || ""
        ].join("|"));
        return element;
    }

    function hideTreeItem(item, className) {
        if (!item || !item.treeList || !item.treeList.container) {
            return;
        }
        item.treeList.container.addClass(className);
        item.treeList.container.closest("li").addClass(className + "-row");
    }

    function decorate() {
        pending = false;
        if (!global.RED || !RED.nodes) {
            return;
        }
        // TreeList recycles rows while flows are moved between the real and
        // temporary workspaces. Remove our old state first so a recycled row
        // cannot retain `display:none` and leave unexplained blank gaps.
        $(".localflow-explorer-owner-hidden, .localflow-explorer-proxy-hidden")
            .removeClass("localflow-explorer-owner-hidden localflow-explorer-proxy-hidden");
        $(".localflow-explorer-owner-hidden-row, .localflow-explorer-proxy-hidden-row")
            .removeClass("localflow-explorer-owner-hidden-row localflow-explorer-proxy-hidden-row");
        var index = new Map();
        indexItems(treeData(), index);
        if (LocalFlow.workspace) {
            LocalFlow.workspace.workspaceIds().forEach(function(id) {
                var workspaceItem = index.get(id);
                if (workspaceItem && workspaceItem.treeList && workspaceItem.treeList.container) {
                    hideTreeItem(workspaceItem, "localflow-explorer-owner-hidden");
                }
            });
        }
        RED.nodes.eachNode(function(owner) {
            if (owner.type !== "localflow") {
                return;
            }
            var ownerItem = index.get(owner.id);
            var groupItem = index.get(owner.groupId);
            if (ownerItem && ownerItem.treeList && ownerItem.treeList.container) {
                hideTreeItem(ownerItem, "localflow-explorer-owner-hidden");
            }
            if (groupItem && groupItem.treeList) {
                var signature = [
                    owner.name || "Localflow",
                    owner.color || LocalFlow.model.DEFAULT_COLOR,
                    owner._def && owner._def.icon || LocalFlow.model.DEFAULT_ICON
                ].join("|");
                if (!groupItem.element ||
                        $(groupItem.element).data("localflow-signature") !== signature) {
                    groupItem.treeList.replaceElement(mergedLabel(owner));
                }
                if (groupItem.treeList.container) {
                    groupItem.treeList.container.addClass("localflow-explorer-merged");
                }
            }
            [].concat(owner.inputProxyNodes || [], owner.outputProxyNodes || []).forEach(
                function(id) {
                    var proxyItem = index.get(id);
                    hideTreeItem(proxyItem, "localflow-explorer-proxy-hidden");
                }
            );
            [
                { ids: owner.inputNodes || [], isInput: true },
                { ids: owner.outputNodes || [], isInput: false }
            ].forEach(function(direction) {
                direction.ids.forEach(function(id, boundaryIndex) {
                    var node = RED.nodes.node(id);
                    var item = index.get(id);
                    if (!node || !item || !item.treeList) {
                        return;
                    }
                    var signature = [
                        node.id, node.name || "", direction.isInput ? "input" : "output",
                        boundaryIndex, node.icon || ""
                    ].join("|");
                    if (!item.element ||
                            $(item.element).data("localflow-boundary-signature") !== signature) {
                        item.treeList.replaceElement(
                            boundaryLabel(node, direction.isInput, boundaryIndex)
                        );
                    }
                });
            });
        });
    }

    function selectionChanged(selection) {
        var selected = selection && selection.nodes || [];
        var managed = selected.length === 1 && selected[0] &&
            selected[0]._localflowBoundary && !selected[0]._localflowProxy;
        $(".red-ui-sidebar-info").toggleClass("localflow-managed-selection", !!managed);
    }

    function schedule() {
        if (pending) {
            return;
        }
        pending = true;
        (global.requestAnimationFrame || global.setTimeout)(decorate, 0);
    }

    function eventOn(name) {
        RED.events.on(name, schedule);
        handlers.push({ name: name, handler: schedule });
    }

    function installObserver() {
        if (observer || observerTimer || !global.MutationObserver) {
            return;
        }
        var outline = global.document && global.document.querySelector(".red-ui-info-outline");
        if (!outline) {
            observerTimer = setTimeout(function() {
                observerTimer = null;
                installObserver();
            }, 250);
            return;
        }
        observer = new MutationObserver(schedule);
        observer.observe(outline, { childList: true, subtree: true });
        schedule();
    }

    function start() {
        [
            "flows:loaded", "nodes:add", "nodes:remove", "nodes:change",
            "groups:add", "groups:remove", "groups:change", "workspace:change"
        ].forEach(eventOn);
        RED.events.on("view:selection-changed", selectionChanged);
        handlers.push({ name: "view:selection-changed", handler: selectionChanged });
        installObserver();
        schedule();
    }

    function stop() {
        if (observer) {
            observer.disconnect();
            observer = null;
        }
        if (observerTimer) {
            clearTimeout(observerTimer);
            observerTimer = null;
        }
        if (RED.events && typeof RED.events.off === "function") {
            handlers.forEach(function(entry) {
                RED.events.off(entry.name, entry.handler);
            });
        }
        handlers = [];
        $(".localflow-explorer-owner-hidden, .localflow-explorer-proxy-hidden")
            .removeClass("localflow-explorer-owner-hidden localflow-explorer-proxy-hidden");
        $(".localflow-explorer-owner-hidden-row, .localflow-explorer-proxy-hidden-row")
            .removeClass("localflow-explorer-owner-hidden-row localflow-explorer-proxy-hidden-row");
        $(".red-ui-sidebar-info").removeClass("localflow-managed-selection");
    }

    LocalFlow.explorer = {
        start: start,
        stop: stop,
        schedule: schedule,
        decorate: decorate
    };
})(window);
