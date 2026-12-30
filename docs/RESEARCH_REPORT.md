# Arquitectura y Blueprint Técnico para un Workflow Agéntico Multiplataforma de Contenido Vertical (v1–v2)

La arquitectura más sólida, repetible y legalmente segura para construir tu pipeline independiente de contenido vertical a finales de diciembre de 2026 consiste en un sistema híbrido local-cloud desacoplado en cuatro planos.

Primero, un plano de dirección agéntica que enruta tareas entre tus suscripciones estándar —Google AI Pro vía Antigravity CLI aprovechando su cuota unificada ponderada por precio de API en modelos Flash para análisis masivo de transcripciones y borradores, y Claude Pro vía Claude Code para dirección narrativa, animaciones complejas y ajustes finos— sin vulnerar los términos de servicio de consumo ni malgastar tokens enviando fotogramas brutos.

Segundo, una fábrica local de producción determinista ensamblada sobre bloques de licencia permisiva (MIT / Apache-2.0 / BSD): HyperFrames (Apache-2.0) para campañas desde cero y demos de apps, OpenShorts/AutoClip/LR-ASD (MIT) para recortes desde YouTube, Qwen3-TTS o ZONOS3-Mini (Apache-2.0) para locución realista local, ACE-Step 1.5 (MIT) para música original libre de Content ID y pycaps/ffmpeg-skill (MIT) para subtítulos y masterización.

Tercero, una puerta human-in-the-loop (HITL) minimalista operada desde tus propias apps de IA conectadas por MCP a FrameJam (MIT) para comparar batches de 3 variantes, dejar pines visuales de ajuste y aprobar la ganadora.

Cuarto, un plano ligero en la nube ($0/mes en infraestructura dentro del free tier de Cloudflare R2 + Workers/D1 o Neon + QStash, más ~$2/mes en créditos prepago de la API de X para un volumen de ~90–100 publicaciones mensuales sin enlaces) encargado del alojamiento temporal público, la rotación atómica de tokens OAuth y la cola programada.

En distribución multiplataforma, los cambios técnicos y regulatorios de 2026 definen un corte muy claro para la v1.

YouTube Shorts (que desde junio de 2026 dispone de un cupo propio de 100 subidas/día y desde noviembre de 2026 permite subidas públicas sin auditoría en proyectos no verificados), Instagram Reels (vía Instagram Login sin página de Facebook y sin App Review en modo Standard Access para cuentas propias) y X (API de pago por uso a $0,015 por publicación sin URL, evitando el recargo de $0,20 por enlace) son viables desde el primer día mediante API oficial directa.

En contraste, TikTok exige en su modo Direct Post una auditoría que, según guías técnicas basadas en las directrices de TikTok, rechaza herramientas internas creadas para gestionar cuentas propias: la decisión óptima para v1 es integrar su endpoint oficial Upload to Inbox (video.upload) —sin auditoría ni riesgo de shadowban— o delegar únicamente TikTok a un puente ya auditado con servidor MCP (como PostWire o Socialync), posponiendo los bots de navegador stealth a un módulo aislado opcional.

Al operar desde España/UE, toda pieza generada debe propagar desde el día uno las banderas de divulgación sintética exigidas por el Artículo 50 del Reglamento Europeo de IA (AI Act), en vigor desde el 2 de agosto de 2026.

## 1. Arquitectura Global: Pipeline Híbrido Local-Cloud de Doble Modo

Para garantizar independencia absoluta respecto a tu pipeline actual de YouTube —y permitir lanzar en paralelo campañas verticales para apps o marcas externas—, la arquitectura debe desacoplar el adaptador de origen del núcleo de producción y publicación mediante un único contrato declarativo en JSON (VariantManifest).

Tu pipeline de YouTube nunca se modifica ni acopla: en Modo A (Recorte desde Fuente) actúa solo como origen de lectura (URL o archivo master en disco), mientras que en Modo B (Campaña desde Cero) el sistema ingesta un Campaign Brief (objetivo, audiencia, activos de marca, repositorio de la app o URL del producto) para sintetizar guiones, grabaciones móviles automatizadas y gráficos animados de forma autónoma.

La frontera entre ejecución local y cloud obedece a la estructura de costes vigente en 2026.

Ejecutar renderizado en Chromium headless, transcripción neuronal, síntesis TTS y música generativa en la nube dispara los gastos fijos (por ejemplo, licencias automatizadas de render en la nube desde $100/mes o GPUs alquiladas).

Un equipo local moderno —Apple Silicon o PC con GPU de 6–12 GB de VRAM, e incluso CPU para los motores más ligeros— absorbe toda la fabricación multimedia a coste marginal cero.

Al contenerizar HyperFrames, Playwright o trabajadores de PyTorch en Docker local, conviene corregir una trampa operacional clásica en el docker-compose.yml: el tamaño predeterminado de /dev/shm en Docker (64 MB) provoca cierres silenciosos en Chromium headless y DataLoader de PyTorch, por lo que debe elevarse explícitamente (por ejemplo, shm_size: '2gb').

La capa cloud debe restringirse estrictamente a operaciones ligeras de E/S que requieran disponibilidad continua 24/7 sin mantener tu ordenador encendido: exponer URLs públicas temporales para que Meta descargue los Reels, ejecutar envíos programados en la ventana exacta y refrescar tokens OAuth antes de que caduquen.

A diciembre de 2026, el reparto óptimo en la nube combina servicios con free tier permanente y evita las trampas de suspensión silenciosa:Capa CloudOpción Recomendada (v1)Límites Free Tier (verificados dic. 2026)Riesgos y Mitigación ArquitectónicaAlmacenamiento Temporal de MP4Cloudflare R210 GB-mes en clase Standard, 1M operaciones Clase A (escrituras), 10M Clase B (lecturas), $0 egress y dominio propio o *.r2.dev.

Exige añadir método de pago para activarlo y el free tier aplica solo a clase Standard (con subida de tarifa Standard anunciada para 2027 si excedes 10 GB).

Configurar regla de ciclo de vida a 7 días para purgar automáticamente vídeos ya publicados.

Base de Datos de Estado y ColaCloudflare D1 (SQLite) o Neon (Postgres)D1: 5 GB totales, 5M lecturas/día, 100k escrituras/día (vinculado a Workers).

Neon: 0,5 GB/proyecto, 100 horas de cómputo/mes.

Evitar Supabase Free en colas desatendidas: pausa proyectos tras 7 días de inactividad y pruebas de noviembre de 2026 documentaron que los keep-alive simples ya no evitan de forma garantizada la advertencia de pausa.

Planificador (Cron / Cola)Cloudflare Workers Cron + Upstash QStash (o micro-VPS ~$5/mes)Workers: 100k peticiones/día con límite de 10 ms de CPU por invocación (V8 isolates, sin APIs nativas de Node.js).

QStash: free para prototipos (retrasos hasta 7 días; PAYG $1/100k mensajes hasta 1 año).

El tope de 10 ms de CPU en Workers Free sirve perfectamente para llamadas ligeras (PULL_FROM_URL de Instagram, refresco OAuth o webhooks), pero no para hacer streaming binario de chunks de 50–200 MB hacia X o TikTok.

Solución: subir YouTube en local aprovechando status.publishAt nativo y, si necesitas subidas binarias diferidas 100% desatendidas hacia X/TikTok en la nube, alojar el worker ligero en un micro-VPS de ~$5/mes.

## 2. Auditoría del Ecosistema Open-Source (GitHub, dic. 2026) y Bloques Reutilizables

El ecosistema de vídeo automatizado en GitHub ha dado un giro estructural durante 2026: el estándar ya no son scripts rígidos basados en stock genérico, sino motores declarativos controlados por agentes de código mediante Agent Skills y Model Context Protocol (MCP).

Sin embargo, el número de estrellas en GitHub es un indicador engañoso si no se audita el licenciamiento comercial tanto del código como de los pesos, prompts y dependencias transitivas.

El fenómeno técnico más relevante de finales de 2026 en code-to-video es la irrupción de heygen-com/hyperframes (115.020 estrellas en nueve meses, Apache-2.0) frente a remotion-dev/remotion (81.928 estrellas, licencia propia).

Aunque ambos renderizan fotogramas deterministas mediante Chromium headless y FFmpeg, divergen en dos aspectos clave para un proyecto impulsado por agentes.

