# Bagnus Platform — Asistente de ingresos por WhatsApp

**Versión:** 1.2 · 11/12/2026

**Estado actual:** Etapa 1 completada/publicada por PR #14/#15 y receptor POC deshabilitado. El responsable aprobó el MVP por vertical slice y autorizó exclusivamente implementación **local del Hito 1**, migración/pruebas descartables y checklist Hito 0. Sin acceso al piloto, llamadas reales, publicaciones o cambios cloud. Hito 2 necesita revisión/aprobación posterior.

**Alcance vigente y precedencia:** [plan MVP actualizado](./plan.md). El resto de este brief conserva la visión amplia original; el roadmap técnico de su sección 11 queda sustituido. Clientes/máquinas existentes, corrección por nuevos audios y evaluación de treinta muestras se postergan. El Hito 1 solo prepara vistas previas, sin botones ejecutables ni escrituras de negocio. El [checklist Hito 0](./milestone0-checklist.md) separa requisitos cloud de desarrollo local.

**Módulo propuesto:** Intake Assistant (`whatsapp-intake`).

**Repositorio:** Bagnus Platform existente.

**Rama activa:** `feat/whatsapp-intake-h1`, desde `main`. La POC anterior utilizó `feat/whatsapp-intake` y `fix/whatsapp-audio-diagnostic`.

**Decisiones vigentes:** [plan aprobado](./plan.md) y [POC de proveedores](./poc-providers.md). Bagnus Platform está íntegramente en piloto, sin uso operativo ni usuarios productivos. Se reutilizarán el proyecto Vercel existente y `bagnus_pilot`, previa verificación de datos ficticios, respaldo y autorización específica antes de migrar. No crear otra infraestructura cloud permanente. Esta autorización no incluye despliegues ni escrituras en PostgreSQL cloud.

## 1. Contexto y objetivo

Bagnus Platform es el sistema de gestión de un taller de reparación de máquinas y herramientas. Su stack actual es Next.js, TypeScript, Prisma y PostgreSQL, con despliegue en Vercel. La arquitectura de referencia es un monolito modular con principios de Clean/Hexagonal Architecture. El repositorio ya contiene funcionalidades de clientes, máquinas, órdenes de reparación, presupuestos, pagos y auditoría. Codex deberá comprobar su estructura y contratos reales antes de diseñar la implementación.

El objetivo es permitir que el operador del taller (inicialmente, el padre del propietario del proyecto) envíe una nota de voz desde su WhatsApp habitual a un número de prueba dedicado. El sistema deberá:

1. Recibir y transcribir el audio en español.
2. Extraer los datos del cliente, la máquina y la falla informada.
3. Buscar clientes y máquinas existentes mediante las reglas del sistema.
4. Solicitar los datos obligatorios faltantes y resolver coincidencias ambiguas.
5. Enviar un resumen editable y solicitar confirmación explícita.
6. Crear o vincular el cliente y la máquina y registrar una orden de reparación de manera atómica.
7. Informar por WhatsApp el número de orden y el resultado real de la operación.

**Hipótesis a validar:** el ingreso por voz reduce la carga manual y resulta cómodo para el operador, manteniendo la calidad e integridad de los datos.

## 2. Alcance y restricciones

### Incluido en el piloto

- Un taller, un operador autorizado y un número de prueba de WhatsApp; permitir configurar otros operadores sin codificar sus teléfonos en el fuente.
- Audios, respuestas de texto y botones de confirmación, corrección y cancelación.
- Cliente nuevo o existente; máquina nueva o existente; alta de una orden de reparación por ingreso confirmado.
- Borradores persistentes, detección de coincidencias, manejo de fallos, reintento controlado y auditoría.
- Despliegue futuro sobre el Vercel existente y `bagnus_pilot`, con datos ficticios verificados. Pruebas automatizadas de integración siempre en PostgreSQL descartable separado. La POC de Etapa 1 no necesita base de datos ni despliegue.
- Objetivo de costo incremental y total del piloto: USD 0/mes, sujeto a cuotas, condiciones de uso y servicios ya disponibles. No habilitar facturación, upgrades ni servicios pagos sin aprobación expresa.

### Fuera de alcance

- Agente autónomo generalista, ejecución de SQL generado por IA o acceso directo del LLM a la base de datos.
- Presupuestos, pagos, cambios de estado de reparaciones, notificaciones a clientes y otras operaciones del negocio mediante el asistente.
- Multi-tenancy, microservicios, Kubernetes, Kafka, RabbitMQ, RAG, MCP, bases vectoriales y frameworks de agentes.
- n8n u otros orquestadores externos, Ollama local, GPU propia o cualquier PC que deba permanecer encendida.
- Fotos, documentos, llamadas en tiempo real, múltiples ingresos simultáneos por operador y plantillas de WhatsApp salientes fuera de la ventana permitida.

