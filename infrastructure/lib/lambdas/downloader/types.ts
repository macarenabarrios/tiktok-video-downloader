/**
 * Opciones para la descarga de videos
 */
export interface DownloadOptions {
  quality?: string;
  filename?: string;
}

/**
 * Resultado de la operación de descarga
 */
export interface DownloadResult {
  success: boolean;
  filename?: string;
  s3Key?: string;
  s3Url?: string;
  sizeMB?: string;
  videoId?: string;
  error?: string;
  errorCode?: string;
}

/**
 * Video cacheado en la base de datos
 */
export interface CachedVideo {
  pk: `TIKTOK#${string}`;
  videoId: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: number;
  quality: string;
  s3Key: string;
  sizeMB: string;
}
