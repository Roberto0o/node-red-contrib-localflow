(function(root, factory) {
    "use strict";

    var api = factory();
    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    if (root) {
        var LocalFlow = root.LocalFlow = root.LocalFlow || {};
        LocalFlow.model = api;
        LocalFlow.state = LocalFlow.state || {
            activeOwnerId: null,
            activeWorkspaceId: null,
            pendingExpandId: null,
            syncTimers: new Map(),
            decoratePending: false,
            observer: null,
            observerTimer: null,
            suppressEvents: 0,
            deletingOwner: false,
            started: false
        };
    }
})(typeof window !== "undefined" ? window : null, function() {
    "use strict";

    var DEFAULT_COLOR = "#d8c7ef";
    var DEFAULT_ICON = "font-awesome/fa-object-group";
    var MAX_PORTS = 64;
    var EDITOR_LEFT = 50;
    var EDITOR_TOP = 80;

    function clone(value) {
        if (value === undefined || value === null) {
            return value;
        }
        return JSON.parse(JSON.stringify(value));
    }

    function same(left, right) {
        return left === right || JSON.stringify(left) === JSON.stringify(right);
    }

    function clampPortCount(value) {
        var count = parseInt(value, 10);
        return Number.isFinite(count) ? Math.max(0, Math.min(MAX_PORTS, count)) : 0;
    }

    function defaultPortLabel(isInput, index) {
        return (isInput ? "Input " : "Output ") + (Number(index) + 1);
    }

    function groupCenter(group) {
        return {
            x: Number(group && group.x) + Number(group && group.w) / 2,
            y: Number(group && group.y) + Number(group && group.h) / 2
        };
    }

    function ownerHeight(owner) {
        return Math.max(30, Math.max(
            clampPortCount(owner && owner.inputCount),
            clampPortCount(owner && owner.outputCount)
        ) * 15);
    }

    function portY(owner, index, count) {
        count = clampPortCount(count);
        if (!count) {
            return Number(owner.y) || 0;
        }
        return Math.round(Number(owner.y) - ((count - 1) / 2) * 13 + Number(index) * 13);
    }

    function orderBoundaryNodes(nodes, previousIds) {
        var previous = new Map();
        (Array.isArray(previousIds) ? previousIds : []).forEach(function(id, index) {
            previous.set(id, index);
        });
        return (nodes || []).slice().sort(function(left, right) {
            var leftOld = previous.has(left.id);
            var rightOld = previous.has(right.id);
            if (leftOld !== rightOld) {
                return leftOld ? -1 : 1;
            }
            if (leftOld) {
                return previous.get(left.id) - previous.get(right.id);
            }
            return (Number(left.y) - Number(right.y)) ||
                (Number(left.x) - Number(right.x)) ||
                String(left.id).localeCompare(String(right.id));
        });
    }

    function boundaryState(nodes, previousIds, isInput) {
        var ordered = orderBoundaryNodes(nodes, previousIds).slice(0, MAX_PORTS);
        return {
            nodes: ordered,
            ids: ordered.map(function(node) { return node.id; }),
            labels: ordered.map(function(node, index) {
                return String(node.name || defaultPortLabel(isInput, index));
            })
        };
    }

    return {
        DEFAULT_COLOR: DEFAULT_COLOR,
        DEFAULT_ICON: DEFAULT_ICON,
        MAX_PORTS: MAX_PORTS,
        EDITOR_LEFT: EDITOR_LEFT,
        EDITOR_TOP: EDITOR_TOP,
        clone: clone,
        same: same,
        clampPortCount: clampPortCount,
        defaultPortLabel: defaultPortLabel,
        groupCenter: groupCenter,
        ownerHeight: ownerHeight,
        portY: portY,
        orderBoundaryNodes: orderBoundaryNodes,
        boundaryState: boundaryState
    };
});