El sistema debe poder evolucionar hacia producción sin una reescritura del núcleo. No se requiere implementar anticipadamente toda la infraestructura de producción.

## 3. Decisiones tecnológicas

| Capa | Elección inicial | Criterio |
|---|---|---|
| Canal | Meta WhatsApp Cloud API | Integración oficial, número de prueba y webhook HTTPS. |
| Transcripción | Groq, `whisper-large-v3` | Español (`es`), vocabulario del taller; comparar con Turbo solo si resulta útil. |
| Extracción | Groq, `openai/gpt-oss-20b` | Salida estructurada mediante JSON Schema estricto, si la prueba de integración confirma compatibilidad con el esquema. |
| Validación | Zod y validadores existentes | Esquemas de entrada/salida y reglas de negocio determinísticas. |
| Orquestación | Next.js Route Handlers + TypeScript | Flujo fijo, máquina de estados simple. SDK oficial de Groq o HTTP; AI SDK opcional solo si reduce complejidad demostrablemente. |
| Ejecución | Vercel, runtime Node.js compatible con el proyecto | `after()` de Next.js para el piloto, con persistencia y recuperación explícita. |
| Persistencia | Prisma + PostgreSQL | Reutilizar repositorios, unidades de trabajo y servicios existentes. |
| Pruebas y CI | Herramientas actuales del repositorio | Adaptar las pruebas a sus convenciones, sin duplicar infraestructura. |

Los nombres de modelos, versiones de Graph API, límites y tiempos de espera deben ser configurables. No implementar un segundo proveedor de IA durante el piloto. No fijar una alternativa de modelo que no haya sido verificada.

### Condiciones de servicios externos

- Vercel Hobby se limita a uso personal/no comercial. El piloto debe ser una demostración no operativa, incluso si el operador prueba el flujo. Antes de utilizarlo para el trabajo real del taller se deberá aprobar un plan apto para uso comercial o migrar el hosting.
- Groq ofrece cuotas gratuitas y documenta salida estructurada estricta para GPT-OSS 20B. Confirmar disponibilidad, límites de audio, solicitudes y tokens en la cuenta antes de realizar pruebas reales. La forma válida del JSON no garantiza que los datos sean verdaderos.
- Meta ofrece recursos de prueba para Cloud API. Confirmar destinatarios autorizados, vigencia de tokens, versión de API y condiciones de mensajería. Usar token temporal para primeras pruebas si corresponde; gestionar credenciales de larga duración solamente cuando sean necesarias y compatibles con el entorno.
- No se considera confirmada la franquicia de 1.000 mensajes de servicio indicada en el brief original. Verificar tarifas oficiales de Meta para Argentina y las condiciones vigentes antes de utilizar un número definitivo. Evitar plantillas pagas y mensajes fuera de la ventana de atención durante el piloto.
- No asumir retención cero por defecto en Groq. Revisar elegibilidad y configuración de Zero Data Retention; utilizar datos ficticios durante el piloto.
- Los planes gratuitos pueden cambiar, sufrir limitaciones y no garantizar un SLA. Ante agotamiento de cuota, detener el procesamiento de forma controlada, sin activar servicios pagos.

## 4. Arquitectura objetivo del piloto

```mermaid
flowchart TD
    U[Operador: WhatsApp] --> M[Meta Cloud API]
    M --> W[Webhook Next.js]
    W --> I[(Inbox de eventos PostgreSQL)]
    I --> P[Procesador recuperable]
    P --> A[Intake Assistant: aplicación]
    A --> S[Puerto de transcripción]
    A --> E[Puerto de extracción]
    S --> G[Groq API]
    E --> G
    A --> D[(Borradores y estado)]
    A --> B[Casos de uso existentes]
    B --> DB[(Clientes, máquinas, órdenes y auditoría)]
    A --> O[Mensajería saliente recuperable]
    O --> M
    M --> U
```

### 4.1. Integración con el monolito modular

Crear un módulo de aplicación `IntakeAssistant`, independiente del canal. El nombre y ubicación exactos serán establecidos por Codex tras inspeccionar el repositorio. No crear otro proyecto Next.js ni otro backend como arquitectura definitiva.

Responsabilidades:

