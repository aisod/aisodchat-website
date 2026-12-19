import { reportBrowserError } from "./lib/browser-errors";

window.addEventListener("error", (event) => reportBrowserError("runtime", event.error));
window.addEventListener("unhandledrejection", (event) => reportBrowserError("promise", event.reason));
