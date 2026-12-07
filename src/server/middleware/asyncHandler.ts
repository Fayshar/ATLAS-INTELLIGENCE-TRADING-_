import type express from 'express';

export type AsyncRouteHandler<Req extends express.Request = express.Request> = (
  req: Req,
  res: express.Response,
  next: express.NextFunction
) => Promise<unknown> | unknown;

export function asyncRoute<Req extends express.Request = express.Request>(
  handler: AsyncRouteHandler<Req>
): express.RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req as Req, res, next)).catch(next);
  };
}