- Adaptador WhatsApp: autenticación de webhooks, recepción, descarga de medios y envío de respuestas.
- Aplicación Intake Assistant: flujo conversacional, preparación de borradores, búsqueda de coincidencias y confirmación.
- Adaptadores Groq: transcripción y extracción de datos.
- Persistencia técnica: eventos entrantes, borradores, estado del procesamiento y respuestas pendientes.
- Dominio existente: altas y asociaciones, validaciones, permisos, numeración de órdenes y auditoría.

### 4.2. Ports & Adapters

Definir contratos pequeños donde exista una frontera externa real, respetando los patrones del repositorio. Nombres orientativos:

| Contrato | Adaptador inicial | Evolución posible |
|---|---|---|
| `SpeechToTextPort` | Groq Whisper | Otro proveedor cloud o local |
| `DataExtractionPort` | Groq GPT-OSS | Otro LLM |
| `MessagingPort` | Meta WhatsApp Cloud API | Web, Telegram u otro canal |
| `EventProcessorPort` (si aporta valor) | Procesamiento recuperable en Vercel/PostgreSQL | Cola administrada o worker |

No crear interfaces o capas genéricas por anticipación si el proyecto ya tiene una abstracción adecuada. El módulo no debe depender de clases específicas de Meta o Groq en su lógica de aplicación.

**Principio central: la IA interpreta; el código valida, decide y ejecuta.** No delegar permisos, coincidencias definitivas, decisiones transaccionales ni reglas de negocio al modelo. Reutilizar casos de uso existentes; si no permiten una transacción compartida, evaluar una adaptación mínima antes de duplicar lógica.

## 5. Flujo funcional y técnico

1. El operador envía un audio al número del asistente.
2. `GET /api/webhooks/whatsapp` atiende la verificación de Meta según su protocolo. `POST /api/webhooks/whatsapp` valida la firma HMAC-SHA256 `X-Hub-Signature-256` sobre el cuerpo original, antes de confiar en el contenido. En Etapa 1 solo se prepara el receptor temporal observacional de [POC webhook](./poc-webhook.md); persistencia y procesamiento de los pasos siguientes requieren Etapa 2 o posterior.
3. Validar cuenta/número destinatario del bot, remitente y tipo de evento. Extraer cada mensaje de los lotes recibidos; ignorar eventos no pertinentes (p. ej., estados de entrega no utilizados) y remitentes no autorizados sin exponer información.
4. Persistir cada mensaje válido en un inbox con `wamid` único, antes de devolver HTTP 200. Si no puede persistirse, responder con error reintentable. Rechazar firmas inválidas. Las entregas repetidas no deben disparar efectos adicionales.
5. Programar el procesamiento mediante `after()` y devolver la respuesta al webhook sin esperar al LLM. Un procesador adquiere el evento de manera atómica para evitar ejecuciones concurrentes.
6. Obtener el medio por su identificador a través de Meta; validar tamaño, formato y límites, descargarlo con timeout y transcribirlo mediante Groq. No guardar el audio de forma permanente durante el piloto por defecto.
7. Extraer un JSON validado con Zod. Usar nulos para datos desconocidos; no completar con conjeturas. Reintentar una vez una respuesta inválida y, si persiste el fallo, solicitar aclaración o permitir reintento técnico.
8. Buscar cliente y máquina con servicios existentes, construir candidatos y determinar campos obligatorios faltantes mediante código. Crear o actualizar el borrador de ingreso, sin escribir aún en las tablas de negocio.
9. Solicitar los datos faltantes o la selección de coincidencias. Aceptar texto y audio. Un mensaje de corrección debe conservar los valores anteriores no modificados y actualizar la versión del borrador.
10. Cuando el borrador sea válido, enviar un resumen claro con botones Confirmar, Corregir y Cancelar. Permitir confirmación textual solo si identifica inequívocamente el resumen vigente; preferir botones vinculados al identificador y versión del borrador.
11. Al confirmar, comprobar identidad, autorización, estado, versión y vigencia del borrador. Revalidar coincidencias y reglas de negocio en el momento de la escritura. Si cambió la información, generar un nuevo resumen y pedir aprobación nuevamente.
12. En una única transacción, crear o vincular cliente y máquina, registrar la orden, auditar al usuario interno, marcar el borrador confirmado y dejar constancia de la respuesta final pendiente. No realizar llamadas a Meta o Groq dentro de la transacción.
13. Enviar el número de orden real por WhatsApp solo después del commit. Si falla el envío, reintentar la notificación sin recrear la orden. Si el envío queda en resultado incierto, conservar el estado y evitar bucles de respuestas repetidas.

### Ejemplo de experiencia esperada (datos ficticios)

