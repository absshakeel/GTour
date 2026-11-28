import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError';

/** Mongo surfaces schema/driver problems as typed errors that map to HTTP 400. */
function isDatabaseValidationError(err: Error): boolean {
  return err instanceof mongoose.Error.ValidationError || err instanceof mongoose.Error.CastError;
}

export const errorHandler = (
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  console.error('Error:', err);

  if (err instanceof ApiError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        message: err.message,
        code: err.code,
        details: err.details,
      },
    });
    return;
  }

  if (isDatabaseValidationError(err)) {
    res.status(400).json({
      success: false,
      error: {
        message: 'The submitted data could not be saved',
        code: 'DATABASE_VALIDATION_ERROR',
      },
    });
    return;
  }

  // Anything that reached here without being mapped is a server fault, so a
  // schema failure must be recognised before the 500 fallback. Without this a
  // controller that parses directly and forwards the error would answer a bad
  // request with 500 instead of 400.
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        message: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: err.flatten(),
      },
    });
    return;
  }

  // Default error
  res.status(500).json({
    success: false,
    error: {
      message: process.env.NODE_ENV === 'development' ? err.message : 'Internal server error',
      code: 'INTERNAL_ERROR',
    },
  });
};
