import type { AuthoredDesignPageIdentity } from "./domain-identities.js";

export interface AuthoredPageGuideRecord {
  guideId: string;
  orientation: "horizontal" | "vertical";
  coordinate: number;
}

export interface AuthoredDesignPageRecord {
  pageId: AuthoredDesignPageIdentity;
  name: string;
  guides: AuthoredPageGuideRecord[];
}