> Operador (audio): «Ingresó Juan Pérez, teléfono 351 555 0123, con una máquina de coser Singer que se traba al coser».
>
> Asistente: «Encontré a Juan Pérez. ¿La máquina es la Singer que ya está registrada o es otra?»
>
> Operador: «Es otra, una Singer 4423».
>
> Asistente: «Cliente existente: Juan Pérez. Máquina nueva: Singer 4423. Falla informada: se traba al coser. ¿Confirmás el ingreso?» [Confirmar] [Corregir] [Cancelar].
>
> Asistente, tras confirmación y commit: «Ingreso registrado. Orden #…».

El ejemplo ilustra el flujo, no los campos obligatorios ni la numeración real del sistema.

## 6. Modelo de datos propuesto

Los siguientes nombres y campos son conceptuales. Codex debe validar tipos, relaciones, índices, convenciones, migraciones y posibles mecanismos equivalentes ya existentes.

| Modelo | Datos mínimos sugeridos |
|---|---|
| `WhatsappEvent` (inbox) | ID, `wamid` único, remitente, ID de medio si aplica, payload mínimo necesario, estado, intentos, próximo intento, lease/lock con vencimiento, error sanitizado, timestamps. |
| `IntakeDraft` | ID, usuario interno, canal e identidad del remitente, datos extraídos, referencias a cliente/máquina existentes, campos faltantes, estado, versión, vencimiento, orden resultante única y nullable, timestamps. Transcripción solo si necesaria y con retención definida. |
| Registro de salida (outbox mínimo) | Clave lógica única de respuesta, destino, referencia a evento/borrador, contenido mínimo, estado, intentos, ID devuelto por Meta si existe y timestamps. Puede reutilizar un mecanismo equivalente del inbox si mantiene recuperación y atomicidad. |
| Asociación de operador | Número/identidad de WhatsApp normalizado vinculado a un usuario interno activo. Para un único operador puede resolverse con configuración validada, siempre que se apliquen permisos y auditoría. |

### Estados y transiciones

- Borrador: `COLLECTING` → `AWAITING_CONFIRMATION` → `CONFIRMED`; desde los estados activos se puede pasar a `CANCELLED` o `EXPIRED`. Una corrección vuelve a `COLLECTING` o produce un nuevo resumen con versión superior. No modificar borradores terminales.
- Evento: `RECEIVED` → `PROCESSING` → `PROCESSED`; error recuperable → `RETRY_PENDING`; error definitivo → `FAILED`. Un lease vencido permite recuperar un evento interrumpido. Usar nombres existentes si corresponde.
- Salida: pendiente → enviada; error recuperable o resultado incierto se registra explícitamente. La confirmación de negocio no depende de que WhatsApp reciba la respuesta.

Mantener un solo borrador activo por operador/canal en el piloto, con una restricción o mecanismo equivalente resistente a concurrencia. Si intenta iniciar otro ingreso, solicitar que complete o cancele el anterior. No mezclar dos ingresos en un único borrador.

Evitar cambios en las tablas actuales de cliente, máquina y orden, salvo necesidad demostrada por el análisis del repositorio y aprobada antes de migrar. Los IDs de orden y referencias deben conservar la integridad referencial.

## 7. Reglas de negocio y extracción

### 7.1. Salida de IA

Definir un esquema estricto, versionado y alineado con los DTO reales. Como referencia, extraer datos mencionados del cliente, máquina y falla; indicar campos desconocidos con `null`. No permitir IDs internos inventados, SQL, instrucciones ejecutables ni estados de reparación arbitrarios. Distinguir datos informados, cambios explícitos y datos ausentes. No inferir diagnósticos técnicos a partir de la falla reportada.

Los campos obligatorios, formatos de teléfono, catálogos, estado inicial de la orden y reglas de identificación deben provenir del sistema actual. El LLM no determina cuáles campos son obligatorios. Validar también los datos antes de cada escritura aunque cumplan el JSON Schema.

### 7.2. Coincidencias

- Cliente: buscar teléfono normalizado primero y nombre normalizado después, siguiendo las reglas existentes. Un nombre similar o un teléfono compartido no identifica definitivamente a una persona. Resolver ambigüedades con el operador; no fusionar ni modificar automáticamente registros existentes.
- Máquina: buscar identificadores como serie cuando existan, respetando su alcance real de unicidad. En ausencia de identificador, usar marca, modelo, tipo y cliente como candidatos; una coincidencia de marca/modelo no identifica una unidad física. Pedir aclaración.
- Si la máquina aparece vinculada a otro cliente, no reasignarla automáticamente: solicitar resolución según reglas del sistema o derivar al ingreso manual.
- Una reparación nueva para una máquina ya registrada es válida cuando el dominio lo permite; no confundir duplicación de entidad con un nuevo ingreso legítimo.
- No inventar teléfonos, números de serie, marcas ni campos obligatorios. El operador podrá confirmar la ausencia de un dato solo si el dominio admite que sea opcional.

