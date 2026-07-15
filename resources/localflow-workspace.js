(function(global) {
    "use strict";

    var LocalFlow = global.LocalFlow = global.LocalFlow || {};
    var state = LocalFlow.state;
    var sessions = new Map();
    var closingIds = new Set();
    var handlers = [];
    var originalAdds = {};

    function eventOn(name, handler) {
        RED.events.on(name, handler);
        handlers.push({ name: name, handler: handler });
    }

    function tabElement(id) {
        return $("#red-ui-tab-" + String(id).replace(/\./g, "-"));
    }

    function activeSession() {
        var active = RED.workspaces && RED.workspaces.active && RED.workspaces.active();
        var result = null;
        sessions.forEach(function(session) {
            if (session.workspaceId === active) {
                result = session;
            }
        });
        return result;
    }

    function sessionForOwner(ownerId) {
        return sessions.get(ownerId) || null;
    }

    function sessionForWorkspace(workspaceId) {
        var result = null;
        sessions.forEach(function(session) {
            if (session.workspaceId === workspaceId) {
                result = session;
            }
        });
        return result;
    }

    function rename(ownerId, label) {
        var session = sessionForOwner(ownerId);
        var workspace = session && RED.nodes.workspace(session.workspaceId);
        if (!workspace) {
            return false;
        }
        workspace.label = label || "Localflow";
        if (RED.workspaces && typeof RED.workspaces.refresh === "function") {
            RED.workspaces.refresh();
        }
        return true;
    }

    function enterSession(session) {
        if (!session || session.projection || !LocalFlow.controller) {
            return !!(session && session.projection);
        }
        var currentOwner = RED.nodes.node(session.ownerId);
        var workspace = RED.nodes.workspace(session.workspaceId);
        if (!currentOwner || !workspace) {
            return false;
        }
        session.projection = LocalFlow.controller.enterWorkspace(
            currentOwner, workspace, session.originalWorkspaceId
        );
        return !!session.projection;
    }

    function leaveSession(session) {
        if (!session || !session.projection) {
            return true;
        }
        var projection = session.projection;
        session.projection = null;
        return LocalFlow.controller ? LocalFlow.controller.leaveWorkspace(projection) : false;
    }

    function owner() {
        var session = activeSession();
        return session && RED.nodes.node(session.ownerId);
    }

    function hideToolbar() {
        var toolbar = $("#red-ui-workspace-toolbar");
        if (toolbar.find(".localflow-workspace-toolbar").length) {
            toolbar.hide().empty();
            $("#red-ui-workspace-chart").removeClass("red-ui-workspace-toolbar-active");
        }
    }

    function spinner(toolbar, label, direction) {
        var wrapper = $("<span>", {
            class: "localflow-toolbar-spinner",
            "data-direction": direction
        }).appendTo(toolbar);
        $("<span>", { class: "localflow-toolbar-label", text: label }).appendTo(wrapper);
        var buttons = $("<span>", { class: "button-group spinner-group" }).appendTo(wrapper);
        $("<a>", {
            href: "#",
            class: "button localflow-port-remove",
            title: "Remove " + direction,
            "aria-label": "Remove " + direction
        }).append($("<i>", { class: "fa fa-minus" })).appendTo(buttons);
        $("<span>", { class: "spinner-value", text: "0" }).appendTo(buttons);
        $("<a>", {
            href: "#",
            class: "button localflow-port-add",
            title: "Add " + direction,
            "aria-label": "Add " + direction
        }).append($("<i>", { class: "fa fa-plus" })).appendTo(buttons);
        return wrapper;
    }

    function refreshToolbar() {
        var currentOwner = owner();
        if (!currentOwner) {
            return;
        }
        [
            { direction: "input", isInput: true },
            { direction: "output", isInput: false }
        ].forEach(function(port) {
            var count = LocalFlow.controller.getBoundaryNodes(currentOwner, port.isInput).length;
            var spinnerElement = $(".localflow-toolbar-spinner[data-direction='" +
                port.direction + "']");
            spinnerElement.find(".spinner-value").text(count);
            spinnerElement.find(".localflow-port-remove").toggleClass("disabled", count === 0);
            spinnerElement.find(".localflow-port-add").toggleClass(
                "disabled", count >= LocalFlow.model.MAX_PORTS
            );
        });
    }

    function showToolbar() {
        var session = activeSession();
        if (!session) {
            hideToolbar();
            return;
        }
        var toolbar = $("#red-ui-workspace-toolbar");
        toolbar.empty();
        var content = $("<span>", { class: "localflow-workspace-toolbar" }).appendTo(toolbar);

        $("<a>", {
            href: "#",
            class: "button localflow-edit-properties",
            title: "Edit Localflow properties"
        }).append($("<i>", { class: "fa fa-pencil" })).append(" Edit properties").appendTo(content);

        spinner(content, "Inputs", "input");
        spinner(content, "Outputs", "output");

        $("<a>", {
            href: "#",
            class: "button localflow-delete",
            title: "Delete this Localflow and all of its contents"
        }).append($("<i>", { class: "fa fa-trash" })).append(" Delete").appendTo(content);

        content.on("click", "a", function(event) {
            event.preventDefault();
            var currentOwner = owner();
            if (!currentOwner) {
                return;
            }
            var target = $(event.currentTarget);
            if (target.hasClass("disabled")) {
                return;
            }
            if (target.hasClass("localflow-edit-properties")) {
                RED.editor.edit(currentOwner);
            } else if (target.hasClass("localflow-delete")) {
                LocalFlow.controller.confirmDelete(currentOwner);
            } else if (target.hasClass("localflow-port-add")) {
                LocalFlow.controller.createBoundary(
                    currentOwner,
                    target.closest(".localflow-toolbar-spinner").data("direction") === "input"
                );
                refreshToolbar();
            } else if (target.hasClass("localflow-port-remove")) {
                LocalFlow.controller.removeBoundary(
                    currentOwner,
                    target.closest(".localflow-toolbar-spinner").data("direction") === "input"
                );
                refreshToolbar();
            }
        });

        $("#red-ui-workspace-chart").addClass("red-ui-workspace-toolbar-active");
        toolbar.show();
        refreshToolbar();
    }

    // Flow Explorer and the search index listen to flows:add/remove. A
    // Localflow workspace is only an editor projection, so keep those two
    // model events private while still using Node-RED's workspace APIs.
    function withoutFlowEvents(workspaceId, callback) {
        if (!RED.events || typeof RED.events.emit !== "function") {
            return callback();
        }
        var originalEmit = RED.events.emit;
        RED.events.emit = function(name, payload) {
            if ((name === "flows:add" || name === "flows:remove") && payload &&
                    payload.id === workspaceId) {
                return;
            }
            return originalEmit.apply(RED.events, arguments);
        };
        try {
            return callback();
        } finally {
            RED.events.emit = originalEmit;
        }
    }

    function addWorkspace(workspace) {
        withoutFlowEvents(workspace.id, function() {
            RED.nodes.addWorkspace(workspace);
        });
        RED.workspaces.add(workspace, true);
    }

    function removeWorkspace(workspace) {
        if (workspace && RED.workspaces.contains(workspace.id)) {
            RED.workspaces.remove(workspace);
        }
        if (workspace) {
            withoutFlowEvents(workspace.id, function() {
                RED.nodes.removeWorkspace(workspace.id);
            });
        }
    }

    function open(currentOwner) {
        if (!currentOwner || currentOwner.type !== "localflow" || !LocalFlow.controller) {
            return false;
        }
        var existing = sessionForOwner(currentOwner.id);
        if (existing) {
            RED.workspaces.show(existing.workspaceId);
            return true;
        }

        var originalWorkspaceId = currentOwner.z;
        var workspaceId = "localflow-edit-" + currentOwner.id;
        var staleWorkspace = RED.nodes.workspace(workspaceId);
        if (staleWorkspace) {
            removeWorkspace(staleWorkspace);
        }
        var workspace = {
            id: workspaceId,
            type: "localflow",
            label: currentOwner.name || "Localflow",
            disabled: false,
            locked: false,
            info: "",
            env: [],
            closeable: true,
            icon: "red/images/subflow_tab.svg",
            _localflowOwnerId: currentOwner.id
        };

        addWorkspace(workspace);
        var session = {
            ownerId: currentOwner.id,
            groupId: currentOwner.groupId,
            workspaceId: workspaceId,
            originalWorkspaceId: originalWorkspaceId,
            projection: null
        };
        sessions.set(currentOwner.id, session);
        tabElement(workspaceId).on("dblclick.localflow", function(event) {
            event.preventDefault();
            event.stopImmediatePropagation();
        });
        RED.workspaces.show(workspaceId);
        // `show` normally emits workspace:change. This explicit call also
        // covers a restored tab that Node-RED already considered active.
        if (RED.workspaces.active() === workspaceId && !session.projection) {
            enterSession(session);
            updateActiveState();
        }
        if (!session.projection) {
            sessions.delete(currentOwner.id);
            removeWorkspace(workspace);
            return false;
        }
        return true;
    }

    function closeOwner(ownerId, options) {
        options = options || {};
        var session = sessionForOwner(ownerId);
        if (!session || closingIds.has(session.workspaceId)) {
            return false;
        }
        closingIds.add(session.workspaceId);
        sessions.delete(ownerId);
        var wasActive = RED.workspaces.active() === session.workspaceId;
        try {
            if (!options.skipRestore) {
                leaveSession(session);
            }
            removeWorkspace(RED.nodes.workspace(session.workspaceId));
            if (wasActive && !options.uiAlreadySwitched && session.originalWorkspaceId &&
                    RED.nodes.workspace(session.originalWorkspaceId)) {
                RED.workspaces.show(session.originalWorkspaceId);
            }
        } finally {
            closingIds.delete(session.workspaceId);
            updateActiveState();
        }
        return true;
    }

    function closeActive(options) {
        var session = activeSession();
        return session ? closeOwner(session.ownerId, options) : false;
    }

    function updateActiveState() {
        var session = activeSession();
        state.activeOwnerId = session && session.projection ? session.ownerId : null;
        state.activeWorkspaceId = session && session.projection ? session.workspaceId : null;
        if (session && session.projection) {
            showToolbar();
        } else {
            hideToolbar();
        }
        if (LocalFlow.view) {
            LocalFlow.view.scheduleDecorate();
        }
    }

    function attachToLocalflow(item) {
        if (!item) {
            return;
        }
        var session = sessionForWorkspace(item.z);
        if (LocalFlow.clipboard) {
            LocalFlow.clipboard.prepareAdded(item, session);
        }
        if (item.g) {
            return;
        }
        var definition = item._def || (RED.nodes.getType && RED.nodes.getType(item.type));
        if (!session || (definition && definition.category === "config")) {
            return;
        }
        var group = RED.nodes.group(session.groupId);
        if (!group) {
            return;
        }
        item.g = group.id;
        group.nodes = group.nodes || [];
        if (group.nodes.indexOf(item) === -1) {
            group.nodes.push(item);
        }
        group.dirty = true;
    }

    function wrapAdd(name) {
        if (originalAdds[name] || typeof RED.nodes[name] !== "function") {
            return;
        }
        originalAdds[name] = RED.nodes[name];
        RED.nodes[name] = function(item) {
            attachToLocalflow(item);
            return originalAdds[name].apply(RED.nodes, arguments);
        };
    }

    function installAddPatches() {
        ["add", "addGroup", "addJunction"].forEach(wrapAdd);
    }

    function restoreAddPatches() {
        Object.keys(originalAdds).forEach(function(name) {
            RED.nodes[name] = originalAdds[name];
        });
        originalAdds = {};
    }

    function withSuspendedSessions(callback) {
        var session = activeSession();
        var suspended = !!(session && session.projection && leaveSession(session));
        state.activeOwnerId = null;
        state.activeWorkspaceId = null;
        try {
            return callback();
        } finally {
            if (suspended && session && RED.workspaces.active() === session.workspaceId) {
                enterSession(session);
            }
            updateActiveState();
        }
    }

    function refreshActiveProjection() {
        var session = activeSession();
        if (!session) {
            return false;
        }
        if (!session.projection && !enterSession(session)) {
            return false;
        }
        var currentOwner = RED.nodes.node(session.ownerId);
        var group = currentOwner && RED.nodes.group(session.groupId);
        if (!currentOwner || !group) {
            return false;
        }
        LocalFlow.controller.revealGroup(currentOwner);
        var proxyIds = new Set([].concat(
            currentOwner.inputProxyNodes || [], currentOwner.outputProxyNodes || []
        ));
        state.suppressEvents++;
        try {
            (LocalFlow.view.recursiveObjects(group) || []).forEach(function(item) {
                if (proxyIds.has(item.id)) {
                    return;
                }
                if (item.z !== session.workspaceId) {
                    // This is projection repair only. Assigning z directly
                    // avoids creating a false move/history operation.
                    item.z = session.workspaceId;
                }
                // `dirty` is Node-RED's SVG invalidation flag. Deploy clears
                // it on untouched nodes, so invalidate every projected item,
                // including those whose z value was already correct.
                item.dirty = true;
            });
            group.dirty = true;
        } finally {
            state.suppressEvents--;
        }
        updateActiveState();
        RED.view.select();
        RED.view.redraw(true, true);
        LocalFlow.view.scheduleDecorate();
        refreshToolbar();
        return true;
    }

    function workspaceChanged(event) {
        event = event || {};
        var previous = sessionForWorkspace(event.old);
        var next = sessionForWorkspace(event.workspace || RED.workspaces.active());
        if (previous && previous !== next) {
            leaveSession(previous);
        }
        if (next) {
            enterSession(next);
        }
        updateActiveState();
    }

    function preserveSourceDirtyState(workspace) {
        if (!workspace || workspace.type !== "tab") {
            return;
        }
        sessions.forEach(function(session) {
            if (session.projection && session.originalWorkspaceId === workspace.id) {
                var expected = !!session.projection.originalContentsChanged;
                if (workspace.contentsChanged !== expected) {
                    workspace.contentsChanged = expected;
                    if (RED.workspaces && typeof RED.workspaces.refresh === "function") {
                        RED.workspaces.refresh();
                    }
                }
            }
        });
    }

    function workspaceIds() {
        return Array.from(sessions.values()).map(function(session) {
            return session.workspaceId;
        });
    }

    function start() {
        installAddPatches();
        eventOn("workspace:close", function(event) {
            var session = event && sessionForWorkspace(event.workspace);
            if (session && !closingIds.has(session.workspaceId)) {
                closeOwner(session.ownerId);
            }
        });
        eventOn("workspace:change", workspaceChanged);
        eventOn("flows:change", preserveSourceDirtyState);
        eventOn("deploy", function() {
            // Deploy serialisation temporarily returns projected nodes to the
            // real flow. Repair after Node-RED's deploy handlers finish so a
            // late core redraw cannot leave the Localflow editor blank.
            setTimeout(refreshActiveProjection, 0);
        });
        eventOn("nodes:add", refreshToolbar);
        eventOn("nodes:remove", refreshToolbar);
    }

    function stop() {
        Array.from(sessions.keys()).forEach(function(ownerId) {
            closeOwner(ownerId);
        });
        restoreAddPatches();
        if (RED.events && typeof RED.events.off === "function") {
            handlers.forEach(function(entry) {
                RED.events.off(entry.name, entry.handler);
            });
        }
        handlers = [];
        hideToolbar();
    }

    LocalFlow.workspace = {
        start: start,
        stop: stop,
        open: open,
        closeActive: closeActive,
        closeOwner: closeOwner,
        refreshToolbar: refreshToolbar,
        activeSession: activeSession,
        rename: rename,
        refreshActiveProjection: refreshActiveProjection,
        sessionForOwner: sessionForOwner,
        hasSession: function(ownerId) { return sessions.has(ownerId); },
        withSuspendedSessions: withSuspendedSessions,
        workspaceIds: workspaceIds
    };
})(window);
