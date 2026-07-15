(function(global) {
    "use strict";

    var LocalFlow = global.LocalFlow = global.LocalFlow || {};
    var model = LocalFlow.model;
    var state = LocalFlow.state;
    var HOOK_LABEL = "localflow-group-proxy";
    var ownerRedrawPending = false;

    function nodeElement(id) {
        return id && global.document ? global.document.getElementById(id) : null;
    }

    function groupElements(id) {
        var result = [];
        var body = nodeElement(id);
        var selection = nodeElement("group_select_" + id);
        if (body) {
            result.push(body);
        }
        if (selection) {
            result.push(selection);
        }
        return result;
    }

    function recursiveObjects(group) {
        if (!group || !RED.group || typeof RED.group.getNodes !== "function") {
            return [];
        }
        return RED.group.getNodes(group, true) || [];
    }

    function memberIds(group) {
        return new Set(recursiveObjects(group).map(function(item) { return item.id; }));
    }

    function clearClasses() {
        $("g.red-ui-flow-node-group").removeClass(
            "localflow-collapsed-member " +
            "localflow-collapsed-boundary localflow-boundary-input " +
            "localflow-boundary-output localflow-editor-boundary"
        );
        $("g.red-ui-flow-group").removeClass("localflow-collapsed-group");
        $("g.red-ui-flow-link").removeClass("localflow-hidden-link");
    }

    function markGroup(group, className) {
        groupElements(group.id).forEach(function(element) {
            element.classList.add(className);
        });
        recursiveObjects(group).forEach(function(item) {
            if (item.type === "group") {
                groupElements(item.id).forEach(function(element) {
                    element.classList.add(className);
                });
            }
        });
    }

    function ensureOwnerGeometry(owner) {
        var desired = model.ownerHeight(owner);
        if (owner.h === desired) {
            return;
        }
        owner.h = desired;
        owner.dirty = true;
        if (ownerRedrawPending) {
            return;
        }
        ownerRedrawPending = true;
        (global.requestAnimationFrame || global.setTimeout)(function() {
            ownerRedrawPending = false;
            RED.view.redraw();
        }, 0);
    }

    function decorateOwner(owner) {
        var element = nodeElement(owner.id);
        if (!element) {
            return;
        }
        ensureOwnerGeometry(owner);
        var color = owner.color || model.DEFAULT_COLOR;
        var body = $(element).children("rect.red-ui-flow-node").first();
        body.css("fill", color);
        try {
            var border = RED.utils.getDarkerColor(color);
            body.css("stroke", border || color);
        } catch (err) {
            body.css("stroke", color);
        }
    }

    function linkData(element) {
        return element && element.__data__;
    }

    function isVisibleBoundaryLink(link, members, owner) {
        if (!link || !link.source || !link.target) {
            return false;
        }
        var inputProxies = new Set(owner && owner.inputProxyNodes || []);
        var outputProxies = new Set(owner && owner.outputProxyNodes || []);
        return inputProxies.has(link.target.id) || outputProxies.has(link.source.id);
    }

    function decorateCollapsed(owner, group) {
        var members = memberIds(group);
        var inputProxies = new Set(owner.inputProxyNodes || []);
        var outputProxies = new Set(owner.outputProxyNodes || []);
        markGroup(group, "localflow-collapsed-group");

        recursiveObjects(group).forEach(function(item) {
            if (item.type === "group") {
                return;
            }
            var element = nodeElement(item.id);
            if (!element) {
                return;
            }
            element.classList.add("localflow-collapsed-member");
        });

        [
            { ids: inputProxies, className: "localflow-boundary-input" },
            { ids: outputProxies, className: "localflow-boundary-output" }
        ].forEach(function(boundaries) {
            boundaries.ids.forEach(function(id) {
                var element = nodeElement(id);
                if (element) {
                    element.classList.add("localflow-collapsed-boundary");
                    element.classList.add(boundaries.className);
                }
            });
        });

        $("g.red-ui-flow-link").each(function() {
            var link = linkData(this);
            var proxyInvolved = link && (
                inputProxies.has(link.source.id) || inputProxies.has(link.target.id) ||
                outputProxies.has(link.source.id) || outputProxies.has(link.target.id)
            );
            if (!link || (!members.has(link.source.id) && !members.has(link.target.id) &&
                    !proxyInvolved)) {
                return;
            }
            if (!isVisibleBoundaryLink(link, members, owner)) {
                this.classList.add("localflow-hidden-link");
            }
        });

        // Node-RED paints nodes in model order. Keep the compact owner behind
        // its otherwise body-less boundary nodes so their real connectors are
        // always the top-most hit targets.
        var ownerElement = nodeElement(owner.id);
        var boundaryIds = new Set([].concat(
            owner.inputProxyNodes || [], owner.outputProxyNodes || []
        ));
        var boundaries = Array.from(boundaryIds).map(nodeElement).filter(Boolean);
        if (ownerElement && boundaries.length && ownerElement.parentNode) {
            var parent = ownerElement.parentNode;
            var firstBoundary = Array.prototype.filter.call(parent.children, function(child) {
                return boundaries.indexOf(child) !== -1;
            })[0];
            if (firstBoundary && (ownerElement.compareDocumentPosition(firstBoundary) & 2)) {
                parent.insertBefore(ownerElement, firstBoundary);
            }
        }
    }

    function decorateEditor(owner, group) {
        var inputs = new Set(owner.inputNodes || []);
        var outputs = new Set(owner.outputNodes || []);
        recursiveObjects(group).forEach(function(item) {
            if (inputs.has(item.id) || outputs.has(item.id)) {
                var element = nodeElement(item.id);
                if (element) {
                    element.classList.add("localflow-editor-boundary");
                    element.classList.add(inputs.has(item.id)
                        ? "localflow-boundary-input"
                        : "localflow-boundary-output");
                    $(element).children("rect.red-ui-flow-node")
                        .css("fill", "#c7def1")
                        .css("stroke", "#8aa9c2");
                }
            }
        });
    }

    function decorate() {
        if (!global.RED || !RED.nodes) {
            return;
        }
        clearClasses();
        RED.nodes.eachNode(function(owner) {
            if (owner.type !== "localflow") {
                return;
            }
            decorateOwner(owner);
            var group = owner.groupId && RED.nodes.group(owner.groupId);
            if (!group) {
                return;
            }
            if (state.activeOwnerId === owner.id) {
                decorateEditor(owner, group);
            } else {
                decorateCollapsed(owner, group);
            }
        });
    }

    function scheduleDecorate() {
        if (state.decoratePending) {
            return;
        }
        state.decoratePending = true;
        (global.requestAnimationFrame || global.setTimeout)(function() {
            state.decoratePending = false;
            decorate();
        }, 0);
    }

    function installObserver() {
        if (state.observer || state.observerTimer || !global.MutationObserver) {
            return;
        }
        var chart = global.document && global.document.getElementById("red-ui-workspace-chart");
        if (!chart) {
            state.observerTimer = setTimeout(function() {
                state.observerTimer = null;
                installObserver();
            }, 100);
            return;
        }
        state.observer = new MutationObserver(function(mutations) {
            var needsDecorate = false;
            mutations.forEach(function(mutation) {
                if (mutation.type === "childList") {
                    needsDecorate = true;
                    return;
                }
                var node = mutation.target && mutation.target.__data__;
                if (node && node.type === "localflow" && LocalFlow.controller) {
                    // Run in the same microtask as Node-RED's drag transform so
                    // the body and its real Link connectors paint as one item.
                    LocalFlow.controller.positionOwnerProxies(node);
                }
            });
            if (needsDecorate) {
                scheduleDecorate();
            }
        });
        state.observer.observe(chart, {
            attributes: true,
            attributeFilter: ["transform"],
            childList: true,
            subtree: true
        });
        scheduleDecorate();
    }

    function installHooks() {
        if (!RED.hooks || typeof RED.hooks.add !== "function") {
            return;
        }
        try {
            RED.hooks.add("viewAddNode." + HOOK_LABEL, scheduleDecorate);
            RED.hooks.add("viewRedrawNode." + HOOK_LABEL, scheduleDecorate);
        } catch (err) {
            console.warn("[localflow] Unable to install redraw hooks", err);
        }
    }

    function stop() {
        if (state.observer) {
            state.observer.disconnect();
            state.observer = null;
        }
        if (state.observerTimer) {
            clearTimeout(state.observerTimer);
            state.observerTimer = null;
        }
        try {
            RED.hooks.remove("*." + HOOK_LABEL);
        } catch (err) {}
        clearClasses();
    }

    LocalFlow.view = {
        start: function() {
            installObserver();
            installHooks();
        },
        stop: stop,
        decorate: decorate,
        scheduleDecorate: scheduleDecorate,
        recursiveObjects: recursiveObjects,
        memberIds: memberIds,
        isVisibleBoundaryLink: isVisibleBoundaryLink
    };
})(window);
