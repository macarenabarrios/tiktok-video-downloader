import { AppError, ErrorCode } from '../types/errors';
import { Logger } from './logger';

export function appError(code: ErrorCode, message: string, details?: unknown): AppError {
  Logger.error(message, {
    code,
    details,
  });

  return { code, message, details };
}

export function isAppError(error: unknown): error is AppError {
  return typeof error === 'object' && error !== null && 'code' in error && 'message' in error;
}

export function mapErrorToStatusCode(code: ErrorCode): number {
  switch (code) {
    case ErrorCode.INVALID_URL:
    case ErrorCode.MISSING_PARAMETER:
      return 400;

    case ErrorCode.VIDEO_NOT_FOUND:
      return 404;

    case ErrorCode.VIDEO_TOO_LARGE:
      return 413;

    case ErrorCode.DOWNLOAD_FAILED:
      return 502;

    case ErrorCode.BINARY_NOT_FOUND:
    case ErrorCode.INTERNAL_ERROR:
      return 500;

    default:
      return 500;
  }
}
