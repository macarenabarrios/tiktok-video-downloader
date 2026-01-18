export interface LambdaConfig {
  region: string;
  tableName: string;
  videosBucket: string;
  binariesBucket: string;
}

export function getLambdaConfig(): LambdaConfig {
  const region = process.env.AWS_REGION || 'us-east-1';
  const tableName = process.env.DYNAMODB_TABLE_NAME;
  const videosBucket = process.env.VIDEOS_BUCKET;
  const binariesBucket = process.env.BINARIES_BUCKET;

  if (!videosBucket || !binariesBucket || !tableName) {
    throw new Error(
      'Missing required environment variables: VIDEOS_BUCKET, BINARIES_BUCKET, or DYNAMODB_TABLE_NAME'
    );
  }

  return {
    region,
    tableName: tableName,
    videosBucket,
    binariesBucket,
  };
}
