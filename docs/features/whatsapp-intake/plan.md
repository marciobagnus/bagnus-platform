# Asistente de ingresos por WhatsApp — roadmap MVP aprobado

Fecha: 11/12/2026. Rama de implementación local: `feat/whatsapp-intake-h1`, desde `main` (`e4c97e2`, PR #15). Este alcance sustituye el roadmap por etapas técnicas del brief original; la evidencia de Etapa 1 se conserva en [stage1-closeout.md](./stage1-closeout.md).

## Objetivo de la primera demostración

El responsable envía un audio desde su WhatsApp personal al número de prueba Meta, recibe automáticamente un resumen, completa/corrige datos por texto, confirma con un botón y consulta cliente, máquina y reparación efectivamente registrados en Bagnus Platform. Todo en la nube, sin utilidad local, consola ni computadora encendida durante el ingreso.

Solo clientes y máquinas nuevos; un operador y un borrador activo por operador. Datos de negocio exclusivamente ficticios. El número personal del operador es configuración privada, no un dato de cliente. Las coincidencias de entidades existentes detienen el ingreso; no se vinculan, fusionan ni modifican automáticamente. No crear otro proyecto Vercel, otra base permanente ni un servicio externo de colas.

## Autorización vigente

Se autorizaron documentación, rama desde `main`, checklist Hito 0 e implementación local **exclusivamente del Hito 1**, con migración aditiva y pruebas sobre PostgreSQL local descartable. Tras aprobar la auditoría, el responsable autorizó el 12/12/2026 el commit, push, creación de PR hacia `main` y validación del CI remoto con PostgreSQL descartable. No se autorizaron merge, despliegues, cambios Meta/Vercel/Neon, llamadas reales ni acceso del agente a `bagnus_pilot`. **Hito 2 requiere aprobación independiente.** Los chequeos cloud no bloquean el flujo Git autorizado.

El responsable informó Fluid Compute habilitado, Schedules disponible sin consumo y consumos Vercel/Neon bajos. También confirmó datos exclusivamente de demostración y sin uso operativo en el piloto, con 14 migraciones aplicadas y dos anteriores pendientes en `main`, además de la nueva H1. La rama temporal de respaldo `backup-pre-intake-h1` fue creada, pero **su contenido y restauración todavía no están verificados**. Esto no autoriza migraciones: corresponde reconciliar el historial cloud, revisar las migraciones anteriores y verificar el respaldo antes de pedir autorización específica. Evidencia declarada y pendientes: [Hito 0](./milestone0-checklist.md).

La base de POC se publicó por PR #14/#15 con aprobaciones anteriores. El webhook del dominio vigente quedó deshabilitado y GET/POST 404 fueron comprobados; la accesibilidad de deployments históricos sigue pendiente. No reactivar la POC para implementar el asistente.

## Hitos y aceptación

| Hito | Alcance | Aceptación |
|---|---|---|
| 0. Preparar piloto | Operador/usuario real, cuotas y credenciales, configuración, revisión de deployments históricos. Verificación de datos ficticios y respaldo antes de cualquier escritura cloud | [Checklist](./milestone0-checklist.md) separado en comprobaciones locales y manuales; autorizaciones específicas registradas antes del despliegue |
| 1. Audio y respuesta automáticos | Recepción durable, eventos/borradores/outbox, deduplicación, leases, recuperación, Whisper/GPT-OSS y vista previa saliente | Con HTTP simulado y PostgreSQL descartable, audio recibido genera exactamente un borrador y una respuesta lógica, sin altas de negocio; recuperación no repite efectos |
| 2. Conversación y confirmación | Completar/corregir por texto, versiones, botones válidos y confirmación atómica de entidades nuevas | Una confirmación válida crea cliente, máquina, reparación e historial juntos; rollback completo, sin duplicados, sin confirmación obsoleta o usuario revocado |
| 3. Demostración cloud | Publicación y activación autorizadas, ensayo breve y ejecución por el responsable | Flujo completo desde WhatsApp y consulta del UUID/enlace real en las pantallas existentes, sin PC de soporte |

La primera vista previa de Hito 1 no ofrece botones de confirmación ni simula registrar una orden. Los textos/botones entrantes reciben una explicación del alcance; completar/corregir pertenece al Hito 2. Detalle local, configuración y pruebas: [milestone1.md](./milestone1.md).

## Arquitectura mínima

- Mantener `src/modules/intake-assistant`, HTTP nativo, Zod y adaptadores Meta/Groq existentes. Sin agentes, nuevo SDK de IA, proveedor alternativo, bus genérico o framework de workflows.
- `POST /api/webhooks/whatsapp`: HMAC sobre bytes originales, comparación segura, autorización exacta WABA/número/operador y validación de lote antes de persistir. Firma inválida no accede a PostgreSQL.
- Tres tablas técnicas: `IntakeEvent`, `IntakeDraft`, `IntakeOutboxMessage`. No modificar tablas de clientes, máquinas u órdenes en Hito 1. Asociación operador → usuario activo mediante configuración privada, sin tabla/pantalla nueva.
- Guardar antes del ACK; procesamiento inmediato con `after()`. La base conserva estado, checkpoint y lease con token que impide al worker antiguo aplicar resultados. FIFO por operador, trabajo y reintentos acotados.
- Recuperación por endpoint autenticado y futuro Schedule estático en el Vercel existente. Sin scheduler habilitado en esta entrega local. No depender solo de `after()` ni de reentregas posteriores a un 200.
- Una salida lógica por evento. Si el resultado de envío es incierto, conservar `UNKNOWN` y no reenviar a ciegas. No prometer exactly-once de entrega en WhatsApp.
- Flags apagados por defecto; con Hito 1 habilitado se exige `INTAKE_DRY_RUN=true`. El código no contiene ruta de escritura de negocio. Preview/Development de Vercel permanecen cerrados.

En el futuro Hito 2, reutilizar **`registerCustomer` + `registerMachineIntake`** en una transacción compartida. `registerMachineIntake` ya crea máquina y reparación: no llamar además a `registerRepairOrder` para ese recorrido. Adaptar mínimamente repositorios para aceptar el cliente transaccional, sin transacciones anidadas ni duplicar reglas. `registerRepairOrder` queda disponible para una futura máquina existente, fuera de esta demo.

Confirmación futura: revalidar actor, permisos, ID/versión/vigencia del borrador y conflictos; crear entidades/historial, confirmar borrador y registrar respuesta pendiente en una única transacción. Sin llamadas externas dentro de ella. Mantener el índice de una reparación abierta por máquina y auditoría del usuario real. La respuesta final informa el UUID real después del commit; un fallo de notificación no recrea una orden.

## Imprescindible y postergable

| Imprescindible para demo | Postergar |
|---|---|
| Un operador autorizado, usuario activo y cuotas acotadas | Administración de múltiples operadores |
| Audio inicial y correcciones/completado por texto | Nuevos audios de corrección, conversación libre |
| Entidades nuevas con bloqueo de duplicados/conflictos | Vinculación de entidades existentes, búsqueda aproximada/candidatos |
| Borrador versionado y confirmación humana | Automatización de identidad o cambios a clientes existentes |
| Persistencia, deduplicación, transacción y recuperación mínima | Panel de soporte, colas externas, métricas avanzadas |
| Pantallas existentes y enlace autenticado a la reparación | Pantallas adicionales del asistente |
| Ensayos breves representativos y regresiones determinísticas | Treinta audios, benchmark estadístico y objetivo de 95% antes de la demo |

Campos obligatorios del dominio: nombre, apellido y teléfono; marca y tipo; falla informada. DNI, email, dirección, modelo, serie y accesorios siguen siendo opcionales. Hito 1 registra una propuesta, no certifica identidad ni valida una futura alta por sí solo. No cambiar modelos, prompts, parámetros o referencias para forzar coincidencias.

## Seguridad, costo y pruebas

Mantener USD 0 incremental como condición a verificar contra cuotas reales antes de habilitar cloud. Una transcripción y una extracción en el camino normal; respuestas de estado sin nuevas inferencias. Reintentos finitos, `Retry-After`, ventanas de atención derivadas de mensajes firmados y stop ante condiciones permanentes/pagos. No guardar audio permanente ni payload completo; retención de contenido separada de claves de deduplicación. No registrar teléfonos, transcripciones, IDs privados o errores libres en logs.

Unitarias con `node:test`, HTTP inyectado y reloj controlado. Integración/concurrencia/recuperación siempre en PostgreSQL descartable; nunca en el piloto. El arnés local verifica host, puerto y base recién creada antes de migrar, sin cargar `.env`. Conservar CI y regresiones existentes.

El funcionamiento cloud se validará con unos pocos audios ficticios y el recorrido de completar, corregir, confirmar y consultar; no requiere alcanzar precisión operativa de producción. WER, exactitud por campo y fiabilidad operativa siguen siendo métricas distintas.

## Cloud, migraciones y rollback futuros

Reutilizar `bagnus-platform-pilot` y `bagnus_pilot` solo después de acreditar datos de prueba, respaldo/restauración verificables y autorización específica. Migraciones explícitas y separadas del build. No conectar Preview, desarrollo o CI al piloto. Aprobar por separado el flujo Git/publicación y los cambios de configuración necesarios.

Schedules en Hobby permanece en beta: la documentación actual indica frecuencia mínima de 15 minutos, jitter de 15 minutos y límite de 5.000 ejecuciones mensuales por equipo; las invocaciones consumen recursos de Functions. Verificar disponibilidad/cuota de la cuenta antes de configurarlo. No confundirlo con Cron Jobs legacy, limitado a una ejecución diaria. La respuesta normal no espera al Schedule y la recuperación no es inmediata. Referencias: [límites](https://vercel.com/docs/schedules/limits), [handler y CRON_SECRET](https://vercel.com/docs/schedules/handle-runs), [after](https://nextjs.org/docs/app/api-reference/functions/after).

Rollback futuro: detener suscripción y deshabilitar procesamiento/recuperación con autorización, publicar la configuración deshabilitada y controlar versiones históricas. Conservar datos confirmados; no resets, eliminación de órdenes ni rollback destructivo de tablas aditivas. Ninguna de estas operaciones cloud se ejecuta en Hito 1 local.