Por un lado, HyperFrames trabaja directamente sobre HTML, CSS y adaptadores estándar de animación web (GSAP, Lottie, Three.js, Anime.js, WAAPI) sin paso de compilación React, encajando con el código que Claude y Gemini producen con menor fricción, e incluye un registro de ~450 bloques editables (/hyperframes-registry).

Por otro lado, HyperFrames ofrece licencia Apache-2.0 pura sin límite de empleados ni cobro por render, mientras que Remotion solo es gratuito hasta 3 personas y exige licencia comercial a partir del cuarto miembro ($25/asiento/mes en Creators o $0,01/render con mínimo de $100/mes en Automators).

Además, el antiguo servidor MCP de documentación remotion-documentation se cerró el 26 de octubre de 2026 y la propia documentación oficial recomienda Agent Skills locales frente al aún experimental Skills over MCP.

Para construir un motor sin techo legal futuro, HyperFrames debe ser tu núcleo principal de vídeo programático, utilizando Remotion únicamente como mina de patrones portables mediante el skill /remotion-to-hyperframes.

La siguiente matriz identifica los módulos y patrones concretos bajo licencia permisiva que tu agente debe integrar o adaptar directamente:Capa del PipelineRepositorio / ProyectoLicencia VerificadaBloques de Código y Patrones ReutilizablesModo A: Clipping & Encuadremutonby/openshortsMITreframe_v2.py (face tracking, dos hablantes apilados, pantalla sobre presentador), layout_ranges.py, hook_grounding.py, confine.py (aislamiento de procesos media) y mcp_stdio.py.

Modo A: Encuadre & Reglaszhouxiaoka/autoclipMITShotFramingSolver (incluye detección de Picture-in-Picture en esquinas), fronteras de subtítulo SpeechUnit, SelectionBudget y empaquetado MCP.

Modo A: QA & Audio-VisualMocdew/ai-clipper (plugin Clipsmith) y AbdulSamad94/clipsmithMIT (confirmado en LICENSE para AbdulSamad94; catalogado MIT para Mocdew)Dos proyectos distintos homónimos: de Mocdew/ai-clipper conviene adoptar su auto-verificación QA (fotogramas negros/congelados, silencios, caras cortadas, palabras prohibidas del brief), cold opens, loop endings, normalización -16 LUFS y review.html; de AbdulSamad94/clipsmith, su flujo ligero en CPU con Ollama (qwen3.5:4b).

Modo A: Chunking de Vídeos LargosAnil-matcha/AI-Youtube-Shorts-GeneratorMIT* (algunas guías antiguas lo listan sin licencia; verificar LICENSE al clonar)Lógica de troceo para vídeos >30 min (CHUNK_SIZE_SECONDS=1200, CHUNK_OVERLAP_SECONDS=60), deduplicación por solapamiento >50% según puntuación y caché local de descargas/transcripciones.

Modo A: Visión & ASRJunhua-Liao/LR-ASD + Breakthrough/PySceneDetect + m-bain/whisperX / ggml-org/whisper.cppMIT / BSD-3 / BSD-2 / MITEn el artículo científico publicado en IJCV 2025, LR-ASD alcanzó 94,5% mAP en AVA-ActiveSpeaker reduciendo parámetros un 97,6% y FLOPs un 89,5% frente a LoCoNet.

Combinarlo con PySceneDetect evita que el recorte 9:16 «derrape» en cambios de plano.

WhisperX (o whisper.cpp / faster-whisper, revisando las dependencias de WhisperX que pueden omitir fragmentos en ciertos audios) aporta timestamps a nivel de palabra.

Modo B: Render Programáticoheygen-com/hyperframesApache-2.0Motor HTML/CSS/GSAP → MP4 determinista, 9–10 Agent Skills oficiales, catálogo de ~450 bloques (/hyperframes-registry) y npx hyperframes preview.

Modo B: Promos de Apps & Motionlatent-spaces/brag + ytrofr/claude-remotion-editor + Leonxlnx/cinetic + Vincentwei1021/video-shotcraftMIT / MIT / MIT / Apache-2.0brag: inspecciona directamente el código de una app para extraer colores/copy y generar lanzamientos de 15–25s vía HyperFrames. claude-remotion-editor: capturas Playwright con viewport móvil 390×844 (escalado 2,4× a 1080×1920) y 92 animaciones Lottie de gestos táctiles. cinetic y video-shotcraft: recetas de planos y motion graphics.

Modo B: Stock & Generativoharry0703/MoneyPrinterTurbo + Wan 2.2 (5B / A14B) + TMElyralab/MuseTalk 1.5MIT / Apache-2.0 / MITMoneyPrinterTurbo: conectores Pexels/Pixabay y patrón docs/skill/SKILL.md.

Wan 2.2 TI2V 5B: generación local T2V/I2V a 720p 24fps bajo Apache-2.0 (ejecutable en RTX 4090 según su ficha).

MuseTalk 1.5: sincronización labial comercial bajo MIT.

Edición Agéntica & Subtítulosbrowser-use/video-use + kajisho5/ffmpeg-skill / video-editing-skill + KyaniteLabs/kinocut + francozanardi/pycapsMIT / MIT / Apache-2.0 / MIT (motor/CLI)video-use: patrón de ahorro extremo de tokens (timeline_view bajo demanda), fades de 30 ms y memoria project.md. ffmpeg-skill (41–42 herramientas; ojo: Repowise puntuó su salud de código en 3,5/10 en nov. 2026) y kinocut (203 herramientas con Video Receipts): contratos JSON tipados y re-encode incremental por tramos. pycaps: subtítulos animados palabra por palabra estilizados con CSS real (.word-being-narrated).

Revisión HITL & Timeline JSONmoritzkremb/framejam + ronak-create/FableCut + OpenTimelineIOMIT / MIT / Apache-2.0FrameJam: servidor local (localhost:2400) + MCP (open_review, wait_for_feedback, add_version) con pines espaciales sobre cualquier MP4.

FableCut: editor NLE en navegador con project.json en vivo (~150 ms SSE), fablecut_auto_duck y fablecut_beats.

### Las 6 Trampas de Licencias Comerciales que Tu Agente Debe Bloquear

Antes de que tu agente instale paquetes o copie Skills de GitHub, conviene codificar estas seis reglas de exclusión en el AGENTS.md del repositorio (nota: esto resume los términos documentados en los propios repositorios y no constituye asesoramiento legal):Licencias divididas (código MIT + activos o pesos no comerciales): lemomo-ai/lemo-opuscar (33.886 estrellas) tiene código MIT, pero sus ficheros STYLE.md y prompts están bajo CC BY-NC-4.0.

El mismo patrón aparece en modelos de audio como F5-TTS (código MIT, pesos CC BY-NC), Meta MusicGen (código MIT, pesos CC BY-NC 4.0) y OmniVoice (código Apache-2.0, pesos CC BY-NC).

Utilizarlos en anuncios de una app o canales monetizados expone al proyecto a infracción comercial.

Licencias incompatibles dentro del catálogo del mismo autor: Aunque Vincentwei1021/video-shotcraft es Apache-2.0 y mg-styles-15 es MIT, sus repositorios hermanos anything2explainer y video-talkcraft usan PolyForm Noncommercial 1.0.0.

Cada repositorio debe verificarse de forma independiente.

Dependencias ocultas no comerciales o GPL-3.0 en visión y fonética: KlingAIResearch/LivePortrait libera su código bajo MIT, pero su archivo LICENSE advierte explícitamente que los modelos de detección de InsightFace son solo para investigación no comercial y deben sustituirse para uso comercial.

En síntesis de voz, el paquete Python estándar de Kokoro instala eSpeak NG (GPL-3.0), y el motor mantenido OHF-Voice/piper1-gpl migró de MIT a GPL-3.0.

Copyleft de red (AGPL-3.0): Proyectos sólidos como Postiz, Mixpost Lite (v3+), 0xsline/OpenChatCut, pireel y la aplicación web de pycaps son AGPL-3.0.

Puedes autoalojarlos como herramientas externas separadas para uso propio, pero nunca integrar su código dentro de un servicio web propio expuesto a terceros sin liberar todo el código fuente modificado.

Repositorios sin archivo LICENSE o archivados: Proyectos como wshuyi/remotion-video-skill o remotion-dev/template-tiktok carecen de licencia explícita (por defecto, todos los derechos reservados).