## 8. Seguridad, privacidad e integridad

- Verificar firma con comparación de tiempo constante; separar token de verificación GET y App Secret POST. No confiar en el remitente hasta verificar la autenticidad del webhook.
- Restringir el bot a números autorizados vinculados a usuarios internos activos. Aplicar los permisos existentes en cada operación, especialmente en la confirmación. No usar una cuenta administradora genérica ni omitir controles por venir de WhatsApp.
- Utilizar secretos en variables de entorno exclusivamente del servidor, separadas por ambiente. Nunca incluir tokens en Git, prompts, capturas ni logs.
- Aplicar límites de tamaño, formatos de audio, tasa de mensajes, timeout de llamadas y concurrencia. Descargar medios únicamente desde endpoints oficiales de Meta; no seguir URLs arbitrarias del contenido del mensaje.
- Tratar audios, texto y transcripciones como entradas no confiables (incluido prompt injection). El LLM solo extrae datos; sin acceso a herramientas de escritura, credenciales, consultas SQL o historial completo de clientes.
- Enviar al proveedor de IA únicamente la información necesaria para transcribir/extraer. La búsqueda de coincidencias ocurre dentro del backend. No enviar volcados de la base ni candidatos innecesarios al LLM.
- Asegurar idempotencia mediante restricciones únicas y adquisición atómica de eventos; confirmar por ID y versión de borrador, con control transaccional de concurrencia. Un `wamid` único por sí solo no garantiza que todos los efectos sean únicos.
- Auditar el usuario interno, canal, referencia a borrador/orden, fecha y resultado de la operación según los mecanismos existentes. No exponer datos personales en logs de aplicación.
- Retención propuesta para el piloto: no persistir el audio salvo necesidad aprobada; eliminar payloads y transcripciones cuando ya no se necesiten y dentro de un máximo inicial de 7 días; conservar claves de deduplicación y metadatos mínimos durante al menos 14 días, o más si la ventana real de reentrega lo requiere. Separar claves de deduplicación de contenido personal. La auditoría de negocio seguirá la política existente.
- Antes de datos reales: aprobar política de privacidad, retención, condiciones de proveedores y cumplimiento de normativa aplicable; verificar configuración de retención en Groq. El piloto utiliza nombres, teléfonos de clientes y datos de máquinas ficticios; el número del operador se protege como credencial operativa.

## 9. Recuperación y escalabilidad

`after()` permite procesar tras responder HTTP, pero no proporciona por sí solo una ejecución duradera ni reintentos garantizados. La base de datos es la fuente de verdad del estado del trabajo.

- Persistir antes de responder; utilizar adquisición atómica de eventos con lease y vencimiento. Procesar mensajes de un mismo operador de forma serializada o mediante control de versión con reintento; no mantener transacciones abiertas mientras se llama a proveedores externos.
- Checkpoints mínimos para evitar repetir actualizaciones del borrador si falla el procesamiento después de aplicarlas. Registrar resultados de negocio y salidas pendientes de forma atómica donde corresponda.
- Aplicar reintentos acotados con backoff y jitter para 429, errores temporales y timeouts. Respetar `Retry-After` cuando se proporcione. Distinguir fallos permanentes de transitorios. No utilizar esperas prolongadas dentro de una función serverless.
- Incorporar una vía de recuperación manual autenticada para eventos pendientes, fallidos o con lease vencido, disponible antes de habilitar escritura de negocio. Evaluar cron diario si el plan y entorno lo permiten. No depender del cron para una experiencia interactiva.
- Reintentar la descarga mediante el ID de medio cuando sea posible; si Meta ya no ofrece el audio, marcar el fallo y solicitar reenvío al operador, sin afirmar que el archivo puede recuperarse indefinidamente.
- Respetar la ventana de mensajería vigente. Si una recuperación ocurre fuera de esa ventana, conservar el estado y permitir retomarlo con el siguiente mensaje del operador. No enviar automáticamente plantillas pagas.
- No prometer entrega exactamente una vez a WhatsApp: la garantía exigida es que un mismo ingreso confirmado no cree órdenes duplicadas, incluso si se repite una notificación.

### Evolución prevista

