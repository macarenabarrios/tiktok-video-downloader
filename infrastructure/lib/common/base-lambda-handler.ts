import { LambdaResponseBuilder } from './response';
import { isAppError, mapErrorToStatusCode } from './app-error';
import { ErrorCode } from '../types/errors';
import { Logger } from './logger';

export async function baseLambdaHandler<T>(logic: () => Promise<T>) {
  try {
    const result = await logic();
    return LambdaResponseBuilder.success(result);
  } catch (error) {
    if (isAppError(error)) {
      Logger.warn('AppError capturado', error);

      return LambdaResponseBuilder.error(
        error.message,
        mapErrorToStatusCode(error.code),
        error.code
      );
    }

    Logger.error('Error no controlado', error as Error);

    return LambdaResponseBuilder.error('Error interno del servidor', 500, ErrorCode.UNKNOWN_ERROR);
  }
}
