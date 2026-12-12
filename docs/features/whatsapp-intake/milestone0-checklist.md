# Hito 0 — checklist para la demostración MVP

Fecha: 11/12/2026. Alcance vigente: [plan MVP](./plan.md). Este checklist no habilita acciones cloud ni bloquea la implementación local de Hito 1.

Actualización 12/12/2026: el responsable aprobó la auditoría local y autorizó exclusivamente commit, push, PR hacia `main` y CI remoto habitual con PostgreSQL descartable. Merge, publicación, configuración y operaciones Neon continúan sin autorización.

Preparación de migraciones, 12/12/2026: el responsable autorizó exportar **solo la rama de respaldo**, restaurarla en PostgreSQL local descartable y ensayar allí las tres migraciones pendientes. Eligió generar personalmente el `pg_dump` con contraseña interactiva. Esta autorización no permite modificar `production`, hacer merge ni publicar. Procedimiento y estado del ensayo: [migration-rehearsal.md](./migration-rehearsal.md).

Resultado del ensayo, 12/12/2026: dump verificado y restaurado; las tres migraciones aplicadas localmente con salida 0; preservación, transformación, integridad y segunda ejecución sin pendientes comprobadas. Instancia detenida. **GO técnico del lote ensayado**, sujeto a autorización cloud, respaldo vigente, identidad del destino y ventana sin escritores; no habilita publicación.

Autorización y ejecución posteriores, 12/12/2026: las tres migraciones se aplicaron sobre Neon `production` / `bagnus_pilot`, fuera del build, con salida **0**. Precondiciones y preservación verificadas; **17 migraciones correctas, cero pendientes**. El responsable autorizó proceder sin pausa formal de Vercel tras comprobar ausencia de escritores y mantendrá el piloto sin uso hasta publicar una versión compatible. No se autorizaron merge, publicación ni habilitación del asistente.

Autorización de publicación posterior, 12/12/2026: aprobados el registro documental, actualización de PR #16, verificación del CI y squash merge con despliegue automático. Esta autorización reemplaza la restricción previa de merge/publicación; **no habilita asistente, recuperación ni POC**, ni nuevas migraciones cloud. El resultado de publicación se registrará por separado; no se anticipa su aprobación.

## Comprobaciones locales

- [x] Crear `feat/whatsapp-intake-h1` desde `main` (`e4c97e2`), conservando ramas y stash anteriores.
- [x] Reutilizar HTTP Meta/Groq, Zod, seguridad del webhook y tooling existentes; no agregar dependencias.
- [x] Comprobar que `registerMachineIntake` ya crea máquina y reparación. Hito 1 no lo invoca ni modifica casos de uso existentes.
- [x] Preparar migración aditiva de eventos, borradores y outbox; ninguna columna nueva en tablas de negocio.
- [x] Preparar un runner que crea/verifica su propio PostgreSQL loopback, migra y prueba allí, sin dotenv ni fallback a otra base.
- [x] Mantener flags ausentes/deshabilitados por defecto y exigir dry run cuando se habilite Hito 1.
- [x] Separar recuperación autenticada, estados de envío incierto y no repetición ciega.
- [x] Registrar resultados y auditoría del 12/12 en [milestone1.md](./milestone1.md). CI remoto #38 aprobado sobre `4f411489b564bffe85487188824d5f057dd47cc0`: **199 unitarias y 58 integraciones** (20 H1 + 38 históricas), Prisma, TypeScript, lint y build. [PR #16](https://github.com/marciobagnus/bagnus-platform/pull/16) abierta, sin merge.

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
| Verificar `bagnus_pilot` | Responsable confirmó datos demo/sin uso operativo. Con autorización posterior se verificaron endpoint directo, base/rol/identificador Neon y coincidencia completa de las 14 tablas originales con respaldo/dump antes de migrar |
| Historial de migraciones | Verificado en Neon: 14 iniciales con checksums exactos; después del lote **17 correctas**, checksums exactos, cero fallidas/pendientes y registros originales de migraciones preservados |
| Respaldo/restauración | **Comprobados localmente**: SHA-256 coincidente, restauración del dump completa, comparación de registros y ensayo del lote exitosos. Diez conteos manuales coincidentes detallados más abajo. No se ensayó una restauración de rama Neon; conservar respaldo y dump privados |
| Aplicación de migración | **Completada y verificada**: solo las tres autorizadas, `migrate deploy` salida 0 fuera del build. 22 FKs sin huérfanos, registros preservados y transformación exacta; tablas H1 vacías. Webhook/recuperación siguen 404 |
| Flujo Git | Autorizados commit/push exclusivamente documentales y squash merge de PR #16 tras comprobar CI del último head y ausencia de conflictos. Preservar ramas, stash y respaldos |
| Publicación y configuración | Autorizado solo el despliegue automático por merge; conservar flags apagados, sin nuevas variables ni Schedules. No habilitar Preview ni conectarlo al piloto |
| Ensayo real Hito 1 | Después de lo anterior: audio ficticio → vista previa, computadora de soporte apagada, cero altas de negocio |

