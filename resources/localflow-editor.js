(function(global) {
    "use strict";

    var LocalFlow = global.LocalFlow = global.LocalFlow || {};
    var model = LocalFlow.model;
    // This is Node-RED's recommended node colour palette. Keeping the same
    // choices makes Localflow's Appearance tab behave like core nodes.
    var RECOMMENDED_COLORS = [
        "#DDAA99", "#3FADB5", "#87A980", "#A6BBCF", "#AAAA66", "#C0C0C0",
        "#C0DEED", "#C7E9C0", "#D7D7A0", "#D8BFD8", "#DAC4B4", "#DEB887",
        "#DEBD5C", "#E2D96E", "#E6E0F8", "#E7E7AE", "#E9967A", "#F3B567",
        "#FDD0A2", "#FDF0C2", "#FFAAAA", "#FFCC66", "#FFF0F0", "#FFFFFF"
    ];

    function addEditButton(node, attempt) {
        setTimeout(function() {
            var tray = $(".red-ui-tray:visible").last();
            var deleteButton = tray.find("#node-dialog-delete").first();
            if (!deleteButton.length) {
                if (attempt < 10) {
                    addEditButton(node, attempt + 1);
                }
                return;
            }
            if (!deleteButton.data("localflow-delete")) {
                deleteButton.data("localflow-delete", true);
                deleteButton.off("click").on("click.localflow", function(event) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!LocalFlow.controller) {
                        return;
                    }
                    LocalFlow.controller.confirmDelete(node, function() {
                        RED.tray.close();
                    });
                });
            }
            if (tray.find("#node-input-localflow-expand").length) {
                return;
            }

            var button = $("<button>", {
                type: "button",
                id: "node-input-localflow-expand",
                class: deleteButton.attr("class") || "red-ui-button leftButton",
                text: "Edit localflow"
            });
            button.on("click", function(event) {
                event.preventDefault();
                event.stopPropagation();
                if (!LocalFlow.controller) {
                    RED.notify("The Localflow editor is not ready", "warning");
                    return;
                }
                LocalFlow.controller.requestExpand(node.id);
                tray.find("#node-dialog-ok").trigger("click");
            });
            button.insertBefore(deleteButton);
        }, attempt ? 25 : 0);
    }

    function appendPortRows(section, title, direction, nodes) {
        $("<div>", { class: "localflow-port-label-heading", text: title }).appendTo(section);
        if (!nodes.length) {
            $("<div>", {
                class: "localflow-empty-ports",
                text: "No " + title.toLowerCase() + ". Use the " + title +
                    " controls in the Localflow editor toolbar to add one."
            }).appendTo(section);
            return;
        }
        nodes.forEach(function(boundary, index) {
            var row = $("<div>", { class: "localflow-port-label-row" }).appendTo(section);
            var id = "localflow-appearance-" + direction + "-" + index;
            $("<label>", { for: id, text: (index + 1) + "." }).appendTo(row);
            $("<input>", {
                type: "text",
                id: id,
                "data-node-id": boundary.id,
                value: boundary.name || "",
                placeholder: model.defaultPortLabel(direction === "input", index)
            }).appendTo(row);
        });
    }

    function buildAppearance(node, attempt) {
        setTimeout(function() {
            var tray = $(".red-ui-tray:visible").last();
            var showLabel = tray.find("#node-input-show-label");
            if (!showLabel.length) {
                if (attempt < 10) {
                    buildAppearance(node, attempt + 1);
                }
                return;
            }
            if (tray.find("#localflow-appearance").length) {
                return;
            }

            var form = showLabel.closest("form");
            var inputForm = tray.find("#red-ui-editor-node-label-form-inputs").closest(".form-row");
            var outputForm = tray.find("#red-ui-editor-node-label-form-outputs").closest(".form-row");
            inputForm.prev(".form-row").hide();
            inputForm.hide();
            outputForm.hide();

            var colorRow = $("<div>", { class: "form-row" }).appendTo(form);
            $("<label>", { text: "Colour" }).appendTo(colorRow);
            RED.editor.colorPicker.create({
                id: "localflow-appearance-color",
                value: node.color || model.DEFAULT_COLOR,
                defaultValue: model.DEFAULT_COLOR,
                palette: RECOMMENDED_COLORS
            }).appendTo(colorRow);

            var section = $("<div>", {
                id: "localflow-appearance",
                class: "localflow-port-label-section"
            }).appendTo(form);
            $("<div>", {
                class: "form-row",
                html: '<label style="width:auto"><i class="fa fa-exchange"></i> Localflow ports</label>'
            }).appendTo(section);

            var inputs = LocalFlow.controller ? LocalFlow.controller.getBoundaryNodes(node, true) : [];
            var outputs = LocalFlow.controller ? LocalFlow.controller.getBoundaryNodes(node, false) : [];
            $("<div>", {
                class: "localflow-appearance-summary",
                text: inputs.length + (inputs.length === 1 ? " input, " : " inputs, ") +
                    outputs.length + (outputs.length === 1 ? " output" : " outputs")
            }).appendTo(section);
            appendPortRows(section, "Inputs", "input", inputs);
            appendPortRows(section, "Outputs", "output", outputs);
            RED.tray.resize();
        }, attempt ? 25 : 0);
    }

    function editHistory(target, property, nextValue) {
        if (!target || model.same(target[property], nextValue)) {
            return null;
        }
        var previous = model.clone(target[property]);
        var wasChanged = !!target.changed;
        target[property] = model.clone(nextValue);
        target.changed = true;
        target.dirty = true;
        return {
            t: "edit",
            node: target,
            changes: (function() {
                var result = {};
                result[property] = previous;
                return result;
            })(),
            changed: wasChanged
        };
    }

    function saveNode(node) {
        var history = [];
        var colorInput = $("#localflow-appearance-color");
        if (colorInput.length) {
            node.color = colorInput.val() || model.DEFAULT_COLOR;
        }

        var inputLabels = [];
        var outputLabels = [];
        $("#localflow-appearance input[data-node-id]").each(function() {
            var input = $(this);
            var boundary = RED.nodes.node(input.attr("data-node-id"));
            var value = String(input.val() || "").trim();
            var event = editHistory(boundary, "name", value);
            if (event) {
                history.push(event);
            }
            if (this.id.indexOf("-input-") !== -1) {
                inputLabels.push(value);
            } else {
                outputLabels.push(value);
            }
        });
        node.portInputLabels = inputLabels;
        node.portOutputLabels = outputLabels;

        var group = node.groupId && RED.nodes.group(node.groupId);
        var nextName = String($("#node-input-name").val() || "").trim();
        if (group) {
            var groupEvent = editHistory(group, "name", nextName);
            if (groupEvent) {
                history.push(groupEvent);
            }
        }
        if (LocalFlow.workspace) {
            LocalFlow.workspace.rename(node.id, nextName || "Localflow");
        }
        return history.length ? { changed: true, history: history } : undefined;
    }

    LocalFlow.editor = {
        prepareOwner: function(node) {
            addEditButton(node, 0);
            buildAppearance(node, 0);
        },
        saveOwner: saveNode
    };
})(window);
