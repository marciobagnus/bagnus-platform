# Asistente de ingresos por WhatsApp — plan aprobado

Fecha: 11/12/2026. Rama: `feat/whatsapp-intake`.

**Estado de cierre:** la base de Etapa 1 se publicó mediante la PR #14 con autorización posterior a este plan. El responsable completó pruebas reales de audio, extracción y transporte bidireccional de una demo independiente. La consolidación en `fix/whatsapp-audio-diagnostic` está autorizada hasta commit, push, PR y verificación de CI, sin merge ni nuevos despliegues. [Cierre técnico y operativo vigente](./stage1-closeout.md): viabilidad tecnológica demostrada, fiabilidad operativa no demostrada; desuscripción Meta, flag deshabilitado/redeploy en Vercel y GET/POST 404 confirmados manualmente el 11/12/2026 aproximadamente a las 18:20 UTC-3. Queda pendiente revisar la accesibilidad de despliegues históricos. Las restricciones y autorizaciones iniciales citadas abajo se conservan como historia del plan.

Este documento registra la arquitectura aprobada y la aclaración posterior del responsable. Reemplaza las propuestas anteriores de crear otro proyecto Vercel y otra base cloud permanente. La implementación autorizada comprende documentación y **exclusivamente Etapa 1**. Evidencias, configuración y pendientes: [POC de proveedores](./poc-providers.md).

## 1. Entorno y límites

Bagnus Platform está íntegramente en fase piloto: no se utiliza operativamente en el taller ni tiene usuarios productivos.

- Reutilizar el proyecto Vercel existente y su URL, sin modificar automáticamente su rama de publicación ni habilitar Preview.
- Reutilizar `bagnus_pilot` únicamente después de verificar que contiene datos de prueba y realizar un respaldo verificable. Esa verificación todavía está pendiente.
- Mantener PostgreSQL descartable para integración automatizada; nunca ejecutar estas pruebas contra `bagnus_pilot`.
- No crear otro proyecto Vercel ni otra base cloud permanente salvo necesidad técnica justificada y aprobada.
- Mantener la rama `feat/whatsapp-intake`, flags, arquitectura modular, seguridad, idempotencia e integridad transaccional.
- Preparar la separación futura de ambientes mediante configuración y adaptadores; no implementar infraestructura anticipada de producción.
- Objetivo de costo incremental: USD 0. No habilitar pagos, upgrades ni contratar servicios.

**Autorización inicial:** no comprendía despliegues, migraciones, escrituras sobre PostgreSQL cloud, cambios en los casos de uso existentes, commits, push ni merge. El flujo Git/publicación de la PR #14 recibió aprobación específica posterior. La consolidación actual autoriza commit, push, PR y CI habitual con base descartable; no merge, nuevos despliegues ni cambios cloud. La utilidad de POC no necesita `DATABASE_URL` ni accede a ninguna base.

## 2. Arquitectura conservada

El módulo `src/modules/intake-assistant` seguirá las capas de dominio, aplicación e infraestructura. Las carpetas se crearán cuando tengan contenido; la POC no necesita un dominio conversacional todavía.

- Adaptadores pequeños para Meta y Groq mediante HTTP nativo, sin frameworks de agentes ni SDK adicional.
- Zod como única dependencia nueva, limitada a entradas del módulo y conversión a JSON Schema.
- Persistencia futura: `IntakeEvent`, `IntakeDraft` e `IntakeOutboxMessage`. No crear estas tablas en Etapa 1.
- Un borrador activo por operador/canal; confirmación por ID y versión; estados terminales inmutables.
- Reutilizar `registerCustomer`, `registerMachineIntake` y `registerRepairOrder`. Adaptar mínimamente sus repositorios para participar en una transacción compartida **en Etapa 4**, preservando sus contratos actuales.
- En una transacción: revalidar actor/identidades, crear o vincular entidades, crear orden e historial, confirmar borrador, aplicar evento y registrar salida pendiente. Sin llamadas externas dentro de la transacción.
- Preservar atribución al usuario interno real e índice SQL de una reparación abierta por máquina. Recuperación futura mediante endpoints de soporte exclusivos de ADMIN, sin pantalla adicional.

La IA extrae propuestas; el backend valida campos, permisos, coincidencias y escrituras. No actualizar automáticamente clientes existentes, reasignar máquinas ni elegir identidades ambiguas. Teléfono y DNI son únicos en la base actual; la serie no es única.

Campos reales de nuevas altas:

| Entidad | Obligatorios | Opcionales |
|---|---|---|
| Cliente | Nombre, apellido, teléfono | DNI, email, dirección |
| Máquina | Cliente, marca, tipo | Modelo, serie |
| Orden | Máquina, falla informada | Accesorios |

La orden nace en `RECEIVED`, con resolución y fecha de entrega nulas. Se devuelve su UUID real; no introducir numeración correlativa. Mantener diagnóstico gratuito, flujo de cinco estados y reglas financieras existentes.

Recepción futura: firma HMAC sobre bytes originales, autorización, persistencia antes del ACK, adquisición atómica con lease y procesamiento serial por operador. `after()` dispara trabajo, pero no garantiza durabilidad. Checkpoints, versionado y salida pendiente permiten recuperar sin repetir efectos. Un lease vencido no habilita al worker antiguo a guardar resultados.

Confirmaciones antiguas, de otro operador o tras vencimiento no crean órdenes. Las correcciones no borran campos no mencionados. Los cambios concurrentes de identidad exigen un nuevo resumen. Las notificaciones fallidas no recrean órdenes y se respeta la ventana de mensajería.

## 3. Etapa 1 — POC acotada

