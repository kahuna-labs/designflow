import type { PluginMetadataFields } from "./layer-compatibility.js";
import type { AuthoredDesignPageIdentity } from "./domain-identities.js";

export interface AuthoredPageGuideRecord {
  guideId: string;
  orientation: "horizontal" | "vertical";
  coordinate: number;
}

export interface AuthoredDesignPageRecord extends PluginMetadataFields {
  pageId: AuthoredDesignPageIdentity;
  name: string;
  guides: AuthoredPageGuideRecord[];
}
