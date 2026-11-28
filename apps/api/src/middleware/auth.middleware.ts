import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { ApiError } from '../utils/ApiError';

export interface AuthRequest extends Request {
  user?: {
    userId: string;
    role: string;
    name?: string;
  };
}

/**
 * Reads the bearer token, falling back to a query parameter for event streams.
 *
 * `EventSource` cannot set request headers, so the notification stream has no way
 * to send `Authorization`. Accepting `?token=` only when the client explicitly
 * asked for `text/event-stream` keeps the token out of every other request URL,
 * and therefore out of access logs and referrers for normal API traffic.
 */
function readToken(req: AuthRequest): string | undefined {
  const headerToken = req.headers.authorization?.split(' ')[1];
  if (headerToken) return headerToken;

  const wantsStream = req.headers.accept?.includes('text/event-stream');
  const queryToken = req.query?.token;
  if (wantsStream && typeof queryToken === 'string' && queryToken) return queryToken;

  return undefined;
}

export const authenticate = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const token = readToken(req);

    if (!token) {
      throw new ApiError('No token provided', 401, 'NO_TOKEN');
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new ApiError('JWT secret is not configured', 500, 'JWT_SECRET_MISSING');
    }

    const decoded = jwt.verify(token, jwtSecret) as {
      userId: string;
      role: string;
    };

    req.user = decoded;
    next();
  } catch {
    next(new ApiError('Invalid or expired token', 401, 'INVALID_TOKEN'));
  }
};

export const authorize = (...roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new ApiError('Not authenticated', 401, 'NOT_AUTHENTICATED');
    }

    if (!roles.includes(req.user.role)) {
      throw new ApiError('Not authorized', 403, 'FORBIDDEN');
    }

    next();
  };
};
