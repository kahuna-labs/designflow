import { parentPort } from "node:worker_threads";
import { SharedTextLayoutRules_A } from "../../../../packages/design-core/text/export-shared-text-layout-rules.js";
import { ExportWorkerMessageHandler } from "./export-worker-message-handler.js";

/** @returns {void} */
function startExportWorker() {
  if (parentPort === null) {
    throw new Error("Export worker entrypoint requires a worker parent port.");
  }

  SharedTextLayoutRules_A.initializeBundledFonts();
  parentPort.on("message", (message) =>
    ExportWorkerMessageHandler.dispatchMessage(message),
  );
  parentPort.postMessage({ type: "worker_ready" });
}

startExportWorker();

//