| Etapa | Arquitectura y condiciones |
|---|---|
| Piloto | Proyecto Vercel existente apto para demo no comercial, `bagnus_pilot` verificada y respaldada antes de migrar, número de prueba Meta, Groq gratuito, procesamiento recuperable en el monolito. |
| Producción en el taller | Hosting autorizado para uso comercial, número definitivo, privacidad aprobada, recuperación automática con cola administrada si es necesaria, monitoreo y backups verificables, presupuesto y alertas de consumo. |
| Expansión a otros talleres | Evaluar aislamiento multi-tenant, identidad por organización, cuotas, facturación y workers escalables. Diseñar según demanda, no como parte del piloto. |

Disparadores de evolución: pérdidas o demoras de procesamiento, recuperaciones manuales frecuentes, concurrencia creciente, cuotas insuficientes o necesidad de operar con SLA. Evaluar Vercel Queues u otra cola administrada en ese momento, sin reemplazar los casos de uso del núcleo.

## 10. Configuración y despliegue del piloto existente

Usar el repositorio existente en una rama de funcionalidad. Verificar estado de Git y convenciones antes de crear la rama o modificar archivos. Mantener el entorno estable intacto.

- Desarrollo local con mocks y base de pruebas; no requiere IA local ni conexión real a Meta/Groq para tests automatizados.
- Piloto cloud mediante el proyecto Vercel existente y su URL. Mantener `feat/whatsapp-intake`; no modificar automáticamente la rama de publicación ni habilitar Preview. No crear otro proyecto salvo necesidad técnica justificada y aprobada.
- Reutilizar `bagnus_pilot` después de verificar que contiene únicamente datos de prueba y realizar un respaldo verificable. No ejecutar pruebas automatizadas contra ella ni conectar desarrollo/CI a esa base. Reservar PostgreSQL descartable para integración. Separar ambientes cuando se evolucione a producción, sin reescribir el núcleo.
- Webhook HTTPS accesible a Meta sin inicio de sesión interactivo, protegido por firma y autorización. No desactivar globalmente protecciones de otras rutas para exponer el webhook.
- Feature flag apagado por defecto en ambientes ajenos al piloto. Deshabilitar o desvincular la suscripción de Meta si se suspende el piloto; no aceptar mensajes silenciosamente que no puedan procesarse.
- Obtener autorización específica antes de desplegar o modificar la base cloud. Revisar migraciones, rollback y respaldo antes de cualquier escritura; la Etapa 1 no autoriza ni necesita estas operaciones.

### Variables previstas (nombres orientativos)

```dotenv
INTAKE_ASSISTANT_ENABLED=false
INTAKE_DRY_RUN=true
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_APP_SECRET=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_API_VERSION=
WHATSAPP_ALLOWED_NUMBERS=
GROQ_API_KEY=
GROQ_TRANSCRIBE_MODEL=whisper-large-v3
GROQ_EXTRACT_MODEL=openai/gpt-oss-20b
```

Reutilizar configuración existente de base de datos y autenticación, con valores separados por ambiente. Definir asociación a usuario interno, secretos de recuperación/cron si aplica y límites de procesamiento según el diseño aprobado. `INTAKE_DRY_RUN` debe impedir escrituras de negocio del asistente en el servidor, no solo ocultar botones. Mantener `.env.example` sin valores sensibles.

## 11. Roadmap histórico — sustituido por los hitos MVP

El siguiente orden conserva la propuesta inicial y sus autorizaciones de aquel momento. No es el plan de ejecución vigente: prevalecen los cuatro hitos de [plan.md](./plan.md), con solo Hito 1 local autorizado. No confundir las etapas técnicas anteriores con Hito 2 (conversación y confirmación), todavía sin autorización de implementación.

| Etapa | Entregable | Criterio de aceptación |
|---|---|---|
| 0 — Análisis | Inventario de arquitectura, casos de uso, permisos, transacciones, esquema Prisma y estrategia de pruebas. | Plan revisado y aprobado; sin cambios de código ni infraestructura. |
| 1 — POC de proveedores | Utilidad local, Meta/Groq, esquema Zod, pruebas simuladas y receptor temporal de prueba. | Compatibilidad real evaluada con hasta tres audios ficticios y cinco extracciones; botones de demo sin escrituras. Pruebas de IA reportadas; webhook preparado localmente, publicación y recepción real pendientes de autorización. Ver evidencias y limitaciones en `poc-providers.md`. |
| 2 — Recepción recuperable | Flags, firma, autorización, inbox/outbox y recuperación ADMIN. | Persistencia antes del ACK, deduplicación y lease recuperable; sin escrituras de negocio. |
| 3 — Conversación en dry run | Extracción, coincidencias, borradores, aclaraciones, correcciones y resumen versionado. | Confirmaciones obsoletas rechazadas y ninguna escritura de negocio; evaluación ampliada con unos treinta audios. |
| 4 — Ingreso transaccional | Reutilizar altas existentes en transacción compartida, con auditoría. | Confirmación explícita crea una orden; concurrencia no duplica; error intermedio revierte todo. |
| 5 — Recuperación integral | Reintentos, salidas pendientes, limpieza y métricas. | Fallos recuperables; ninguna orden se recrea por un fallo de notificación. |
| 6 — Validación cloud | Pruebas end-to-end en el piloto Vercel existente, con autorización independiente. | Funciona con computadoras apagadas, cuotas y datos ficticios verificados; regresiones descartadas. |

