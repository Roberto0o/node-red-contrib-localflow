/* Load Localflow's separate editor modules in a deterministic order. */

const modules = [
    "localflow-model.js",
    "localflow-view.js",
    "localflow-explorer.js",
    "localflow-clipboard.js",
    "localflow-editor.js",
    "localflow-context.js",
    "localflow-nodes.js",
    "localflow-workspace.js",
    "localflow-controller.js"
];

try {
    for (const moduleName of modules) {
        await import(new URL(moduleName, import.meta.url).href);
    }
} catch (err) {
    console.error("[localflow] Editor modules could not be loaded", err);
    try {
        RED.notify("Localflow editor modules could not be loaded. Check the browser console.", {
            type: "error",
            timeout: 10000
        });
    } catch (notifyError) {
        // The console error above remains available if the editor notifier is
        // not ready yet.
    }
}
