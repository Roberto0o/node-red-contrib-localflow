(function(global) {
    "use strict";

    var LocalFlow = global.LocalFlow = global.LocalFlow || {};
    var captureElement = null;
    var captureHandler = null;
    var pendingGroupId = null;
    var originalShow = null;
    var wrappedShow = null;

    function findGroup(target) {
        if (!target || !target.closest) {
            return null;
        }
        var element = target.closest("g.red-ui-flow-group");
        if (!element || !element.id) {
            return null;
        }
        var id = element.id.indexOf("group_select_") === 0
            ? element.id.substring("group_select_".length)
            : element.id;
        return RED.nodes.group(id) || null;
    }

    function inject(group) {
        var menu = $("#red-ui-workspace-context-menu");
        if (!menu.length || menu.find("#localflow-context-create").length) {
            return;
        }
        var selection = RED.view.selection && RED.view.selection();
        var selected = selection && selection.nodes || [];
        if (!group || !group.selected || selected.length !== 1 || selected[0].id !== group.id) {
            return;
        }
        var canConvert = LocalFlow.controller && LocalFlow.controller.canConvertGroup(group, true);
        var item = $("<li>", { class: canConvert ? "" : "disabled" });
        var link = $("<a>", {
            id: "localflow-context-create",
            tabindex: -1,
            href: "#"
        }).appendTo(item);
        $("<span>", { class: "red-ui-menu-label" })
            .append($("<span>").text("Create localflow"))
            .appendTo(link);
        link.on("click", function(event) {
            event.preventDefault();
            event.stopPropagation();
            if (item.hasClass("disabled")) {
                return;
            }
            RED.contextMenu.hide();
            LocalFlow.controller.convertGroup(group);
            RED.view.focus();
        });

        var undoLabel = String(RED._("keyboard.undoChange") || "").trim();
        var undoItem = menu.children("li").filter(function() {
            return $(this).find(".red-ui-menu-label > span").first().text().trim() === undoLabel;
        }).first();
        if (!undoItem.length) {
            return;
        }
        var lowerDivider = undoItem.prev("li.red-ui-menu-divider");
        if (!lowerDivider.length) {
            lowerDivider = $("<li>", {
                class: "red-ui-menu-divider localflow-context-divider"
            }).insertBefore(undoItem);
        }
        $("<li>", {
            class: "red-ui-menu-divider localflow-context-divider"
        }).insertBefore(lowerDivider);
        item.insertBefore(lowerDivider);
    }

    function start() {
        captureElement = global.document.getElementById("red-ui-workspace-chart");
        if (!captureElement || !RED.contextMenu || typeof RED.contextMenu.show !== "function") {
            return false;
        }
        captureHandler = function(event) {
            var group = findGroup(event.target);
            pendingGroupId = group ? group.id : null;
        };
        captureElement.addEventListener("contextmenu", captureHandler, true);

        originalShow = RED.contextMenu.show;
        wrappedShow = function(options) {
            var groupId = pendingGroupId;
            pendingGroupId = null;
            var result = originalShow.apply(RED.contextMenu, arguments);
            if (options && options.type === "workspace" && groupId) {
                var group = RED.nodes.group(groupId);
                if (group) {
                    inject(group);
                }
            }
            return result;
        };
        RED.contextMenu.show = wrappedShow;
        return true;
    }

    function stop() {
        if (captureElement && captureHandler) {
            captureElement.removeEventListener("contextmenu", captureHandler, true);
        }
        if (originalShow && RED.contextMenu.show === wrappedShow) {
            RED.contextMenu.show = originalShow;
        }
        captureElement = null;
        captureHandler = null;
        pendingGroupId = null;
        originalShow = null;
        wrappedShow = null;
    }

    LocalFlow.context = { start: start, stop: stop, findGroup: findGroup };
})(window);