Asimismo, gyoridavid/short-video-maker (MIT) fue archivado el 1 de diciembre de 2026 y Supertonic 3 dejó de recibir soporte y parches el 23 de julio de 2026; deben tomarse solo como referencia conceptual.

Frontera GPL/LGPL de FFmpeg: FFmpeg es LGPL v2.1+ por defecto, pero las compilaciones con --enable-gpl (necesarias para libx264 y libx265) convierten todo el binario en GPL-2.0+.

Para preservar una licencia permisiva en tu proyecto sin obligaciones copyleft de distribución, invoca el binario ffmpeg instalado en el sistema exclusivamente como subproceso externo, sin enlazar sus librerías (libavcodec) ni redistribuir binarios GPL empaquetados.

## 3. Motor Creativo Híbrido: Formato Visual, Voz IA, Música y Estándar 9:16

### Decisión Dinámica del Formato Visual por el Agente Director

En vez de encerrar la producción en un formato único, tu agente Director Creativo debe clasificar cada solicitud según el perfil, el objetivo de campaña y el material de origen, proponiendo uno de cinco arquetipos visuales (o una combinación híbrida) y dejando constancia de su criterio dentro del batch de 3 variantes para tu revisión:Arquetipo VisualCaso de Uso ÓptimoMotor Principal (Permisivo)Criterios Técnicos para el Agente1.

Recorte Activo / Split-ScreenModo A: podcasts, entrevistas, tutoriales o vlogs de tu canal de YouTube.

LR-ASD (MIT) + PySceneDetect (BSD-3) + OpenShorts / AutoClip + pycapsAlternar dinámicamente entre seguimiento de rostro suavizado, plano dividido vertical (2 hablantes) o facecam arriba + pantalla abajo.

Aplicar zoom punch-in en picos de energía o risas.2.

Demo de App / Motion GraphicsModo B: publicidad vertical de una nueva app, SaaS, comparativas de datos o product launch.

HyperFrames (Apache-2.0) + capturas Playwright (390×844) + gestos Lottie (claude-remotion-editor, MIT)El agente inspecciona el repositorio o URL de la app (patrón latent-spaces/brag), captura flujos reales en modo oscuro/claro con Playwright, los encuadra en un mockup móvil 9:16 y anima cursores táctiles, tarjetas tipográficas y gráficas con GSAP.3.

Explicador Híbrido (B-Roll + Tipografía Cinética)Modo B: campañas educativas, ganchos de problema-solución o narrativa faceless.

HyperFrames + Pexels API (200 req/h, 20k/mes gratis; ampliable gratis con atribución) + Pixabay API (100 req/min, caché obligatoria 24h)Usar código web para titulares, listas y transiciones nítidas en lugar de pedir texto a modelos de vídeo generativo, que suelen distorsionar letras y números.

Revisar las licencias de stock cuando aparezcan personas, marcas o logotipos reconocibles.4.

Escenas Sintéticas de Alto ImpactoModo B: ganchos visuales (scroll-stoppers) de 3–5s imposibles de grabar o cubrir con stock.

Wan 2.2 TI2V 5B / I2V A14B (Apache-2.0) o imágenes previas animadas vía I2VInsertar clips cortos dentro de una composición HyperFrames para conservar legibilidad tipográfica y sincronía exacta.

Activar obligatoriamente la bandera de contenido sintético del AI Act.5.

Presentador Híbrido / Avatar UGCModo B: anuncios testimoniales o explicadores donde un rostro humano mejora la retención.

MuseTalk 1.5 (MIT) sobre vídeo base propio autorizadoNo emplear LivePortrait sin reemplazar previamente su detector InsightFace (no comercial).

Etiquetar siempre como contenido sintético.

### Voz IA Realista en Español y Multilingüe (Auditoría Diciembre 2026)

El ecosistema de TTS local de pesos abiertos ha alcanzado a finales de 2026 una calidad plenamente utilizable en producción comercial a coste cero por carácter, pero la elección depende de tu hardware local y de verificar estrictamente la licencia de los pesos (no solo la del código).

En español concreto, aún escasean benchmarks independientes ciegos comparando los lanzamientos del último trimestre de 2026, por lo que conviene validar con muestras propias de tu guion antes de fijar una voz de marca.

Modelo TTSLicencia (Código / Pesos)Idiomas y Cobertura de EspañolClonación / Dirección ActoralHardware MínimoVeredicto para Tu Pipeline (dic. 2026)Qwen3-TTS (Alibaba, ene. 2026)Apache-2.0 / Apache-2.010 idiomas, con español confirmado explícitamente.

Clonación 3s (Base) o dirección actoral por instrucciones de texto (VoiceDesign / CustomVoice, hasta 200 caracteres).

GPU NVIDIA CUDA (~6 GB+ VRAM; tamaños 0.6B y 1.7B; latencia ~97 ms declarada).

Opción Principal en Español si tienes GPU NVIDIA.

Licencia limpia y mantenimiento activo.

Matiz comunitario: Base clona bien pero sin control expresivo, mientras VoiceDesign ofrece expresión a costa de menor consistencia entre tomas.

ZONOS3-Mini (Zyphra, nov. 2026)MIT / Apache-2.043 idiomas, salida de estudio a 44,1 kHz (verificar muestra en español al instalar, ya que no hay benchmark independiente en español aún).

Clonación zero-shot desde clip hasta 60s sin transcripción + 27 voces base.

GPU CUDA, Apple Silicon (MLX), CPU (ggml) o WebGPU (800M MoE, ~100M activos).

Opción Principal si usas Apple Silicon / CPU o buscas 44,1 kHz.

Máxima portabilidad de hardware y licencia comercial intachable.

NVIDIA Magpie TTS MultilingualNVIDIA Open Model License (comercial permitido)9–12 idiomas, con español confirmado explícitamente (Elo 1.066 en Speech Arena, checkpoint v2602).

Voces fijas sin clonación zero-shot.

GPU NVIDIA sobre framework NeMo (364M parámetros).

Alternativa muy estable para locución corporativa fija en español sin necesidad de clonar voz.

Kokoro-82M vía kokoro-onnxApache-2.0 / Apache-2.08 idiomas (54 voces; muy sólido en inglés, voces menos completas fuera del inglés según análisis de Yaps).

No clona; control de velocidad (0,25–4,0×).

CPU pura (generó 25s de audio en 8,9s en portátil sin GPU en pruebas de CSuite).

Fallback CPU ultrarrápido y campañas en inglés.

Usar kokoro-onnx (actualizado dic. 2026) y revisar la dependencia GPL-3.0 de eSpeak NG.

Chatterbox Multilingual V3MIT / MIT23–25 idiomas.

Clonación expresiva (reseñas del sector citan 65,3% de preferencia frente a ElevenLabs en comparativas ciegas).

GPU (~4 GB+ VRAM) o Apple MPS.

Secundario con cautela: Resemble AI lo retiró de mantenimiento en agosto de 2026 e incrusta la marca de agua inaudible Perth.

Vía Cloud (Escape Valve)Comercial (API)Español de máxima naturalidadClonación y actuación avanzada$0 hardwareElevenLabs API ($0,04/1k car. v4 Turbo; $0,08 v4), Fish Audio API ($15/1M car. con derechos comerciales) o Replicate (Qwen3-TTS ~$0,008 por clip de 30s) para anuncios prioritarios.

A EVITAR en ProducciónVarias———XTTS-v2, F5-TTS, Fish S2 Pro, Voxtral TTS y Phonon 40M español son no comerciales. edge-tts (endpoint no oficial de Microsoft) sufre bloqueos recurrentes HTTP 403 en Europa por cambios DRM Sec-MS-GEC v2 y picos de latencia >50s; reservar solo para pruebas desechables.

Regla de ingeniería obligatoria para el harness TTS: en una prueba comparativa publicada por Dograh sobre siete modelos abiertos, todos los modelos fallaron sistemáticamente al leer fechas (la puntuación más alta de cualquier modelo en fechas fue 0,23 y Kokoro-82M obtuvo 0,10, pese a lograr 0,97 en divisas).

Además, la estabilidad en producción depende tanto del arnés (segmentación, pausas, reintentos y pronunciación) como del propio modelo.

