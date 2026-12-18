import type {
  AuthoredDesignLayerIdentity,
  ComponentVariantMemberIdentity,
  PrototypeAnimationKind,
  PrototypeEasing,
  PrototypeInteractionIdentity,
} from "./domain-identities.js";

export type PrototypeTrigger = "click";

export type PrototypeAnimation =
  | { kind: "instant" }
  | {
      kind: Exclude<PrototypeAnimationKind, "instant">;
      durationMs: number;
      easing: PrototypeEasing;
    };

export type PrototypeAction =
  | {
      kind: "navigate-to";
      destinationFrameId: AuthoredDesignLayerIdentity;
      animation: PrototypeAnimation;
    }
  | { kind: "back"; animation: PrototypeAnimation }
  | {
      kind: "open-overlay";
      destinationFrameId: AuthoredDesignLayerIdentity;
      position: { kind: "centered" } | { kind: "explicit"; x: number; y: number };
      dimmingPercent: number;
      closeOnOutsideClick: boolean;
      animation: {
        kind: "instant" | "dissolve";
        durationMs?: number;
        easing?: PrototypeEasing;
      };
    }
  | {
      kind: "close-overlay";
      animation: {
        kind: "instant" | "dissolve";
        durationMs?: number;
        easing?: PrototypeEasing;
      };
    }
  | {
      kind: "change-variant";
      memberId: ComponentVariantMemberIdentity;
    };

export interface AuthoredPrototypeInteraction {
  interactionId: PrototypeInteractionIdentity;
  sourceLayerId: AuthoredDesignLayerIdentity;
  trigger?: PrototypeTrigger;
  action: PrototypeAction;
}

export type PrototypeInteractionRecord = AuthoredPrototypeInteraction;
