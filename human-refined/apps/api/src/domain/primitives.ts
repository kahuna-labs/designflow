export type ServerValidatedAuthenticationEvidence = string & {
  readonly __brand: "ServerValidatedAuthenticationEvidence";
};

export type PrototypeEasing = "linear" | "ease-in-out";

export type CrossAxisAlignment = "start" | "center" | "end";

export type ImageFittingMode = "contain" | "cover";

export type ComponentDefinitionIdentity = string & {
  readonly __brand: "ComponentDefinitionIdentity";
};

export type VerticalFrameConstraint = "top" | "bottom" | "center" | "stretch" | "scale";

export type ComponentVariantFamilyIdentity = string & {
  readonly __brand: "ComponentVariantFamilyIdentity";
};

export type AuthoredDesignPageIdentity = string & {
  readonly __brand: "AuthoredDesignPageIdentity";
};

export type ExportOperationStatus = "accepted" | "running" | "succeeded" | "failed";

export type AccountIdentity = string & {
  readonly __brand: "AccountIdentity";
};

export type ExportOperationIdentity = string & {
  readonly __brand: "ExportOperationIdentity";
};

export type ComponentVariantMemberIdentity = string & {
  readonly __brand: "ComponentVariantMemberIdentity";
};

export type AccountSessionLifecycleState = "active" | "revoked";

export type LogicalComponentDescendantIdentity = string & {
  readonly __brand: "LogicalComponentDescendantIdentity";
};

export type OwnedResourceOperationDecision = "permitted" | "denied";

export type PersonalTemplateIdentity = string & {
  readonly __brand: "PersonalTemplateIdentity";
};

export type SavedRevisionIdentity = string & {
  readonly __brand: "SavedRevisionIdentity";
};

export type PrototypeInteractionIdentity = string & {
  readonly __brand: "PrototypeInteractionIdentity";
};

export type HorizontalFrameConstraint = "left" | "right" | "center" | "stretch" | "scale";

export type BooleanGeometryOperation = "union" | "subtract" | "intersect" | "exclude";

export type ImageSourceIdentity = string & {
  readonly __brand: "ImageSourceIdentity";
};

export type ChildSizingMode = "fixed" | "hug" | "fill";

export type AuthoredDocumentIdentity = string & {
  readonly __brand: "AuthoredDocumentIdentity";
};

export type CurrentSessionPrincipalResult =
  | { kind: "authenticated"; accountId: AccountIdentity; email?: string }
  | { kind: "no_authenticated_principal" };

export type LayoutDirection = "horizontal" | "vertical";

export type PrototypeAnimationKind =
  | "instant"
  | "dissolve"
  | "slide-left"
  | "slide-right"
  | "smart-animate";

export type AuthoredDesignLayerIdentity = string & {
  readonly __brand: "AuthoredDesignLayerIdentity";
};

export type ContainerSizingMode = "fixed" | "hug" | "fill";

export type AccountSessionIdentity = string & {
  readonly __brand: "AccountSessionIdentity";
};

export type MainAxisAlignment = "start" | "center" | "end" | "space-between";

export type ImageSourceMediaType = "image/png" | "image/jpeg";
