import type { FastifyReply, FastifyRequest } from "fastify";

export const SESSION_COOKIE_NAME = "designflow_session";

export class FastifySessionCookieAdapter {
  public setSessionCookie(reply: FastifyReply, sessionToken: string): void {
    if (reply.sent) {
      throw new Error("A session cookie cannot be set after the reply is sent.");
    }

    if (sessionToken.length === 0) {
      throw new Error("A session cookie requires a nonempty session token.");
    }

    reply.setCookie(SESSION_COOKIE_NAME, sessionToken, {
      secure: true,
      httpOnly: true,
      path: "/",
    });
  }

  public clearSessionCookie(reply: FastifyReply): void {
    if (reply.sent) {
      throw new Error("A session cookie cannot be cleared after the reply is sent.");
    }

    reply.clearCookie(SESSION_COOKIE_NAME, {
      secure: true,
      httpOnly: true,
      path: "/",
    });
  }

  public readSessionEvidence(
    request: FastifyRequest,
  ): string | undefined {
    return request.cookies[SESSION_COOKIE_NAME];
  }
}

// 
