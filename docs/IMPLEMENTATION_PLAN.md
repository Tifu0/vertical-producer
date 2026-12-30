# Plan de implementación · Vertical Studio

Cuatro sprints para la v1. Los contratos y umbrales están en [specs.md](specs.md); las reglas de trabajo, en [AGENTS.md](../AGENTS.md).

**Cómo leerlo.** Cada tarea es una PR que el agente fusiona al pasar los tests, y después borra la rama ([reglas](../AGENTS.md#commits-y-pr)). «Antes» son los tests que se escriben en rojo primero. «Hecho» es la comprobación objetiva. **[PC]** significa que hay que ejecutarla en tu portátil. **[Tú]** significa que necesita una acción tuya, detallada en [Configuración externa](#configuración-externa).

**Orden de riesgo.** Las tareas marcadas con ⚗️ son pruebas cortas que resuelven una incógnita. Su entregable es una nota en `docs/spikes/` con la medición y la decisión, no código de producción.

```mermaid
flowchart LR
  S1[Sprint 1: un manifiesto produce un MP4 válido] --> S2[Sprint 2: un brief produce 3 variantes]
  S2 --> S3[Sprint 3: revisión y aprobación]
  S3 --> S4[Sprint 4: publicación]
  S4 --> V2[v2: analítica]
  T[Alta en TikTok y Meta] -.-> S4
```

Conviene empezar las altas de cuentas durante el sprint 2, porque no dependen del código.

---

## Sprint 1 · Contratos y fábrica local

**Meta:** `vs render tests/fixtures/manifests/demo-es.json` genera un MP4 que supera los 21 controles.

### S1-01 · Base del monorepo · Hecho

- **Incluye:** pnpm, TypeScript estricto, Vitest, Biome, `knip`, `jscpd`, reglas propias (`scripts/repo-rules.ts`) y CI en Windows y Linux.
- **Cambio:** `pyproject.toml` y sus controles se crean en S1-09, con el primer módulo de Python. Antes solo habría configuración sin código.

### S1-02 · Contratos y estados

- **Ya hecho:** esquemas, estados y sus tests. Faltan los JSON Schema generados y las secuencias con `fast-check`.
- **Depende de:** S1-01.
- **Archivos:** `packages/contracts/src/{common,disclosure,brief,manifest,qa,patch,publish,states,index}.ts`, `packages/contracts/schemas/*.json`, `scripts/build-schemas.ts`.
- **Referencia:** `specs.md` §4 y §7.
- **Antes:** `tests/contract/`: un caso válido y al menos uno inválido por regla cruzada; con `fast-check`, ninguna secuencia de eventos sale de un estado final y `decideDisclosure` nunca pierde una etiqueta al añadir hechos.
- **Hecho:** `pnpm test -- packages/contracts` y `git diff --exit-code` después de `pnpm contracts:build`.

### S1-03 · Base local y CLI mínima

- **Ya hecho:** las dos migraciones y sus tests de restricciones. Falta la CLI.
- **Depende de:** S1-02.
- **Archivos:** `packages/contracts/migrations/{local,cloud}/0001_init.sql`, `packages/studio/src/{cli,db,lock,paths,sanitize,exec}.ts`.
- **Referencia:** `specs.md` §5. `node:sqlite`, sin dependencia añadida.
- **Antes:** no puede haber dos ganadoras por idioma; un batch aprobado exige ganadora; migrar dos veces no cambia nada; dos procesos no obtienen el bloqueo a la vez; una ruta con `..` o un enlace simbólico se rechaza; `sanitize` elimina caracteres invisibles.
- **Hecho:** `vs db migrate && vs doctor --json` en Windows y Linux.

### S1-04 · Política de licencias en la CI

- **Depende de:** S1-01.
- **Archivos:** `config/license-policy.json`, `scripts/check-licenses.ts`, `assets/licenses.json`, `THIRD_PARTY_NOTICES.md`.
- **Referencia:** `pnpm licenses list --json` y `pip-licenses` (MIT).
- **Antes:** un proyecto de prueba con `kokoro-onnx`, otro con `ultralytics`, una composición con `gsap` y un recurso sin entrada. Los cuatro deben fallar indicando el nombre.
- **Hecho:** `pnpm licenses:check` detecta los cuatro casos y pasa en `main`.

### S1-05 · Máster y medición

- **Depende de:** S1-03.
- **Archivos:** `packages/studio/src/master/{measure,encode,mix}.ts`.
- **Referencia:** receta de `specs.md` §8.6. Ideas de mezcla de [FableCut](https://github.com/ronak-create/FableCut) (MIT) y [ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill) (MIT), sin copiar código.
- **Antes:** clips creados con `lavfi`: audio muy bajo, muy alto, mono y a 44,1 kHz; vídeo 16:9 y 4:3; analizador de cajas MP4 con `moov` al final y con `elst`.
- **Hecho:** todos salen a -16 ± 1 LUFS, 1080×1920, `moov` primero y sin _edit lists_. **[PC]** repetido con FFmpeg 9.1.

### S1-06 · Render con HyperFrames sin GSAP

- **Depende de:** S1-02, S1-04.
- **Archivos:** `packages/studio/src/render/{compile,scene-cache,hyperframes}.ts`, `compositions/{captions,kinetic_hook,app_mockup}/index.html`, `compositions/fonts/`.
- **Referencia:** [hyperframes](https://github.com/heygen-com/hyperframes) 0.10.82 (Apache-2.0): `lint` y `render`, raíz con `data-no-timeline`. Anime.js y lottie-web (MIT) solo si una plantilla los necesita.
- **Antes:** el texto `<img onerror=…>` aparece como texto; ninguna petición de red ni a GSAP; cambiar una escena solo invalida esa escena; dos renders iguales producen los mismos fotogramas.
- **Hecho:** `hyperframes lint` sin avisos y tres plantillas renderizadas. **[PC]** medir segundos de render por segundo de vídeo y anotarlo.

### S1-07 · Normalizador de texto hablado

- **Depende de:** S1-02.
- **Archivos:** `packages/studio/src/audio/normalize/{es,en,index}.ts`.
- **Referencia:** propia. La regla de dos textos viene del informe, §3.
- **Antes:** tabla de al menos 80 casos por idioma: fechas, horas, euros y dólares, porcentajes, decimales con coma y punto, versiones («v2.1»), siglas, unidades y géneros («21 aplicaciones» → «veintiuna aplicaciones»). Propiedad: la salida siempre cumple `SpokenText`.
- **Hecho:** todos los casos pasan. `vs say --dry-run "30/12/2026, 49 €"` muestra el texto normalizado.

### S1-08 · ⚗️ Elegir la voz · [PC] [Tú]

- **Depende de:** S1-07.
- **Prueba:** ZONOS3-Mini con su servidor ggml. Primero en Windows; si no compila, en WSL2. Medir disco, memoria, segundos de cómputo por segundo de audio en CPU y CUDA, y error de transcripción en 20 frases. Descargar solo los archivos GGUF necesarios: la carpeta completa ocupa 9,3 GB.
- **Alternativa:** Qwen3-TTS 0.6B con las mismas 20 frases.
- **Hecho:** nota con la tabla y ocho muestras para que elijas una voz en español y otra en inglés. **Se descarta un motor** si tarda más de 4 s por segundo de audio o falla más del 10 % de las palabras.

### S1-09 · Adaptador de TTS

- **Depende de:** S1-08.
- **Archivos:** `packages/studio/src/audio/tts/{engine,<motor elegido>}.ts`, `python/vs_media/transcribe.py`, `pyproject.toml`, `uv.lock` (y `ruff` y `pytest` en `pnpm verify`).
- **Referencia:** API local `POST /v2/generate` de [ZONOS3-Mini](https://github.com/Zyphra/ZONOS3-Mini) (MIT; pesos Apache-2.0). [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (MIT) 1.2.1 con `av<19`.
- **Antes:** servidor falso: caída a mitad, toma incorrecta tres veces, silencio, caché por hash de texto + voz + motor. El servidor real solo escucha en `127.0.0.1`.
- **Hecho:** `vs say "…"` devuelve un WAV y sus tiempos por palabra.

### S1-10 · ⚗️ Banco de música y efectos · [PC]

- **Depende de:** S1-04, S1-05.
- **Archivos:** `packages/studio/src/audio/vault.ts`, `assets/licenses.json`.
- **Referencia:** [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5) (MIT), 2B turbo INT8 con descarga a CPU. Efectos de Kenney y Freesound, solo CC0.
- **Prueba:** cinco pistas instrumentales de 30 s midiendo tiempo, VRAM y disco. Si funciona, generar 30 durante la noche.
- **Antes:** una pista sin licencia, con otro hash o con voz detectada no entra.
- **Hecho:** `vs vault list --mood upbeat --bpm 110-125` devuelve pistas válidas; escuchas y descartas las malas.

### S1-11 · QA previo

- **Depende de:** S1-05, S1-06.
- **Archivos:** `packages/studio/src/qa/{index,container,loudness,frames,safe-zone,content,sheet}.ts`.
- **Referencia:** lista de comprobaciones de [ai-clipper](https://github.com/Mocdew/ai-clipper) (MIT). Filtros `blackdetect`, `freezedetect`, `silencedetect` y `ebur128` de FFmpeg.
- **Antes:** un vídeo defectuoso por cada uno de los 21 controles, que debe fallar **solo** por ese, y uno correcto.
- **Hecho:** `vs qa <mp4> --manifest <json>` devuelve un `QAReport` válido y código de salida 1 si falla.

### S1-12 · Cierre del sprint

- **Depende de:** S1-09, S1-10, S1-11.
- **Archivos:** `packages/studio/src/commands/render.ts`, `tests/integration/render-demo.test.ts`, `tests/fixtures/manifests/demo-es.json`.
- **Hecho:** **[PC]** la meta del sprint, en un comando y sin tocar nada. Anotar tiempo total y disco usado.

---

## Sprint 2 · Los dos modos

**Meta:** una grabación tuya y un brief de app producen cada uno tres variantes distintas con el QA aprobado.

### S2-01 · ⚗️ Cuotas de `agy` · [PC]

- **Prueba:** guardar la salida real de `agy usage --json` como caso de test; medir `remaining_fraction` antes y después del mismo encargo con el agente por defecto y con `--agent`, en la versión 1.6.4.
- **Hecho:** nota con el coste de cada uno y la decisión sobre `--agent`.

### S2-02 · `vs quota`

- **Depende de:** S2-01.
- **Archivos:** `packages/studio/src/quota.ts`.
- **Antes:** formato inesperado, `agy` ausente, reserva del 25 %, mediana con menos de cinco batches.
- **Hecho:** `vs quota --plan` responde cuántos batches caben. Ante la duda responde cero.

### S2-03 · Ingesta (Modo A)

- **Depende de:** S1-09.
- **Archivos:** `packages/studio/src/ingest/{index,download,chunks}.ts`, `python/vs_media/{scenes,faces}.py`.
- **Referencia:** troceo de [AI-Youtube-Shorts-Generator](https://github.com/Anil-matcha/AI-Youtube-Shorts-Generator) (MIT: 1200 s con 60 s de solape); [PySceneDetect](https://github.com/Breakthrough/PySceneDetect) (BSD-3); YuNet de [opencv_zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) (MIT).
- **Antes:** sin `--rights` no arranca; el original conserva su hash; la segunda ingesta usa la caché; una palabra en el solape no se duplica.
- **Hecho:** **[PC]** un vídeo de 20 min transcrito, con tiempo anotado. En el PC hay dos copias de yt-dlp: `vs doctor` debe usar la más reciente y avisar.

### S2-04 · Inspección segura de productos (Modo B)

- **Depende de:** S1-03.
- **Archivos:** `packages/studio/src/campaign/inspect.ts`, `tests/fixtures/injection/*`.
- **Referencia:** método de [brag](https://github.com/latent-spaces/brag) (MIT): extraer colores, textos y propuesta desde el propio proyecto. No se usan sus recursos incluidos.
- **Antes:** README con órdenes ocultas, HTML con texto invisible, enlace simbólico a `~/.ssh`, archivo de 200 MB y `.env` presente. Ninguno llega a la salida.
- **Hecho:** `vs inspect <repo>` genera `product_facts.json` de menos de 40 KB y sin ejecutar nada.

### S2-05 · Recorte y reencuadre

- **Depende de:** S2-03, S1-06.
- **Archivos:** `packages/studio/src/clip/{layout,smooth,cut}.ts`.
- **Referencia:** ideas de [AutoClip](https://github.com/zhouxiaoka/autoclip) (MIT): reglas de encuadre por plano y límites de subtítulo por frase. De [OpenShorts](https://github.com/mutonby/openshorts) (MIT), solo el concepto de las disposiciones; su módulo depende de `ultralytics`.
- **Antes:** la cara no se sale del encuadre; el seguimiento se reinicia en cada cambio de plano; ningún corte parte una palabra; micro-fade de 30 ms.
- **Hecho:** las cuatro disposiciones sobre vídeos de prueba, incluido un 3840×1080 dual.

### S2-06 · Captura de apps

- **Depende de:** S2-04.
- **Archivos:** `packages/studio/src/campaign/capture.ts`, `compositions/app_mockup/`.
- **Referencia:** formato 390×844 de [claude-remotion-editor](https://github.com/ytrofr/claude-remotion-editor) (MIT). Los gestos son CSS propio, porque ese proyecto depende de Remotion.
- **Antes:** servidor local de prueba: salir a otro origen, descargar o acceder a una IP privada se bloquea.
- **Hecho:** un flujo de tres pasos grabado en claro y oscuro, legible en 1080×1920.

### S2-07 · Batches y skills

- **Depende de:** S2-02, S2-05, S2-06.
- **Archivos:** `packages/studio/src/commands/batch.ts`, `.claude/skills/{vertical-batch,app-promo}/SKILL.md`, `compositions/{broll_kinetic,comparison}/`, `packages/studio/src/campaign/stock.ts`.
- **Referencia:** ahorro de tokens de [video-use](https://github.com/browser-use/video-use) (MIT). Pexels y Pixabay con sus condiciones y caché de 24 h.
- **Antes:** tres variantes iguales se rechazan; un tercer fallo de QA detiene el batch; una afirmación sin respaldo se rechaza.
- **Hecho:** **[PC] [Tú]** la meta del sprint con tus dos primeros casos reales. Registrar cuota consumida por batch.

### S2-08 · Hablante activo (solo si hace falta)

- **Condición:** existe un vídeo real con dos o más personas y el seguimiento de cara elige mal en más del 5 % del tiempo.
- **Referencia:** [LR-ASD](https://github.com/Junhua-Liao/LR-ASD) (MIT). Antes, comprobar la licencia de los pesos y de su detector de caras.
- **Hecho:** baja del 5 % en ese vídeo. Si no se da la condición, se cierra sin hacer.

---

## Sprint 3 · Revisión y aprobación

**Meta:** tres variantes, dos pines tuyos, una v2 corregida y una ganadora con versión inglesa, con menos de 5 minutos de tu tiempo.

### S3-01 · Comparativa

- **Depende de:** S2-07.
- **Archivos:** `packages/studio/src/review/compare.ts`.
- **Antes:** el HTML no hace peticiones externas; un título con HTML se muestra como texto; solo suena un vídeo a la vez.
- **Hecho:** `vs review <batch>` abre tres columnas con gancho, duración, avisos del QA y etiqueta de IA por red.

### S3-02 · Conexión con FrameJam · [PC]

- **Archivos:** `.mcp.json`, `.claude/skills/apply-review/SKILL.md`.
- **Referencia:** [FrameJam](https://github.com/moritzkremb/framejam) 0.7.0 (MIT). Herramientas `open_review`, `wait_for_feedback`, `get_feedback` y `add_version`.
- **Antes:** respuesta grabada de una revisión real como caso de test.
- **Hecho:** un pin llega al agente con su segundo y su fotograma, en Claude Code y en Antigravity.

### S3-03 · Aplicar parches

- **Depende de:** S3-02.
- **Archivos:** `packages/studio/src/review/{patch,affected}.ts`.
- **Antes:** hash antiguo, campo prohibido, parche que rompe la duración, dos parches a la vez y comentario ambiguo que acaba en `unresolved`.
- **Hecho:** cambiar un texto vuelve a renderizar solo su escena; los fotogramas de las demás son idénticos.

### S3-04 · Localización al inglés

- **Depende de:** S3-03.
- **Archivos:** `packages/studio/src/localize.ts`, `compositions/captions/`.
- **Antes:** el inglés más largo no se sale de la zona segura; la escena se ajusta al nuevo audio; en Modo A se conserva el audio; sin cuenta inglesa no se genera nada.
- **Hecho:** la ganadora de cada modo tiene derivada con QA aprobado.

### S3-05 · Aprobación

- **Depende de:** S3-01, S3-04.
- **Archivos:** `packages/studio/src/commands/approve.ts`, `.claude/settings.json`, `.claude/skills/publicar/SKILL.md`.
- **Antes:** aprobar una versión sustituida, sin QA o con otro hash falla; aprobar dos veces no duplica; bajar una etiqueta obligatoria falla.
- **Hecho:** **[PC] [Tú]** la meta del sprint, cronometrada. `vs approve` pide confirmación en Claude Code, `agy` y Codex.

---

## Sprint 4 · Publicación

**Meta:** una aprobación publica en YouTube e Instagram, deja el borrador en TikTok y prepara el paquete de X, en español e inglés.

### S4-01 · ⚗️ TikTok en Sandbox · [Tú]

- **Prueba:** app en Sandbox con tu cuenta como usuario de prueba. Comprobar por orden: verificación del prefijo `https://<worker>.workers.dev/m/`, `PULL_FROM_URL`, `FILE_UPLOAD`, aparición del borrador, publicación en público desde el móvil y permisos `video.list` y `user.info.stats`.
- **Hecho:** nota con respuestas reales y decisión: `tiktok_inbox` o subida con el navegador (`specs.md` §7.6).

### S4-02 · Worker y almacenamiento · [Tú]

- **Depende de:** S1-02.
- **Archivos:** `workers/publisher/{wrangler.jsonc,src/index.ts,src/media.ts,src/pages.ts}`, `packages/studio/src/cloud.ts`.
- **Referencia:** Wrangler (MIT o Apache-2.0). Límites gratuitos: 100 000 peticiones al día, 10 ms de CPU y 50 subpeticiones.
- **Antes:** `Range` parcial, final y no válido; `HEAD`; ruta inexistente; tope de 5 GB; nunca hay redirección.
- **Hecho:** un MP4 de 100 MB se descarga entero y por tramos desde fuera. CPU medida por debajo de 10 ms.

### S4-03 · Tokens

- **Depende de:** S4-02.
- **Archivos:** `packages/publisher/src/{crypto,tokens,oauth}.ts`, `packages/studio/src/commands/accounts.ts`.
- **Referencia:** patrón de guardar ambos tokens en cada rotación de [tiktok-direct-post](https://github.com/luandv92/tiktok-direct-post) (MIT).
- **Antes:** dos procesos renuevan a la vez; caída antes de guardar; token movido de fila; `state` repetido; token señuelo buscado en todas las salidas.
- **Hecho:** `vs accounts connect <plataforma> --locale es` y `vs accounts status`.

### S4-04 · Cola

- **Depende de:** S4-02.
- **Archivos:** `packages/publisher/src/{queue,store-d1-binding,store-d1-rest,errors}.ts`, `packages/studio/src/commands/publish.ts`.
- **Antes:** con reloj falso: dos ejecutores y un trabajo, bloqueo caducado, `Retry-After`, seis fallos, resultado ambiguo, cancelar a tiempo y tarde. Prueba de caos: matar el proceso en cada paso nunca publica dos veces.
- **Hecho:** los tests pasan contra las dos conexiones a D1 y `vs publish list` muestra el estado.

### S4-05 · YouTube · [Tú]

- **Depende de:** S4-03, S4-04.
- **Archivos:** `packages/publisher/src/adapters/youtube.ts`.
- **Referencia:** [guía de subida reanudable](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol). `fetch`, sin SDK.
- **Antes:** corte a mitad y reanudación, sesión caducada, cuota agotada, `publishAt` pasado, etiqueta correcta para locución y para escena realista.
- **Hecho:** un vídeo privado programado aparece en Studio como Short, con hora y etiqueta correctas.

### S4-06 · Instagram · [Tú]

- **Depende de:** S4-03, S4-04.
- **Archivos:** `packages/publisher/src/adapters/instagram.ts`.
- **Referencia:** [Content Publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/) en `graph.instagram.com`.
- **Antes:** contenedor en `ERROR` y `EXPIRED`, respuesta perdida al publicar, límite de 50, renovación a los 14 días.
- **Hecho:** un Reel publicado a su hora con el PC apagado.

### S4-07 · TikTok y paquete asistido

- **Depende de:** S4-01, S4-04.
- **Archivos:** `packages/publisher/src/adapters/{tiktok,manual}.ts`, `packages/studio/src/commands/publish-kit.ts`, `.claude/skills/publicar/SKILL.md`.
- **Antes:** cinco borradores pendientes; cada respuesta de error documentada; el texto de X va codificado y sin enlaces.
- **Hecho:** borrador en tu bandeja o, si Sandbox falla, un vídeo subido por el agente desde tu navegador y confirmado por ti. `vs publish kit` abre X con el texto escrito y la carpeta del MP4, y recuerda la etiqueta de IA y la música.

### S4-08 · Respaldo local · [PC]

- **Depende de:** S4-05, S4-06, S4-07.
- **Archivos:** `packages/studio/src/commands/publish-local.ts`.
- **Referencia:** `cloudflared` (Apache-2.0), instalado aparte.
- **Antes:** la tabla de `specs.md` §7.4, un test por fila.
- **Hecho:** con el Worker desactivado, `vs publish run --local` publica sin duplicar.

### S4-09 · Prueba de extremo a extremo · [PC] [Tú]

- **Depende de:** todo lo anterior.
- **Hecho:** un vídeo de cada modo recorre todo el camino en ambos idiomas. Cada trabajo tiene su `remote_post_id`, el gasto es 0 € y los cuatro documentos se corrigen con lo aprendido.

---

## Configuración externa

Nada de esto es código. Te avisaré cuando toque cada bloque. **Nunca pegues claves en el chat:** las introduces tú en `vs accounts` o en la web de la plataforma.

### Durante el sprint 1

- [ ] Liberar espacio hasta tener unos 80 GB libres. Con 60 se puede empezar.
- [ ] Instalar pnpm. Wrangler se instala con el proyecto.

### Durante el sprint 2 (para la primera prueba real)

- [ ] Elegir un vídeo propio para el Modo A y una app con una sección de demostración para el Modo B.
- [ ] Claves gratuitas de Pexels y Pixabay, si se usa vídeo de archivo.

### Antes del sprint 4

**Cloudflare**

- [ ] Cuenta gratuita y subdominio `workers.dev`. Elige un nombre neutro, porque será público.
- [ ] Activar R2. Suele pedir tarjeta o PayPal aunque no cobre dentro del nivel gratuito. **Si prefieres no ponerla, el respaldo local cubre Instagram y TikTok con el PC encendido.**
- [ ] Token de API limitado a la D1 y al bucket.

**Google / YouTube**

- [ ] Proyecto nuevo en Google Cloud, separado del que uses para tu canal. YouTube Data API v3 y YouTube Analytics API activadas.
- [ ] Pantalla OAuth externa en **Production**. Saldrá un aviso de app no verificada, normal para uso propio.
- [ ] Cliente OAuth de tipo escritorio.
- [ ] Canal español (el tuyo, si quieres) y canal inglés.

**Instagram**

- [ ] Una cuenta por idioma, convertida a Creator o Business (gratis).
- [ ] App en Meta for Developers con «Instagram API with Instagram Login». Añadir tus cuentas con rol en la app.
- [ ] Dirección de retorno `https://<worker>.workers.dev/oauth/instagram/callback`.

**TikTok**

- [ ] Una cuenta por idioma.
- [ ] App en TikTok for Developers con Login Kit y Content Posting API, en **Sandbox**, con tus cuentas como usuarios de prueba.
- [ ] Verificar el prefijo de URL del Worker.

**X**

- [ ] Una cuenta por idioma. No hace falta cuenta de desarrollador.

---

## Mantenimiento

| Cuándo     | Qué                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------- |
| Semanal    | `vs doctor` y `vs accounts status`                                                          |
| Mensual    | Actualizar yt-dlp y dependencias en una PR; repetir la prueba de render                     |
| Trimestral | Revisar criterios de etiquetado de IA, límites gratuitos de Cloudflare y permisos de TikTok |

---

## Paso a la v2 · Analítica y aprendizaje

### Lo que la v1 deja conectado

| Pieza                                                                | Para qué servirá                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------ |
| `hook_strategy`, `visual_archetype`, `locale` y `creative_tags_json` | Comparar decisiones creativas                          |
| Variantes rechazadas, versiones y parches                            | Aprender también de lo que descartas                   |
| `remote_post_id` por cuenta                                          | Cruzar métricas con piezas                             |
| Permisos de lectura pedidos desde el primer día                      | Evitar gráficas vacías y reconexiones                  |
| `analytics_snapshots` con `metric_schema_version`                    | No mezclar series si una plataforma cambia una métrica |
| `attribution_code`                                                   | Medir registros o instalaciones                        |
| `quota_json` por batch                                               | Saber qué formato rinde más por cuota gastada          |

### Etapas

1. **Captura.** El cron toma métricas a las 1, 6, 24, 72 y 168 horas y luego cada semana, en YouTube, Instagram y, si Sandbox lo permite, TikTok. En X, a mano: leer por API es de pago.
2. **Informe.** `vs report` compara por plataforma, idioma y duración, con el tamaño de la muestra visible. Nunca compara plataformas entre sí.
3. **Aprendizajes.** Archivo de hipótesis con estado «a prueba», «confirmada» o «descartada». Los cambios en las skills los apruebas tú.
4. **Propuesta asistida.** Dos variantes siguen lo que funciona y una explora. No se optimiza con menos de 20 piezas por plataforma.
5. **Tu voz clonada**, con comparación a ciegas frente a la de catálogo.

**Condición para empezar:** 20 piezas publicadas y cuatro semanas sin duplicados ni fallos de tokens.
