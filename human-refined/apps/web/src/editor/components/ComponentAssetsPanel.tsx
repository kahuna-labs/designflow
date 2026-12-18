import { FeedbackAlert as Alert } from "../../components/FeedbackAlert";
import { EditorCommandButton as Button } from "./EditorCommandButton";
import { useId, useMemo, useState } from "react";
import type { PointerEvent, ReactElement } from "react";
import {
  Box,
  Chip,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Typography,
} from "@mui/material";

import { CanvasEditingController } from "../canvas/CanvasEditingController";
import type { ComponentAssetPanelRuntimeProjection } from "../../models/runtime-projections";
import type {
  ComponentVariantFamilyIdentity,
  ComponentVariantMemberIdentity,
} from "../../models/design-primitives";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import { ReusableComponentProcessor } from "./reusable-component-processor";

function compareStrings(left: string, right: string): number {
  if (left < right) {
    return -1;
  }

  if (left > right) {
    return 1;
  }

  return 0;
}

/*  */
export function projectComponentAssets(
  design: DesignCompositionSnapshot,
): ComponentAssetPanelRuntimeProjection[] {
  const layersById = new Map(
    Object.values(design.layers).map((layer) => [layer.layerId, layer]),
  );

  const definitions: ComponentAssetPanelRuntimeProjection[] = Object.values(
    design.componentDefinitions,
  ).map((definition) => {
    const root = layersById.get(definition.rootLayerId);

    if (root === undefined) {
      throw new Error(
        `Component definition root ${definition.rootLayerId} does not exist.`,
      );
    }

    if (
      root.kind !== "component-definition" ||
      root.definitionId !== definition.definitionId
    ) {
      throw new TypeError(
        `Component definition ${definition.definitionId} has an invalid root layer.`,
      );
    }

    return {
      kind: "component-definition",
      assetId: definition.definitionId,
      definitionId: definition.definitionId,
      name: root.name,
    };
  });

  const families: ComponentAssetPanelRuntimeProjection[] = Object.values(
    design.variantFamilies,
  ).map((family) => {
    const members = Object.entries(family.memberValues)
      .map(([memberId, value]) => ({
        // Family member-value keys are the stable member identities.
        memberId: memberId as ComponentVariantMemberIdentity,
        value,
      }))
      .sort((left, right) => compareStrings(left.memberId, right.memberId));

    if (!members.some((member) => member.memberId === family.defaultMemberId)) {
      throw new TypeError(
        `Variant family ${family.familyId} has no value for its default member.`,
      );
    }

    return {
      kind: "variant-family",
      assetId: family.familyId,
      familyId: family.familyId,
      name: family.name,
      propertyName: family.propertyName,
      defaultMemberId: family.defaultMemberId,
      members,
    };
  });

  return [...definitions, ...families].sort((left, right) => {
    const nameOrder = compareStrings(
      left.name.toLowerCase(),
      right.name.toLowerCase(),
    );

    return nameOrder === 0
      ? compareStrings(left.assetId, right.assetId)
      : nameOrder;
  });
}

