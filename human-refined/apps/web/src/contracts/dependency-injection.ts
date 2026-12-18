import type {
  ComponentCanvasHit,
  ComponentOperationResult,
  ComponentPlacementProposal,
  ComponentPlacementResolution,
  ComponentStructureValidationResult,
  ComponentTreeOccurrenceReference,
} from "./editor-state";
import type { RuntimeIssue } from "./http";
import type { DesignCompositionSnapshot, ComponentDefinitionConversion } from "../models/design-composition";
import type { EditorLayerSelectionReference } from "../models/runtime-projections";
import type { DocumentImageAssetsQueryResult } from "./api-routes-image-assets";
import type {
  AuthoredDesignLayerIdentity,
  AuthoredDesignPageIdentity,
  ComponentDefinitionIdentity,
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
  ImageSourceIdentity,
  ImageSourceMediaType,
} from "../models/design-primitives";

export interface IDesignDocumentInterface {
  handle_back_to_documents(): void;
  handle_unsaved_choice(choice: unknown): void;
  save_document(options?: unknown): Promise<unknown>;
  guard_document_switch(transition: unknown): boolean;
  discard_and_navigate_to_library(): void;
  cancel_navigation_confirmation(): void;
}

export interface ICanvasEditingController {
  initialize_editor_context(context: unknown): void;
  set_pending_component_variant(family_id: string, member_id: string): void;
  selected_snap_candidate: unknown;
}

export interface IReusableComponentProcessor {
  resolve_instance_placement_proposal(
    asset_id: ComponentDefinitionIdentity | ComponentVariantFamilyIdentity,
    member_id: ComponentVariantMemberIdentity | null,
    placement: ComponentPlacementProposal,
  ): ComponentPlacementResolution;
  create_linked_instance(
    proposal: ComponentPlacementProposal,
  ): ComponentOperationResult<DesignCompositionSnapshot>;
  resolve_tree_target(
    target: AuthoredDesignLayerIdentity | ComponentTreeOccurrenceReference,
  ): EditorLayerSelectionReference;
  validate_definition_structure(
    proposedDesign: DesignCompositionSnapshot,
  ): ComponentStructureValidationResult;
  validate_definition_deletion(
    selected_layer_ids: AuthoredDesignLayerIdentity[],
  ): { allowed: boolean; issue?: RuntimeIssue };
  create_definition_from_frame(
    target_frame_id: AuthoredDesignLayerIdentity,
    component_name: string,
  ): ComponentOperationResult<ComponentDefinitionConversion>;
  resolve_instance_hit(
    hit: ComponentCanvasHit,
  ): EditorLayerSelectionReference | undefined;
  resolve_main_definition(instance_id: AuthoredDesignLayerIdentity):
    | { found: false }
    | {
        found: true;
        definitionId: ComponentDefinitionIdentity;
        pageId: AuthoredDesignPageIdentity;
      };
}

export interface IImageAssetsPanel {
  reconcile_accepted_source(descriptor: unknown): void;
  reconcile_accepted_drop(descriptor: unknown): void;
  reconcile_removal_result(result: unknown): void;
}

export interface IImageAssetInterface {
  upload_source(file: File, document_id: string, layer_id?: string): Promise<unknown>;
  remove_source(document_id: string, source_id: string): Promise<unknown>;
  list_document_sources(
    document_id: string,
  ): Promise<DocumentImageAssetsQueryResult>;
  read_source_bytes(source_id: string): Promise<{
    sourceId: ImageSourceIdentity;
    bytes: Uint8Array;
    mediaType: ImageSourceMediaType;
  }>;
}

export interface IPackageImportAndExportControls {
  handle_package_import_result(response: unknown): void;
  handle_package_import_error(error: unknown): void;
  handle_package_export_result(response: unknown): void;
}

export interface IPortablePackageInterface {
  export_package(document_id: string, revision_id: string, filename: string): Promise<unknown>;
  import_package(candidate: File): Promise<unknown>;
}

export interface IPrototypePresentationController {
  handle_screen_pointer_up(pointer: unknown): void;
  handle_screen_pointer_move(pointer: unknown): void;
  handle_overlay_outside_pointer_up(pointer: unknown, overlay_bounds: unknown): void;
  handle_escape(): void;
}
