import { FeedbackAlert as Alert } from "../../components/FeedbackAlert";
import { editorWorkspaceTheme } from "../../theme/editor-workspace-theme";
import { CompactPropertyField as TextField } from "../components/CompactPropertyField";
import { EditorCommandButton as Button } from "../components/EditorCommandButton";
import {
  Box,
  FormControl,
  FormControlLabel,
  GlobalStyles,
  MenuItem,
  Select,
  Stack,
  Switch,
  ThemeProvider,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useState } from "react";
import type {
  KeyboardEvent,
  ReactElement,
} from "react";

import { PrototypeConfigurationProcessor } from "./prototype-configuration-processor";
import { CanvasEditingController } from "../canvas/CanvasEditingController";
import type {
  PrototypeInteractionSetting,
  PrototypeNumericInteractionField,
} from "./prototype-configuration-processor";
import type { RuntimeIssue } from "../../contracts/http";
import type {
  AuthoredDesignLayerIdentity,
  EditorDesignMode,
  PrototypeAction,
  PrototypeActionKind,
  PrototypeAnimation,
  PrototypeAnimationKind,
  PrototypeEasing,
  PrototypeInteractionIdentity,
} from "../../models/design-primitives";
import type { AuthoredDesignLayerRecord } from "../../models/authored-design";
import type { DesignCompositionSnapshot } from "../../models/design-composition";
import { useDesignStore } from "../../state/useDesignStore";
import { useEditorUiStore } from "../../state/useEditorUiStore";
import {
  globalStylingTokens,
  leftPanelAndInspectorStyles,
} from "../../theme/editor-ui";

type InspectorFeedback = {
  severity: "error" | "info" | "success";
  message: string;
};

const actionKinds: PrototypeActionKind[] = [
  "navigate-to",
  "back",
  "open-overlay",
  "close-overlay",
  "change-variant",
];

const navigationAnimationKinds: PrototypeAnimationKind[] = [
  "instant",
  "dissolve",
  "slide-left",
  "slide-right",
  "smart-animate",
];

const overlayAnimationKinds: PrototypeAnimationKind[] = [
  "instant",
  "dissolve",
];

const easingValues: PrototypeEasing[] = ["linear", "ease-in-out"];

function findLayer(
  design: DesignCompositionSnapshot,
  layerId: AuthoredDesignLayerIdentity,
): AuthoredDesignLayerRecord | undefined {
  return Object.values(design.layers).find(
    (layer) => layer.layerId === layerId,
  );
}

function interactionAnimation(
  action: PrototypeAction,
): PrototypeAnimation | undefined {
  switch (action.kind) {
    case "navigate-to":
    case "back":
      return action.animation;
    case "open-overlay":
    case "close-overlay":
      if (action.animation.kind === "instant") {
        return { kind: "instant" };
      }

      if (
        action.animation.durationMs !== undefined &&
        action.animation.easing !== undefined
      ) {
        return {
          kind: "dissolve",
          durationMs: action.animation.durationMs,
          easing: action.animation.easing,
        };
      }

      return { kind: "instant" };
    case "change-variant":
      return undefined;
  }
}

function destinationId(
  action: PrototypeAction,
): AuthoredDesignLayerIdentity | undefined {
  switch (action.kind) {
    case "navigate-to":
    case "open-overlay":
      return action.destinationFrameId;
    case "back":
    case "close-overlay":
    case "change-variant":
      return undefined;
  }
}

function isPrototypeActionKind(
  value: string,
): value is PrototypeActionKind {
  return (
    value === "navigate-to" ||
    value === "back" ||
    value === "open-overlay" ||
    value === "close-overlay" ||
    value === "change-variant"
  );
}

function isPrototypeAnimationKind(
  value: string,
): value is PrototypeAnimationKind {
  return (
    value === "instant" ||
    value === "dissolve" ||
    value === "slide-left" ||
    value === "slide-right" ||
    value === "smart-animate"
  );
}

function isPrototypeEasing(value: string): value is PrototypeEasing {
  return value === "linear" || value === "ease-in-out";
}

