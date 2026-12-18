import type { ExportWorkerResultMessage } from "../contracts/exportContracts.js";
import type { ExportJobCoordinator } from "./export-job-coordinator.js";

export class ExportWorkerRenderResultHandler {
  public constructor(
    private readonly coordinator: ExportJobCoordinator,
  ) {}

  // 
  public handleValidatedOutcome(
    outcome: ExportWorkerResultMessage,
  ): Promise<void> {
    return this.coordinator.applyValidatedWorkerOutcome(outcome);
  }

  // 
  public applyValidatedOutcome(
    outcome: ExportWorkerResultMessage,
  ): Promise<void> {
    return this.handleValidatedOutcome(outcome);
  }
}

// 
