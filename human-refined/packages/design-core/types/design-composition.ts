import type { PluginMetadataFields } from "./layer-compatibility.js";
import type { AuthoredDesignLayerIdentity, ImageSourceIdentity } from "./domain-identities";
import type { AuthoredDesignPageRecord } from "./document-pages";
import type { AuthoredDesignLayerRecord } from "./design-layers";
import type {
  ComponentDefinitionRecord,
  ComponentVariantFamilyRecord,
} from "./reusable-components";
import type { PrototypeInteractionRecord } from "./prototype-interactions";

/**
 * Complete editable composition captured by saved revisions, templates,
 * duplication, package operations, and rendering.
 */
export interface DesignCompositionSnapshot extends PluginMetadataFields {
  pages: AuthoredDesignPageRecord[];
  layers: Record<string, AuthoredDesignLayerRecord>;
  imageSourceIds: ImageSourceIdentity[];
  componentDefinitions: Record<string, ComponentDefinitionRecord>;
  variantFamilies: Record<string, ComponentVariantFamilyRecord>;
  prototype: {
    startFrameId: AuthoredDesignLayerIdentity | null;
    interactions: Record<string, PrototypeInteractionRecord>;
  };
}