function readFiniteNumber(value: string): number | undefined {
  if (value.trim() === "") {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function issueMessage(
  issue: RuntimeIssue | undefined,
  operation: string,
): string {
  if (issue === undefined) {
    throw new Error(`A rejected ${operation} did not include its required issue.`);
  }

  return issue.message;
}

function clearField<T extends Record<string, string>>(
  current: T,
  key: string,
): T {
  const next = { ...current };
  delete next[key];
  return next;
}

export function PrototypeInspector(): ReactElement {
  const designDraft = useDesignStore((state) =>
    state.getOpenDesignDraftProjection(),
  );
  const continuity = useEditorUiStore((state) => state.continuity);
  const prototypeSourceLayerId = useEditorUiStore(
    (state) => state.prototypeSourceLayerId,
  );
  const prototypeInteractionDraft = useEditorUiStore(
    (state) => state.prototypeInteractionDraft,
  );
  const selectedConnectionId = continuity.selectedPrototypeInteractionId;
  const [feedback, setFeedback] = useState<InspectorFeedback | null>(null);
  const [numericDrafts, setNumericDrafts] = useState<Record<string, string>>({});
  const [numericErrors, setNumericErrors] = useState<Record<string, string>>(
    {},
  );

  const processor = useMemo(
    () => new PrototypeConfigurationProcessor(),
    [],
  );

  const design = designDraft?.currentDesign ?? null;
  const selectedInteraction =
    design === null || selectedConnectionId === undefined
      ? undefined
      : design.prototype.interactions[selectedConnectionId];

  const selectedReference =
    continuity.selection?.length === 1
      ? continuity.selection[0]
      : undefined;
  const selectedAuthoredLayerId =
    selectedReference?.kind === "authored-layer"
      ? selectedReference.layerId
      : undefined;

  const activeSourceId =
    selectedInteraction?.sourceLayerId ??
    prototypeInteractionDraft?.sourceLayerId ??
    prototypeSourceLayerId ??
    selectedAuthoredLayerId;

  const sourceLayer =
    design === null || activeSourceId === undefined
      ? undefined
      : findLayer(design, activeSourceId);

  const sourceInteraction =
    design === null || sourceLayer === undefined
      ? undefined
      : Object.values(design.prototype.interactions).find(
          (interaction) =>
            interaction.sourceLayerId === sourceLayer.layerId,
        );

  const interaction = selectedInteraction ?? sourceInteraction;
  const interactionSource =
    design === null || interaction === undefined
      ? undefined
      : findLayer(design, interaction.sourceLayerId);

  const destinationGroups =
    designDraft === undefined || designDraft === null
      ? []
      : processor.getEligibleDestinations();

  useEffect(() => {
    if (selectedConnectionId === undefined) {
      return;
    }

    if (
      design !== null &&
      design.prototype.interactions[selectedConnectionId] !== undefined
    ) {
      return;
    }

    useEditorUiStore.setState((state) => {
      if (
        state.continuity.selectedPrototypeInteractionId !==
        selectedConnectionId
      ) {
        return state;
      }

      const nextContinuity = { ...state.continuity };
      delete nextContinuity.selectedPrototypeInteractionId;
      return { continuity: nextContinuity };
    });
  }, [design, selectedConnectionId]);

  function setError(message: string): void {
    setFeedback({ severity: "error", message });
  }

  function showIssue(
    issue: RuntimeIssue | undefined,
    operation: string,
  ): void {
    setError(issueMessage(issue, operation));
  }

  function handleSelectConnection(
    connectionId: PrototypeInteractionIdentity,
  ): void {
    processor.selectConnection(connectionId);
    setFeedback(null);
  }

  // 
  function projectConnectionList(): ReactElement | null {
    if (design === null) {
      return null;
    }

    const interactions = Object.values(design.prototype.interactions);

    if (interactions.length === 0) {
      return (
        <Typography variant="body2" color="text.secondary">
          No prototype connections have been authored.
        </Typography>
      );
    }

    return (
      <Stack spacing={0.5}>
        {interactions.map((candidate) => {
          const candidateSource = findLayer(
            design,
            candidate.sourceLayerId,
          );
          const candidateTargetId = destinationId(candidate.action);
          const candidateTarget =
            candidateTargetId === undefined
              ? undefined
              : findLayer(design, candidateTargetId);
          const crossPage =
            candidateSource !== undefined &&
            candidateTarget !== undefined &&
            candidateSource.pageId !== candidateTarget.pageId;
          const selected =
            candidate.interactionId === selectedConnectionId;

          return (
            <Button
              key={candidate.interactionId}
              size="small"
              variant={selected ? "contained" : "text"}
              sx={{ justifyContent: "flex-start", textAlign: "left" }}
              onClick={() =>
                handleSelectConnection(candidate.interactionId)
              }
            >
              {candidateSource?.name ?? candidate.sourceLayerId}
              {" · "}
              {candidate.action.kind.replaceAll("-", " ")}
              {crossPage ? " · cross-page target" : ""}
            </Button>
          );
        })}
      </Stack>
    );
  }

  // 
  function handleInteractionSettingChange(
    sourceId: AuthoredDesignLayerIdentity,
    setting: PrototypeInteractionSetting,
    value: unknown,
  ): void {
    const result = processor.updateInteractionSetting(
      sourceId,
      setting,
      value,
    );

    if (!result.accepted) {
      showIssue(result.issue, "prototype interaction update");
      return;
    }

    if (setting === "action") {
      setNumericDrafts((current) => {
        const next = { ...current };
        for (const key of Object.keys(next)) {
          if (key.startsWith(`${interaction?.interactionId}:`)) {
            delete next[key];
          }
        }
        return next;
      });
      setNumericErrors((current) => {
        const next = { ...current };
        for (const key of Object.keys(next)) {
          if (key.startsWith(`${interaction?.interactionId}:`)) {
            delete next[key];
          }
        }
        return next;
      });
    }

    setFeedback(
      result.feedback === undefined
        ? null
        : { severity: "info", message: result.feedback.message },
    );
  }

  function numericFieldKey(
    interactionId: PrototypeInteractionIdentity,
    field: PrototypeNumericInteractionField,
  ): string {
    return `${interactionId}:${field}`;
  }

  function numericDraftError(
    field: PrototypeNumericInteractionField,
    value: string,
  ): string | undefined {
    const parsed = readFiniteNumber(value);

    if (parsed === undefined) {
      return "Enter a finite numeric value.";
    }

    if (field === "dimmingPercent" && (parsed < 0 || parsed > 75)) {
      return "Overlay dimming must be between 0 and 75 percent.";
    }

    if (field === "durationMs" && (parsed < 100 || parsed > 1000)) {
      return "Animation duration must be between 100 and 1000 ms.";
    }

    return undefined;
  }

  // 
  function updateInteractionNumericDraft(
    interactionId: PrototypeInteractionIdentity,
    field: PrototypeNumericInteractionField,
    value: string,
  ): void {
    const key = numericFieldKey(interactionId, field);
    setNumericDrafts((current) => ({ ...current, [key]: value }));
    setNumericErrors((current) => {
      const next = { ...current };
      const error = numericDraftError(field, value);
      if (error === undefined) {
        delete next[key];
      } else {
        next[key] = error;
      }
      return next;
    });
    setFeedback(null);
  }

  // 
  function commitInteractionNumericDraft(
    sourceId: AuthoredDesignLayerIdentity,
    interactionId: PrototypeInteractionIdentity,
    field: PrototypeNumericInteractionField,
  ): void {
    const key = numericFieldKey(interactionId, field);
    const draftValue = numericDrafts[key];

    if (draftValue === undefined) {
      return;
    }

    const result = processor.commitInteractionNumericDraft(
      sourceId,
      field,
      draftValue,
    );

    if (!result.accepted) {
      const message = issueMessage(result.issue, "prototype numeric setting");
      setNumericErrors((current) => ({ ...current, [key]: message }));
      setError(message);
      return;
    }

    setNumericDrafts((current) => clearField(current, key));
    setNumericErrors((current) => clearField(current, key));
    setFeedback(null);
  }

  function handleNumericKeyDown(
    event: KeyboardEvent<HTMLElement>,
    sourceId: AuthoredDesignLayerIdentity,
    interactionId: PrototypeInteractionIdentity,
    field: PrototypeNumericInteractionField,
  ): void {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    commitInteractionNumericDraft(sourceId, interactionId, field);
  }

  function renderNumericField(
    sourceId: AuthoredDesignLayerIdentity,
    interactionId: PrototypeInteractionIdentity,
    field: PrototypeNumericInteractionField,
    label: string,
    authoredValue: number,
  ): ReactElement {
    const key = numericFieldKey(interactionId, field);
    const fieldError = numericErrors[key];

    return (
      <TextField
        size="small"
        fullWidth
        type="number"
        label={label}
        value={numericDrafts[key] ?? String(authoredValue)}
        error={fieldError !== undefined}
        helperText={fieldError}
        onChange={(event) =>
          updateInteractionNumericDraft(
            interactionId,
            field,
            event.currentTarget.value,
          )
        }
        onBlur={() =>
          commitInteractionNumericDraft(sourceId, interactionId, field)
        }
        onKeyDown={(event) =>
          handleNumericKeyDown(
            event,
            sourceId,
            interactionId,
            field,
          )
        }
      />
    );
  }

  // 
  function locatePrototypeDestination(
    targetFrameId: AuthoredDesignLayerIdentity,
  ): void {
    const destination = processor
      .getEligibleDestinations()
      .flatMap((group) =>
        group.destinations.map((frame) => ({
          pageId: group.pageId,
          frame,
        })),
      )
      .find((candidate) => candidate.frame.frameId === targetFrameId);

    if (destination === undefined) {
      setError("The destination is no longer an eligible frame.");
      return;
    }

    CanvasEditingController.locatePrototypeDestination(targetFrameId);
    setFeedback(null);
  }

  // 
  function setStartFrame(
    frameId: AuthoredDesignLayerIdentity,
  ): void {
    const result = processor.setStartFrame(frameId);

    if (!result.accepted) {
      showIssue(result.issue, "start-frame update");
      return;
    }

    setFeedback(null);
  }

  // 
  function beginInteractionDraft(
    sourceId: AuthoredDesignLayerIdentity,
  ): void {
    try {
      const result = processor.beginInteractionDraft(sourceId);

      if (!result.started) {
        showIssue(result.issue, "prototype interaction draft");
        return;
      }

      setFeedback({
        severity: "info",
        message: "Interaction draft started.",
      });
    } catch (error) {
      if (error instanceof Error) {
        setError(error.message);
        return;
      }

      throw error;
    }
  }

  const activeMode: EditorDesignMode | undefined = continuity.mode;
  const selectedDestinationId =
    interaction === undefined
      ? undefined
      : destinationId(interaction.action);
  const selectedDestinationGroup =
    selectedDestinationId === undefined
      ? undefined
      : destinationGroups.find((group) =>
          group.destinations.some(
            (candidate) => candidate.frameId === selectedDestinationId,
          ),
        );
  const selectedDestination =
    selectedDestinationGroup?.destinations.find(
      (candidate) => candidate.frameId === selectedDestinationId,
    );

  const sourcePage =
    design === null || interactionSource === undefined
      ? undefined
      : design.pages.find(
          (page) => page.pageId === interactionSource.pageId,
        );
  const targetPage =
    selectedDestinationGroup === undefined || design === null
      ? undefined
      : design.pages.find(
          (page) => page.pageId === selectedDestinationGroup.pageId,
        );

  const action = interaction?.action;
  const explicitOverlayPosition =
    action?.kind === "open-overlay" && action.position.kind === "explicit"
      ? action.position
      : undefined;
  const authoredAnimation =
    action === undefined ? undefined : interactionAnimation(action);
  const smartAnimateValidation =
    interaction !== undefined &&
    authoredAnimation?.kind === "smart-animate"
      ? processor.validateSmartAnimate(interaction)
      : undefined;
  const displayedAnimation =
    smartAnimateValidation?.animation ?? authoredAnimation;

  const currentVariantFamily =
    design !== null &&
    interactionSource?.kind === "component-instance" &&
    interactionSource.component.kind === "variant-member"
      ? design.variantFamilies[interactionSource.component.familyId]
      : undefined;

  return (
    <ThemeProvider theme={editorWorkspaceTheme}>
      <GlobalStyles styles={globalStylingTokens} />
      <Box
        sx={[
          leftPanelAndInspectorStyles.panel,
          leftPanelAndInspectorStyles.inspector,
        ]}
      >
        <Box sx={leftPanelAndInspectorStyles.panelHeader}>
          <Typography variant="subtitle2">Prototype</Typography>
          <Typography variant="caption" color="text.secondary">
            {designDraft?.isDirty ? "Unsaved" : "Saved"}
          </Typography>
        </Box>

        <Box sx={leftPanelAndInspectorStyles.panelContent}>
          {feedback !== null ? (
            <Alert
              severity={feedback.severity}
              onClose={() => setFeedback(null)}
              sx={{ m: 1 }}
            >
              {feedback.message}
            </Alert>
          ) : null}

          {design === null ? (
            <Typography sx={{ p: 1 }} variant="body2" color="text.secondary">
              Open a design document to configure prototype interactions.
            </Typography>
          ) : (
            <Stack spacing={0.75} sx={{ p: 1 }}>
              {activeMode !== "prototype" ? (
                <Alert severity="info">
                  Switch to Prototype mode to edit interactions.
                </Alert>
              ) : null}

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Selected source
                </Typography>
                <Typography variant="body2">
                  {sourceLayer?.name ??
                    (activeSourceId === undefined
                      ? "Select an authored source in the editor."
                      : activeSourceId)}
                </Typography>
                {sourcePage !== undefined ? (
                  <Typography variant="caption" color="text.secondary">
                    {sourcePage.name}
                  </Typography>
                ) : null}
              </Box>

              {activeMode === "prototype" &&
              interaction === undefined &&
              sourceLayer !== undefined &&
              prototypeInteractionDraft === null ? (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => beginInteractionDraft(sourceLayer.layerId)}
                >
                  Add interaction
                </Button>
              ) : null}

              {activeMode === "prototype" &&
              prototypeInteractionDraft !== null ? (
                <Alert
                  severity="info"
                  action={
                    <Button
                      color="inherit"
                      size="small"
                      onClick={() =>
                        useEditorUiStore
                          .getState()
                          .setPrototypeInteractionDraft(null)
                      }
                    >
                      Cancel draft
                    </Button>
                  }
                >
                  Incomplete interaction draft for {prototypeInteractionDraft.sourceLayerId}.
                  The draft remains in editor state until canceled.
                </Alert>
              ) : null}

              <Box>
                <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                  Connections
                </Typography>
                {projectConnectionList()}
              </Box>

              {interaction !== undefined && action !== undefined ? (
                <Stack spacing={0.75}>
                  <Typography variant="caption" color="text.secondary">
                    Source:{" "}
                    {interactionSource?.name ?? interaction.sourceLayerId}
                    {sourcePage === undefined ? "" : ` · ${sourcePage.name}`}
                  </Typography>

                  {activeMode === "prototype" ? (
                    <>
                      <FormControl size="small" fullWidth>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ mb: 0.25 }}
                        >
                          Action
                        </Typography>
                        <Select<string>
                          value={action.kind}
                          onChange={(event) => {
                            const value = event.target.value;
                            if (!isPrototypeActionKind(value)) {
                              throw new TypeError(
                                "Choose a supported prototype action.",
                              );
                            }

                            if (
                              value === "change-variant" &&
                              action.kind !== "change-variant"
                            ) {
                              if (currentVariantFamily === undefined) {
                                setError(
                                  "Change variant requires an instance linked to a variant family.",
                                );
                                return;
                              }

                              handleInteractionSettingChange(
                                interaction.sourceLayerId,
                                "action",
                                {
                                  kind: "change-variant",
                                  memberId: currentVariantFamily.defaultMemberId,
                                },
                              );
                              return;
                            }

                            handleInteractionSettingChange(
                              interaction.sourceLayerId,
                              "action",
                              value,
                            );
                          }}
                          inputProps={{ "aria-label": "Prototype action" }}
                        >
                          {actionKinds
                            .filter(
                              (kind) =>
                                kind !== "change-variant" ||
                                currentVariantFamily !== undefined ||
                                action.kind === "change-variant",
                            )
                            .map((kind) => (
                              <MenuItem key={kind} value={kind}>
                                {kind.replaceAll("-", " ")}
                              </MenuItem>
                            ))}
                        </Select>
                      </FormControl>

                      {action.kind === "navigate-to" ||
                      action.kind === "open-overlay" ? (
                        <FormControl size="small" fullWidth>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ mb: 0.25 }}
                          >
                            Destination
                          </Typography>
                          <Select<string>
                            value={action.destinationFrameId}
                            onChange={(event) =>
                              handleInteractionSettingChange(
                                interaction.sourceLayerId,
                                "destinationFrameId",
                                event.target.value,
                              )
                            }
                            inputProps={{
                              "aria-label": "Prototype destination",
                            }}
                          >
                            {destinationGroups.flatMap((group) => [
                              <MenuItem
                                key={`page:${group.pageId}`}
                                disabled
                                value={`page:${group.pageId}`}
                              >
                                {group.pageName}
                              </MenuItem>,
                              ...group.destinations.map((destination) => (
                                <MenuItem
                                  key={destination.frameId}
                                  value={destination.frameId}
                                >
                                  {destination.name}
                                </MenuItem>
                              )),
                            ])}
                          </Select>
                        </FormControl>
                      ) : null}

                      {selectedDestination !== undefined &&
                      selectedDestinationGroup !== undefined ? (
                        <Stack spacing={0.5}>
                          <Typography variant="caption" color="text.secondary">
                            Destination: {selectedDestination.name}
                            {targetPage === undefined
                              ? ""
                              : ` · ${targetPage.name}`}
                            {interactionSource !== undefined &&
                            interactionSource.pageId !==
                              selectedDestinationGroup.pageId
                              ? " · cross-page"
                              : ""}
                          </Typography>
                          <Button
                            size="small"
                            onClick={() =>
                              locatePrototypeDestination(
                                selectedDestination.frameId,
                              )
                            }
                          >
                            Locate destination
                          </Button>
                        </Stack>
                      ) : selectedDestinationId !== undefined ? (
                        <Typography variant="caption" color="text.secondary">
                          The authored destination is no longer eligible.
                        </Typography>
                      ) : null}

                      {action.kind === "open-overlay" ? (
                        <>
                          <FormControl size="small" fullWidth>
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              sx={{ mb: 0.25 }}
                            >
                              Overlay position
                            </Typography>
                            <Select<string>
                              value={action.position.kind}
                              onChange={(event) => {
                                const value = event.target.value;
                                if (
                                  value !== "centered" &&
                                  value !== "explicit"
                                ) {
                                  throw new TypeError(
                                    "Choose a supported overlay position.",
                                  );
                                }

                                handleInteractionSettingChange(
                                  interaction.sourceLayerId,
                                  "position",
                                  value === "centered"
                                    ? { kind: "centered" }
                                    : { kind: "explicit", x: 0, y: 0 },
                                );
                              }}
                              inputProps={{
                                "aria-label": "Overlay position",
                              }}
                            >
                              <MenuItem value="centered">Centered</MenuItem>
                              <MenuItem value="explicit">Explicit</MenuItem>
                            </Select>
                          </FormControl>

                          {explicitOverlayPosition !== undefined ? (
                            <Stack direction="row" spacing={0.75}>
                              {(["x", "y"] as const).map((field) => (
                                <TextField
                                  key={field}
                                  size="small"
                                  fullWidth
                                  type="number"
                                  label={field.toUpperCase()}
                                  value={
                                    numericDrafts[
                                      numericFieldKey(
                                        interaction.interactionId,
                                        field,
                                      )
                                    ] ?? String(explicitOverlayPosition[field])
                                  }
                                  error={
                                    numericErrors[
                                      numericFieldKey(
                                        interaction.interactionId,
                                        field,
                                      )
                                    ] !== undefined
                                  }
                                  helperText={
                                    numericErrors[
                                      numericFieldKey(
                                        interaction.interactionId,
                                        field,
                                      )
                                    ]
                                  }
                                  onChange={(event) =>
                                    updateInteractionNumericDraft(
                                      interaction.interactionId,
                                      field,
                                      event.currentTarget.value,
                                    )
                                  }
                                  onBlur={() =>
                                    commitInteractionNumericDraft(
                                      interaction.sourceLayerId,
                                      interaction.interactionId,
                                      field,
                                    )
                                  }
                                  onKeyDown={(event) =>
                                    handleNumericKeyDown(
                                      event,
                                      interaction.sourceLayerId,
                                      interaction.interactionId,
                                      field,
                                    )
                                  }
                                />
                              ))}
                            </Stack>
                          ) : null}

                          {renderNumericField(
                            interaction.sourceLayerId,
                            interaction.interactionId,
                            "dimmingPercent",
                            "Dimming %",
                            action.dimmingPercent,
                          )}

                          <FormControlLabel
                            control={
                              <Switch
                                size="small"
                                checked={action.closeOnOutsideClick}
                                onChange={(event) =>
                                  handleInteractionSettingChange(
                                    interaction.sourceLayerId,
                                    "closeOnOutsideClick",
                                    event.target.checked,
                                  )
                                }
                              />
                            }
                            label="Close on outside click"
                          />
                        </>
                      ) : null}

                      {action.kind === "change-variant" ? (
                        currentVariantFamily === undefined ? (
                          <Alert severity="info">
                            A variant family for this instance is unavailable.
                          </Alert>
                        ) : (
                          <FormControl size="small" fullWidth>
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              sx={{ mb: 0.25 }}
                            >
                              Variant member
                            </Typography>
                            <Select<string>
                              value={action.memberId}
                              onChange={(event) =>
                                handleInteractionSettingChange(
                                  interaction.sourceLayerId,
                                  "memberId",
                                  event.target.value,
                                )
                              }
                              inputProps={{
                                "aria-label": "Prototype variant member",
                              }}
                            >
                              {Object.entries(
                                currentVariantFamily.memberValues,
                              ).map(([memberId, value]) => (
                                <MenuItem key={memberId} value={memberId}>
                                  {value}
                                </MenuItem>
                              ))}
                            </Select>
                          </FormControl>
                        )
                      ) : null}

                      {action.kind === "open-overlay" ||
                      action.kind === "close-overlay" ||
                      action.kind === "navigate-to" ||
                      action.kind === "back" ? (
                        <>
                          <FormControl size="small" fullWidth>
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              sx={{ mb: 0.25 }}
                            >
                              Animation
                            </Typography>
                            <Select<string>
                              value={displayedAnimation?.kind ?? "instant"}
                              onChange={(event) => {
                                const value = event.target.value;
                                if (!isPrototypeAnimationKind(value)) {
                                  throw new TypeError(
                                    "Choose a supported prototype animation.",
                                  );
                                }

                                const allowedKinds =
                                  action.kind === "open-overlay" ||
                                  action.kind === "close-overlay"
                                    ? overlayAnimationKinds
                                    : navigationAnimationKinds;

                                if (!allowedKinds.includes(value)) {
                                  throw new TypeError(
                                    "The selected animation does not apply to this action.",
                                  );
                                }

                                const current = displayedAnimation;
                                const animation: PrototypeAnimation =
                                  value === "instant"
                                    ? { kind: "instant" }
                                    : {
                                        kind: value,
                                        durationMs:
                                          current !== undefined &&
                                          current.kind !== "instant"
                                            ? current.durationMs
                                            : 300,
                                        easing:
                                          current !== undefined &&
                                          current.kind !== "instant"
                                            ? current.easing
                                            : "ease-in-out",
                                      };

                                handleInteractionSettingChange(
                                  interaction.sourceLayerId,
                                  "animation",
                                  animation,
                                );
                              }}
                              inputProps={{
                                "aria-label": "Prototype animation",
                              }}
                            >
                              {(action.kind === "open-overlay" ||
                              action.kind === "close-overlay"
                                ? overlayAnimationKinds
                                : navigationAnimationKinds
                              ).map((kind) => (
                                <MenuItem key={kind} value={kind}>
                                  {kind.replaceAll("-", " ")}
                                </MenuItem>
                              ))}
                            </Select>
                          </FormControl>

                          {displayedAnimation !== undefined &&
                          displayedAnimation.kind !== "instant" ? (
                            <>
                              {renderNumericField(
                                interaction.sourceLayerId,
                                interaction.interactionId,
                                "durationMs",
                                "Duration (ms)",
                                displayedAnimation.durationMs,
                              )}
                              <FormControl size="small" fullWidth>
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                  sx={{ mb: 0.25 }}
                                >
                                  Easing
                                </Typography>
                                <Select<string>
                                  value={displayedAnimation.easing}
                                  onChange={(event) => {
                                    const value = event.target.value;
                                    if (!isPrototypeEasing(value)) {
                                      throw new TypeError(
                                        "Choose a supported easing.",
                                      );
                                    }

                                    const animation: PrototypeAnimation = {
                                      ...displayedAnimation,
                                      easing: value,
                                    };
                                    handleInteractionSettingChange(
                                      interaction.sourceLayerId,
                                      "animation",
                                      animation,
                                    );
                                  }}
                                  inputProps={{
                                    "aria-label": "Prototype easing",
                                  }}
                                >
                                  {easingValues.map((easing) => (
                                    <MenuItem key={easing} value={easing}>
                                      {easing.replaceAll("-", " ")}
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                            </>
                          ) : null}
                        </>
                      ) : null}

                      {smartAnimateValidation?.limitation !== null &&
                      smartAnimateValidation?.limitation !== undefined ? (
                        <Alert severity="info">
                          Smart animate limitation:{" "}
                          {smartAnimateValidation.limitation}
                          {smartAnimateValidation.animation.kind === "dissolve"
                            ? " Dissolve is used instead."
                            : ""}
                        </Alert>
                      ) : null}

                      <FormControl size="small" fullWidth>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ mb: 0.25 }}
                        >
                          Trigger
                        </Typography>
                        <Select<string>
                          value={interaction.trigger ?? "click"}
                          onChange={(event) =>
                            handleInteractionSettingChange(
                              interaction.sourceLayerId,
                              "trigger",
                              event.target.value,
                            )
                          }
                          inputProps={{ "aria-label": "Prototype trigger" }}
                        >
                          <MenuItem value="click">Click</MenuItem>
                        </Select>
                      </FormControl>
                    </>
                  ) : (
                    <Typography variant="body2" color="text.secondary">
                      {action.kind.replaceAll("-", " ")}
                      {selectedDestination === undefined
                        ? ""
                        : ` · ${selectedDestination.name}`}
                    </Typography>
                  )}
                </Stack>
              ) : null}

              {activeMode === "prototype" ? (
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
                    Start frame
                  </Typography>
                  {destinationGroups.map((group) => (
                    <Box key={group.pageId} sx={{ mb: 1 }}>
                      <Typography variant="caption" color="text.secondary">
                        {group.pageName}
                      </Typography>
                      <Stack spacing={0.25}>
                        {group.destinations.map((frame) => {
                          const isStartFrame =
                            design.prototype.startFrameId === frame.frameId;

                          return (
                            <Button
                              key={frame.frameId}
                              size="small"
                              disabled={isStartFrame}
                              variant={isStartFrame ? "contained" : "text"}
                              sx={{ justifyContent: "flex-start" }}
                              onClick={() => setStartFrame(frame.frameId)}
                            >
                              {isStartFrame
                                ? `${frame.name} · Start frame`
                                : `Set ${frame.name} as start frame`}
                            </Button>
                          );
                        })}
                      </Stack>
                    </Box>
                  ))}
                </Box>
              ) : null}
            </Stack>
          )}
        </Box>
      </Box>
    </ThemeProvider>
  );
}

// 
