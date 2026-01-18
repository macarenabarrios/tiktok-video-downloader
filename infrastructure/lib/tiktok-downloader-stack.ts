import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigateway from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as path from 'path';

export class TikTokDownloaderStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const cacheTable = new dynamodb.Table(this, 'VideosCache', {
      tableName: 'tiktok-videos-cache',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const videosBucket = new s3.Bucket(this, 'VideosBucket', {
      bucketName: `tiktok-videos-${this.account}`,
      lifecycleRules: [
        {
          id: 'delete-old-videos',
          enabled: true,
          expiration: cdk.Duration.days(30),

          prefix: 'tiktok/',
        },
      ],
      // CORS para que el frontend pueda acceder
      cors: [
        {
          allowedMethods: [s3.HttpMethods.GET, s3.HttpMethods.HEAD],
          allowedOrigins: ['*'], // En producción: especificar dominio
          allowedHeaders: ['*'],
        },
      ],

      // Para desarrollo: borrar bucket cuando hagas cdk destroy
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    /**
     * Bucket para binarios (yt-dlp)
     * - Contiene el binario yt-dlp que los Lambdas descargan
     * - Se actualiza automáticamente por Lambda Updater
     */
    const binariesBucket = new s3.Bucket(this, 'BinariesBucket', {
      bucketName: `tiktok-binaries-${this.account}`,

      // Versionado activado (por si algo se rompe, podemos volver atrás)
      versioned: true,

      // Mantener binarios siempre (no borrar con cdk destroy)
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const downloaderLambda = new NodejsFunction(this, 'DownloaderFunction', {
      functionName: 'tiktok-downloader',
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'handler',

      // Ruta al archivo handler.ts
      entry: path.join(__dirname, 'lambdas/downloader/handler.ts'),
      timeout: cdk.Duration.minutes(5),
      memorySize: 1024,
      environment: {
        DYNAMODB_TABLE_NAME: cacheTable.tableName,
        VIDEOS_BUCKET: videosBucket.bucketName,
        BINARIES_BUCKET: binariesBucket.bucketName,
        NODE_OPTIONS: '--enable-source-maps', // Para debugging
      },

      // Bundling: cómo empaquetar el código
      bundling: {
        minify: false, // No minificar (más fácil debug)
        sourceMap: true, // Incluir source maps
        externalModules: [
          'aws-sdk', // Ya está en Lambda
        ],
      },
    });

    cacheTable.grantReadWriteData(downloaderLambda);
    videosBucket.grantReadWrite(downloaderLambda);
    binariesBucket.grantRead(downloaderLambda);

    const api = new apigateway.HttpApi(this, 'TikTokApi', {
      apiName: 'tiktok-downloader-api',
      description: 'API para descargar videos de TikTok',

      // CORS para que el frontend pueda llamar
      corsPreflight: {
        allowOrigins: ['*'], // En producción: tu dominio específico
        allowMethods: [apigateway.CorsHttpMethod.POST, apigateway.CorsHttpMethod.OPTIONS],
        allowHeaders: ['Content-Type', 'Authorization'],
      },
    });

    api.addRoutes({
      path: '/download',
      methods: [apigateway.HttpMethod.POST],
      integration: new HttpLambdaIntegration('DownloadIntegration', downloaderLambda),
    });

    new cdk.CfnOutput(this, 'ApiUrl', {
      value: api.url || 'No URL',
      description: 'URL del API Gateway',
      exportName: 'TikTokApiUrl',
    });

    new cdk.CfnOutput(this, 'VideosBucketName', {
      value: videosBucket.bucketName,
      description: 'Bucket donde se guardan los videos',
    });

    new cdk.CfnOutput(this, 'BinariesBucketName', {
      value: binariesBucket.bucketName,
      description: 'Bucket donde está el binario yt-dlp',
    });

    new cdk.CfnOutput(this, 'DownloaderFunctionName', {
      value: downloaderLambda.functionName,
      description: 'Nombre de la función Lambda downloader',
    });
  }
}