Por ello, tu agente de guion debe producir siempre dos textos paralelos por escena: caption_text para pantalla (ej. "30/12/2026 — 49€") y tts_spoken_text normalizado fonéticamente (ej. "treinta de diciembre de dos mil veintiséis, cuarenta y nueve euros").

### Gestión de Música y Efectos de Sonido (SFX): Cero Reclamaciones y Legalidad Publicitaria

Cuando una misma pieza vertical se publica en YouTube Shorts, Instagram Reels, TikTok y X —y muy especialmente en campañas promocionales de apps (Modo B)—, la pista musical es el principal foco de silenciamientos o bloqueos por derechos.

Las canciones virales (trending sounds) de TikTok e Instagram están prohibidas para uso comercial y publicitario, incluso dando crédito al autor.

Aunque la TikTok Commercial Music Library ofrece más de 600.000 pistas preaprobadas para marcas, sus términos prohíben publicar ese vídeo fuera de TikTok, y exactamente la misma restricción de plataforma aplica a Meta Sound Collection.

En consecuencia, cualquier vídeo maestro destinado a distribución cruzada necesita audio comercial agnóstico de plataforma (o dejar sin música horneada únicamente la copia enviada como borrador a TikTok Inbox para añadir un sonido comercial en la app).

Las bibliotecas gratuitas tradicionales tampoco resuelven el problema por sí solas.

Aunque Pixabay Music es gratuito para uso comercial, una auditoría publicada por el proveedor de música IA Mubert reportó que cerca de 1 de cada 4 pistas revisadas en Pixabay disparó una reclamación automática de Content ID en YouTube —incluidas pistas sin el icono de escudo—, obligando a archivar certificados y disputar reclamaciones que pueden tardar hasta 30 días, un problema ampliamente corroborado por creadores en los foros de YouTube.

De forma similar, la API gratuita de Jamendo mezcla pistas Creative Commons no comerciales, y su catálogo comercial con AdKey no elimina por completo reclamaciones de terceros.

Para eliminar reclamaciones en un pipeline automatizado, implementa este esquema de audio en tres capas:Música original generada localmente con ACE-Step 1.5 (MIT): Lanzado en enero de 2026, es destacado en evaluaciones de 2026 como la opción abierta más capaz con pesos comerciales permisivos (MIT en v1.5; Apache-2.0 en v1-3.5B).

Funciona con solo 4–6 GB de VRAM (NVIDIA CUDA, AMD ROCm, Apple Silicon MLX, Intel XPU y descarga a CPU) y genera pistas de 30 segundos en 2–10 segundos en GPUs de consumo (o ~$0,01–$0,03 por canción en GPU bajo demanda).

Pasando [instrumental] en el campo de letras se evitan voces indeseadas y, al tratarse de audio original, no existe en bases de Content ID. (Su principal debilidad frente a Suno es una menor adherencia estricta al prompt, por lo que conviene pre-generar un banco de pistas y curar las mejores; descarta Meta MusicGen por pesos CC BY-NC y Udio por bloquear descargas tras su acuerdo con Universal Music en octubre de 2025).

Bóveda local etiquetada + Safelist opcional: Mantén una carpeta local de 30–50 bases instrumentales etiquetadas por BPM, género y estado de ánimo (generadas con ACE-Step 1.5 o complementadas con una suscripción económica con channel safelisting como Uppbeat Pro/Business, desde $5,59 a $13,99/mes, que cubre publicación comercial multiplataforma y previene reclamaciones).

