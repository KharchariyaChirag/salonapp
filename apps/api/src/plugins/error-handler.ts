import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import type { ProblemDetails } from '@salonlive/shared';

export class AppError extends Error {
  readonly statusCode: number;
  readonly title: string;
  readonly detail?: string;

  constructor(statusCode: number, title: string, detail?: string) {
    super(detail ?? title);
    this.statusCode = statusCode;
    this.title = title;
    this.detail = detail;
  }
}

export function sendProblem(
  reply: FastifyReply,
  status: number,
  title: string,
  detail?: string,
  instance?: string,
) {
  const body: ProblemDetails = {
    type: 'about:blank',
    title,
    status,
    ...(detail ? { detail } : {}),
    ...(instance ? { instance } : {}),
  };
  return reply.code(status).type('application/problem+json').send(body);
}

export function registerErrorHandler(app: FastifyInstance, isProduction: boolean): void {
  app.setErrorHandler((err: unknown, request: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof AppError) {
      return sendProblem(reply, err.statusCode, err.title, err.detail, request.url);
    }

    if (err instanceof ZodError) {
      return sendProblem(
        reply,
        400,
        'Validation Error',
        err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '),
        request.url,
      );
    }

    const statusCode =
      typeof err === 'object' &&
      err !== null &&
      'statusCode' in err &&
      typeof err.statusCode === 'number'
        ? err.statusCode
        : 500;

    if (statusCode >= 500) {
      request.log.error({ err }, 'Unhandled server error');
      return sendProblem(
        reply,
        statusCode,
        'Internal Server Error',
        isProduction
          ? 'Something went wrong. Please try again.'
          : err instanceof Error
            ? err.message
            : undefined,
        request.url,
      );
    }

    const title = err instanceof Error ? err.message : 'Request Error';
    return sendProblem(reply, statusCode, title, undefined, request.url);
  });
}