Utilidad local explícita, independiente de Next.js y Prisma. No cargar dotenv ni archivos `.env`. La documentación de configuración detalla las variables necesarias, sin valores sensibles.

1. **Preflight:** comprobar configuración sin revelar valores, acceso a modelos y pertenencia del número a la cuenta Meta. La condición de recurso de prueba y las cuotas gratuitas requieren verificación manual en las consolas; la API no las certifica.
2. **Whisper:** probar hasta tres audios ficticios breves, incluido OGG/Opus originado en WhatsApp, con `whisper-large-v3`, idioma `es`, métricas y referencia anotada. Probar OGG directamente, sin conversión preventiva.
3. **GPT-OSS 20B:** hasta cinco extracciones por evaluación: completo, faltantes, corrección, números e instrucciones no confiables. JSON Schema estricto, objetos cerrados, nulos para desconocidos y validación local. No permitir IDs, SQL ni estados arbitrarios.
4. **Meta:** verificar el número, descargar un medio ficticio por ID y enviar un resumen de demostración con tres botones inertes. La aceptación de la API no prueba entrega ni recepción de la respuesta del botón.

No ejecutar evaluaciones reales desde CI por defecto. Las llamadas reales requieren credenciales disponibles en el proceso y confirmación manual de cuota gratuita y datos ficticios. No reintentar automáticamente 401/403/429/errores de red; detener y documentar. No sustituir modelos ni proveedores automáticamente.

La recepción completa requiere un endpoint HTTPS adecuado. El receptor temporal de Etapa 1 se publicó en `/api/webhooks/whatsapp` con autorización posterior del responsable, sin persistencia ni efectos de negocio. Su alcance, seguridad, logs mínimos y límites se documentan en [POC webhook](./poc-webhook.md). Se reutilizó `bagnus-platform-pilot`; no reutilizar el receptor observacional como receptor definitivo del asistente. Cualquier nueva publicación requiere autorización específica.

**Registro de autorización:** inicialmente las cuentas no estaban configuradas y se prepararon utilidad/adaptadores con respuestas simuladas. Posteriormente se autorizaron el webhook, la PR #14, su merge y despliegue automático. El responsable ejecutó las pruebas reales y confirmó HTTPS, audio, extracción, entrega de la demo independiente y retorno del botón. Se conservan los errores históricos y las limitaciones de exactitud en [POC de proveedores](./poc-providers.md). Tras confirmar manualmente el retiro de la configuración vigente, autorizó consolidar estos cambios hasta la PR y verificar su CI, sin merge, nuevas modificaciones cloud ni Etapa 2.

## 4. Aceptación, pruebas y roadmap

Etapa 1 se valida contra proveedores solamente al disponer de evidencia de transcripción real de un audio ficticio de WhatsApp, extracción comparada con referencias, envío/recepción cuando esté autorizado el endpoint, cuotas gratuitas verificadas y ausencia de escrituras de negocio. Las pruebas simuladas no acreditan precisión del modelo ni compatibilidad real del códec.

Pruebas locales con `node:test` y HTTP inyectado: configuración, cierre del esquema, correcciones, errores/timeout, límites, modelo ausente, descarga segura, número incorrecto, ventana de atención y mensajes de demo. No necesitan claves ni PostgreSQL.

| Etapa posterior | Resultado y aceptación principal |
|---|---|
| 2. Recepción recuperable | Persistencia anterior al ACK, deduplicación, lease y recuperación ADMIN |
| 3. Conversación en dry run | Borradores versionados y aclaraciones sin escrituras de negocio |
| 4. Confirmación atómica | Una orden por confirmación y rollback completo |
| 5. Recuperación integral | Fallos/notificaciones recuperables, retención y consumo limitado |
| 6. Validación cloud | Flujo completo con computadoras apagadas sobre el piloto existente |

No avanzar automáticamente. Las garantías se prueban junto con cada etapa. La evaluación posterior incluirá aproximadamente treinta audios, exactitud por campo, invenciones, aclaraciones y latencias mediana/p95. Las metas de 95 % de exactitud, mediana de 30 segundos y reducción del 50 % del tiempo son objetivos exploratorios, no resultados actuales. Duplicados, escrituras sin confirmación e ingresos parciales: cero en pruebas.

Para las etapas posteriores: conservar CI existente, integración serializada sobre PostgreSQL descartable y concurrencia explícita dentro de los escenarios. Probar reentrega, confirmación repetida, worker antiguo, colisión con formulario manual, revocación de usuario, rollback y fallo de envío tras commit. Conservar regresiones de ingreso, presupuestos, pagos y entrega.

## 5. Migraciones futuras, despliegue y rollback

Antes de modificar `bagnus_pilot`:

1. Verificar conexión e inventariar datos sin exponer información sensible.
2. Acreditar su carácter ficticio; si no puede confirmarse, detenerse.
3. Preparar y verificar respaldo y procedimiento de restauración.
4. Presentar migraciones aditivas revisables y obtener autorización específica.
5. Aplicarlas explícitamente, separadas del build; generar Prisma Client para el esquema correspondiente.
6. Desplegar únicamente con autorización y flags seguros: inicialmente deshabilitado o dry run. No conectar procesos de desarrollo ni CI a la base cloud.

Rollback: deshabilitar asistente/escrituras, pausar Meta, detener nuevas adquisiciones y conservar resultados, eventos y tablas aditivas. No borrar órdenes confirmadas ni ejecutar resets. Las invocaciones en curso también deben verificar los flags antes de escribir.

La futura operación real requiere revisar condiciones comerciales del hosting, privacidad, retención, backups, presupuesto y recuperación automática. La POC no habilita esos usos.
