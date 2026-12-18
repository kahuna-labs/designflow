import { parentPort } from "node:worker_threads";
import { OwnedResourceOperationAuthorizationExportWorkerBoundary } from "./owned-resource-operation-authorization-export-worker-boundary.js";
import { SharedTextLayoutRules_A } from "../../../../packages/design-core/text/export-shared-text-layout-rules.js";
import { ReusableComponentProcessor_A } from "../../../../packages/design-core/components/export-reusable-component-processor.js";
import { ResponsiveLayoutProcessor_A } from "../../../../packages/design-core/layout/export-responsive-layout-processor.js";
import { DesignExportRenderer } from "../../../../packages/renderer/design-export-renderer.js";
import { getExportPagePaintedBounds, getExportPageRootIds, getExportTargetPaintedBounds, resolveExportTarget } from "../../../../packages/renderer/export-target-geometry.js";
import type {
  AuthoredDesignLayerIdentity,
  OwnedResourceOperationDecision,
} from "../../../../packages/design-core/types/domain-identities.js";
import type {
  AuthoredDesignLayerRecord,
} from "../../../../packages/design-core/types/design-layers.js";
import type {
  ResolvedCapturedLayerGeometry,
} from "../../../../packages/design-core/layout/export-responsive-layout-processor.js";
import type {
  ExportWorkerAuthorizationRequest,
  ExportWorkerRenderRequestMessage,
  ExportWorkerResultMessage,
} from "../../../../packages/design-core/types/export-worker-contracts.js";
import type { ResolvedComponentOccurrence } from "../../../../packages/design-core/types/reusable-components.js";

interface RenderExecutionContext {
  sequence: number;
  authorizationGranted: boolean;
}

export class ExportRenderingProcessor {
  private static readonly requestContexts = new WeakMap<
    ExportWorkerRenderRequestMessage,
    RenderExecutionContext
  >();

  //  Preserve the captured request while gating each render on its correlated authorization decision.
  static async renderRequested(
    message: ExportWorkerRenderRequestMessage,
  ): Promise<void> {
    const context: RenderExecutionContext = {
      sequence: 0,
      authorizationGranted: false,
    };
    ExportRenderingProcessor.requestContexts.set(message, context);

    const authorizationRequest: ExportWorkerAuthorizationRequest = {
      type: "authorization_request",
      exportOperationId: message.exportOperationId,
      authenticationEvidence: message.authenticationEvidence,
      resourceId: message.documentId,
      operationIdentifier: "export_design",
    };

    let decision: OwnedResourceOperationDecision;
    try {
      //  The authorization boundary returns the server decision unchanged.
      decision =
        await OwnedResourceOperationAuthorizationExportWorkerBoundary.AuthorizeOwnedResourceOperation(
          authorizationRequest,
        );
    } catch (error: unknown) {
      try {
        ExportRenderingProcessor.emitFailure(message, context, error);
      } finally {
        ExportRenderingProcessor.requestContexts.delete(message);
      }
      return;
    }

    if (decision !== "permitted") {
      try {
        ExportRenderingProcessor.emitFailure(
          message,
          context,
          new Error("The export operation is not authorized."),
          "export_authorization_denied",
        );
      } finally {
        ExportRenderingProcessor.requestContexts.delete(message);
      }
      return;
    }

    context.authorizationGranted = true;
    await ExportRenderingProcessor.continueAuthorizedRender(message);
  }