Los mecanismos esenciales de idempotencia, permisos y recuperación deberán desarrollarse junto con cada etapa que los requiera, no postergarse íntegramente hasta la etapa 5. Solo está autorizada la Etapa 1: no avanzar automáticamente. Las cuentas Meta/Groq serán configuradas manualmente por el responsable; no enviar claves por chat ni leer archivos `.env`.

## 12. Estrategia de pruebas

### Unitarias

- Validación de firma con cuerpo original y comparación segura; autorización y normalización de identidades.
- Esquemas de extracción, campos faltantes y transiciones permitidas del borrador.
- Coincidencias exactas y ambiguas; clientes con nombres similares o teléfonos compartidos; clientes con varios teléfonos, si el modelo lo contempla; máquinas iguales sin serie y series repetidas.
- Versionado, confirmación obsoleta, cancelación, vencimiento y límites de procesamiento.
- Clasificación de errores y política de reintento; uso de mocks de reloj y adaptadores cuando corresponda.

### Integración con PostgreSQL de pruebas

- Recepción duplicada del mismo `wamid`, procesamiento concurrente, interrupción y recuperación tras vencer el lease.
- Creación de cliente nuevo con máquina nueva; cliente existente con máquina nueva; cliente existente con máquina existente; máquina vinculada a otro cliente.
- Confirmación repetida con mensajes distintos, confirmaciones concurrentes, borrador corregido y permisos revocados antes de confirmar.
- Rollback si falla cualquier alta; consistencia entre orden, borrador, auditoría y registro de salida.
- Fallo de envío del mensaje después del commit y recuperación sin duplicar la orden.
- Preservación de las pruebas existentes de Bagnus Platform.

### Evaluación de IA y end-to-end

Preparar alrededor de 30 audios cortos con datos ficticios y resultados esperados, grabados preferentemente por el operador real. Incluir ruido del taller, español argentino, nombres, marcas de máquinas de coser, números de teléfono/serie, silencios, correcciones durante el audio, instrucciones incompletas y contenido que intente alterar el comportamiento del sistema.

Comparar valores extraídos con un conjunto de referencia anotado; medir exactitud por campo, omisiones, invenciones, latencia y tasa de aclaraciones. No usar solamente una evaluación subjetiva del LLM. Automatizar las pruebas determinísticas sin claves ni consumo externo; ejecutar evaluaciones reales de proveedores por separado y con presupuesto limitado.

## 13. Métricas y criterio de éxito

Metas propuestas para validar el piloto (no resultados obtenidos ni garantías del proveedor):

| Indicador | Meta inicial |
|---|---|
| Exactitud de campos informados extraídos | ≥ 95% en el conjunto de evaluación; medir por tipo de campo. |
| Órdenes duplicadas por reentrega o confirmación repetida | 0 en las pruebas. |
| Escrituras sin confirmación válida | 0 en las pruebas. |
| Ingresos parciales ante un error transaccional | 0 en las pruebas. |
| Latencia hasta primer resumen o pregunta | Mediana ≤ 30 s para audios habituales de prueba; registrar también p95. |
| Reducción del tiempo de ingreso frente al formulario manual | Objetivo ≥ 50%, a medir incluyendo correcciones y confirmación. |
| Costo incremental del piloto | USD 0; sin servicios pagos no autorizados. |

Registrar métricas técnicas mínimas: duración y resultado de las etapas, intentos, errores por proveedor, eventos pendientes/atascados, uso de audio y tokens cuando esté disponible, y correlación mediante IDs técnicos sin datos personales. Si el objetivo de exactitud o usabilidad no se alcanza, ajustar el flujo antes de pasar a operación real.

## 14. Riesgos y decisiones pendientes