Efectos de Sonido (SFX) estrictamente CC0 y masterización determinista: Usa micro-efectos de transición y UI (whoosh, pop, clics) únicamente bajo licencia CC0 (Dominio Público) a través de lotsofsounds/free-sound-effects-api (muestras CC0 sin clave y servidor MCP oficial https://api.lotsofsounds.com/mcp), los packs CC0 de Kenney, o la API de Freesound filtrando obligatoriamente por licencia CC0 para descartar archivos CC-BY o NC.

Todo vídeo final debe pasar por una mezcla determinista en FFmpeg que aplique normalización a -16 LUFS, micro-fades de 30 ms en cada corte de audio y auto-ducking dinámico de la música bajo la voz (patrón implementado en fablecut_auto_duck).

### Estándar Universal de Codificación 9:16 y Zonas Seguras Multiplataforma

Un fallo clásico de los pipelines agénticos es ubicar subtítulos, titulares o interfaces de apps en las franjas donde Reels, Shorts y TikTok superponen avatares, botones laterales y descripciones, o exportar MP4 sin el átomo moov al inicio del contenedor (causa de rechazos silenciosos en la API de Instagram).

Estandarizar todas las plantillas de HyperFrames, pycaps y OpenShorts dentro de un único lienzo maestro 9:16 con zonas seguras estrictas elimina re-renders específicos por red.

Tu agente debe ejecutar esta receta maestra de FFmpeg como paso final inmutable (manteniendo la tasa de fotogramas nativa si ya está en 23–60 fps para evitar duplicación de cuadros, y fijando 1080×1920 porque la API de Instagram rechaza anchos superiores a 1.920 px y limita los archivos a 300 MB):

```bash
ffmpeg -y -i rendered_raw.mp4 \
  -vf "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,format=yuv420p" \
  -c:v libx264 -profile:v high -level 4.1 -crf 18 -maxrate 14M -bufsize 28M -g 60 -sc_threshold 0 \
  -c:a aac -b:a 128k -ar 48000 -ac 2 \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11" \
  -movflags +faststart \
  output_master_9x16.mp4
```

Antes de abrir el batch de 3 variantes a tu revisión humana, el pipeline ejecuta un Pre-Flight QA Determinista (patrón de Mocdew/ai-clipper y kajisho5/ffmpeg-skill) que verifica localmente sin consumir cuota de LLM: ausencia de fotogramas negros o congelados, ausencia de silencios prolongados, sonoridad en el entorno de -16 LUFS, duración ≤180s (garantizando clasificación como YouTube Short y elegibilidad de recomendación en Instagram Reels), átomo moov al inicio, peso <300 MB y generación de una hoja de contacto (contact sheet) para confirmar visualmente que ningún elemento invade las zonas de exclusión.

## 4.

Orquestación Agéntica y Optimización de Cuotas (Claude Pro + Google AI Pro)

Exprimir suscripciones estándar de $20/mes de forma repetible y conforme a políticas a finales de 2026 exige incorporar tres cambios operativos recientes que han dejado obsoletos muchos flujos anteriores:Migración de Gemini CLI a Google Antigravity CLI (agy) y cuota unificada: El 18 de junio de 2026, gemini-cli dejó de servir a cuentas individuales gratuitas, Google AI Pro y Ultra, siendo sustituido sin coste adicional por Google Antigravity CLI (agy).

Desde el 19 de mayo de 2026, Google AI Pro ($19,99/mes) opera con una cuota única compartida entre modelos Flash y Pro ponderada por su precio de API, con recarga cada 5 horas hasta un techo semanal (sujeto a capacidad del sistema).

Como ilustra el anuncio oficial de Antigravity, si un modelo Flash cuesta 8 veces menos por token que un modelo Pro, puedes procesar proporcionalmente 8 veces más volumen de tokens en Flash sobre el mismo presupuesto.

Además, agy usage --json devuelve el campo exacto remaining_fraction para que tu orquestador verifique cuota antes de lanzar un batch.

Desactiva useG1Credits en ~/.gemini/antigravity-cli/settings.json para garantizar que no haya cargos por exceso.

Bug documentado en Antigravity CLI con --agent: Reportes técnicos reproducidos en el foro oficial de Google AI Developers a finales de noviembre y diciembre de 2026 mostraron que lanzar agentes personalizados con agy --agent o agy acp --agent en las versiones 1.5.17/1.5.18 consumía entre 3,6× y 4× más cuota Gemini que el agente por defecto para prompts idénticos.

Mitigación preventiva: invoca agy con el agente por defecto inyectando el rol vía Skills o prompts estructurados (o fija 1.5.16 / comprueba con agy usage --json antes y después si ya está corregido en tu versión).

Frontera legal y de cuota en Claude Pro ($20/mes) y respaldo con Codex: Claude Pro incluye Claude Code bajo los Términos de Servicio de Consumidor, compartiendo ventana de 5 horas y tope semanal entre claude.ai, Claude Desktop y Claude Code.

Según el análisis legal publicado en octubre de 2026 sobre los términos de Anthropic, usar el binario oficial de Claude Code en tu propia máquina para flujos individuales está permitido, pero no debes montar servicios en la nube ni wrappers automatizados multiusuario autenticados con la sesión OAuth de tu plan Pro.

Para automatización desatendida en servidor o escala comercial corresponden claves de API (Términos Comerciales); ten en cuenta que, desde el 7 de octubre de 2026, los planes superiores de Anthropic ($100/mes Max 5× y $200/mes Max 20×/Ultra) incluyen $100 y $200 mensuales en créditos de API de plataforma válidos para claude -p y el Agent SDK.

Adicionalmente, la Política de Uso de Anthropic (vigente desde el 12 de noviembre de 2026) prohíbe expresamente personas falsas, campañas engañosas (astroturfing) y automatización de spam: tu sistema multiperfil debe gestionar únicamente canales y campañas legítimos. (Si también pagas ChatGPT Plus $20/mes, Codex CLI añade una bolsa paralela en ventanas de 5 horas —350 a 3.000 mensajes en modelos ligeros como GPT-6 Luna según guías de límites de Codex— útil como respaldo).

### Matriz de Enrutamiento por Capas (Principio Zero-Frame-Dumping)

La clave para que una suscripción Claude Pro y una Google AI Pro sostengan producción recurrente sin agotar las ventanas de 5 horas es el principio de browser-use/video-use: el LLM nunca ingiere el vídeo fotograma a fotograma.

Mientras que volcar 30.000 fotogramas supone unos 45 millones de tokens de ruido, entregar una transcripción estructurada (~12 KB de texto) y solicitar hojas de contacto PNG (timeline_view / fablecut_frame) únicamente en puntos de corte ambiguos o durante el QA final reduce el consumo de tokens en órdenes de magnitud.

Nivel de EjecuciónMotor / SuscripciónTareas Asignadas en el PipelineCoste / Impacto en CuotaNivel 0: Determinista y LocalPython/Node, FFmpeg, WhisperX/whisper.cpp, LR-ASD, PySceneDetect, Qwen3-TTS/ZONOS3-Mini, ACE-Step 1.5, pycaps, Ollama local (qwen2.5:7b / qwen3.5:4b)Descarga, transcripción, detección de cortes y hablante activo, normalización de audio, renderizado MP4, verificación pre-flight y transformaciones rutinarias de JSON.$0 y 0% de cuota Pro.

Absorbe prácticamente todo el cómputo pesado multimedia.

Nivel 1: Alto Volumen y Multimodal LigeroGoogle AI Pro vía agy (modelos Flash en pool unificado, comprobando agy usage --json antes del batch)Lectura de transcripciones largas (1–2h de YouTube), preselección y puntuación de candidatos, revisión de hojas de contacto PNG, borrador inicial del batch de 3 variantes HyperFrames y copys por red.

Incluido en $19,99/mes.

El uso prioritario de Flash maximiza drásticamente el volumen por ventana de 5h.

Nivel 2: Dirección de Alta Precisión y Código ComplejoClaude Pro vía Claude Code / Claude Desktop (persistiendo estado compacto en project.md)Estrategia creativa de campañas prioritarias (anuncios de app), guiones de retención crítica en español, depuración de animaciones GSAP/HyperFrames y aplicación quirúrgica de pines visuales de FrameJam.

Incluido en $20/mes.

Al recibir contextos breves y pines exactos, cada ronda HITL consume una fracción acotada de la ventana de 5h.

Nivel 3: Automatización Cloud 24/7Scripts deterministas en Cloudflare Workers / D1 (o micro-VPS) + clave API comercial solo si se requiriera LLM en nubePublicación en cola programada, reintentos con backoff, rotación atómica de tokens OAuth y (en v2) ingesta periódica de analítica.$0 en tokens LLM (código determinista puro; sin conflicto con ToS de consumo).

## 5.

Flujo Human-in-the-Loop Minimalista: Batch de 3 Variantes e Interfaz Óptima

Elegir bien la interfaz HITL evita caer en dos extremos improductivos: operar únicamente desde el chat de Antigravity, Codex o Claude Desktop funciona muy bien como plano de mando para lanzar campañas y aprobar comandos, pero resulta torpe para comparar 3 vídeos 9:16 con sonido o indicar dónde un subtítulo pisa un botón; a la inversa, programar un dashboard web propio desde cero consume semanas de mantenimiento antes de publicar una sola pieza.

La solución más eficiente en v1 es un esquema híbrido de «Plano de Mando Nativo + Visor Especializado vía MCP» apoyado en moritzkremb/framejam (MIT).

FrameJam corre localmente como un único proceso Node (http://localhost:2400), almacena proyectos en JSON plano (~/.framejam) y revisa cualquier archivo MP4 independientemente de que provenga de HyperFrames, FFmpeg, OpenShorts o Remotion.

Cuando dejas un pin visual sobre un fotograma, seleccionas un tramo de la línea de tiempo o comentas una palabra de la transcripción (whisper.cpp) y pulsas Finish review, sus herramientas MCP (wait_for_feedback / get_feedback) devuelven al agente el timestamp exacto, la cita textual y el fotograma con el pin dibujado sobre la coordenada exacta.

El bucle operativo de revisión queda reducido a cinco pasos secuenciales con un objetivo de intervención humana de pocos minutos por batch:Lanzamiento del Batch (1 comando en tu app de IA): Invocas el skill del proyecto (ej. "Genera un batch de 3 variantes para la campaña mi-app-v1 en el perfil marca_es" o "Extrae 3 variantes del vídeo <URL>").

El agente valida cuota, lee el campaign_brief.json y construye 3 variantes diferenciadas en enfoque o arquetipo (por ejemplo: Variante 1 gancho de problema + demo móvil en HyperFrames; Variante 2 explicador rápido con B-roll + voz local; Variante 3 comparativa visual de datos).

Pre-renderizado Ágil y Auto-QA: Para iterar sin demoras, el pipeline puede previsualizar primero en storyboard o 480p (donde corregir guion, ritmo y encuadre no cuesta tiempo de render pesado) o renderizar directo a 1080p en piezas breves (<30s), pasa el Pre-Flight QA determinista, genera una vista local batch_compare.html de 3 columnas y abre las sesiones en FrameJam vía open_review.

Revisión Visual y Pines Puntuales: En el navegador junto a tu terminal, comparas las 3 variantes, descartas dos y en la candidata ganadora marcas 1–3 ajustes puntuales con pines (ej. pin en 00:04: «subir titular 80 px»; comentario en transcripción: «acortar frase final») y pulsas Finish review.

Iteración Quirúrgica: El agente recibe los pines y fotogramas anotados por wait_for_feedback, actualiza solo los nodos afectados del VariantManifest (re-codificando únicamente los segmentos modificados cuando aplica el patrón incremental de ffmpeg-skill, que reduce tiempos de 24s a ~6s en cambios puntuales de subtítulos o títulos), masteriza en 1080×1920 y publica la v2 con add_version. (Si alguna vez prefieres mover un corte manualmente en una línea de tiempo estilo Premiere, ronak-create/FableCut (MIT) permite co-editar el mismo project.json en vivo con el agente sin bloqueos).

Aprobación y Encolado: Con una instrucción ("Aprueba v2 y programa para mañana 19:00 CET en YouTube, IG y X, más borrador en TikTok"), el agente sube el master 1080×1920 a Cloudflare R2, crea los registros idempotentes en publish_jobs y delega la publicación al plano cloud.

## 6.

Estrategia de Publicación Multiplataforma (v1 vs.

Pospuestas)

La publicación automatizada es el punto donde más proyectos fracasan por basarse en documentación previa a 2026 o subestimar las auditorías de plataforma.

A diciembre de 2026 existen brechas notables en capacidad diaria, estructura de precios y fricción de aprobación entre tus cuatro plataformas objetivo.

### Evaluación Detallada por Plataforma y Comparativa de Vías

PlataformaVía Óptima v1Requisitos y Cuotas Reales (dic. 2026)Trampas Críticas y Mitigación¿Por qué NO Open-Source/Browser en v1?

YouTube ShortsAPI Oficial Directa (YouTube Data API v3)Gratis. 100 videos.insert/día en su propio cupo (desde jun. 2026) + 100 search.list/día + 10.000 unidades/día para el resto.

La documentación oficial de Google (actualizada el 23 nov. 2026) confirma que proyectos no verificados pueden subir en public/unlisted sin auditoría (cambio efectivo desde el 2 nov. 2026).

Shorts: 9:16 o 1:1 hasta 3 min.

Programación nativa con status.publishAt.

Miniaturas custom en Shorts disponibles tras procesado desde 3 nov. 2026.

Trampa OAuth de 7 días: las apps externas en modo Testing caducan el refresh_token cada 7 días (invalid_grant).

Solución: pasar la pantalla de consentimiento a Production (permite hasta 100 usuarios propios sin verificación de marca, o usar tipo Internal en Google Workspace) e implementar alertas ante revocaciones inesperadas (algunos desarrolladores han reportado caducidades anómalas en apps personales no verificadas).

Selenium o Playwright resultan frágiles e innecesarios cuando la API oficial es gratuita, estable y ejecuta la programación en servidores de Google.

Instagram ReelsAPI Oficial Directa (Instagram API with Instagram Login, graph.instagram.com)Gratis.

Solo cuentas Business o Creator (Basic Display cerrada el 4 dic. 2024).

No requiere página de Facebook (Meta también introdujo Unified Login en nov. 2026 con Business Portfolio).

En Standard Access (Development Mode) puedes publicar en cuentas propias o de usuarios con rol en la app sin pasar App Review ni Business Verification (solo necesarios si incorporas clientes externos).

Límite seguro: 50 publicaciones/24h (el endpoint content_publishing_limit aplica 50 pese a que otra sección de la guía mencione 100).1) Exige URL pública accesible por Meta (resuelto con Cloudflare R2). 2) Átomo moov al inicio o falla en silencio. 3) Tokens de 60 días sin refresh_token: renovar automáticamente cuando resten <7–14 días; añadir nuevos scopes invalida tokens existentes. 4) Sin programación nativa: dispara media_publish desde tu cola cloud. (Usar Facebook Login solo si luego necesitas anuncios de colaboración o subidas resumibles).

