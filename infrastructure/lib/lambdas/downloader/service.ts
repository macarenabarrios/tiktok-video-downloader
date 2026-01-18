import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs';
import fetch from 'node-fetch';
import { Readable } from 'stream';
import { GetObjectCommand, HeadObjectCommand, S3 } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  GetCommandInput,
  PutCommand,
} from '@aws-sdk/lib-dynamodb';

import { DownloadOptions, DownloadResult, CachedVideo } from './types';
import { Logger } from '../../common/logger';
import { appError, isAppError } from '../../common/app-error';
import { ErrorCode } from '../../types/errors';

const execPromise = promisify(exec); // Para usar chmod

export class TikTokDownloader {
  private downloadDir: string;
  private ytDlpPath: string;
  private ddbDocClient: DynamoDBDocumentClient;
  private tableName: string;
  private s3: S3;
  private videosBucket: string;
  private binariesBucket: string;
  private static isBinaryCached = false;

  constructor(tableName: string, videosBucket: string, binariesBucket: string) {
    // Lambda: /tmp es la única carpeta writable
    this.downloadDir = '/tmp/downloads';
    this.ytDlpPath = '/tmp/yt-dlp';

    this.videosBucket = videosBucket;
    this.binariesBucket = binariesBucket;
    this.tableName = tableName;

    this.s3 = new S3();

    const dynamoClient = new DynamoDBClient({});
    this.ddbDocClient = DynamoDBDocumentClient.from(dynamoClient);

    this.ensureDownloadDir();
  }

  /**
   * Crea la carpeta de descargas si no existe
   */
  private ensureDownloadDir(): void {
    if (!fs.existsSync(this.downloadDir)) {
      fs.mkdirSync(this.downloadDir, { recursive: true });
      Logger.info('Carpeta de descargas creada', { path: this.downloadDir });
    }
  }

  /**
   * Convierte un stream a Buffer
   */
  private async streamToBuffer(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  /**
   * Descarga el binario yt-dlp desde S3 si no está en cache
   */
  private async ensureYtDlpBinary(): Promise<void> {
    // Verificar si YA está en /tmp (warm container) para no descargarlo de nuevo
    if (fs.existsSync(this.ytDlpPath) && TikTokDownloader.isBinaryCached) {
      Logger.info('Binario yt-dlp en cache');
      return;
    }

    Logger.info('Descargando binario yt-dlp...');

    // NO está en /tmp (cold start) → Descargar de S3 o GitHub
    try {
      // Primero intentar S3 (más rápido)
      await this.downloadBinaryFromS3();
      TikTokDownloader.isBinaryCached = true;
      Logger.info('Binario descargado desde S3');
    } catch (s3Error) {
      Logger.warn('S3 falló, intentando GitHub como fallback', { error: s3Error });

      try {
        // Fallback a GitHub
        await this.downloadBinaryFromGitHub();
        TikTokDownloader.isBinaryCached = true;
        Logger.info('Binario descargado desde GitHub');
      } catch (githubError) {
        throw appError(ErrorCode.DOWNLOAD_FAILED, 'No se pudo descargar yt-dlp', {
          tried: ['s3', 'github'],
          bucket: this.binariesBucket,
          cause: githubError,
        });
      }
    }
  }

  /**
   * Descarga binario desde S3
   */
  private async downloadBinaryFromS3(): Promise<void> {
    const response = await this.s3.getObject({
      Bucket: this.binariesBucket,
      Key: 'yt-dlp/latest/yt-dlp',
    });

    if (!response.Body) {
      throw appError(ErrorCode.BINARY_NOT_FOUND, 'El binario yt-dlp no existe en S3', {
        bucket: this.binariesBucket,
        key: 'yt-dlp/latest/yt-dlp',
      });
    }

    const binaryBuffer = await this.streamToBuffer(response.Body as Readable);
    fs.writeFileSync(this.ytDlpPath, binaryBuffer);
    await execPromise(`chmod +x ${this.ytDlpPath}`);

    const version = response.Metadata?.version || 'unknown';
    Logger.info('Binario de S3 listo', { version });
  }

  /**
   * Descarga binario desde GitHub (fallback)
   */

  private async downloadBinaryFromGitHub(): Promise<void> {
    const url = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';

    Logger.info('Iniciando descarga desde GitHub', { url });

    try {
      const response = await fetch(url, {
        redirect: 'follow', // Seguir redirects automáticamente
        timeout: 30000, // 30 segundos timeout
      });

      if (!response.ok) {
        if (response.status === 404) {
          throw appError(ErrorCode.BINARY_NOT_FOUND, 'El binario yt-dlp no existe en GitHub', {
            url,
            status: response.status,
          });
        }

        if (response.status === 403) {
          throw appError(ErrorCode.TIMEOUT, 'GitHub rate limit alcanzado al descargar yt-dlp', {
            url,
            status: response.status,
          });
        }

        if (response.status >= 500) {
          throw appError(ErrorCode.INTERNAL_ERROR, 'GitHub no disponible al descargar yt-dlp', {
            url,
            status: response.status,
          });
        }

        throw appError(ErrorCode.DOWNLOAD_FAILED, 'Fallo al descargar yt-dlp desde GitHub', {
          url,
          status: response.status,
        });
      }

      Logger.info('Respuesta de GitHub OK, descargando binario');

      const buffer = await response.buffer();

      fs.writeFileSync(this.ytDlpPath, buffer);
      await execPromise(`chmod +x ${this.ytDlpPath}`);

      Logger.info('Binario de GitHub guardado y ejecutable');
    } catch (error) {
      throw appError(ErrorCode.BINARY_NOT_FOUND, 'Fallo al descargar yt-dlp desde GitHub', {
        url,
        cause: error,
      });
    }
  }

  /**
   * Ejecuta yt-dlp usando spawn (más estable que exec)
   */
  private async executeYtDlp(args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      Logger.info('Ejecutando yt-dlp con spawn', { args });

      const child = spawn(this.ytDlpPath, args);
      let stderr = '';

      child.stdout.on('data', (chunk) => {
        const output = chunk.toString().trim();
        if (output) {
          Logger.info('yt-dlp progress', { data: output });
        }
      });

      child.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        stderr += text;
        Logger.warn('yt-dlp stderr', { data: text.trim() });
      });

