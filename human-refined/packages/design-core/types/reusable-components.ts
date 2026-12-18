import type {
  AuthoredDesignLayerIdentity,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  ImageSourceIdentity,
  LogicalComponentDescendantIdentity,
} from "./domain-identities";
import type { SrgbColor } from "./design-geometry";
import type {
  AuthoredComponentInstanceLayer,
  AuthoredDesignLayerRecord,
} from "./design-layers";

export type ComponentInstanceOverride =
  | {
      descendantId: LogicalComponentDescendantIdentity;
      property: "text";
      value: string;
    }
  | {
      descendantId: LogicalComponentDescendantIdentity;
      property: "solid-fill";
      value: SrgbColor;
    }
  | {
      descendantId: LogicalComponentDescendantIdentity;
      property: "image-source";
      value: ImageSourceIdentity;
    }
  | {
      descendantId: LogicalComponentDescendantIdentity;
      property: "visibility";
      value: boolean;
    };

export interface ComponentVariantFamilyRecord {
  familyId: ComponentVariantFamilyIdentity;
  name: string;
  propertyName: string;
  memberValues: Record<string, string>;
  definitionIdsByMemberId: Record<string, ComponentDefinitionIdentity>;
  defaultMemberId: ComponentVariantMemberIdentity;
}

export interface ComponentDefinitionRecord {
  definitionId: ComponentDefinitionIdentity;
  rootLayerId: AuthoredDesignLayerIdentity;
}

/** Request-scoped component content resolved for one captured instance. */
export interface ResolvedComponentOccurrence {
  instance: AuthoredComponentInstanceLayer;
  definitionId: ComponentDefinitionIdentity;
  rootLayerId: AuthoredDesignLayerIdentity;
  /** Includes the definition root and its descendants in authored tree order. */
  definitionLayers: AuthoredDesignLayerRecord[];
  /** Occurrence-local layout for independently resized instances. */
  geometry?: Record<string, import("../layout/export-responsive-layout-processor").ResolvedCapturedLayerGeometry>;
}
