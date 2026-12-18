import type { FastifyReply, FastifyRequest } from "fastify";
import type { HttpErrorTransportBody } from "../contracts/errorContracts.js";
import type {
  AccountIdentity,
  AccountSessionIdentity,
  ServerValidatedAuthenticationEvidence,
} from "../domain/primitives.js";
import type { AccountAuthenticationProducer } from "./account-authentication-producer.js";
import type { FastifySessionCookieAdapter } from "./fastify-session-cookie-adapter.js";

declare module "fastify" {
  interface FastifyRequest {
    authenticatedPrincipal?: {
      accountId: AccountIdentity;
      authenticationEvidence: ServerValidatedAuthenticationEvidence;
    };
    authenticatedSessionId?: AccountSessionIdentity;
  }
}

export class FastifySessionAuthenticationGuard {
  public constructor(
    private readonly authenticationProducer: AccountAuthenticationProducer,
    private readonly sessionCookieAdapter: FastifySessionCookieAdapter,
  ) {}

  public async admitProtectedRequest(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    const requestPath = request.url.split("?", 1)[0];

    //The current-session endpoint must reach principal resolution even when session evidence is absent or inactive.
    if (request.method === "GET" && requestPath === "/api/auth/session") {
      return;
    }

    const sessionEvidence =
      this.sessionCookieAdapter.readSessionEvidence(request);

    //Resolve server-side session evidence and request context before protected handlers run.
    const sessionContext =
      sessionEvidence === undefined
        ? null
        : await this.authenticationProducer.ResolveAuthenticatedSessionContext(
            sessionEvidence,
          );

    if (sessionContext === null) {
      const body: HttpErrorTransportBody = {
        code: "authentication_required",
        message: "Authentication is required.",
        correlationId: request.id,
      };

      reply.code(401).send(body);
      return;
    }

    request.authenticatedPrincipal = {
      accountId: sessionContext.accountId,
      authenticationEvidence: sessionContext.authenticationEvidence,
    };
    request.authenticatedSessionId = sessionContext.sessionId;
  }

  public async authenticateProtectedRequest(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    //Apply the same active-session admission check before export submission.
    await this.admitProtectedRequest(request, reply);
  }
}

//
