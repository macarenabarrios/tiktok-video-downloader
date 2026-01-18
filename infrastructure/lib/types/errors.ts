export enum ErrorCode {
  // Errores de validación
  INVALID_URL = 'INVALID_URL',
  MISSING_PARAMETER = 'MISSING_PARAMETER',

  // Errores de descarga
  DOWNLOAD_FAILED = 'DOWNLOAD_FAILED',
  VIDEO_NOT_FOUND = 'VIDEO_NOT_FOUND',
  VIDEO_TOO_LARGE = 'VIDEO_TOO_LARGE',

  // Errores de infraestructura
  BINARY_NOT_FOUND = 'BINARY_NOT_FOUND',

  // Errores generales
  TIMEOUT = 'TIMEOUT',
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

export interface AppError {
  code: ErrorCode;
  message: string;
  details?: any;
}
