import { useEffect } from "react";
import type { ReactElement } from "react";
import type { TemplateProjection } from "../editor/templates/template-projection";

type ApplicationShellMountTarget = {
  initialize(templateProjection: unknown): void;
  prepareAccountControl(): Promise<ReactElement>;
};

interface ApplicationShellMountLifecycleProps {
  applicationShell: ApplicationShellMountTarget;
  templateProjection: TemplateProjection;
}

export function ApplicationShellMountLifecycle({
  applicationShell,
  templateProjection,
}: ApplicationShellMountLifecycleProps): null {
  useEffect(() => {
    //  Initialize the shell before asking it to prepare its account-control presentation.
    applicationShell.initialize(templateProjection);
    void applicationShell.prepareAccountControl();
  }, [applicationShell, templateProjection]);

  return null;
}
