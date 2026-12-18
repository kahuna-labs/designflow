import type { PluginMetadataFields } from "../../../../packages/design-core/types/layer-compatibility";
import type {
  AccountIdentity,
  AuthoredDesignLayerIdentity,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  ImageSourceIdentity,
  PrototypeAction,
  PrototypeInteractionIdentity,
  PrototypeTrigger,
} from "./design-primitives";
import type { PersonalTemplateIdentity } from "./design-domain";
import type {
  AuthoredComponentDefinitionLayer,
  AuthoredDesignLayerRecord,
  AuthoredDesignPageRecord,
} from "./authored-design";

export interface AuthoredPrototypeInteraction {
  interactionId: PrototypeInteractionIdentity;
  sourceLayerId: AuthoredDesignLayerIdentity;
  /** Omitted only by older saved snapshots; presentation treats it as `click`. */
  trigger?: PrototypeTrigger;
  action: PrototypeAction;
}

export type PrototypeInteractionRecord = AuthoredPrototypeInteraction;

export interface SavedCompositionPersonalTemplateRecord {
  templateId: PersonalTemplateIdentity;
  ownerAccountId: AccountIdentity;
  name: string;
  design: DesignCompositionSnapshot;
  createdAt: string;
  modifiedAt: string;
}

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

/** A validated in-place conversion prepared for the existing draft store. */
export interface ComponentDefinitionConversion {
  layer: AuthoredComponentDefinitionLayer;
  descendants: AuthoredDesignLayerRecord[];
  prototype: DesignCompositionSnapshot["prototype"];
}

/** A validated family-member copy prepared for one atomic authored update. */
export interface VariantMemberDuplication {
  family: ComponentVariantFamilyRecord;
  definition: ComponentDefinitionRecord;
  layers: AuthoredDesignLayerRecord[];
}