## Criterio de salida

Se puede continuar implementación local aunque falten comprobaciones de las consolas. Para el ensayo cloud deben quedar satisfechas verificación/respaldo/autorizaciones y configuración privada. Las correcciones por texto, botones ejecutables y altas transaccionales no forman parte de Hito 1 ni se habilitan al completar este checklist.

## Diferencia de migraciones reconciliada

`origin/main` contiene 16 migraciones; H1 agrega la número 17. Antes de la ejecución cloud se verificaron exactamente estos tres nombres pendientes, luego aplicados en este orden:

1. `20260928090000_add_repair_resolution`.
2. `20260928100000_contract_repair_workflow`.
3. `20261211220000_whatsapp_intake_h1`.

La migración `contract_repair_workflow` transforma estados/datos de reparación y sustituye el enum operativo. **El lote completo no es puramente aditivo:** esa descripción aplica a H1. Se ensayó sobre el respaldo restaurado y luego se aplicó con autorización específica, sin escritores observados y compromiso expreso de no usar el piloto. No se ejecutó `migrate resolve` ni se modificó SQL histórico. Preservación y recuperación previstas en [migration-rehearsal.md](./migration-rehearsal.md).

## Respaldo: evidencia declarada el 12/12/2026

Proyecto Neon `bagnus-platform-pilot`; base `bagnus_pilot`; origen `production`; respaldo `backup-pre-intake-h1`. El responsable verificó inicialmente el contenido mediante SQL Editor y confirmó datos demo, sin uso operativo. Los conteos siguientes son **previos a migrar**. Posteriormente, con autorización, el agente comprobó también la coincidencia completa de registros entre ambas ramas y el dump; después aplicó el lote solo a `production`.

| Tabla | `production` | Respaldo |
|---|---:|---:|
| `customers` | 3 | 3 |
| `machines` | 5 | 5 |
| `repair_orders` | 7 | 7 |
| `repair_status_history` | 33 | 33 |
| `repair_quotes` | 7 | 7 |
| `quote_decisions` | 5 | 5 |
| `diagnosis_charges` | 2 | 2 |
| `payments` | 4 | 4 |
| `internal_users` | 4 | 4 |
| `_prisma_migrations` | 14 | 14 |

Estos conteos acreditan la comprobación manual informada; se complementaron con comparación de registros, esquema e historial y ensayo de restauración/migración **local** del dump. Los 14 checksums originales coinciden exactamente; luego hay 17 migraciones correctas. Datos de negocio, usuarios y auditorías preservados; cambios de las siete órdenes exactamente según SQL. El dump contiene hashes y sesiones aunque los datos de negocio sean ficticios: mantenerlo fuera de Git, con acceso privado.
