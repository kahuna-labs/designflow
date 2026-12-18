import type { ReactElement } from "react";
import { EditorUiIcon } from "./EditorUiIcon";

export type StudioActionIconName =
  | "create"
  | "package"
  | "template"
  | "export"
  | "present"
  | "download"
  | "open";

interface StudioActionIconProps {
  name: StudioActionIconName;
  size?: number;
}

const paths: Record<StudioActionIconName, ReactElement> = {
  download: <path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />,
  create: (
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeLinecap="round" />
  ),
  package: (
    <>
      <path d="m12 3.8 7.2 4.1v8.2L12 20.2l-7.2-4.1V7.9L12 3.8Z" stroke="currentColor" strokeLinejoin="round" />
      <path d="m4.8 7.9 7.2 4.2 7.2-4.2M12 12.1v8.1" stroke="currentColor" strokeLinejoin="round" />
    </>
  ),
  template: (
    <>
      <path d="M6 3.8h8l4 4v12.4H6z" stroke="currentColor" strokeLinejoin="round" />
      <path d="M14 3.8v4h4M9 12h6M9 15.5h6" stroke="currentColor" strokeLinecap="round" />
    </>
  ),
  export: (
    <>
      <path d="M12 14V4m0 0L8.5 7.5M12 4l3.5 3.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 13v5.5h14V13" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  present: (
    <>
      <rect x="3.5" y="4" width="17" height="12.5" rx="1.8" stroke="currentColor" />
      <path d="m10 8 5 2.3-5 2.5V8ZM12 16.5v3M8.5 19.5h7" fill="currentColor" stroke="currentColor" strokeLinejoin="round" />
    </>
  ),
  open: (
    <>
      <path d="M13 5h6v6M19 5l-9 9" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M18 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" stroke="currentColor" strokeLinecap="round" />
    </>
  ),
};

export function StudioActionIcon({
  name,
  size,
}: StudioActionIconProps): ReactElement {
  return (
    <EditorUiIcon size={size}>
      {paths[name]}
    </EditorUiIcon>
  );
}
