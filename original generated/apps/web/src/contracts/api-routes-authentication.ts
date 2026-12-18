import type {
  AccountRegistrationTransportRequest,
  HttpErrorTransportBody,
  SignInTransportRequest,
} from "./http";
import type { CurrentSessionPrincipalResult } from "../models/runtime-projections";

export interface PostApiAccounts {
  method: "POST";
  path: "/api/accounts";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: AccountRegistrationTransportRequest;
  responseBody: void | HttpErrorTransportBody;
}

export interface PostApiAuthSignIn {
  method: "POST";
  path: "/api/auth/sign-in";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: SignInTransportRequest;
  responseBody: void | HttpErrorTransportBody;
}

export interface PostApiAuthSignOut {
  method: "POST";
  path: "/api/auth/sign-out";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: void | HttpErrorTransportBody;
}

export interface GetApiAuthSession {
  method: "GET";
  path: "/api/auth/session";
  pathParams: Record<string, never>;
  queryParams: Record<string, never>;
  requestBody: void;
  responseBody: CurrentSessionPrincipalResult | HttpErrorTransportBody;
}
