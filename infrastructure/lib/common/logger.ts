export class Logger {
  static info(message: string, metadata?: Record<string, any>): void {
    console.log(
      JSON.stringify({
        level: 'INFO',
        message,
        timestamp: new Date().toISOString(),
        ...metadata,
      })
    );
  }

  static error(
    message: string,
    errorOrMetadata?: Error | Record<string, any>,
    metadata?: Record<string, any>
  ): void {
    const isError = errorOrMetadata instanceof Error;

    console.error(
      JSON.stringify({
        level: 'ERROR',
        message,
        ...(isError
          ? {
              error: errorOrMetadata.message,
              stack: errorOrMetadata.stack,
              ...metadata,
            }
          : {
              ...errorOrMetadata,
            }),
        timestamp: new Date().toISOString(),
      })
    );
  }

  static warn(message: string, metadata?: Record<string, any>): void {
    console.warn(
      JSON.stringify({
        level: 'WARN',
        message,
        timestamp: new Date().toISOString(),
        ...metadata,
      })
    );
  }
}
