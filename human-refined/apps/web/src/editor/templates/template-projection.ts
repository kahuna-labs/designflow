import { useSyncExternalStore } from "react";
import type { RuntimeIssue } from "../../contracts/http";
import type { TemplateCandidateTransportRow } from "../../contracts/template-transport";
import type { AccountIdentity } from "../../models/design-primitives";
import type { PersonalTemplateIdentity } from "../../models/design-domain";
import type { OwnerScopedTemplateCandidateProjection } from "../../models/runtime-projections";

function compareCandidates(
  left: TemplateCandidateTransportRow,
  right: TemplateCandidateTransportRow,
): number {
  const leftName = left.name.toLowerCase();
  const rightName = right.name.toLowerCase();

  if (leftName < rightName) {
    return -1;
  }
  if (leftName > rightName) {
    return 1;
  }
  if (left.templateId < right.templateId) {
    return -1;
  }
  if (left.templateId > right.templateId) {
    return 1;
  }
  return 0;
}

function haveSameTemplates(
  left: OwnerScopedTemplateCandidateProjection["templates"],
  right: OwnerScopedTemplateCandidateProjection["templates"],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (candidate, index) =>
        candidate.templateId === right[index].templateId &&
        candidate.name === right[index].name,
    )
  );
}

function haveSameIssue(
  left: RuntimeIssue | undefined,
  right: RuntimeIssue | undefined,
): boolean {
  if (left === right) {
    return true;
  }
  if (left === undefined || right === undefined) {
    return false;
  }

  return (
    left.code === right.code &&
    left.message === right.message &&
    left.correlationId === right.correlationId
  );
}

function haveSameProjection(
  left: OwnerScopedTemplateCandidateProjection,
  right: OwnerScopedTemplateCandidateProjection,
): boolean {
  return (
    left.ownerAccountId === right.ownerAccountId &&
    left.state === right.state &&
    left.stale === right.stale &&
    left.selectedTemplateId === right.selectedTemplateId &&
    haveSameTemplates(left.templates, right.templates) &&
    haveSameIssue(left.issue, right.issue)
  );
}

export class TemplateProjection {
  private readonly ownerAccountId: AccountIdentity;
  private readonly listeners = new Set<() => void>();
  private hasSuccessfulResponse = false;
  private currentProjection: OwnerScopedTemplateCandidateProjection;

  constructor(ownerAccountId: AccountIdentity) {
    this.ownerAccountId = ownerAccountId;
    this.currentProjection = {
      ownerAccountId,
      state: "loading",
      stale: false,
      selectedTemplateId: null,
      templates: [],
    };
  }

  private readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot =
    (): OwnerScopedTemplateCandidateProjection => this.currentProjection;

  useProjection(): OwnerScopedTemplateCandidateProjection {
    return useSyncExternalStore(
      this.subscribe,
      this.getSnapshot,
      this.getSnapshot,
    );
  }

  private publish(next: OwnerScopedTemplateCandidateProjection): void {
    if (haveSameProjection(this.currentProjection, next)) {
      return;
    }

    this.currentProjection = next;
    for (const listener of this.listeners) {
      listener();
    }
  }

  // 
  reconcileCandidates(query: {
    data: TemplateCandidateTransportRow[] | undefined;
    error: RuntimeIssue | null;
    isFetching: boolean;
    isSuccess: boolean;
  }): void {
    if (query.isSuccess) {
      if (query.error !== null) {
        throw new Error("A successful template query cannot include an error.");
      }

      const data = query.data;
      if (data === undefined) {
        throw new Error("A successful template query must include its data.");
      }

      const templates = data
        .map((candidate) => ({
          templateId: candidate.templateId,
          name: candidate.name,
        }))
        .sort(compareCandidates);
      const selectedTemplateId = this.currentProjection.selectedTemplateId;
      const selectionIsAvailable =
        selectedTemplateId !== null &&
        templates.some(
          (candidate) => candidate.templateId === selectedTemplateId,
        );

      this.hasSuccessfulResponse = true;
      this.publish({
        ownerAccountId: this.ownerAccountId,
        state: "available",
        stale: false,
        selectedTemplateId: selectionIsAvailable ? selectedTemplateId : null,
        templates,
      });
      return;
    }

    if (query.error !== null) {
      const hasSuccessfulResponse = this.hasSuccessfulResponse;
      this.publish({
        ownerAccountId: this.ownerAccountId,
        state: hasSuccessfulResponse ? "available" : "unavailable",
        stale: hasSuccessfulResponse,
        selectedTemplateId: hasSuccessfulResponse
          ? this.currentProjection.selectedTemplateId
          : null,
        templates: hasSuccessfulResponse
          ? this.currentProjection.templates
          : [],
        issue: query.error,
      });
      return;
    }

    if (query.isFetching) {
      if (this.hasSuccessfulResponse) {
        this.publish({
          ownerAccountId: this.ownerAccountId,
          state: "available",
          stale: this.currentProjection.stale,
          selectedTemplateId: this.currentProjection.selectedTemplateId,
          templates: this.currentProjection.templates,
        });
      } else {
        this.publish({
          ownerAccountId: this.ownerAccountId,
          state: "loading",
          stale: false,
          selectedTemplateId: null,
          templates: [],
        });
      }
      return;
    }

    if (this.hasSuccessfulResponse) {
      this.publish({
        ownerAccountId: this.ownerAccountId,
        state: "available",
        stale: this.currentProjection.stale,
        selectedTemplateId: this.currentProjection.selectedTemplateId,
        templates: this.currentProjection.templates,
      });
      return;
    }

    this.publish({
      ownerAccountId: this.ownerAccountId,
      state: "unavailable",
      stale: false,
      selectedTemplateId: null,
      templates: [],
    });
  }

  // 
  selectTemplate(templateId: PersonalTemplateIdentity | null): void {
    const selectedTemplateId =
      templateId !== null &&
      this.currentProjection.templates.some(
        (candidate) => candidate.templateId === templateId,
      )
        ? templateId
        : null;

    this.publish({
      ...this.currentProjection,
      selectedTemplateId,
    });
  }
}
