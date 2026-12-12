# Hito 0 — checklist para la demostración MVP

Fecha: 11/12/2026. Alcance vigente: [plan MVP](./plan.md). Este checklist no habilita acciones cloud ni bloquea la implementación local de Hito 1.

Actualización 12/12/2026: el responsable aprobó la auditoría local y autorizó exclusivamente commit, push, PR hacia `main` y CI remoto habitual con PostgreSQL descartable. Merge, publicación, configuración y operaciones Neon continúan sin autorización.

## Comprobaciones locales

- [x] Crear `feat/whatsapp-intake-h1` desde `main` (`e4c97e2`), conservando ramas y stash anteriores.
- [x] Reutilizar HTTP Meta/Groq, Zod, seguridad del webhook y tooling existentes; no agregar dependencias.
- [x] Comprobar que `registerMachineIntake` ya crea máquina y reparación. Hito 1 no lo invoca ni modifica casos de uso existentes.
- [x] Preparar migración aditiva de eventos, borradores y outbox; ninguna columna nueva en tablas de negocio.
- [x] Preparar un runner que crea/verifica su propio PostgreSQL loopback, migra y prueba allí, sin dotenv ni fallback a otra base.
- [x] Mantener flags ausentes/deshabilitados por defecto y exigir dry run cuando se habilite Hito 1.
- [x] Separar recuperación autenticada, estados de envío incierto y no repetición ciega.
- [x] Registrar resultados y auditoría del 12/12 en [milestone1.md](./milestone1.md): 195 unitarias, 20 de Hito 1 y 58 integraciones conjuntas con las históricas HTTP, Prisma, TypeScript, lint y build aprobados. CI remoto pendiente de la futura PR.

## Comprobaciones manuales antes de habilitar el piloto

Estas acciones corresponden al responsable de las cuentas; no se ejecutan desde esta entrega. Registrar fecha/resultado sin valores secretos ni IDs privados.

| Comprobación | Estado / aceptación |
|---|---|
| Proyecto Vercel existente | `bagnus-platform-pilot`, Production `main`, Node 24.x y Only build production fueron confirmados en Etapa 1; revalidar antes de publicar |
| Webhook POC desactivado | Retiro y GET/POST 404 del dominio vigente comprobados en el cierre anterior; mantener `WHATSAPP_POC_WEBHOOK_ENABLED=false` |
| Deployments históricos | Pendiente revisar accesibilidad/configuración; no inferir su estado del dominio principal |
| Usuario interno del responsable | Verificar un usuario real, activo y con rol permitido; mapear su UUID a `INTAKE_OPERATOR_USER_ID`, sin cuenta ADMIN genérica |
| WhatsApp personal autorizado | Agregar/verificar el destinatario en recursos de prueba Meta; configurar el mismo operador autorizado. No registrar su número personal como teléfono ficticio de cliente |
| WABA/número de prueba | Revalidar pertenencia y recursos de prueba existentes; no crear otra cuenta/número comercial |
| Tokens Meta | Vigencia y permisos para la sesión; guardar access token, App Secret y verify token solo en campos privados de Production |
| Groq en Vercel | Preparar API key privada y modelos actuales; la POC anterior usaba credenciales en el proceso local, no demuestra que ya existan en Production |
| Cuotas y costo | Responsable confirmó consumos actuales Vercel/Neon bajos el 12/12. Pendiente verificar cuotas Meta/Groq y presupuesto suficiente antes del ensayo; sin pagos/upgrades automáticos. Las declaraciones `POC_FREE_QUOTA_CONFIRMED` no miden cuota real |
| Schedules | Responsable confirmó sección disponible sin consumo registrado el 12/12. No se creó ni habilitó ningún Schedule; verificar presupuesto de ejecuciones antes del ensayo, sin cron legacy cada 15 minutos |
| Duración de Functions | Responsable confirmó Fluid Compute habilitado el 12/12. Conservar `maxDuration=180` y verificar su aplicación efectiva al publicar, sin upgrade ni costo adicional |
| Datos ficticios | Preparar datos de negocio ficticios, sin teléfonos de personas reales ni capturas privadas en Git |
| Verificar `bagnus_pilot` | Responsable confirmó exclusivamente datos de demostración y ausencia de uso operativo el 12/12. El agente no accedió a Neon. Antes de migrar, identificar conexión real y reconciliar el inventario/historial con autorización específica |
| Historial de migraciones | Responsable informó 14 aplicadas correctamente y dos anteriores pendientes en `main`, además de H1. Verificar nombres/checksums y alcance antes de aplicar cualquier lote; no asumir que solo falta H1 |
| Respaldo/restauración | **Pendiente de verificación**: responsable creó `backup-pre-intake-h1`; contenido, esquema, datos y procedimiento de restauración todavía no comprobados. No se presenta como respaldo verificado |
| Aplicación de migración | **No autorizada ahora**: revisar las dos migraciones anteriores y la nueva, verificar respaldo y obtener autorización. Aplicar explícitamente, fuera del build |
| Flujo Git | **Autorizado hasta PR y CI**, sin merge: commit acordado, push de `feat/whatsapp-intake-h1` y revisión remota de unitarias/integraciones con base descartable |
| Publicación y configuración | **No autorizadas ahora**: requieren aprobación posterior del merge/despliegue y variables. No habilitar Preview ni conectarlo al piloto |
| Ensayo real Hito 1 | Después de lo anterior: audio ficticio → vista previa, computadora de soporte apagada, cero altas de negocio |

## Criterio de salida

Se puede continuar implementación local aunque falten comprobaciones de las consolas. Para el ensayo cloud deben quedar satisfechas verificación/respaldo/autorizaciones y configuración privada. Las correcciones por texto, botones ejecutables y altas transaccionales no forman parte de Hito 1 ni se habilitan al completar este checklist.

## Diferencia de migraciones informada — sin consulta cloud

`origin/main` contiene 16 migraciones; H1 agrega la número 17. Las dos últimas de `main` son `20260928090000_add_repair_resolution` y `20260928100000_contract_repair_workflow`. Su correspondencia exacta con las dos pendientes informadas debe comprobarse en Neon con autorización; no se infiere un catálogo cloud a partir del conteo.

La migración `contract_repair_workflow` transforma estados/datos de reparación y sustituye el enum operativo; exige detener escritores antiguos según su SQL. **No tratar el futuro lote completo como puramente aditivo:** esa descripción aplica a la migración H1. Revisar compatibilidad, orden y respaldo del conjunto antes de autorizar operaciones. Esta entrega solo registra la situación y no aplica ni resuelve migraciones cloud.
