# Arquitectura - TikTok Video Downloader

## Decisiones de diseño

### 1. ¿Por qué Serverless (Lambda) y no EC2?

**Decisión**: AWS Lambda
**Razón**: 
- Costo: ~$0.43/mes vs $8.35/mes (20x más barato)
- Escalabilidad automática: 0 a 1000 usuarios sin configuración
- Zero mantenimiento: AWS actualiza el runtime
- Seguridad: Cada ejecución es aislada

**Trade-off aceptado**: Cold start de ~2-3 segundos la primera vez

---

### 2. ¿Por qué un solo Stack y no múltiples?

**Decisión**: Un solo CloudFormation Stack
**Razón**:
- Proyecto pequeño (~5 recursos principales)
- Deploy más simple: un solo comando
- Menos complejidad para aprender CDK

---

### 3. ¿Por qué descargar yt-dlp en runtime y no usar Layer?

**Decisión**: Lambda descarga binario de S3 en cold start
**Razón**:
- Actualización automática sin redeploy
- Sistema de actualización con EventBridge + SQS
- Siempre usa última versión disponible

**Trade-off aceptado**: Cold start +500ms

---

### 4. ¿Por qué S3 + CloudFront y no Amplify/Vercel?

**Decisión**: S3 estático + CloudFront
**Razón**:
- Costo: Prácticamente $0
- Aprendizaje de fundamentos AWS
- Control total sobre configuración

---

## Diagrama de flujo
```
Usuario
  ↓ (ingresa URL TikTok)
Frontend (S3 + CloudFront)
  ↓ (POST /download)
API Gateway
  ↓
Lambda Downloader
  ↓ (descarga yt-dlp de S3)
  ↓ (ejecuta yt-dlp)
  ↓ (sube video a S3)
S3 Videos
  ↓ (devuelve URL firmada)
Usuario recibe link de descarga
```

### Sistema de actualización automática:
```
EventBridge (cada 6 horas)
  ↓
Lambda Checker
  ↓ (compara versión GitHub vs S3)
  ↓ (si hay nueva versión)
SQS Queue
  ↓
Lambda Updater
  ↓ (descarga de GitHub)
  ↓ (sube a S3)
S3 Binarios (actualizado)
```