La automatización web en Instagram dispara bloqueos de sesión, desafíos 2FA y restricciones de cuenta con alta frecuencia.

X (Twitter)API Oficial Pay-per-Use (X API v2)Desde feb. 2026 no existe Free tier ni suscripciones mensuales para nuevos desarrolladores: prepago por uso.

Crear post: $0,015; leer post: $0,005; gestión/metadatos de medios: ~$0,005/petición.

Créditos promocionales de inicio hasta $70 ($20 + igualación $50, caducan a los 3 meses).

Vídeo desde sept. 2026: hasta 20 min / 8 GB en cuenta estándar (125 min / 16 GB Premium).

Revisión mínima; 100 posts/15 min.1) Recargo por enlaces ($0,20/post desde abr. 2026): cualquier URL en el post o respuesta cuesta 13,3× más y, según estimaciones de ClimbX, puede reducir el alcance un 50–90%.

En publicidad de apps, muestra el CTA en pantalla y en la bio, jamás URL en el tweet automatizado. 2) Límite empírico de chunks: en pruebas de abril de 2026 documentadas por Socialync, los bloques de 8 MB en APPEND devolvieron HTTP 413 mientras que 4 MB funcionaron. 3) Coste de 90 vídeos/mes sin enlaces: $1,35 en creación de posts más micro-cargos de subida/metadatos de medios (entorno de ~$2/mes).

Por ~$2/mes, la API oficial es mucho más fiable, barata y sostenible que mantener bots de navegador o proxies residenciales.

TikTokHíbrido v1: API Oficial Inbox (video.upload) o Puente Auditado con MCP (Posponer Direct Post propio y bots de navegador)API gratuita, pero Direct Post (video.publish) limita clientes no auditados a visibilidad SELF_ONLY, exige cuentas configuradas como privadas y tope de 5 usuarios/24h.

Además, según las directrices documentadas de auditoría, TikTok rechaza herramientas utilitarias destinadas únicamente a cuentas propias o de tu equipo.

Tras auditoría: ~15 posts/día/creador compartidos entre clientes, 6 init/min y chunks de 5–64 MB.1) Vía v1 limpia (Upload to Inbox): /v2/post/publish/inbox/video/init/ no exige auditoría, opera sobre cuentas públicas (tope de 5 borradores pendientes/24h) y permite finalizar en la app añadiendo música comercial nativa. 2) Rotación estricta de tokens: access token de 24h (verificar siempre expires_in devuelto) y refresh token de 365 días que rota en cada refresco invalidando el anterior; guardar ambos en una única transacción atómica. 3) Alternativa 100% desatendida en v1: usar un puente ya auditado con MCP que sí incluya TikTok —como PostWire (TikTok incluido en free tier de 1 negocio + MCP), Socialync (free 3 posts/mes, $20/mes 5 cuentas + MCP) o Postiz Cloud ($29/mes). (Ojo: el plan gratuito de Upload-Post excluye TikTok, y autoalojar Postiz AGPL-3.0 NO evita la auditoría).

Aunque existen soluciones permisivas —haziq-exe/TikTokAutoUploader (MIT, Phantomwright + Roboflow CAPTCHA), dreammis/social-auto-upload (MIT), Playwright MCP (Apache-2.0) y Camoufox / camofox-browser (Firefox MPL-2.0 / Python MIT, spoofing en C++)—, los selectores DOM de TikTok Studio se rompen frecuentemente, Camoufox sigue en beta y proyectos como Clipsmith advierten que el auto-posting por navegador es la vía más rápida a bloqueos y shadowban.

Posponer o aislar solo en cuentas experimentales.

Para estructurar tu propio módulo de publicación bajo licencia MIT, el diseño de seolcoding/sns-auto-uploader (interfaz unificada multiplataforma, adaptadores duales --adapter official / --adapter open, modo --dry-run, validación Pydantic y logs JSON estructurados para agentes) es una referencia muy limpia.

Respecto a los planificadores open-source completos —Postiz (AGPL-3.0, 40k estrellas, servidor MCP y cliente antoniolg/postiz-mcp MIT) y Mixpost (Lite MIT cubre solo Facebook, X y Mastodon; Pro cuesta $299 licencia única para Reels/TikTok/YouTube)—, solo aportan ahorro inmediato de fricción si contratas Postiz Cloud ($29/mes) para heredar sus aplicaciones ya aprobadas en Meta y TikTok; desplegarlos en tu propio servidor te devuelve exactamente el mismo trámite de registro y auditoría.

### Cumplimiento Regulatorio Obligatorio en España / UE (AI Act Art. 50)

Desde el 2 de agosto de 2026, las obligaciones de transparencia del Artículo 50 del Reglamento Europeo de IA (Reglamento UE 2024/1689) —bajo supervisión de la AESIA en España— exigen informar de forma clara cuando un vídeo, imagen o audio sintético o manipulado pueda inducir a error sobre su origen real.

Dado que la Comisión Europea audita el cumplimiento de transparencia en plataformas bajo la DSA, tu pipeline debe propagar automáticamente el indicador contains_synthetic_media desde el VariantManifest hasta los campos nativos de cada API:YouTube Data API v3: status.containsSyntheticMedia = true.

Instagram Graph API: is_ai_generated = true al crear el contenedor /media.

TikTok Content Posting API (Direct Post): post_info.is_aigc = true en post_info.

X y textos complementarios: incluir divulgación concisa en el copy cuando se emplee locución clonada o metraje fotorrealista sintético, evitando herramientas de borrado de metadatos o alteración de hashes pensadas para ocultar origen sintético.

## 7.

Arquitectura Multiperfil, Multiobjetivo y Preparación para Analítica (v2)

Aunque el bucle analítico cerrado se implementará en la v2, el diseño de datos y permisos OAuth debe quedar sellado en la v1 para evitar pérdidas irreversibles de historial.

El primer requisito crítico afecta a los permisos no retroactivos y ventanas de retención: en TikTok, los ámbitos video.list y user.info.stats no se aplican hacia atrás, de modo que una cuenta conectada en v1 sin ellos mostrará gráficos vacíos al activar v2 hasta reconectar; en Instagram, conviene solicitar instagram_business_manage_insights desde el inicio, teniendo en cuenta que los datos de cuenta solo se retienen ~90 días, las métricas de Stories expiran a las 24 horas y los datos de Reels tardan entre 24 y 48 horas en asentarse.

