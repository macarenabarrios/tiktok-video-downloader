import { TikTokDownloader } from './service';
import { ErrorCode } from '../../types/errors';
import { getLambdaConfig } from '../../common/config';
import { appError } from '../../common/app-error';
import { baseLambdaHandler } from '../../common/base-lambda-handler';

/**
 * Handler del Lambda Downloader
 *
 * Este es el entry point que Lambda ejecuta cuando recibe un request de API Gateway
 */
export const handler = async (event: any) =>
  baseLambdaHandler(async () => {
    const body = JSON.parse(event.body || '{}');

    if (!body.url) {
      throw appError(ErrorCode.MISSING_PARAMETER, 'URL es requerida');
    }

    const config = getLambdaConfig();

    const downloader = new TikTokDownloader(
      config.tableName,
      config.videosBucket,
      config.binariesBucket
    );

    return downloader.download(body.url);
  });
