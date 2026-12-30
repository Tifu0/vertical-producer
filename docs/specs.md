# Especificación técnica · Vertical Studio v1

Estado: propuesta del 30-12-2026, pendiente de tu revisión. Investigación de partida: [RESEARCH_REPORT.md](RESEARCH_REPORT.md). Cuando este documento y el informe se contradicen, manda este documento.

**Qué va aquí:** solo lo que no se entiende leyendo el código: decisiones, motivos, reglas de las plataformas y lo que ocurre cuando algo falla. Los campos, tipos, tablas y transiciones están en [`packages/contracts`](../packages/contracts) y no se repiten. Si una sección pasa a ser evidente en el código, se borra en la misma PR.

## 1. Decisiones que condicionan todo lo demás

| #   | Decisión                                                                                                                                                         | Motivo                                                                                                                                                                                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Coste adicional 0 €.** Solo se pagan las suscripciones de IA.                                                                                                  | Decisión de Germán. Descarta la API de X, ElevenLabs, Replicate, el VPS, Workers Paid y los puentes de pago.                                                                                                                                                                                                                                                     |
| D2  | **X se publica desde tu navegador.** `vs` prepara el MP4 y el texto; el agente los sube y publica contigo delante (§7.6). Germán acepta el riesgo de suspensión. | Cada post por API cuesta [0,015 $ y no hay nivel gratuito](https://docs.x.com/x-api/getting-started/pricing.md).                                                                                                                                                                                                                                                 |
| D3  | **TikTok usa Inbox con una app en Sandbox**; si no funciona, el agente lo sube desde tu navegador (§7.6).                                                        | Las [normas de revisión](https://developers.tiktok.com/doc/app-review-guidelines) rechazan apps «for private or personal use», así que no contamos con la aprobación. El [Sandbox](https://developers.tiktok.com/docs/en/add-a-sandbox) admite hasta 10 cuentas propias sin revisión. **Sin verificar:** que Sandbox entregue borradores de Inbox (tarea S4-01). |
| D4  | **YouTube se sube siempre desde el PC** con `status.publishAt`.                                                                                                  | Google ejecuta la programación. No gasta nube.                                                                                                                                                                                                                                                                                                                   |
| D5  | **Instagram y TikTok salen de la nube**: ambos descargan el vídeo desde una URL, sin streaming binario en Workers.                                               | [`PULL_FROM_URL` en Inbox](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) y `video_url` en Instagram.                                                                                                                                                                                                                             |
| D6  | **Subdominio gratuito `*.workers.dev`.** El Worker sirve los MP4 de R2.                                                                                          | No hay dominio propio.                                                                                                                                                                                                                                                                                                                                           |
| D7  | **Si la nube falla, publica el PC** con el mismo código y el mismo bloqueo.                                                                                      | Decisión de Germán. Ver §7.4.                                                                                                                                                                                                                                                                                                                                    |
| D8  | **GSAP prohibido.** Animación con CSS, WAAPI, Anime.js (MIT) y lottie-web (MIT).                                                                                 | Su [licencia](https://gsap.com/community/standard-license/) no es MIT/Apache/BSD. Excepción posible con el proceso de `AGENTS.md`.                                                                                                                                                                                                                               |
| D9  | **La etiqueta de IA se decide por plataforma y por criterio**, no por haber usado IA.                                                                            | Decisión de Germán. Ver §6.                                                                                                                                                                                                                                                                                                                                      |
| D10 | **Batches en español; la ganadora se localiza al inglés** y se publica en la cuenta inglesa.                                                                     | Decisión de Germán: reutilizar cada generación.                                                                                                                                                                                                                                                                                                                  |
| D11 | **Voz sintética de catálogo en v1.** La clonación de la voz de Germán queda para después.                                                                        | Decisión de Germán.                                                                                                                                                                                                                                                                                                                                              |
| D12 | **Windows nativo primero.** WSL2 solo para lo que no funcione en Windows. Docker no es necesario en v1.                                                          | FFmpeg, NVENC, Playwright y los agentes ya funcionan en Windows. Con 16 GB de RAM y 60 GB libres, Docker resta recursos.                                                                                                                                                                                                                                         |

### Correcciones al informe

| El informe propone                      | Aquí                                     | Motivo                                                                                                                                                                                |
| --------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kokoro-onnx` como TTS de respaldo      | Prohibido                                | La versión 0.7.0 depende de `phonemizer` (GPL-3.0) y `espeakng-loader`.                                                                                                               |
| Adaptar `reframe_v2.py` de OpenShorts   | Solo como referencia de ideas            | Su `requirements.txt` instala `ultralytics` (YOLO), que es AGPL-3.0. La carpeta `cloud/` tiene otra licencia.                                                                         |
| `sns-auto-uploader` como referencia MIT | Descartado                               | No hemos encontrado archivo `LICENSE` en el repositorio.                                                                                                                              |
| `pycaps` para subtítulos                | Fuera de v1                              | HyperFrames ya renderiza subtítulos con CSS, y mantener dos motores duplica trabajo. Si se retoma: instalar desde GitHub por SHA, porque el `pycaps` de PyPI es **otro paquete**.     |
| WhisperX                                | `faster-whisper` 1.2.1                   | Ya está instalado en el PC y devuelve tiempos por palabra. Necesita `av<19`.                                                                                                          |
| LR-ASD desde el primer día              | Tarea condicional (S2-08)                | Solo aporta con varios hablantes. Las grabaciones del canal son de una persona con pantalla y cámara.                                                                                 |
| Loudnorm de una pasada, H.264 nivel 4.1 | Dos pasadas, nivel 4.2, sin _edit lists_ | Instagram [exige MP4 sin _edit lists_](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media) y 1080×1920 a 60 fps supera el nivel 4.1. |
| Docker para HyperFrames                 | Render local                             | D12.                                                                                                                                                                                  |
| Wan 2.2, MuseTalk                       | Fuera de v1                              | No caben en 4 GB de VRAM.                                                                                                                                                             |

### Hardware de referencia

Windows 11 Home, Ryzen 5 7535HS (6 núcleos), 16 GB de RAM, RTX 3050 Laptop con **4 GB de VRAM**, 60 GB libres en disco. De ahí salen dos invariantes:

- **Un solo trabajo pesado a la vez** (ASR, TTS, música o render), con un bloqueo de proceso único.
- **Tope de 40 GB** para `workspace/` y modelos. `vs doctor` avisa a partir de 32 GB y los comandos pesados se niegan a arrancar con menos de 10 GB libres en disco.

## 2. Los cuatro planos

```mermaid
flowchart LR
  G[Germán] --> A[Agente: Claude Code / Antigravity / Codex]
  A -->|propone JSON| V[CLI vs: valida y ejecuta]
  V --> F[Fábrica local: ASR, TTS, HyperFrames, FFmpeg, QA]
  F --> H[Revisión: batch_compare.html + FrameJam]
  H -->|pines| A
  H -->|aprobación| P[Publicador]
  P --> YT[YouTube: desde el PC]
  P --> C[Cloudflare: Worker + D1 + R2]
  C --> IG[Instagram]
  C --> TT[TikTok Inbox]
  P --> M[X: navegador de Germán]
```

1. **Dirección.** El agente escribe JSON y ejecuta `vs`. Nunca llama a FFmpeg, a las API sociales ni a la base de datos directamente. `vs` no invoca LLM: es determinista. Así no hay sesiones de suscripción automatizadas fuera de una sesión tuya.
2. **Fábrica local.** Convierte un `VariantManifest` válido en un MP4 y un `QAReport`.
3. **Revisión humana.** Tres variantes, pines y aprobación.
4. **Publicación.** Un solo paquete TypeScript, `packages/publisher`, que corre en el Worker y en el PC.

### Dónde vive cada dato

| Base                                 | Tablas                                                   | Quién escribe                     |
| ------------------------------------ | -------------------------------------------------------- | --------------------------------- |
| SQLite local (`workspace/studio.db`) | `profiles`, `campaigns`, `content_batches`, `variants`   | `vs`                              |
| Cloudflare D1                        | `social_accounts`, `publish_jobs`, `analytics_snapshots` | `vs` (al encolar) y el publicador |

Cada tabla tiene un único dueño y no se replica. `publish_jobs.variant_id` apunta a la base local sin clave foránea; el payload es autosuficiente, así que el Worker nunca necesita la base local.

## 3. Flujos

### 3.1 Modo A · `source_clip`

1. `vs ingest <ruta|url> --rights own|licensed|permission`. Sin `--rights` no hay ingesta. Una ruta local se lee en modo solo lectura. Una URL se descarga con `yt-dlp` y se cachea por hash.
2. `faster-whisper` produce `transcript.json` con tiempos por palabra. Vídeos de más de 30 min: trozos de 1200 s con 60 s de solape y deduplicación si coinciden en más del 50 %.
3. PySceneDetect marca los cambios de plano. YuNet (OpenCV, MIT) localiza la cara a 2 fps.
4. El agente lee **solo la transcripción** y propone tres tramos con enfoques distintos. Si un corte es ambiguo, pide `vs sheet --at 12.5`, que devuelve una hoja de contacto PNG.
5. `vs render` recorta, reencuadra y añade subtítulos.

Disposiciones (`layout`): `face_track`, `split_v` (dos zonas apiladas), `screen_over_cam` (pantalla arriba, cámara abajo) y `blur_fit`. Para grabaciones duales de 3840×1080 el origen de cada zona se fija con `crop`, sin detección.

### 3.2 Modo B · `zero_source`

1. `vs inspect <repo|url>` extrae hechos con código determinista a `product_facts.json`: nombre, descripción, colores, tipografías, capturas y textos visibles. Todo queda marcado como no confiable.
2. `vs capture` graba la app con Playwright a 390×844 con `deviceScaleFactor: 3`, solo en URL permitidas en el brief y con datos de demostración.
3. El agente elige arquetipo y escribe tres manifiestos. Cada afirmación sobre el producto debe citar una entrada de `allowed_claims`.
4. TTS, música del banco local, SFX CC0 y render.

### 3.3 Diferencia mínima entre variantes

Las tres variantes de un batch deben diferir en `hook_strategy`, y al menos dos deben diferir en `visual_archetype` (Modo B) o en el tramo de origen (Modo A). `vs batch validate` lo comprueba.

### 3.4 Revisión

1. `vs review <batch>` ejecuta el QA, genera `batch_compare.html` (tres columnas, sin servidor ni recursos externos) y devuelve las rutas de los MP4.
2. El agente abre cada variante con `open_review({ title, videoPath })` y espera con `wait_for_feedback({ reviewId })`. Esa llamada devuelve `pending` a los ~50 s; se repite hasta 12 veces y luego se para.
3. El agente traduce los pines a un `ReviewPatch`. Un comentario que no sabe traducir va a `unresolved` y te lo pregunta; no lo inventa.
4. `vs patch` aplica el parche, renderiza solo las escenas afectadas, vuelve a unir y pasa el QA completo. Después, `add_version({ reviewId, videoPath, note })`.
5. `vs approve <variante>` pide tu confirmación (§6 de `SECURITY_AND_COMPLIANCE.md`).

### 3.5 Localización al inglés

Al aprobar la ganadora, `vs localize <variante> --to en` crea una variante derivada:

| Origen | Qué cambia en la versión inglesa                                                                     |
| ------ | ---------------------------------------------------------------------------------------------------- |
| Modo B | Textos en pantalla, voz inglesa y copys. La duración de cada escena se recalcula con el nuevo audio. |
| Modo A | Subtítulos y copys en inglés; **se conserva el audio original en español**. Sin doblaje en v1.       |

La derivada pasa el QA completo y se encola sin otra aprobación, tal como pidió Germán. Solo se genera si existe una cuenta activa con `locale = 'en'`, para no gastar cuota en algo impublicable. `--hold` la deja en espera si quieres verla antes. Nunca se sube el mismo MP4 a dos cuentas de la misma plataforma.

## 4. Contratos

La fuente es Zod. `S1-02` genera los JSON Schema con los que valida Python. Las reglas que cruzan campos solo existen en Zod, así que **todo JSON pasa por `vs` antes de llegar a Python**.

| Contrato          | Archivo                                                | Lo que no es evidente                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CampaignBrief`   | [`brief.ts`](../packages/contracts/src/brief.ts)       | Una promoción exige `allowed_claims`: es lo que impide que el agente invente ventajas de un producto.                                                                                     |
| `VariantManifest` | [`manifest.ts`](../packages/contracts/src/manifest.ts) | Las escenas `clip` conservan su audio original y por eso llevan `tts_spoken_text: null`. En el resto, el texto hablado no admite cifras, porque los modelos de voz fallan al leer fechas. |
| `QAReport`        | [`qa.ts`](../packages/contracts/src/qa.ts)             | Deben constar los 21 controles. Un control que no se ha ejecutado es un informe no válido, no un aprobado.                                                                                |
| `ReviewPatch`     | [`patch.ts`](../packages/contracts/src/patch.ts)       | Lista cerrada de campos editables. Un comentario nunca puede cambiar la etiqueta de IA, los identificadores ni el volumen.                                                                |
| `PublishJob`      | [`publish.ts`](../packages/contracts/src/publish.ts)   | El payload es autosuficiente. La clave de idempotencia no incluye la hora: reprogramar no permite publicar dos veces.                                                                     |

## 5. Bases de datos

Migraciones en [`packages/contracts/migrations`](../packages/contracts/migrations), una carpeta por base. Las fechas son texto ISO-8601 en UTC y los JSON se validan con Zod antes de escribir. Una versión de una variante nunca se sobrescribe: se inserta la siguiente, para que la v2 pueda aprender también de lo descartado.

## 6. Etiquetado de IA

Se registran siempre los **hechos** (`ai_facts`) y `decideDisclosure` deduce la etiqueta de cada plataforma. Puedes añadir una etiqueta a mano; el contrato impide quitar una obligatoria.

| Hecho                             | YouTube | Instagram | TikTok |  X  | Aviso visible UE |
| --------------------------------- | :-----: | :-------: | :----: | :-: | :--------------: |
| Guion, títulos o copys            |    –    |     –     |   –    |  –  |        –         |
| Gráficos o animación no realistas |    –    |     –     |   –    |  –  |        –         |
| Música instrumental de fondo      |    –    |     –     |   –    |  –  |        –         |
| Música generada como protagonista |   Sí    |     –     |   –    |  –  |        –         |
| Canción con voz generada          |    –    |    Sí     |   Sí   |  –  |        –         |
| **Locución TTS genérica**         |    –    |  **Sí**   | **Sí** |  –  |        –         |
| Clon de tu propia voz             |    –    |    Sí     |   Sí   |  –  |        Sí        |
| Escena realista que no ocurrió    |   Sí    |    Sí     |   Sí   | Sí  |        Sí        |
| Hecho o lugar real alterado       |   Sí    |    Sí     |   Sí   | Sí  |        Sí        |
| Persona real alterada             |   Sí    |    Sí     |   Sí   | Sí  |        Sí        |

De dónde sale cada columna:

- **[YouTube](https://support.google.com/youtube/answer/14328491?hl=en):** pide declarar personas reales manipuladas, hechos o lugares alterados, escenas realistas que no ocurrieron y música como foco principal. Exime guiones, títulos, subtítulos, animación no realista y el clon de la propia voz. **No menciona la locución TTS genérica**; la dejamos sin etiqueta porque no encaja en ningún supuesto.
- **[Instagram](https://help.instagram.com/761121959519495):** pide etiquetar vídeo fotorrealista o audio que suene realista, y pone como ejemplo un reel con «a realistic AI voiceover».
- **[TikTok](https://support.tiktok.com/en/using-tiktok/creating-videos/ai-generated-content):** pide etiquetar todo contenido de IA con imágenes, audio o vídeo realistas.
- **X:** no hemos encontrado una norma general. La exigencia localizada afecta a [vídeos de conflictos armados](https://www.engadget.com/social-media/x-to-require-ai-labels-on-armed-conflict-videos-from-paid-creators-citing-times-of-war-183631400.html). Aplicamos un criterio prudente.
- **[AI Act, art. 50(4)](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50):** obliga a avisar de los _deepfakes_, que según la [Comisión](https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act) se parecen a algo existente y pasarían por auténticos. Interpretamos que una voz genérica no lo es; la Comisión no lo aclara expresamente. Esto no es asesoramiento legal.

Las filas de música en Instagram y TikTok también son interpretación nuestra. Los criterios se revisan cada trimestre (tarea recurrente de `IMPLEMENTATION_PLAN.md`).

| Plataforma   | Cómo se aplica                                                                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YouTube      | `status.containsSyntheticMedia` = `disclosure.youtube`                                                                                                                                                                    |
| Instagram    | `is_ai_generated` = `disclosure.instagram` al crear el contenedor ([disponible desde junio de 2026](https://developers.facebook.com/documentation/instagram-platform/changelog))                                          |
| TikTok Inbox | La [referencia del endpoint](https://developers.tiktok.com/doc/content-posting-api-reference-upload-video) no incluye `is_aigc`. El aviso de publicación te pide activar «Contenido generado por IA» en **Más opciones**. |
| X            | Casilla en la lista de publicación asistida.                                                                                                                                                                              |
| Aviso UE     | Texto visible en el vídeo desde el primer segundo, además de la etiqueta nativa.                                                                                                                                          |

## 7. Máquinas de estado

Las transiciones están en [`states.ts`](../packages/contracts/src/states.ts) como datos. Cualquier otra lanza un error. Aquí solo se explican las condiciones que la tabla no expresa.

### 7.1 Batches y variantes

- `generating → in_review`: exactamente tres variantes en `ready_review`. Si una falla el QA dos veces, el agente para y te lo dice.
- `in_review → approved`: la ganadora pasa a `winner` y las otras a `rejected` en la misma transacción.
- `ready_review → superseded`: al aplicar un parche se inserta la versión N+1. Las versiones no se sobrescriben.
- `draft → winner` solo vale para una derivada con su original en `winner` y QA aprobado. `vs` comprueba esa condición; la tabla de transiciones no puede expresarla.

### 7.2 Trabajos de publicación

| Plataforma | Recorrido                                                                                                                                     |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| YouTube    | `queued → preparing` (abre la subida reanudable y guarda la sesión) `→ processing` (sube) `→ published` (subido como privado con `publishAt`) |
| Instagram  | `queued → preparing` (crea el contenedor 20 min antes) `→ processing` (espera `FINISHED`) `→ publishing` (a la hora exacta) `→ published`     |
| TikTok     | `queued → preparing → processing → inbox_sent`. Pasa a `published` con `vs publish done <job>`                                                |
| X          | `queued → manual_pending → published` con `vs publish done <job> --url …`                                                                     |

En YouTube, `published_at` es la hora programada y `vs publish sync` confirma después que el vídeo es público.

**Reclamar un trabajo** es una única sentencia SQL ([`queue.ts`](../packages/contracts/src/queue.ts)). Si no devuelve fila, otro ejecutor lo tiene.

El cron del Worker corre cada minuto y avanza **un paso de un trabajo** por ejecución, para respetar los 10 ms de CPU del plan gratuito. La [espera de red no cuenta como CPU](https://developers.cloudflare.com/workers/platform/limits).

### 7.3 Errores

| Clase       | Ejemplos                                           | Respuesta                                                                       |
| ----------- | -------------------------------------------------- | ------------------------------------------------------------------------------- |
| `transient` | 429, 5xx, red caída antes de enviar                | Reintento con `backoffMs`, respetando `Retry-After`. Tras 6 intentos, `failed`. |
| `auth`      | `invalid_grant`, token revocado                    | Cuenta a `needs_reauth`. Sus trabajos no consumen intentos y esperan.           |
| `permanent` | Vídeo rechazado, permiso ausente                   | `failed` sin reintento.                                                         |
| `ambiguous` | Se envió la orden de publicar y no llegó respuesta | `needs_check`. **Nunca se reintenta a ciegas.**                                 |

Para salir de `needs_check` se consulta la plataforma: el `status_code` del contenedor en Instagram, el estado del `publish_id` en TikTok y la sesión reanudable en YouTube. Si no se puede confirmar, decides tú. Preferimos un vídeo sin publicar a uno duplicado.

Límites que se comprueban antes de reclamar: 50 publicaciones de Instagram en 24 h (la documentación cita 50 y 100; usamos el menor) y 5 borradores pendientes en TikTok.

### 7.4 Respaldo local

`vs publish run --local` ejecuta los mismos adaptadores en el PC contra la misma D1, por su API REST.

| Qué falla                  | Qué ocurre                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| El Worker                  | El PC cambia `executor` a `local` y reclama con el mismo bloqueo. Sin riesgo de duplicado.                                 |
| R2, o no quieres activarlo | TikTok pasa a `FILE_UPLOAD` desde el PC. Instagram recibe el vídeo por un túnel temporal de `cloudflared` o pasa a manual. |
| D1                         | No se tocan los tokens rotativos. YouTube espera e Instagram y TikTok pasan a paquete asistido.                            |
| El PC está apagado         | Instagram y TikTok siguen. YouTube ya está programado en Google.                                                           |

### 7.5 Tokens OAuth

Cifrado AES-256-GCM con WebCrypto. Formato `v1.<iv>.<datos>`, con `account_id|campo` como datos autenticados, para que un token no se pueda mover a otra fila.

Renovación:

1. Obtener `refresh_lease_until` con una actualización condicionada a `token_version`. Si no hay fila, esperar y releer.
2. Llamar a la plataforma.
3. En **una sola sentencia**: `prev_refresh_token_enc = refresh_token_enc`, nuevos tokens, `token_version + 1`, bloqueo liberado.
4. Si el proceso muere entre 2 y 3, se prueba el token actual, luego el anterior y, si ambos fallan, `needs_reauth`.

| Plataforma | Cuándo renovar                                                                | Permisos solicitados desde v1                                                                          |
| ---------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| YouTube    | Al usarlo. App OAuth en _Production_, porque en _Testing_ caduca a los 7 días | `youtube.upload`, `youtube.readonly`, `yt-analytics.readonly`                                          |
| Instagram  | Quedan menos de 14 días de los 60                                             | `instagram_business_basic`, `instagram_business_content_publish`, `instagram_business_manage_insights` |
| TikTok     | Quedan menos de 2 h, según `expires_in`                                       | `user.info.basic`, `video.upload`; además `video.list` y `user.info.stats` si Sandbox los concede      |

### 7.6 Subida con el navegador

Es el recurso cuando no hay API gratuita o su fricción es excesiva. Lo hace el agente en una sesión contigo, con tu Chrome y tu sesión iniciada, siguiendo la skill `/publicar`. No hay código, bots, proxies ni navegadores camuflados. El trabajo sigue siendo `manual_pending` y se cierra con `vs publish done`.

| Red                | ¿Se usa?                 | Motivo                                                                                                                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YouTube, Instagram | No hace falta            | La API oficial es gratuita.                                                                                                                                                                                                                                                                                                                               |
| TikTok             | **Sí, si Sandbox falla** | Sus [normas de la comunidad](https://www.tiktok.com/community-guidelines/integrity-authenticity/) citan la automatización para operar cuentas en masa, difundir contenido comercial a gran volumen, inflar la interacción o eludir sanciones. No mencionan subir un vídeo propio. No hemos podido leer sus condiciones de servicio, así que queda riesgo. |
| X                  | **Sí, riesgo aceptado**  | Sus [reglas](https://help.x.com/en/rules-and-policies/x-automation) prohíben automatizar la web sin la API y avisan de «permanent suspension». Germán lo aceptó el 30-12-2026. Ante cualquier aviso de X se deja de usar esta vía y publica él a mano.                                                                                                    |

Límites: una pieza cada vez, contigo delante y con tu confirmación antes de pulsar publicar. Si aparece un captcha, una verificación o un aviso de la plataforma, el agente para y te lo deja a ti. No intenta resolverlo.

## 8. Render y audio

### 8.1 Composición

- HyperFrames fijado en `0.10.82`, con `HYPERFRAMES_NO_TELEMETRY=1`. Solo se usan `lint`, `check`, `preview`, `snapshot` y `render`. Prohibidos `publish`, `share`, `cloud`, `add` y las funciones propias de TTS y música: `hyperframes doctor` propone Kokoro y MusicGen, que están en la lista negra.
- Las composiciones llevan `data-no-timeline` en la raíz y animan con CSS, WAAPI o Anime.js. **Comprobado:** una composición así pasa `lint` sin avisos y renderiza sus 60 fotogramas en 1080×1920.
- El paquete npm trae copias de GSAP en su carpeta `vendor`. Nosotros no las cargamos; un test bloquea cualquier petición o referencia a GSAP durante el render.
- Se renderiza por escena, con caché por hash de escena + plantilla + recursos + versión de HyperFrames. Así un parche solo repite lo que cambia.
- Fuentes locales con licencia OFL, autorizadas de forma expresa en la política de licencias. Sin peticiones de red durante el render: HyperFrames descarga por su cuenta las URL que encuentra en el proyecto, así que los textos viajan escapados en `data.js` y la página lleva una CSP que solo admite su servidor local.
- El tamaño del texto se ajusta después de cargar la fuente. `window.__hf.buildReady` retiene la captura hasta entonces.

### 8.2 Zona segura

Lienzo de 1080×1920. Margen superior 269 px, inferior 672, izquierdo 65 y derecho 120. Queda un área útil de 895×979 px. El margen derecho sube de 65 a 120 px respecto al informe porque es el que ya usas en tu canal.

Todo texto, logotipo o dato lleva `data-safe`. El QA mide con Playwright la caja de cada elemento `data-safe` cada 0,25 s y falla si sale del área. El vídeo y los fondos sí pueden ocupar todo el lienzo.

### 8.3 Reglas creativas de partida

Vienen de lo aprendido en tu canal y son ajustables por perfil: gancho hablado y visible en 0–1 s, prueba o dato entre los segundos 3 y 8, un cambio visual cada 4 s como máximo, subtítulos de 3–5 palabras en dos líneas y una sola llamada a la acción.

### 8.4 Voz

- Motor: ZONOS3-Mini con su servidor ggml en la CPU, solo en `127.0.0.1`. Medido en el PC de referencia: 0,53 s de cómputo por segundo de audio, 2 GB de RAM y 2,5 % de palabras erróneas en español (0,9 % en inglés). Con la gráfica gana poco y la ocupa. Instalación en [tools/zonos3](../tools/zonos3/README.md).
- Qwen3-TTS 0.6B queda descartado: 3,57 s por segundo de audio con la gráfica, con frases por encima del límite de 4 s, y sus dependencias necesitarían excepciones de licencia.
- Las voces son provisionales. Germán puede acabar grabando la suya o usando un clon propio. El motor se cambia con otro `TtsEngine`; una grabación entra como WAV y usa la misma transcripción para obtener los tiempos.
- **Sin aclarar:** el catálogo de ZONOS3-Mini no dice quién grabó las voces ni con qué permiso.
- El normalizador convierte fechas, importes, porcentajes, siglas y versiones a palabras en ambos idiomas. El contrato rechaza cualquier cifra en `tts_spoken_text`.
- Cada toma se vuelve a transcribir y se compara con el texto. Más de un 10 % de palabras distintas: otra toma, con un máximo de tres. A la tercera, error: no se publica una locución que no dice el guion.
- La transcripción usa faster-whisper sin PyAV, porque su paquete incluye x264 y x265 (GPL). El audio lo descodifica el FFmpeg del sistema.

### 8.5 Música y efectos

- ACE-Step 1.5 (MIT) solo genera el **banco**, nunca dentro de un batch. Se usa [acestep.cpp](../tools/acestep/README.md) con Vulkan, porque PyTorch con CUDA incluye bibliotecas propietarias. Medido en el PC de referencia: de 21 a 30 s por pista de 60 s y 2,5 GB de memoria gráfica.
- **Cada usuario tiene su propio banco**, en `workspace/music` y fuera de Git, con su propio `licenses.json`. No hay copia de seguridad y la CI no puede comprobarlas: lo hace el QA de cada vídeo.
- **Entrada en el banco:** el usuario escucha las pistas y `vs vault add` comprueba lo medible: duración, silencio final, volumen y voz hablada.
- **Detectar voz no es fiable del todo.** Whisper inventa texto sobre la música, así que solo cuenta el que oye con confianza. Se midió con voz hablada; los coros y tarareos dependen de la escucha.
- Cada recurso de `assets/` tiene su entrada en `assets/licenses.json`: origen, licencia, hash y fecha. Sin entrada, el QA falla.
- Que la música sea original reduce el riesgo de reclamaciones de Content ID, pero no lo elimina.
- _Ducking_ con `sidechaincompress`, micro-fades de 30 ms en cada corte. Antes de mezclar, la voz se lleva a -16 LUFS y la música a -24, y la voz le quita unos 10 dB más. Así el equilibrio no depende de cómo venga cada archivo.
- La duración de cada escena la fija el manifiesto. Si la locución no cabe, `vs render` falla antes de renderizar y dice qué `duration_sec` necesita cada escena.
- Los subtítulos salen de `caption_text` y la transcripción solo aporta los tiempos.

### 8.6 Máster

Dos pasadas. La primera mide; la segunda normaliza con esos valores:

```bash
ffmpeg -i mix.mp4 -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null -

ffmpeg -y -i mix.mp4 \
  -vf "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p" \
  -c:v libx264 -profile:v high -level:v 4.2 -crf 18 -maxrate 14M -bufsize 28M -g 60 -bf 0 -flags +cgop \
  -c:a aac -b:a 128k -ar 48000 -ac 2 \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=$I:measured_TP=$TP:measured_LRA=$LRA:measured_thresh=$TH:offset=$OFF:linear=true" \
  -use_editlist 0 -movflags +faststart master.mp4
```

**Comprobado** con FFmpeg 6.1 y una señal de prueba: -16,0 LUFS, `moov` antes de `mdat` y cero _edit lists_. Repetido en el PC con FFmpeg 9.1. NVENC se usa solo en borradores; el máster sale siempre de `libx264`.

`-bf 0` es necesario: sin _edit lists_, los fotogramas B retrasan el vídeo 67 ms respecto al audio a 30 fps.

The first frame lasts 21 ms longer, to match the AAC encoder delay that an edit list would hide. That is why a 30 fps master reads as 29.97 fps on short videos; sound and image stay in sync.

### 8.7 Umbrales del QA

| Control         | Falla si                                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Formato         | No es 1080×1920, H.264 High, `yuv420p`, AAC de 48 kHz o 23–60 fps                                                            |
| Duración y peso | Fuera de 3–180 s, o ≥ 300 MB                                                                                                 |
| Contenedor      | `moov` después de `mdat`, o hay algún `elst`                                                                                 |
| Sonoridad       | Fuera de -16 ± 1 LUFS, o pico real > -1,0 dBTP                                                                               |
| Negro           | ≥ 0,3 s seguidos                                                                                                             |
| Congelado       | ≥ 2,5 s, salvo escena con `template_vars.allow_static`                                                                       |
| Silencio        | ≥ 1,2 s por debajo de -45 dB; aviso desde 0,7 s                                                                              |
| Contenido       | Elemento fuera de zona segura, palabra prohibida, afirmación sin respaldo, recurso sin licencia o etiqueta de IA incoherente |

- Las palabras prohibidas y las afirmaciones permitidas salen del brief. Sin él, el control de palabras queda en aviso y cualquier afirmación citada falla.
- La música y los efectos solo pueden salir de `assets/`. Las capturas de `workspace/` las cubren los derechos declarados en el brief.
- Un manifiesto con campos que faltan o sobran no genera informe: el comando falla y dice cuáles.

## 9. Worker en la nube

| Ruta                               | Función                                                                            |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| `GET /`, `/privacy`, `/terms`      | Páginas públicas que piden las plataformas                                         |
| `GET\|HEAD /m/<token>.mp4`         | Sirve el MP4 desde R2 con `Range`, sin redirecciones y con `X-Robots-Tag: noindex` |
| `GET /oauth/<plataforma>/callback` | Recibe el código, valida `state` y PKCE, cifra y guarda los tokens                 |
| `scheduled()` cada minuto          | Avanza un paso de la cola                                                          |
| `scheduled()` cada día             | Renueva tokens y borra de R2 lo ya publicado                                       |

No existe ninguna ruta pública para encolar ni para leer trabajos. `vs` escribe en D1 y R2 con un token de Cloudflare limitado a esos dos recursos.

**R2 en 0 €:** el nivel gratuito son [10 GB al mes](https://developers.cloudflare.com/r2/pricing/), pero activarlo [suele exigir una tarjeta o PayPal](https://dev.to/yeagoo/cloudflare-r2-hands-on-guide-set-up-free-10gb-storage-zero-egress-object-storage-and-325n) y el exceso se factura. Por eso `vs` se niega a subir si el total superaría 5 GB, el Worker borra cada vídeo 24 h después de publicarse y el bucket caduca todo a los 7 días.

## 10. Lo que falta por comprobar

Cada punto tiene una tarea que lo resuelve antes de construir encima.

| Incógnita                                                    | Tarea | Si falla                                             |
| ------------------------------------------------------------ | ----- | ---------------------------------------------------- |
| ACE-Step en 4 GB                                             | S1-10 | Generar en CPU de noche, o banco CC0                 |
| Coste de cuota por batch y fallo de `--agent` en `agy` 1.6.4 | S2-01 | Agente por defecto y roles en la skill               |
| TikTok Sandbox + Inbox + prefijo `workers.dev`               | S4-01 | `FILE_UPLOAD` desde el PC; después, navegador (§7.6) |
| Instagram con acceso estándar en cuenta propia               | S4-06 | Asistido                                             |
| 10 ms de CPU del Worker                                      | S4-02 | Mover ese paso al PC                                 |