El segundo pilar es construir tu propia serie temporal de instantáneas (snapshots) y blindarte contra cambios de esquema en las APIs.

Tanto YouTube Data API como TikTok devuelven totales acumulados del momento y no series históricas diarias; sin una tabla propia analytics_snapshots que consulte en una curva de decaimiento (cada hora durante el día 1, diaria durante la primera semana y semanal después), no podrás medir la curva de retención inicial (en X conviene espaciar las lecturas porque cada consulta cuesta $0,005).

Además, durante 2025–2026 ambas APIs mayores sufrieron cambios de definición incompatibles con series antiguas: YouTube separó views (que ahora cuenta cada reproducción o bucle en Shorts) de engagedViews (visualizaciones reales tras el primer fotograma) y añadió en noviembre–diciembre de 2026 las dimensiones SHORTS_FEED y SHORTS_CONTENT_LINKS, exigiendo además refrescar o eliminar metadatos cacheados de la Data API cada 30 días; por su parte, el 15 de junio de 2026 Meta sustituyó impressions y reach por media_view sin rellenar histórico y con una regla severa: una sola métrica obsoleta en una llamada por lotes hace fallar toda la petición.

El tercer pilar es el aislamiento estricto multiperfil y la atribución por objetivo.

Cada cuenta debe referenciarse por un identificador interno propio —nunca usando el open_id de TikTok como clave primaria, ya que cambia si migras entre portales—, y nunca debes distribuir el mismo archivo MP4 idéntico entre varias cuentas propias.

Asimismo, dado que las medias de mercado varían enormemente por formato y objetivo (por ejemplo, el estudio de Socialinsider de 2026 sobre 69 millones de vídeos sitúa el engagement medio en 2,60% en TikTok, 0,45% en Reels y 0,30% en Shorts, observando en marcas mayor engagement en 15–30s y más vistas medianas en 120–180s), el esquema incorpora attribution_code y attributed_conversions para que en la v2 el agente optimice las campañas de apps hacia instalaciones o registros reales y no solo hacia visualizaciones.

El siguiente DDL relacional (compatible con SQLite, Cloudflare D1 y PostgreSQL) materializa el aislamiento multiperfil, la rotación segura de tokens con respaldo ante solapamiento, las claves de idempotencia en cola, la identidad de cuenta desacoplada de open_id y la atribución v2:

