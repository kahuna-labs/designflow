import type { FastifyReply, FastifyRequest } from "fastify";
import type { BackendRuntimeBootstrap } from "../backend-runtime-bootstrap.js";

export class ReadinessEndpoint {
  public constructor(
    private readonly backendRuntimeBootstrap: BackendRuntimeBootstrap,
  ) {}

  public readonly handle = (
    _request: FastifyRequest,
    reply: FastifyReply,
  ): FastifyReply => {
    if (this.backendRuntimeBootstrap.isReady()) {
      return reply.code(200).send();
    }

    return reply.code(503).send();
  };
}

// 
