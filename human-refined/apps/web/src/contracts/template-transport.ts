import type {
  AuthoredDocumentIdentity,
  SavedRevisionIdentity,
} from "../models/design-primitives";
import type { PersonalTemplateIdentity } from "../models/design-domain";

export interface CreateTemplateTransportRequest {
  sourceDocumentId: AuthoredDocumentIdentity;
  revisionId: SavedRevisionIdentity;
  name: string;
}

export interface RenameTemplateTransportRequest {
  name: string;
}

export interface TemplateCandidateTransportRow {
  templateId: PersonalTemplateIdentity;
  name: string;
}

export type PersonalTemplateCandidatesQueryResult =
  TemplateCandidateTransportRow[];