````sql
-- 1. Perfiles de marca / identidad creativa (multiperfil desde dia 1)
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,                 -- ej. 'prof_canal_principal', 'prof_app_fitness'
  name TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'es',
  brand_kit_json TEXT NOT NULL,        -- paleta, fuentes, logo_path, safe_zone_preset
  voice_config_json TEXT NOT NULL,     -- motor TTS, speaker_ref_path, velocidad, estilo
  audio_policy_json TEXT NOT NULL,     -- ace_step_prompts, sfx_pack, target_lufs (-16)
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. Cuentas sociales vinculadas con gestion atomica de tokens OAuth
CREATE TABLE social_accounts (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  platform TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'x', 'tiktok')),
  publish_mode TEXT NOT NULL CHECK (publish_mode IN ('official_api', 'tiktok_inbox', 'bridge_mcp', 'browser_isolated')),
  external_account_id TEXT NOT NULL,   -- NUNCA usar open_id de TikTok como PK; usar ID propio
  handle TEXT NOT NULL,
  oauth_scopes TEXT NOT NULL,          -- incluir scopes v2 de lectura desde v1
  access_token_enc TEXT,
  refresh_token_enc TEXT,
  prev_refresh_token_enc TEXT,         -- seguro ante ventana de solapamiento en rotacion TikTok
  access_expires_at TEXT,
  refresh_expires_at TEXT,
  token_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'needs_reauth', 'paused')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. Campanas multiobjetivo (Modo A o Modo B)
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  mode TEXT NOT NULL CHECK (mode IN ('source_clip', 'zero_source')),
  objective TEXT NOT NULL CHECK (objective IN ('repurpose', 'app_promo', 'organic_growth', 'lead_gen')),
  title TEXT NOT NULL,
  brief_json TEXT NOT NULL,            -- producto/app_repo, target_audience, cta, banned_words
  allowed_archetypes_json TEXT NOT NULL,
  attribution_code TEXT,               -- UTM / codigo promo para medicion de conversion v2
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4. Batches HITL (agrupan las 3 variantes generadas para revision)
CREATE TABLE content_batches (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  source_ref TEXT,                     -- URL YouTube / ruta local (Modo A) o NULL (Modo B)
  source_hash TEXT,                    -- evita reprocesar transcripciones/cache
  status TEXT NOT NULL CHECK (status IN ('generating', 'in_review', 'approved', 'discarded')),
  winner_variant_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 5. Variantes (3 por batch; guardan genealogia creativa para aprendizaje v2)
CREATE TABLE variants (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES content_batches(id),
  variant_slot INTEGER NOT NULL CHECK (variant_slot IN (1, 2, 3)),
  version INTEGER NOT NULL DEFAULT 1,
  visual_archetype TEXT NOT NULL,      -- 'active_clip', 'app_demo_hf', 'broll_kinetic', 'ai_hybrid'
  hook_strategy TEXT NOT NULL,         -- etiqueta taxonomica para analisis v2
  manifest_json TEXT NOT NULL,         -- contrato declarativo completo (guion, escenas, audio)
  local_mp4_path TEXT,
  r2_object_key TEXT,                  -- clave temporal en Cloudflare R2 (expira en 7d)
  r2_public_url TEXT,
  framejam_review_id TEXT,             -- vinculo con sesion HITL FrameJam
  duration_sec REAL,
  contains_synthetic_media INTEGER NOT NULL DEFAULT 0, -- AI Act Art. 50
  qa_report_json TEXT,                 -- resultado Pre-Flight QA (LUFS, moov, safe_zone)
  llm_routing_log_json TEXT,           -- trazabilidad de cuotas (agy/claude/local)
  status TEXT NOT NULL CHECK (status IN ('draft', 'qa_failed', 'ready_review', 'winner', 'rejected')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 6. Cola de publicacion multiplataforma (idempotente y desacoplada por red)
CREATE TABLE publish_jobs (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES variants(id),
  social_account_id TEXT NOT NULL REFERENCES social_accounts(id),
  idempotency_key TEXT UNIQUE NOT NULL, -- evita publicaciones duplicadas en reintentos
  scheduled_at TEXT NOT NULL,           -- ISO-8601 UTC
  platform_payload_json TEXT NOT NULL,  -- titulo/copy adaptado, sin URLs en X, flag AI
  status TEXT NOT NULL CHECK (status IN ('queued', 'uploading', 'processing', 'published', 'inbox_sent', 'failed')),
  remote_container_id TEXT,             -- IG container_id o TikTok publish_id
  remote_post_id TEXT,                  -- ID final para cruzar en Analitica v2
  remote_post_url TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  published_at TEXT
);

-- 7. Preparacion v2: Serie temporal inmutable de metricas (sin mezcla con backfill roto)
CREATE TABLE analytics_snapshots (
  id TEXT PRIMARY KEY,
  publish_job_id TEXT NOT NULL REFERENCES publish_jobs(id),
  platform TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  hours_since_publish INTEGER NOT NULL, -- 1, 6, 24, 72, 168... (curva de decaimiento)
  views_raw INTEGER,                    -- YT views (incl. replays), TikTok views, IG media_views
  engaged_views INTEGER,                -- YT engagedViews (metrica real)
  avg_watch_sec REAL,
  avg_watch_pct REAL,                   -- retencion media
  likes INTEGER,
  comments INTEGER,
  shares INTEGER,
  saves INTEGER,
  attributed_conversions INTEGER,       -- v2: registros/instalaciones de app
  metric_schema_version TEXT NOT NULL DEFAULT '2026-Q4',
  raw_response_json TEXT
);


## 8. Blueprint de Construcción para tu Agente de IA (Estructura, Contratos y Hoja de Ruta)

Para que tu agente de código (Claude Code, Antigravity o Codex) construya el proyecto de manera modular, verificable y sin dependencias opacas, estructura el monorepo separando nítidamente orquestación (Skills/MCP), servicios locales deterministas y publicador cloud.

### Estructura Recomendada del Monorepo (vertical-studio/)

Ruta del MonorepoResponsabilidad TécnicaBloques Base y LicenciasAGENTS.md y .skills/Reglas de enrutamiento de cuotas (Nivel 0–3), política de bloqueo de licencias NC/GPL y Skills operativos (/vertical-batch, /app-promo, /apply-review).Patrones de video-use (MIT) y brag (MIT).packages/contracts/Esquemas Zod / Pydantic compartidos (CampaignBrief, VariantManifest, QAReport, PublishJob) y migraciones SQL.TypeScript + Python Pydantic v2 (patrón sns-auto-uploader).services/ingest-clipper/Modo A: descarga cacheada (yt-dlp), transcripción palabra a palabra (WhisperX/whisper.cpp), PySceneDetect, LR-ASD y recorte 9:16 + split-screen.openshorts (MIT), LR-ASD (MIT), PySceneDetect (BSD-3), WhisperX (BSD-2).services/campaign-engine/Modo B: inspección de repositorios/URLs de apps, capturas Playwright 390×844, plantillas HyperFrames (HTML/GSAP/Lottie), cliente stock Pexels/Pixabay y puente opcional a Wan 2.2 / MuseTalk.hyperframes (Apache-2.0), brag (MIT), claude-remotion-editor (MIT).services/audio-studio/Normalización fonética de fechas/cifras, adaptador TTS multi-motor (Qwen3-TTS / ZONOS3-Mini / Magpie / kokoro-onnx / escape cloud), generador musical ACE-Step 1.5 y biblioteca SFX CC0.Qwen3-TTS (Apache-2.0), ZONOS3-Mini (MIT/Apache-2.0), ACE-Step 1.5 (MIT), Lots of Sounds MCP.services/mastering-qa/Subtítulos CSS (pycaps), mezcla con auto-ducking, fades 30 ms, masterización FFmpeg (-16 LUFS, +faststart), Pre-Flight QA y generador de hojas de contacto PNG.pycaps (MIT), ffmpeg-skill / kinocut (MIT / Apache-2.0).services/hitl-bridge/Integración MCP con FrameJam (MIT) + generador de batch_compare.html de 3 columnas + traductor de pines visuales a parches de VariantManifest.moritzkremb/framejam (MIT).services/cloud-publisher/Worker desplegable en Cloudflare Workers + D1 + R2 (o micro-VPS Docker) con adaptadores oficiales (youtube.ts, instagram.ts, x.ts, tiktok_inbox.ts, bridge_mcp.ts), rotación atómica de tokens y cron.SDKs oficiales + node-twitter-api-v2 (Apache-2.0) + Cloudflare R2/D1.

### Contrato Declarativo Central (VariantManifest v1.0)

Tanto el Modo A como el Modo B compilan su plan creativo en una instancia validada de este contrato antes de renderizar, de forma que cada comentario recibido desde FrameJam parchee únicamente los campos afectados y re-renderice de manera determinista:

```json
{
  "schema_version": "1.0",
  "variant_id": "var_20261230_app_01",
  "campaign_id": "camp_app_launch_q1",
  "profile_id": "prof_app_es",
  "mode": "zero_source",
  "visual_archetype": "app_demo_hf",
  "hook_strategy": "pain_point_stat_3s",
  "compliance": {
    "contains_synthetic_media": true,
    "ai_disclosure_reason": "synthetic_voiceover_qwen3_tts"
  },
  "canvas": {
    "width": 1080,
    "height": 1920,
    "fps": 30,
    "safe_zone": { "top_px": 269, "bottom_px": 672, "left_px": 65, "right_px": 65 }
  },
  "audio": {
    "tts_engine": "qwen3_tts",
    "voice_ref": "profiles/prof_app_es/voice_master.wav",
    "music_track": "vault/ace_step_tech_upbeat_118bpm.wav",
    "music_ducking": true,
    "target_lufs": -16.0
  },
  "scenes": [
    {
      "id": "sc_01_hook",
      "duration_sec": 3.2,
      "renderer": "hyperframes",
      "template": "kinetic_hook_stat",
      "caption_text": "Pierdes 4h/semana haciendo esto",
      "tts_spoken_text": "Pierdes cuatro horas a la semana haciendo esto.",
      "sfx": [{ "asset": "sfx/cc0_whoosh_short.wav", "offset_sec": 0.0, "gain_db": -8 }]
    },
    {
      "id": "sc_02_demo",
      "duration_sec": 8.5,
      "renderer": "hyperframes",
      "template": "iphone_mockup_gesture",
      "media_asset": "captures/app_flow_dark_390x844.mp4",
      "caption_text": "Un clic y listo en 3 segundos",
      "tts_spoken_text": "Un clic y listo en tres segundos."
    }
  ],
  "platform_copy": {
    "youtube": { "title": "Automatiza tu flujo en 3 segundos #Shorts", "description": "...", "privacy": "private", "publish_at": "2026-12-31T18:00:00Z" },
    "instagram": { "caption": "Automatiza tu flujo en 3 segundos...", "share_to_feed": true },
    "x": { "text": "Así ahorras 4 horas a la semana con un solo flujo vertical.", "allow_urls": false },
    "tiktok": { "mode": "inbox_draft", "suggested_caption": "Automatiza tu flujo en 3s #app #productividad" }
  }
}

### Hoja de Ruta de Implementación para tu Agente (v1 en 4 Sprints)

Sprint 1 — Cimientos, Contratos y Fábrica Local de Render + Audio: Inicializar el monorepo, el DDL SQLite/D1, los validadores VariantManifest, el contenedor Docker para HyperFrames con /dev/shm ampliado, el adaptador TTS (Qwen3-TTS en GPU NVIDIA o ZONOS3-Mini en Apple Silicon/CPU) junto a ACE-Step 1.5, el módulo de subtítulos pycaps y mastering-qa con la receta maestra de FFmpeg (-16 LUFS, +faststart, verificación de zonas seguras).

Criterio de aceptación sugerido: un comando CLI genera un MP4 9:16 que supera el QA automático a partir de un VariantManifest de prueba sin intervención humana.

Sprint 2 — Doble Modo (Ingesta A + Campaña B) y Enrutador de Cuotas: Implementar services/ingest-clipper (descarga cacheada + WhisperX/whisper.cpp + PySceneDetect + LR-ASD + recorte 9:16 desde YouTube) y services/campaign-engine (captura Playwright 390×844 + 3 plantillas diferenciadas en HyperFrames).

Configurar los Skills del agente con chequeo previo de agy usage --json (evitando el flag --agent si la versión de Antigravity CLI sigue afectada por el bug de sobrecosto) y lectura exclusiva de transcripciones + hojas de contacto PNG.

Criterio de aceptación sugerido: ante una URL de YouTube (Modo A) o el brief de una app (Modo B), el sistema produce un batch de 3 variantes distintas validadas por QA.

Sprint 3 — Puerta HITL Minimalista (FrameJam MCP): Registrar framejam como servidor MCP stdio en Claude Code / Codex / Antigravity, añadir el índice visual batch_compare.html de 3 columnas y crear el skill /apply-review que consume pines y fotogramas anotados de wait_for_feedback, parchea el VariantManifest y adjunta la v2 mediante add_version.

Criterio de aceptación sugerido: completar de extremo a extremo el ciclo generar 3 variantes → anotar 2 pines visuales en el navegador → regenerar solo los cambios solicitados en pocos minutos de intervención humana.

Sprint 4 — Plano Cloud de Publicación Multiperfil (YouTube, Instagram, X y TikTok Inbox): Configurar el bucket Cloudflare R2 con expiración automática a 7 días y dominio público, desplegar la cola programada con refresco atómico de tokens (Meta 60 días, TikTok 24h con guardado atómico de rotación, Google OAuth en estado Production), e implementar los cuatro adaptadores con banderas containsSyntheticMedia / is_ai_generated / is_aigc, chunks ≤4 MB en X y modo --dry-run.

Criterio de aceptación sugerido: una variante aprobada se encola con un solo comando, se publica en cuentas propias de YouTube Shorts, Instagram Reels y X (sin URL), entrega el borrador en TikTok Inbox y almacena todos los remote_post_id listos para activar la captura de analytics_snapshots en la v2.
````
