# Despliegue en Render — Portafolio Digital SENA

Este repositorio debe tener **el contenido de esta carpeta en la raíz**: `package.json`, `render.yaml`, `server/`, `migrations/`, etc. No subas una carpeta contenedora adicional.

## 1. Subir a GitHub
1. Crea un repositorio en GitHub.
2. Descomprime este ZIP.
3. Sube el contenido de la carpeta (no la carpeta exterior) a la raíz del repositorio.
4. Comprueba que `package.json` y `render.yaml` se vean directamente en la página principal del repositorio.

## 2. Crear el servicio en Render
1. Entra a https://render.com/ y conecta tu cuenta de GitHub.
2. Selecciona **New + → Blueprint** (o conecta el repositorio como Web Service).
3. Elige el repositorio donde subiste los archivos.
4. Si usas Blueprint, Render leerá `render.yaml`. Si creas Web Service manualmente, configura:
   - Runtime: Node
   - Build Command: `npm ci && npm run build`
   - Start Command: `npm run db:migrate && npm start`
   - Health Check Path: `/api/health`

## 3. Variables obligatorias
En Render → servicio → Environment, agrega los valores reales:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | URL pooled de tu base Neon |
| `DATABASE_URL_UNPOOLED` | URL directa (unpooled) de tu base Neon |
| `AI_API_KEY` | Clave privada del proveedor compatible con API OpenAI |

No compartas ni publiques esas claves. No las pongas en GitHub ni en este ZIP.

Las demás variables del RAG ya tienen valores predeterminados en `render.yaml`:
- `AI_API_BASE_URL=https://api.openai.com/v1`
- `AI_CHAT_MODEL=gpt-4o-mini`
- `AI_EMBEDDING_MODEL=text-embedding-3-small`

Si utilizas otro proveedor compatible, cambia `AI_API_BASE_URL` y los nombres de modelo según ese proveedor. El esquema actual exige embeddings de **1536 dimensiones**.

## 4. Base de datos Neon
1. Usa la misma base Neon para ambas URLs.
2. `DATABASE_URL` debe ser la URL pooled (normalmente incluye `-pooler` en el host).
3. `DATABASE_URL_UNPOOLED` debe ser la URL directa, sin pooler.
4. Verifica que la extensión `vector` (pgvector) esté disponible en tu proyecto Neon.
5. Guarda ambas URLs como variables secretas en Render.

El comando de inicio ejecuta `npm run db:migrate` antes de arrancar el servidor. Las migraciones registradas no se vuelven a aplicar.

## 5. Comprobar el despliegue
Cuando Render termine, abre:

`https://TU-SERVICIO.onrender.com/api/health`

Debe responder `{"status":"ok"}`.

Después prueba:

`https://TU-SERVICIO.onrender.com/api/health/database`

Debe responder con `status: "ok"` si la conexión a Neon está bien.

El RAG queda operativo cuando:
1. `AI_API_KEY` es válida y tiene acceso a los modelos configurados.
2. La migración `005_rag_materials.sql` termina correctamente.
3. Un instructor publica un PDF, DOCX o TXT desde **Portafolio docente → Publicar material**.
4. La indexación termina y un usuario autorizado pregunta sobre ese material.

## Notas importantes
- El Blueprint está configurado como servicio **Free** para facilitar el despliegue. En ese plan Render no ejecuta `preDeployCommand`; por eso las migraciones se ejecutan en `startCommand` antes de iniciar Express.
- El servicio puede tardar en despertar si está inactivo en el plan gratuito.
- No subas `.env`, `.env.local`, contraseñas ni claves privadas a GitHub.
- No se puede garantizar el despliegue hasta introducir tus URLs de Neon y tu clave de IA; esas credenciales son específicas de tu cuenta.
