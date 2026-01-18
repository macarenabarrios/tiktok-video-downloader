import { LambdaResponse } from '../types/api';

export class LambdaResponseBuilder {
  static success<T>(data: T, statusCode: number = 200): LambdaResponse {
    return {
      statusCode,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
      body: JSON.stringify(data),
    };
  }

  static error(message: string, statusCode: number = 500, errorCode?: string): LambdaResponse {
    return {
      statusCode,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
      body: JSON.stringify({
        error: message,
        errorCode,
      }),
    };
  }
}