| Riesgo o incertidumbre | Mitigación |
|---|---|
| Campos obligatorios, transacciones y reglas de unicidad del repositorio aún no inspeccionados. | Analizarlos en etapa 0. No inventar DTO ni duplicar reglas. |
| Interrupción de funciones serverless. | Inbox persistente, adquisición recuperable, checkpoints, salida pendiente y reintentos. |
| Cuotas o cambios de modelos/proveedores. | Configuración externa, adaptadores pequeños, límites de consumo y validación de disponibilidad. |
| Errores de transcripción de nombres o números. | Evaluación con audios, aclaraciones y confirmación humana. |
| Coincidencia ambigua o concurrente. | Búsqueda determinística, confirmación de identidad, revalidación y restricciones transaccionales. |
| Webhook inexistente o protegido. | Preparar el endpoint mínimo en el proyecto Vercel existente y obtener autorización antes de publicarlo; no desactivar globalmente protecciones. |
| Pérdida de acceso a audio remoto o expiración de credenciales. | Descarga temprana, recuperación por ID de medio, gestión de tokens y solicitud de reenvío si corresponde. |
| Uso comercial en Hobby o costo inesperado de WhatsApp. | Limitar a demo no comercial; verificar términos y tarifas antes de producción. |
| Tratamiento de datos de clientes por servicios externos. | Datos ficticios para el piloto; revisar política, retención y condiciones legales antes de producción. |

## 15. Instrucciones para Codex — primera sesión en modo Plan

1. Leer `AGENTS.md`, instrucciones locales, convenciones y documentación vigente del repositorio. Comprobar rama, estado de Git y dependencias.
2. Inspeccionar la arquitectura, esquema Prisma, casos de uso de ingreso, validadores, repositorios, permisos, identidad, auditoría y pruebas actuales.
3. Identificar los elementos reutilizables con rutas concretas de archivos, y señalar los cambios imprescindibles, justificando cada uno.
4. Contrastar este brief con el código y documentación oficial de las integraciones. Señalar contradicciones, incertidumbres o sobreingeniería. No asumir que las rutas y nombres aquí propuestos existen.
5. Elaborar un plan incremental por etapas/POC, con alcance, criterios de aceptación, pruebas, riesgos, impacto de migraciones y estrategia de despliegue y rollback. Proponer una solución de recuperación mínima que no dependa exclusivamente de `after()`.
6. Presentar las decisiones pendientes y las alternativas relevantes antes de implementar. Cuando se apruebe el plan, registrar únicamente las decisiones arquitectónicas significativas mediante ADRs o la convención vigente del proyecto.
7. Tras la aprobación, implementar una etapa a la vez y ejecutar pruebas pertinentes. Mantener el alcance acordado y no modificar funcionalidades ajenas. Entregar un resumen de cambios, pruebas realmente ejecutadas, limitaciones y siguiente etapa.

**En la primera sesión: solo análisis y planificación. No modificar archivos, instalar paquetes, ejecutar migraciones, configurar cuentas externas ni desplegar.** No iniciar implementación hasta recibir aprobación. No introducir dependencias, infraestructura nueva o gastos sin justificar su necesidad y obtener aprobación cuando corresponda.

Priorizar KISS, YAGNI, DRY y SOLID. El código y la documentación versionada del repositorio serán la fuente de verdad técnica. Mantener la aplicación estable y evitar el acoplamiento a WhatsApp, Groq o Vercel en el núcleo de negocio.

## 16. Referencias y procedencia

Este brief consolida el documento original «Brief técnico: asistente de WhatsApp para Bagnus Platform» y las decisiones arquitectónicas discutidas en el proyecto. No constituye una inspección del repositorio ni una validación ejecutada de las integraciones.

Documentación oficial para contrastar durante la planificación y antes de habilitar servicios (consulta de referencia: 11/12/2026):

- Meta, WhatsApp Business Platform: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/ — desde el portal acceder a Cloud API, medios, webhooks, mensajes interactivos y precios vigentes.
- Meta, verificación de webhooks: https://developers.facebook.com/docs/graph-api/webhooks/getting-started
- Groq, Structured Outputs: https://console.groq.com/docs/structured-outputs
- Groq, límites de uso: https://console.groq.com/docs/rate-limits
- Groq, tratamiento de datos: https://console.groq.com/docs/your-data
- Groq, referencia de API: https://console.groq.com/docs/api-reference
- Vercel, condiciones de uso: https://vercel.com/legal/terms
- Vercel, Hobby: https://vercel.com/docs/plans/hobby
- Vercel, ejecución posterior a la respuesta (`after()`/`waitUntil`): https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package
- Vercel, duración de funciones: https://vercel.com/docs/functions/configuring-functions/duration
- Vercel, colas (alternativa futura a evaluar): https://vercel.com/docs/queues

No fijar tarifas, cuotas ni garantías de disponibilidad como requisitos inmutables. Verificar condiciones de las cuentas efectivamente utilizadas. La aprobación de este brief autoriza la planificación del piloto, no su utilización comercial ni cambios sobre producción.