export function ComponentAssetsPanel(): ReactElement {
  // Hydrated and subsequently edited compositions are read from the subscribed authored draft.
  const design = useDesignStore((state) => state.currentDesign);
  const selectedAssetId = useEditorUiStore(
    (state) => state.continuity.selectedComponentAssetId,
  );
  const pendingComponentVariant = useEditorUiStore(
    (state) => state.pendingComponentVariant,
  );
  const assets = useMemo(
    () => (design === null ? [] : projectComponentAssets(design)),
    [design],
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const memberSelectId = useId();

  const selectedAsset = assets.find(
    (asset) => asset.assetId === selectedAssetId,
  );

  const selectAsset = (
    assetId: ComponentAssetPanelRuntimeProjection["assetId"],
  ): boolean => {
    const selected = useEditorUiStore
      .getState()
      .setSelectedComponentAsset(assetId, assets);
    setFeedback(
      selected ? null : `Component asset ${assetId} is no longer available.`,
    );
    return selected;
  };

  const memberForFamily = (
    family: Extract<
      ComponentAssetPanelRuntimeProjection,
      { kind: "variant-family" }
    >,
  ): ComponentVariantMemberIdentity =>
    pendingComponentVariant?.familyId === family.familyId &&
    family.members.some(
      (member) => member.memberId === pendingComponentVariant.memberId,
    )
      ? pendingComponentVariant.memberId
      : family.defaultMemberId;

  const selectVariant = (
    familyId: ComponentVariantFamilyIdentity,
    memberId: ComponentVariantMemberIdentity,
  ): void => {
    const result = new ReusableComponentProcessor().validateInsertionVariant(
      familyId,
      memberId,
    );
    setFeedback(
      result.accepted
        ? null
        : result.issue?.message ?? "The selected variant is unavailable.",
    );
  };

  const insertAsset = (
    asset: ComponentAssetPanelRuntimeProjection,
    memberId?: ComponentVariantMemberIdentity,
  ): void => {
    if (!assets.some((candidate) => candidate.assetId === asset.assetId)) {
      setFeedback(`Component asset ${asset.assetId} is no longer available.`);
      return;
    }

    CanvasEditingController.beginComponentPlacement(asset.assetId, memberId);
    setFeedback(null);
  };

  const beginAssetDrag = (
    asset: ComponentAssetPanelRuntimeProjection,
    event: PointerEvent<HTMLElement>,
  ): void => {
    if (event.button !== 0 || !selectAsset(asset.assetId)) {
      return;
    }

    CanvasEditingController.beginComponentAssetDrag(
      asset.assetId,
      asset.kind === "variant-family" ? memberForFamily(asset) : undefined,
      event,
    );
  };

  return (
    <Box
      component="section"
      aria-label="Component assets"
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 1,
        minWidth: 0,
        minHeight: 0,
        height: "100%",
        p: 1,
      }}
    >
      <Typography variant="subtitle1">Components</Typography>

      {design === null ? (
        <Typography color="text.secondary" variant="body2">
          Open a design to view its component assets.
        </Typography>
      ) : assets.length === 0 ? (
        <Typography color="text.secondary" variant="body2">
          This design has no component definitions or variant families.
        </Typography>
      ) : (
        <Stack spacing={0.75} sx={{ minHeight: 0, overflowY: "auto" }}>
          {assets.map((asset) => (
            <Button
              key={`${asset.kind}:${asset.assetId}`}
              fullWidth
              variant={selectedAssetId === asset.assetId ? "contained" : "outlined"}
              aria-pressed={selectedAssetId === asset.assetId}
              onClick={() => selectAsset(asset.assetId)}
              onPointerDown={(event) => beginAssetDrag(asset, event)}
              onPointerMove={(event) =>
                CanvasEditingController.updateComponentAssetDrag({
                  pointerId: event.pointerId,
                  clientX: event.clientX,
                  clientY: event.clientY,
                })
              }
              onPointerUp={(event) =>
                CanvasEditingController.finishComponentAssetDrag(event)
              }
              onPointerCancel={(event) =>
                CanvasEditingController.cancelPlacementGesture(event)
              }
              onLostPointerCapture={(event) =>
                CanvasEditingController.cancelPlacementGesture(event)
              }
              sx={{
                justifyContent: "flex-start",
                textAlign: "left",
                textTransform: "none",
              }}
            >
              <Stack
                direction="row"
                alignItems="center"
                justifyContent="space-between"
                spacing={0.75}
                sx={{ width: "100%", minWidth: 0 }}
              >
                <Typography noWrap variant="body2">
                  {asset.name}
                </Typography>
                <Chip
                  size="small"
                  label={
                    asset.kind === "component-definition"
                      ? "Definition"
                      : "Variants"
                  }
                />
              </Stack>
            </Button>
          ))}
        </Stack>
      )}

      {selectedAsset?.kind === "component-definition" ? (
        <Paper variant="outlined" sx={{ p: 1 }}>
          <Stack spacing={0.5}>
            <Typography variant="subtitle2">{selectedAsset.name}</Typography>
            <Typography color="text.secondary" variant="caption">
              Component definition
            </Typography>
            <Button
              size="small"
              onClick={() => insertAsset(selectedAsset)}
            >
              Insert component
            </Button>
          </Stack>
        </Paper>
      ) : null}

      {selectedAsset?.kind === "variant-family" ? (
        <Paper variant="outlined" sx={{ p: 1 }}>
          {(() => {
            const family = selectedAsset;
            const selectedMemberId = memberForFamily(family);
            const selectedMember = family.members.find(
              (member) => member.memberId === selectedMemberId,
            );

            if (selectedMember === undefined) {
              throw new Error(
                `Variant family ${family.familyId} has no selectable member.`,
              );
            }

            return (
              <Stack spacing={0.75}>
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  spacing={0.75}
                >
                  <Typography variant="subtitle2">{family.name}</Typography>
                  <Chip
                    size="small"
                    label={`${family.members.length} variants`}
                  />
                </Stack>

                <Typography color="text.secondary" variant="caption">
                  {family.propertyName}
                </Typography>

                <FormControl fullWidth size="small">
                  <InputLabel id={`${memberSelectId}-label`}>
                    Variant
                  </InputLabel>
                  <Select
                    id={memberSelectId}
                    labelId={`${memberSelectId}-label`}
                    label="Variant"
                    value={selectedMember.memberId}
                    onChange={(event) => {
                      const member = family.members.find(
                        (candidate) =>
                          candidate.memberId === event.target.value,
                      );

                      if (member === undefined) {
                        throw new TypeError(
                          `Variant member ${event.target.value} does not belong to family ${family.familyId}.`,
                        );
                      }

                      selectVariant(family.familyId, member.memberId);
                    }}
                  >
                    {family.members.map((member) => (
                      <MenuItem
                        key={member.memberId}
                        value={member.memberId}
                      >
                        <Stack
                          direction="row"
                          alignItems="center"
                          justifyContent="space-between"
                          spacing={0.75}
                          sx={{ width: "100%" }}
                        >
                          <span>{member.value}</span>
                          {member.memberId === family.defaultMemberId ? (
                            <Chip size="small" label="Default" />
                          ) : null}
                        </Stack>
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                <Typography color="text.secondary" variant="caption">
                  Selected value: {selectedMember.value}
                  {selectedMember.memberId === family.defaultMemberId
                    ? " · Default member"
                    : ""}
                </Typography>
                <Button
                  size="small"
                  onClick={() => insertAsset(family, selectedMember.memberId)}
                >
                  Insert variant
                </Button>
              </Stack>
            );
          })()}
        </Paper>
      ) : null}

      {feedback === null ? null : (
        <Alert severity="error" role="alert">
          {feedback}
        </Alert>
      )}
    </Box>
  );
}
