import type { FastifyReply, FastifyRequest } from 'fastify';

export interface UnsafeRequestOriginFailure extends Error {
  readonly code: string;
  readonly statusCode: number;
}

class UnsafeRequestOriginError
  extends Error
  implements UnsafeRequestOriginFailure
{
  public readonly code = 'UNSAFE_REQUEST_ORIGIN';
  public readonly statusCode = 403;

  public constructor() {
    super('The request origin is not permitted.');
    this.name = 'UnsafeRequestOriginError';
  }
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function getEffectiveOrigin(request: FastifyRequest): string | undefined {
  const effectiveUrl = parseUrl(`${request.protocol}://${request.host}`);

  if (
    effectiveUrl === undefined ||
    effectiveUrl.origin === 'null' ||
    effectiveUrl.username !== '' ||
    effectiveUrl.password !== ''
  ) {
    return undefined;
  }

  return effectiveUrl.origin;
}

function getRequestOrigin(request: FastifyRequest): string | undefined {
  const originHeader = request.headers.origin;
  const usesOriginHeader = originHeader !== undefined;
  const metadata = usesOriginHeader ? originHeader : request.headers.referer;

  if (typeof metadata !== 'string') {
    return undefined;
  }

  const metadataUrl = parseUrl(metadata);

  if (
    metadataUrl === undefined ||
    metadataUrl.origin === 'null' ||
    metadataUrl.username !== '' ||
    metadataUrl.password !== ''
  ) {
    return undefined;
  }

  if (
    usesOriginHeader &&
    (metadataUrl.pathname !== '/' ||
      metadataUrl.search !== '' ||
      metadataUrl.hash !== '')
  ) {
    return undefined;
  }

  return metadataUrl.origin;
}

function rejectUnlessSameOrigin(request: FastifyRequest): void {
  const effectiveOrigin = getEffectiveOrigin(request);
  const requestOrigin = getRequestOrigin(request);

  if (effectiveOrigin === undefined || requestOrigin !== effectiveOrigin) {
    throw new UnsafeRequestOriginError();
  }
}

export class FastifyCsrfOriginGuard {
  public validateOrigin(request: FastifyRequest, _reply: FastifyReply): void {
    void _reply;
    rejectUnlessSameOrigin(request);
  }

  public validateUnsafeRequestOrigin(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): void {
    void _reply;
    rejectUnlessSameOrigin(request);
  }
}
