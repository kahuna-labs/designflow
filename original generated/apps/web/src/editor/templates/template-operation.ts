import React from "react";
import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../../models/design-primitives";
import type { PersonalTemplateIdentity } from "../../models/design-domain";
import type {
  CreateTemplateTransportRequest,
  RenameTemplateTransportRequest,
} from "../../contracts/template-transport";

export type TemplateOperationContext =
  | {
      kind: "select";
      templateId: PersonalTemplateIdentity | null;
    }
  | {
      kind: "create";
      request: CreateTemplateTransportRequest;
    }
  | {
      kind: "rename";
      templateId: PersonalTemplateIdentity;
      request: RenameTemplateTransportRequest;
    };

export interface TemplateOperationProps {
  onContextChange(context: TemplateOperationContext | null): void;
}

interface TemplateOperationState {
  context: TemplateOperationContext | null;
}

function captureContext(
  context: TemplateOperationContext | null,
): TemplateOperationContext | null {
  if (context === null) {
    return null;
  }

  switch (context.kind) {
    case "select":
      return { ...context };
    case "create":
      return { kind: "create", request: { ...context.request } };
    case "rename":
      return {
        kind: "rename",
        templateId: context.templateId,
        request: { ...context.request },
      };
  }
}

export class TemplateOperation extends React.Component<
  TemplateOperationProps,
  TemplateOperationState
> {
  constructor(props: TemplateOperationProps) {
    super(props);
    this.state = { context: null };
  }

  beginTemplateSelection = (): void => {
    this.updateContext({ kind: "select", templateId: null });
  };

  selectTemplate = (templateId: PersonalTemplateIdentity): void => {
    this.updateContext({ kind: "select", templateId });
  };

  beginTemplateCreation = (
    sourceDocumentId: AuthoredDocumentIdentity,
    revisionId: SavedRevisionIdentity,
    name: string,
  ): void => {
    const request: CreateTemplateTransportRequest = {
      sourceDocumentId,
      revisionId,
      name,
    };
    this.updateContext({ kind: "create", request });
  };

  beginTemplateRename = (
    templateId: PersonalTemplateIdentity,
    name: string,
  ): void => {
    const request: RenameTemplateTransportRequest = { name };
    this.updateContext({ kind: "rename", templateId, request });
  };

  clearOperation = (): void => {
    this.updateContext(null);
  };

  private updateContext(context: TemplateOperationContext | null): void {
    const nextContext = captureContext(context);
    this.setState({ context: nextContext }, () => {
      this.props.onContextChange(captureContext(this.state.context));
    });
  }

  render(): React.ReactNode {
    //  Operation changes are reported from the component's current state.
    //TODO: related to component flow id(s) (ABReqId296): PersonalTemplateInterface has no declared observation contract or unambiguous activation rule for the document, revision, and selected-template inputs; selection must also be available before a template is selected.
    return null;
  }
}