  //  This continuation is reachable only with the original request's successful authorization context.
  static async continueAuthorizedRender(
    message: ExportWorkerRenderRequestMessage,
  ): Promise<void> {
    const context = ExportRenderingProcessor.requestContexts.get(message);
    if (context === undefined || !context.authorizationGranted) {
      throw new Error(
        `Export operation ${message.exportOperationId} has no permitted authorization context.`,
      );
    }

    context.authorizationGranted = false;

    try {
      ExportRenderingProcessor.emitProgress(message, context, 5);
      const selectedIds = message.pageId === undefined
        ? message.targets.map((target) => target.layerId)
        : getExportPageRootIds(message.revisionSnapshot, message.pageId);
      const presetTarget = message.settings.preset === undefined ? undefined : message.revisionSnapshot.layers[selectedIds[0]];
      const targetIds = presetTarget !== undefined && message.settings.preset?.contentsOnly === false
        ? getExportPageRootIds(message.revisionSnapshot, presetTarget.pageId) : selectedIds;

      let resolvedLayout: Record<string, ResolvedCapturedLayerGeometry>;
      let componentOccurrences: ResolvedComponentOccurrence[];
      let textLayouts: Record<
        string,
        ReturnType<typeof SharedTextLayoutRules_A.resolveTextLayout>
      >;

      try {
        resolvedLayout =
          await ResponsiveLayoutProcessor_A.resolveCapturedLayout(
            message.revisionSnapshot,
            SharedTextLayoutRules_A,
          );

        componentOccurrences =
          await new ReusableComponentProcessor_A().resolveCapturedComponents(
            message.revisionSnapshot,
            SharedTextLayoutRules_A,
          );

        textLayouts = ExportRenderingProcessor.resolveTextLayouts(
          message,
          resolvedLayout,
          targetIds,
        );

      } catch (error: unknown) {
        ExportRenderingProcessor.emitFailure(message, context, error);
        return;
      }

      ExportRenderingProcessor.emitProgress(message, context, 65);
      ExportRenderingProcessor.emitProgress(message, context, 90);

      let artifactBytes: Uint8Array;
      try {
        const occurrencesByInstanceId = new Map<
          string,
          ResolvedComponentOccurrence
        >();
        for (const occurrence of componentOccurrences) {
          occurrencesByInstanceId.set(occurrence.instance.layerId, occurrence);
        }
        const resolvedTargets = targetIds.map((layerId) =>
          resolveExportTarget(
            layerId,
            message.revisionSnapshot.layers,
            message.revisionSnapshot.layers,
            resolvedLayout,
            occurrencesByInstanceId,
          ),
        );
        let pageBounds = message.pageId === undefined ? undefined : getExportPagePaintedBounds(resolvedTargets);
        if (presetTarget !== undefined) {
          const target = resolveExportTarget(presetTarget.layerId, message.revisionSnapshot.layers, message.revisionSnapshot.layers, resolvedLayout, occurrencesByInstanceId);
          const bounds = getExportTargetPaintedBounds(target);
          if (bounds !== null) pageBounds = message.settings.preset?.useAbsoluteBounds ? bounds : {
            x: Math.floor(bounds.x), y: Math.floor(bounds.y),
            width: Math.ceil(bounds.x + bounds.width) - Math.floor(bounds.x), height: Math.ceil(bounds.y + bounds.height) - Math.floor(bounds.y),
          };
        }
        if (pageBounds === null) {
          throw new Error("This page has no visible artwork to export.");
        }
        artifactBytes = await DesignExportRenderer.renderCapturedTargets({
          targets: resolvedTargets,
          settings: message.settings,
          sources: message.sources,
          textLayouts,
          componentOccurrences,
          ...(pageBounds === undefined ? {} : { pageBounds }),
        });
      } catch (error: unknown) {
        ExportRenderingProcessor.emitFailure(message, context, error);
        return;
      }

      ExportRenderingProcessor.postResult({
        type: "completion",
        exportOperationId: message.exportOperationId,
        sequence: ExportRenderingProcessor.nextSequence(context),
        artifactBytes,
      });
    } finally {
      ExportRenderingProcessor.requestContexts.delete(message);
    }
  }

  private static resolveTextLayouts(
    message: ExportWorkerRenderRequestMessage,
    resolvedLayout: Record<string, ResolvedCapturedLayerGeometry>,
    targetIds: AuthoredDesignLayerIdentity[],
  ): Record<
    string,
    ReturnType<typeof SharedTextLayoutRules_A.resolveTextLayout>
  > {
    const targetLayerIds = new Set(targetIds);
    const layers = message.revisionSnapshot.layers;
    const textLayouts: Record<
      string,
      ReturnType<typeof SharedTextLayoutRules_A.resolveTextLayout>
    > = {};

    for (const layer of Object.values(layers)) {
      if (layer.kind !== "text") {
        continue;
      }

      let ancestor: AuthoredDesignLayerRecord = layer;
      let belongsToTarget = false;

      while (true) {
        if (targetLayerIds.has(ancestor.layerId)) {
          belongsToTarget = true;
          break;
        }
        if (ancestor.parentLayerId === null) {
          break;
        }

        const parent: AuthoredDesignLayerRecord | undefined =
          layers[ancestor.parentLayerId];
        if (parent === undefined) {
          throw new Error(
            `Text layer ${layer.layerId} references missing parent layer ${ancestor.parentLayerId}.`,
          );
        }
        ancestor = parent;
      }

      if (!belongsToTarget) {
        continue;
      }

      const geometry = resolvedLayout[layer.layerId];
      if (geometry === undefined) {
        throw new Error(
          `No resolved geometry exists for text layer ${layer.layerId}.`,
        );
      }

      textLayouts[layer.layerId] =
        SharedTextLayoutRules_A.resolveTextLayout(
          layer.text,
          layer.style,
          geometry.size.width,
          layer.fixedHeight,
          layer.textRuns,
        );
    }

    return textLayouts;
  }

  private static emitProgress(
    message: ExportWorkerRenderRequestMessage,
    context: RenderExecutionContext,
    progressPercent: number,
  ): void {
    ExportRenderingProcessor.postResult({
      type: "progress",
      exportOperationId: message.exportOperationId,
      sequence: ExportRenderingProcessor.nextSequence(context),
      progressPercent,
    });
  }

  private static emitFailure(
    message: ExportWorkerRenderRequestMessage,
    context: RenderExecutionContext,
    error: unknown,
    code = "export_render_failed",
  ): void {
    ExportRenderingProcessor.postResult({
      type: "failure",
      exportOperationId: message.exportOperationId,
      sequence: ExportRenderingProcessor.nextSequence(context),
      issue: {
        code,
        message: error instanceof Error ? error.message : String(error),
        correlationId: message.exportOperationId,
      },
    });
  }

  private static nextSequence(context: RenderExecutionContext): number {
    context.sequence += 1;
    return context.sequence;
  }

  private static postResult(message: ExportWorkerResultMessage): void {
    //  Results retain the captured operation identity and increasing request-scoped sequence.
    const channel = parentPort;
    if (channel === null) {
      throw new Error("Export worker results require a worker parent port.");
    }
    channel.postMessage(message);
  }
}

//  The application-server authorization relay and producer own this flow, outside the worker rendering processor.
