import type { PersonalTemplateIdentity } from "../models/design-domain";
import type { HttpErrorTransportBody } from "./http";
import type {
  RenameTemplateTransportRequest,
  TemplateCandidateTransportRow,
} from "./template-transport";

export interface GetApiTemplates {
  method: "GET";
  path: "/api/templates";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: TemplateCandidateTransportRow[] | HttpErrorTransportBody;
}

export interface PatchApiTemplateRename {
  method: "PATCH";
  path: "/api/templates/:template_id";
  pathParams: { template_id: PersonalTemplateIdentity };
  queryParams: Record<string, never>;
  requestBody: RenameTemplateTransportRequest;
  responseBody: void | HttpErrorTransportBody;
}

export interface DeleteApiTemplate {
  method: "DELETE";
  path: "/api/templates/:template_id";
  pathParams: { template_id: PersonalTemplateIdentity };
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: void | HttpErrorTransportBody;
}