      child.on('close', (code) => {
        if (code === 0) {
          Logger.info('yt-dlp completado exitosamente');
          resolve();
        } else {
          reject(
            appError(ErrorCode.DOWNLOAD_FAILED, 'yt-dlp falló al descargar el video', {
              exitCode: code,
              stderr,
            })
          );
        }
      });

      child.on('error', reject);
    });
  }

  /**
   * Extrae el ID del video de la URL de TikTok
   */
  private extractVideoId(url: string): string | null {
    const match = url.match(/\/video\/(\d+)/);
    return match ? match[1] : null;
  }

  /**
   * Valida que la URL sea de TikTok
   */
  private isValidTikTokUrl(rawUrl: string): boolean {
    try {
      const url = new URL(rawUrl);
      const host = url.hostname.toLowerCase();

      return host === 'tiktok.com' || host.endsWith('.tiktok.com') || host === 'vm.tiktok.com';
    } catch {
      return false;
    }
  }

  private getVideoDir(videoId: string): string {
    return path.join(this.downloadDir, videoId);
  }

  private ensureVideoDir(videoId: string): string {
    const dir = this.getVideoDir(videoId);

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      Logger.info('Carpeta de video creada', { videoId });
    }

    return dir;
  }

  private buildVideoKey(videoId: string): { pk: string } {
    return {
      pk: `TIKTOK#${videoId}`,
    };
  }

  private async getVideoDB(ddbDocClient: DynamoDBDocumentClient, videoId: string) {
    const key = this.buildVideoKey(videoId);

    const input: GetCommandInput = {
      TableName: this.tableName,
      Key: key,
    };

    const result = await ddbDocClient.send(new GetCommand(input));

    return result.Item as CachedVideo | undefined;
  }

  private async checkVideoExistsInS3(s3Key: string): Promise<boolean> {
    try {
      const headCommand = new HeadObjectCommand({
        Bucket: this.videosBucket,
        Key: s3Key,
      });

      await this.s3.send(headCommand);
      return true;
    } catch (error) {
      return false;
    }
  }

  private async checkVideoExistsInDB(videoId: string): Promise<CachedVideo | null> {
    const video = await this.getVideoDB(this.ddbDocClient, videoId);
    return video || null;
  }

  private async checkVideoExists(videoId: string, s3Key: string): Promise<CachedVideo | null> {
    const videoInDB = await this.checkVideoExistsInDB(videoId);
    if (videoInDB) {
      const existsInS3 = await this.checkVideoExistsInS3(s3Key);
      if (existsInS3) {
        return videoInDB;
      }
    }
    return null;
  }

  private async saveVideoToDB(video: CachedVideo): Promise<void> {
    await this.ddbDocClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: video,
      })
    );
  }

  /**
   * Genera una URL firmada fresca para un video en S3
   */
  private async generateSignedUrl(s3Key: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.videosBucket,
      Key: s3Key,
    });

    return await getSignedUrl(this.s3, command, {
      expiresIn: 3600, // 1 hora
    });
  }

  /**
   * Descarga un video de TikTok y lo sube a S3
   */
  async download(url: string, options: DownloadOptions = {}): Promise<DownloadResult> {
    const startTime = Date.now();

    Logger.info('Iniciando descarga', { url });

    // Validar URL
    if (!this.isValidTikTokUrl(url)) {
      throw appError(ErrorCode.INVALID_URL, 'URL de TikTok inválida', { url });
    }

    const videoId = this.extractVideoId(url);

    // Validar que exista el video
    if (!videoId) {
      throw appError(ErrorCode.VIDEO_NOT_FOUND, 'No se pudo extraer el ID del video de la URL', {
        url,
      });
    }

    try {
      const s3Key = `tiktok/${videoId}/video.mp4`;

      // Verificar si ya existe el video
      const cachedVideo = await this.checkVideoExists(videoId, s3Key);

      if (cachedVideo) {
        Logger.info('Video encontrado en cache', { videoId });

        const freshSignedUrl = await this.generateSignedUrl(cachedVideo.s3Key);

        return {
          success: true,
          filename: path.basename(cachedVideo.s3Key),
          s3Key: cachedVideo.s3Key,
          s3Url: freshSignedUrl,
          sizeMB: cachedVideo.sizeMB,
          videoId: cachedVideo.videoId,
        };
      }

      // Video no existe en cache, proceder a descargar
      Logger.info('Video no encontrado en cache, procediendo a descargar', { videoId });

      // Asegurar que existe el binario
      await this.ensureYtDlpBinary();

      // Crear carpeta para este video
      const videoDir = this.ensureVideoDir(videoId);

      // Configurar descarga
      const config = {
        quality: options.quality || 'best',
        filename: options.filename || 'video_%(id)s.%(ext)s',
      };

      const outputTemplate = path.join(videoDir, config.filename);

      const args = ['-f', config.quality, '-o', outputTemplate, url];

      Logger.info('Ejecutando yt-dlp', { args });

      // Descargar con yt-dlp usando spawn
      await this.executeYtDlp(args);

      // Buscar archivo descargado
      const files = fs.readdirSync(videoDir);
      const downloadedFile = files.find((f) => f.includes('video_'));

      if (!downloadedFile) {
        throw appError(ErrorCode.DOWNLOAD_FAILED, 'Video no encontrado después de la descarga', {
          videoId,
        });
      }

      const filePath = path.join(videoDir, downloadedFile);
      const stats = fs.statSync(filePath);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(2);

      // Verificar límite de tamaño
      if (stats.size > 500 * 1024 * 1024) {
        this.cleanupVideo(videoId);
        throw appError(
          ErrorCode.VIDEO_TOO_LARGE,
          'El video excede el tamaño máximo permitido de 500MB',
          { sizeMB }
        );
      }

      Logger.info('Video descargado', { filename: downloadedFile, sizeMB });

      // Subir a S3
      const fileContent = fs.readFileSync(filePath);

      await this.s3.putObject({
        Bucket: this.videosBucket,
        Key: s3Key,
        Body: fileContent,
        ContentType: 'video/mp4',
        Metadata: {
          originalUrl: url,
          videoId: videoId,
          downloadedAt: new Date().toISOString(),
        },
      });

      Logger.info('Video subido a S3', { s3Key });

      // Generar URL firmada
      const s3Url = await this.generateSignedUrl(s3Key);

      // Guardar en DB
      await this.saveVideoToDB({
        pk: `TIKTOK#${videoId}`,
        videoId: videoId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        expiresAt: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60, // 30 días
        quality: config.quality,
        s3Key: s3Key,
        sizeMB: sizeMB,
      });

      // Limpiar /tmp
      this.cleanupVideo(videoId);

      const duration = Date.now() - startTime;
      Logger.info('Descarga completada', { duration: `${duration}ms` });

      return {
        success: true,
        filename: downloadedFile,
        s3Key,
        s3Url,
        sizeMB,
        videoId: videoId,
      };
    } catch (err) {
      if (isAppError(err)) {
        Logger.warn('AppError en descarga', err);

        return {
          success: false,
          error: err.message,
          errorCode: err.code,
        };
      }

      Logger.error('Error inesperado', err as Error);

      return {
        success: false,
        error: 'Error interno',
        errorCode: ErrorCode.INTERNAL_ERROR,
      };
    }
  }

  /**
   * Limpia archivos temporales en /tmp
   */
  private cleanupVideo(videoId: string): void {
    const dir = this.getVideoDir(videoId);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      Logger.info('Carpeta de video eliminada', { videoId });
    }
  }
}
