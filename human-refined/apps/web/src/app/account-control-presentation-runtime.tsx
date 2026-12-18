import * as React from "react";
import { AccountControl } from "./AccountControl";
import type { AuthSessionProjection } from "../state/auth-session-projection";

export class AccountControlPresentationRuntime {
  constructor(private readonly ui_store: AuthSessionProjection) {}

  async preparePresentation(): Promise<React.ReactElement> {
    //  React renders and reconciles the returned element after shell placement.
    return React.createElement(AccountControl, { ui_store: this.ui_store });
  }
}

// 
