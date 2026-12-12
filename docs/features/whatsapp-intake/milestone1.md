# Hito 1 local — recepción durable y vista previa automática

Fecha: 11/12/2026. Rama `feat/whatsapp-intake-h1`. Alcance autorizado: [plan MVP](./plan.md); preparación cloud separada en [Hito 0](./milestone0-checklist.md).

Estado actualizado — 12/12/2026: PR #16 abierta, head `4f411489b564bffe85487188824d5f057dd47cc0`; CI #38 aprobado con **199 unitarias y 58 integraciones**, sin omisiones. Después del ensayo local aprobado, las tres migraciones se autorizaron y aplicaron sobre Neon `production` / `bagnus_pilot`: salida **0**, **17 aplicadas sin pendientes**, preservación/integridad correctas y tablas H1 vacías. Evidencia en [migration-rehearsal.md](./migration-rehearsal.md). El piloto sigue sin uso; webhook/recuperación siguen 404. No hay autorización para merge, despliegue o habilitación. La evidencia histórica siguiente conserva las cifras de cada ejecución anterior.

## Qué implementa

Autorización posterior del 12/12/2026: el responsable autorizó el lote de tres migraciones en Neon `production` / `bagnus_pilot`, sin exigir pausa formal de Vercel tras verificar ausencia de escritores. La ejecución cloud se completó correctamente con las precondiciones y resultados de [migration-rehearsal.md](./migration-rehearsal.md); esta autorización no incluye merge, despliegue o habilitación del asistente.

Autorización siguiente del 12/12/2026: aprobados commit/push de los tres documentos pendientes, descripción definitiva de PR #16, CI del último commit y squash merge con publicación automática en el proyecto existente. **Los tres modos permanecen deshabilitados**. No se autorizan nuevas migraciones cloud, seeds, resets, Schedules ni Hito 2. La comprobación posterior de publicación debe distinguirse de esta autorización.

Audio firmado/autorizado → persistencia antes del ACK → trabajo automático `after()` → descarga Meta/Whisper/GPT-OSS → borrador y respuesta pendiente en una transacción → envío de vista previa de texto. La recuperación usa el mismo procesador a través de un endpoint autenticado; no hay PC, CLI ni cola externa en el recorrido cloud previsto.

**No implementa Hito 2:** no completa/corrige campos, no emite botones Confirmar/Corregir/Cancelar de negocio, no crea clientes/máquinas/reparaciones ni adapta sus repositorios. El mensaje dice expresamente que no se registró un ingreso y que esta versión todavía no permite completarlo o confirmarlo. Texto/botón entrante recibe esa explicación sin almacenar su contenido ni consultar IA. La detección de conflictos de entidades y su revalidación antes del alta corresponde al Hito 2 aprobado para revisión posterior.

## Componentes

- Seguridad HTTP GET/POST compartida con POC en `handlers.ts`: bytes originales, firma segura, límites, cuenta/número/operador exactos y lote completamente validado antes de abrir base.
- `intake-handlers.ts`: persistencia antes de agenda/ACK, dependencias inyectables para HTTP simulado. Los estados de entrega sin mensajes se ignoran sin tocar PostgreSQL.
- `intake-configuration.ts`: flags, dry run obligatorio, asociación a usuario UUID, declaraciones ficticias/cuota y proyección mínima. Preview/Development de Vercel fallan cerrados.
- `intake-processing.ts`: aplicación independiente de Prisma/Next, vista previa sin referencias fijas de fixture, checkpoint y decisiones de reintento.
- `PrismaIntakeStore`: transacciones cortas, autorización de usuario activo ADMIN/STAFF y serialización sobre su fila, sin locks mantenidos durante llamadas externas. Cliente Prisma inyectado, no import global.
- `intake-runtime.ts`: ensambla adaptadores existentes. Prisma se importa dinámicamente solo tras autenticar/configurar el flujo habilitado. Sin modelos/prompts/parámetros nuevos ni preflight de modelos por mensaje.
- `/api/intake-assistant/recover`: POST con secreto independiente de recuperación; flags y entorno antes de abrir base; no endpoints de lectura pública o panel adicional.

## Persistencia y garantías

Migración propuesta: `20261211220000_whatsapp_intake_h1`.

| Tabla nueva | Datos y restricciones |
|---|---|
| `intake_events` | Clave SHA-256 única de namespace WABA/número + ID de mensaje; secuencia FIFO; usuario FK; medio mínimo y timestamp; estado, intentos, lease con token/vencimiento, checkpoint de transcripción, error sanitizado |
| `intake_drafts` | Propuesta JSON cerrada, faltantes, versión 1, estado, vencimiento y evento origen único. Índice parcial SQL: un borrador activo por usuario |
| `intake_outbox_messages` | Una respuesta lógica por evento, texto acotado, estado/intentos/lease y códigos sanitizados; referencias FK |

Solo agrega tipos, tablas, índices, checks y FKs nuevas. No altera tablas ni registros de negocio. Las FKs compuestas `(sourceEventId, userId)` impiden asociar un borrador/salida a un evento de otro usuario, también ante escritura SQL directa. Sus índices compuestos se reflejan en Prisma para las relaciones uno a uno; se conserva la unicidad del evento origen. El índice parcial queda explícito en SQL porque Prisma no lo expresa en el schema. Las migraciones anteriores no se modifican.

La migración nueva, todavía no publicada, usa `BEGIN`/`COMMIT`, `lock_timeout=5s` y `statement_timeout=30s`. Todos sus objetos técnicos se aplican juntos o se revierten. Un fallo exige detener la publicación, inspeccionar esquema y `_prisma_migrations` y obtener autorización para resolver el registro fallido antes de reintentar. No marcarla como aplicada si el SQL se revirtió, ni ejecutar resets o restauraciones automáticas. La prueba de fallo SQL tardío y posterior ejecución correcta se realiza únicamente en un namespace propio de PostgreSQL descartable. Prisma documenta el envoltorio transaccional explícito para PostgreSQL en [Migrate DX](https://www.prisma.io/blog/prisma-migrate-dx-primitives).

- Deduplicación de reentregas antes de consumir inferencia. FIFO por secuencia, incluso si el primer evento espera backoff o mantiene un lease.
- Token de lease impide que un worker antiguo aplique resultados tras recuperar el evento. Tres intentos máximos, lease de 180 s; `maxDuration=180` en las rutas.
- Cada ejecución procesa como máximo un evento y una salida: no hay polling ni espera prolongada dentro de Functions. Un lote con varios trabajos puede necesitar ejecuciones adicionales; el scheduler recupera pendientes.
- Checkpoint después de Whisper: una extracción transitoria fallida reutiliza el texto, no vuelve a descargar/transcribir. Una caída antes de guardar el checkpoint puede repetir esa inferencia; no se promete exactamente una llamada externa.
- Borrador + outbox + transición de evento se guardan juntos. Un fallo revierte los tres efectos. Un mismo evento no genera otro borrador/respuesta.
- Un borrador activo dura una hora. Un segundo audio recibe aviso sin otra inferencia; Hito 1 no cancela/corrige, por lo que debe vencer antes de otro ingreso. Esta limitación desaparece al implementar la conversación de Hito 2.
- La ventana de servicio se deriva de mensajes entrantes firmados, no de una hora declarada por CLI. No enviar una vista previa vencida aunque llegue un mensaje nuevo.
- Reintentar inferencia y conflictos transaccionales conocidos solo ante errores transitorios. Un 429 de envío es rechazo conocido y puede reintentarse con `Retry-After`; red/timeout/5xx/respuesta incierta quedan `UNKNOWN`, sin reenvío ciego. Si Meta aceptó el envío pero falla el guardado de esa aceptación, tampoco se reenvía: se intenta registrar `UNKNOWN`; si PostgreSQL sigue inaccesible, el lease `SENDING` vencido se recupera como `UNKNOWN`. No se afirma entrega exactamente una vez ni recepción porque Meta acepte el POST.
- Máximo 50 eventos nuevos por operador en 24 h; duplicados no consumen esa cuota. El guard no certifica cuotas gratuitas reales de las cuentas.
- No audio permanente ni payload completo. Texto entrante no soportado no se guarda. Retirar medios/transcripción/propuesta/texto de salida después de siete días al ejecutar recuperación; conservar claves mínimas de deduplicación durante el piloto. No hay política de producción implementada ni garantía de limpieza mientras todo está apagado.
- Los errores libres de proveedores/base no se imprimen ni persisten. El log de interrupción es un código fijo, sin datos. `SENT` significa aceptación por Meta, no entrega verificada.

## Flags y configuración futura

Variables ausentes dejan el nuevo flujo apagado. No se crearon ni leyeron archivos `.env`.

| Variable | Estado/requisito |
|---|---|
| `WHATSAPP_POC_WEBHOOK_ENABLED` | Conservar `false`; no usar la observación POC como asistente |
| `INTAKE_ASSISTANT_ENABLED` | Ausente/`false` por defecto; activar solo con autorización de ensayo cloud |
| `INTAKE_DRY_RUN` | Debe ser explícitamente `true` cuando Hito 1 está habilitado; `false` se rechaza, no habilita altas |
| `INTAKE_RECOVERY_ENABLED` | Ausente/`false` por defecto; habilitación independiente del endpoint periódico |
| `INTAKE_OPERATOR_USER_ID` | UUID privado de usuario existente, activo y autorizado; no se crea ni impersona una cuenta genérica |
| `CRON_SECRET` | Secreto aleatorio independiente de 32–256 caracteres, solo servidor; nunca en Git/URL |
| Meta/Groq | Reutilizar las variables de proveedores del [POC](./poc-providers.md), sin media ID, referencia o destinatario/hora por CLI |
| Confirmaciones globales | `POC_FICTITIOUS_DATA_CONFIRMED=true` y `POC_FREE_QUOTA_CONFIRMED=true` tras comprobación manual; no implican detección automática |
| `DATABASE_URL` | El valor del piloto solo en Production, después de verificar/resguardar/autorizar. Local/CI usan exclusivamente su propia conexión descartable |

Sin ambos modos habilitados, el receptor POC existente sigue funcionando según su flag; con ambos apagados responde 404. Si se habilita el asistente, su configuración inválida se rechaza sin recurrir a POC. La recuperación exige su flag y el del asistente, Production y `Authorization: Bearer <CRON_SECRET>`; no confía en nombres de headers del scheduler ni en cookies como sustituto.

## Pruebas locales seguras

PostgreSQL 18 y Node 24 disponibles localmente; no se instalan dependencias. En Windows el runner usa el binario instalado en la ruta estándar; puede indicarse otro directorio mediante `INTAKE_POSTGRES_BIN`. En Linux los binarios deben estar en PATH o configurarse ese directorio.

```powershell
# Solo HTTP simulado. No necesita base o secretos.
node --import tsx --test tests/*/*.test.mjs

# Crea, verifica, migra y destruye su propia instancia loopback, en puerto libre.
# Nunca toma DATABASE_URL del entorno ni carga prisma.config.ts/dotenv.
npm run test:intake:integration

node node_modules/typescript/bin/tsc --noEmit --incremental false
npm run lint -- --max-warnings 0
git diff --check
```

`prisma/disposable.config.ts` solo admite `INTAKE_TEST_DATABASE_URL` con host `127.0.0.1` y nombre `bagnus_intake_test_*`. El runner lo configura después de verificar identidad real de la instancia recién creada, sin imprimir conexión/contraseñas. Aplica todo el historial con `migrate deploy`, valida y genera el cliente explícitamente. Se detiene ante error, sin fallback. Los tests usan PostgreSQL real, proveedores inyectados y `fetch` externo bloqueado. En CI, el test de integración solo acepta el servicio loopback `bagnus_ci` cuando `GITHUB_ACTIONS=true`.

El primer arnés encontró dos problemas de portabilidad antes de aplicar migraciones: herencia de pipes de `pg_ctl` en Windows y representación inet con máscara. Se corrigieron usando stdio sin pipes para arranque y `host(inet_server_addr())` para verificar host. La instancia inicial se detuvo. El directorio temporal inicial quedó fuera del repositorio porque la revisión automática rechazó su limpieza; no se reintentó esa eliminación. Los runners posteriores limpian únicamente sus propios directorios verificados.

### Evidencia final — 11/12/2026

| Verificación ejecutada | Resultado |
|---|---|
| `node --import tsx --test tests/*/*.test.mjs` | **194/194**, incluidos 16 casos nuevos de Hito 1 y las regresiones POC |
| `npm run test:intake:integration` | **15/15**: persistencia, ocho entregas/claims concurrentes, FIFO, fencing, rollback real, checkpoint, autorización, expiración, cuota, retención y recuperación sin reenvío incierto |
| PostgreSQL descartable | Instancia propia PostgreSQL 18.6, `127.0.0.1:60069`, `bagnus_intake_test_h1`; identidad comprobada antes de migrar. Diecisiete migraciones aplicadas, incluida la nueva. Instancia detenida y directorio propio retirado al finalizar |
| Prisma `validate` y `generate` | Correctos con configuración descartable explícita, sin dotenv |
| TypeScript completo | `node node_modules/typescript/bin/tsc --noEmit --incremental false`: salida **0** |
| Lint | `npm run lint -- --max-warnings 0`: salida **0** |
| Build completo | `npx prisma generate && npm run build`: salida **0**; rutas dinámicas `/api/webhooks/whatsapp` y `/api/intake-assistant/recover` presentes |
| Espacios y alcance | `git diff --check` sin errores; archivos nuevos incluidos en la revisión de privacidad/artefactos |

El build se ejecutó sobre una copia temporal de los archivos versionados y nuevos, con Node 24.19.0 / Next 16.3.5 y las dependencias ya instaladas. Se excluyeron `.env*`, `.npmrc`, `.git` y configuraciones privadas; no se instalaron paquetes. Se usó una `DATABASE_URL` ficticia apuntando al puerto loopback 9 y flags ausentes, sin credenciales Meta/Groq. El proceso Node permitió Google Fonts HTTPS e IPC loopback del compilador y bloqueó otros destinos, incluidos Meta/Groq y los puertos PostgreSQL/ficticio. No se usó Docker ni se modificó la red del equipo. La copia y los logs de build están fuera del repositorio; no se agregan scripts temporales de validación al producto.

Las pruebas usan proveedores simulados: no demuestran precisión real del modelo ni validación cloud. La POC anterior conserva sus resultados reales de Whisper/GPT-OSS y sus limitaciones; no se cambiaron modelos, prompts, parámetros, fixtures ni comparaciones estrictas. La evidencia del 11/12 no incluía la batería HTTP histórica; la auditoría siguiente sí la ejecutó junto con las pruebas nuevas.

**Estado de la revisión local:** Hito 1 listo para revisión, con ramas previas y stash conservados. La autorización Git posterior se registra más abajo; no habilita publicación, acciones sobre el piloto ni Hito 2.

### Archivos de esta entrega

| Área | Creados | Modificados |
|---|---|---|
| Documentación | `milestone0-checklist.md`, `milestone1.md` | `README.md`, `brief.md`, `plan.md`, `poc-providers.md`, `poc-webhook.md`, `stage1-closeout.md` |
| Prisma y runner | `prisma/disposable.config.ts`, migración `20261211220000_whatsapp_intake_h1/migration.sql`, `scripts/test-intake-disposable.mjs` | `prisma/schema.prisma`, `package.json` |
| HTTP | `webhooks/whatsapp/intake-handlers.ts`, `intake-assistant/recover/handlers.ts`, `intake-assistant/recover/route.ts` | `webhooks/whatsapp/handlers.ts`, `webhooks/whatsapp/route.ts` |
| Módulo | `application/intake-processing.ts`, `infrastructure/intake-configuration.ts`, `infrastructure/intake-runtime.ts`, `infrastructure/prisma-intake-store.ts` | `infrastructure/poc-providers.ts`, `infrastructure/whatsapp-poc-webhook.ts` |
| Pruebas | `intake-h1.test.mjs`, `intake-h1.integration.test.ts` | `whatsapp-poc-webhook.test.mjs` |

No se modificaron casos de uso, repositorios de negocio, autenticación, UI, dependencias, lockfile, workflow CI ni migraciones anteriores.

## Auditoría técnica final — 12/12/2026

Se revisaron los 27 archivos de la entrega, incluidos los nuevos sin rastrear. Se corrigieron tres hallazgos concretos y se reforzaron pruebas; no se amplió el comportamiento del asistente.

| Hallazgo | Corrección y evidencia |
|---|---|
| Las FKs individuales no impedían un `userId` distinto del evento en borrador/outbox ante escritura fuera del repositorio | FKs compuestas y sus claves únicas en schema/SQL. Regresión con dos operadores: rechaza las dos asociaciones con `P2003`; el repositorio tampoco permite completar el evento ajeno |
| La migración no declaraba transacción explícita ni límites de espera SQL | Envoltorio transaccional y timeouts locales. Regresión inyecta un fallo al final: no quedan tablas/tipos técnicos; luego la misma migración se aplica correctamente |
| Las guardas de base descartable comprobaban el host de la URL, pero no sus parámetros de conexión | Rechazar fragmentos, parámetros de desvío como `host`/`port`/`options` y esquemas distintos de `public`. Se conserva `?schema=public` de CI. Unitario prueba ambos módulos con sockets bloqueados, antes de construir clientes/conectar |

### Garantías revisadas

| Área | Resultado de la revisión |
|---|---|
| Antes del ACK | `receive` espera el commit; solo después se registra `after()` y se responde. Unitario reforzado mantiene pendiente la persistencia y comprueba que no hay ACK ni trabajo agendado; fallo de persistencia devuelve 500 |
| Concurrencia/deduplicación | Clave única y serialización por operador. Ocho entregas/claims concurrentes: un evento y un lease; duplicados no consumen cuota nueva |
| Fencing | Checkpoint, cierre/fallo del evento y resolución de outbox verifican usuario, estado, token y vencimiento; las transiciones se serializan sobre el operador. Regresión adicional rechaza escrituras al vencer exactamente el lease, incluso sin otro worker; la recuperación no acepta al dueño anterior |
| Usuario revocado | Cada transacción revalida usuario activo/rol permitido bajo lock. Revocar durante Whisper impide checkpoint/extracción; durante GPT-OSS impide borrador/outbox. Una llamada externa ya iniciada puede terminar; no se promete cancelación instantánea del proveedor |
| Tamaño y tiempos | Webhook 64 KiB/5 s; audio 8 MiB; texto de extracción 8.000 caracteres; JSON 256 KiB; respuesta 4.096 caracteres. HTTP secuencial: metadatos 15 s + audio 20 s + Whisper 45 s + extracción 30 s + envío 15 s = 125 s, sin reintentos dentro de la invocación; `maxDuration=180` deja margen para PostgreSQL/arranque. Un corte de Functions se recupera mediante leases, no con una promesa de latencia total |
| Envíos inciertos | Error ambiguo, aceptación no persistida o `SENDING` vencido → `UNKNOWN`; no reenvío automático. Solo rechazo conocido 429 admite reintento limitado. Un token viejo tampoco puede resolver la salida |
| Expiración/retención | Una hora para borrador, siete días para contenido y ventana de servicio derivada de eventos firmados. No se envían previews vencidas aunque haya otro mensaje. Limpieza depende de ejecución habilitada y usuario activo; apagado/revocación suspenden también esa limpieza |
| Recuperación HTTP | Solo POST; ambos flags, Production en Vercel y secreto independiente validado con comparación segura. Sin secreto/configuración válidos no se construye Prisma ni se consulta un proveedor; sin confianza en headers del scheduler |
| Fallos parciales | SQL aditivo atómico; borrador/outbox/evento también se guardan juntos. El fallo de una escritura revierte los tres efectos de aplicación |
| Compatibilidad Hito 2 | UUID/versionado/estado/expiración y JSON cerrado permiten evolucionar el borrador. Hito 2 requerirá su revisión y migración para texto/estados nuevos, incluida su retención; `unsupported` todavía no conserva correcciones. Una salida lógica por evento es compatible con respuestas a mensajes posteriores. No se agregaron botones ejecutables ni confirmación |
| Negocio | Sin imports/invocaciones de altas de cliente, máquina, reparación o historial en el nuevo recorrido. Prueba del procesador conserva sus conteos. Las altas de las pruebas históricas son exclusivamente fixtures en PostgreSQL descartable |

### GitHub Actions y validación reproducida

El workflow existente `.github/workflows/ci.yml` ya ejecuta:

```text
node --import tsx --test --test-concurrency=1 tests/*/*.integration.test.ts
```

El glob incluye `tests/intake-assistant/intake-h1.integration.test.ts` y todos los archivos históricos. No hay `skip`, selección restrictiva ni pasos condicionales que omitan Hito 1. No fue necesario modificar el workflow ni retirar/separar pruebas HTTP. Su PostgreSQL 18 `bagnus_ci` es un servicio descartable, con URL loopback literal y sin secretos cloud.

Para comprobarlo se reprodujeron ese comando y el fallback de configuración de CI (`GITHUB_ACTIONS=true`, sin `INTAKE_TEST_DATABASE_URL`) contra una instancia nueva `bagnus_ci` en `127.0.0.1:61956`, cuya identidad se verificó antes de migrar. La aplicación Next se levantó en `127.0.0.1:3000` sobre una copia sin `.env*`/configuración privada; sin credenciales y con red Meta/Groq bloqueada. Las pruebas usaron HTTP real local y proveedores simulados. Ambos servidores quedaron detenidos; logs y artefactos temporales permanecen fuera de Git.

| Verificación posterior a correcciones | Resultado |
|---|---|
| Unitarias completas | **195/195**, cero fallos/omisiones |
| Unitarias H1 tras reforzar espera antes del ACK y guardas de URL | **17/17** |
| Runner descartable H1, incluida migración revisada | **20/20**: 15 originales + 5 regresiones |
| Comando completo de integración usado por CI | **58/58**: 20 H1 + 38 históricas, incluidas las HTTP; cero fallos/omisiones |
| Prisma validate/generate y 17 migraciones | Correctos en instancias descartables nuevas; sin acceso al piloto |
| TypeScript completo y lint sin warnings | Salida **0** |
| `npx prisma generate && npm run build` sobre copia revisada | Salida **0**; ambas rutas nuevas/modificadas presentes |

La copia de build de esta auditoría usó únicamente la conexión de su instancia descartable; el build previo utilizó conexión ficticia. Ninguno usó credenciales reales o base cloud. Esta evidencia era local; el resultado de CI remoto y la corrección posterior se registran a continuación.

### Corrección de identidad PostgreSQL en CI — 12/12/2026

La [PR #16](https://github.com/marciobagnus/bagnus-platform/pull/16) ejecutó [CI #37](https://github.com/marciobagnus/bagnus-platform/actions/runs/48935008967): 195/195 unitarias, build, TypeScript, lint y migraciones correctos; integración 57/58, sin omisiones. El único fallo comparaba la dirección del servidor con `127.0.0.1`: el cliente usa ese host publicado por Docker, pero `inet_server_addr()` devuelve la IP interna del contenedor. El workflow y los logs confirman esa diferencia; no fue un acceso al piloto.

El responsable autorizó exclusivamente esta corrección y su commit/push en la misma rama:

- **Local descartable:** exige `INTAKE_TEST_DATABASE_URL`, host de URL y dirección observada `127.0.0.1`, nombre `bagnus_intake_test_*` y coincidencia exacta de base/usuario/puerto con la URL. El runner sigue creando/verificando su propia instancia y nunca toma `DATABASE_URL` como fallback local.
- **GitHub Actions descartable:** sin URL local explícita, exige `GITHUB_ACTIONS=true`, URL cliente loopback, base `bagnus_ci`, usuario `bagnus`, puerto 5432 y `INTAKE_CI_POSTGRES_SYSTEM_ID`. El nuevo paso del workflow obtiene este identificador con `docker exec` sobre **`job.services.postgres.id`**, directamente del servicio temporal de ese job. La conexión de pruebas debe devolver ese mismo `system_identifier`, además de base/usuario/puerto esperados; no depende de una IP Docker fija ni de aceptar rangos privados. No se agrega ningún servicio.
- La validación real de identidad se ejecuta en `before()` de la suite H1, antes de escribir fixtures. Se mantienen el test original y toda la batería HTTP histórica, sin `skip` ni warnings que sustituyan errores.
- Se conservan las restricciones de protocolo, host cliente, esquema y parámetros de URL; `bagnus_pilot`, otros hosts y parámetros de red quedan rechazados antes de conectar. Las regresiones también rechazan un clúster distinto aunque su IP sea privada y válida.
- El identificador esperado se captura para este job, no es un secreto ni una constante del repositorio. No se consulta ni documenta un identificador de Neon. `pg_control_system()` solo se usa con el usuario administrador del servicio descartable de CI; no requiere cambiar roles cloud. Referencias: [PostgreSQL](https://www.postgresql.org/docs/18/functions-info.html#FUNCTIONS-PG-CONTROL-DATA), [servicios PostgreSQL de Actions](https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers).

La corrección afecta únicamente workflow, helper/pruebas y esta documentación. No cambia código funcional, schema, migraciones, proveedores ni configuración cloud. Validación local: 21/21 unitarias H1 (cuatro regresiones nuevas), 20/20 integraciones H1 sobre instancia nueva descartable, TypeScript completo y lint. El nuevo CI remoto se comprobará después del commit correctivo; no se afirma anticipadamente su aprobación.

**Dictamen:** GO técnico local, condicionado a CI remoto aprobado y a completar y autorizar los requisitos cloud de Hito 0 antes de publicar/activar. Sin hallazgos bloqueantes abiertos en el alcance revisado. No representa aprobación operativa de precisión, de Hito 2 ni autorización de despliegue.

### Consolidación Git autorizada — 12/12/2026

El responsable aprobó la auditoría y autorizó verificar compatibilidad con `origin/main`, revisar los 27 archivos, crear el commit acordado, publicar la rama y crear la PR, comprobando el CI remoto incluidas las unitarias e integraciones conjuntas. No autoriza merge, despliegues ni operaciones cloud. La comparación tras `git fetch origin` dio `HEAD...origin/main = 0/0` sobre `e4c97e2`, sin cambios remotos nuevos.

Comprobaciones cloud declaradas al autorizar la consolidación Git, sin acceso del agente: Fluid Compute habilitado; Schedules disponible sin uso; consumos Vercel/Neon bajos; datos exclusivamente de demostración y sin operación en `bagnus_pilot`; 14 migraciones aplicadas, dos anteriores pendientes en `main` además de H1; rama temporal `backup-pre-intake-h1` creada. En ese momento su contenido no estaba verificado. **Actualización posterior:** el responsable verificó manualmente los diez conteos y exportó el dump; restauración y ensayo local aprobados. Los nombres de las tres migraciones y su alcance constan en [Hito 0](./milestone0-checklist.md).

### Commit y Pull Request — descripción actualizada de PR #16

Mensaje de commit y título de PR:

```text
feat(intake-assistant): add durable H1 WhatsApp previews and recovery
```

Descripción de la PR corregida el 12/12/2026, sin modificar commits. El siguiente texto incorpora además el ensayo y la migración cloud posteriores; esas actualizaciones adicionales todavía no se publicaron en GitHub:

```markdown
Los audios autorizados de WhatsApp se guardan antes del ACK y generan una vista previa automática con Meta/Whisper/GPT-OSS, sin registrar ingresos de negocio. Un outbox durable y un endpoint autenticado permiten recuperar interrupciones sin reenviar automáticamente respuestas de resultado incierto.

- Agrega eventos, borradores y outbox con deduplicación, FIFO, leases con token/vencimiento y checkpoint de transcripción.
- Conserva seguridad HMAC, autorización de WABA/número/operador y usuario interno activo. Flags apagados por defecto; H1 exige dry run.
- Incorpora migración aditiva transaccional, FKs compuestas por usuario y restricciones de integridad. Protege las conexiones descartables contra parámetros que desvíen el destino. No modifica casos de uso, modelos de IA/prompts ni dependencias.
- Actualiza roadmap, checklist H0 y evidencia de revisión. Completar/corregir/confirmar pertenece a Hito 2 y no está implementado.

Validación: CI remoto #38 aprobado sobre `4f411489b564bffe85487188824d5f057dd47cc0`: 199 unitarias y 58 integraciones (20 H1 + 38 históricas HTTP/repositorios), sin omisiones; Prisma, TypeScript, lint y build aprobados. Se probó rollback de la migración H1 ante fallo tardío y revocación durante inferencias. La corrección de red de CI identifica el clúster PostgreSQL descartable mediante `system_identifier`, obtenido del contenedor esperado, sin aceptar una IP privada arbitraria. El CI y los ensayos locales no llaman proveedores ni acceden a bagnus_pilot; la operación cloud posterior autorizada se detalla abajo. El nuevo commit exclusivamente documental debe tener su propio CI aprobado antes del merge.

CI: https://github.com/marciobagnus/bagnus-platform/actions/runs/48936667012

Migración cloud autorizada y ejecutada el 12/12/2026: `bagnus_pilot` contiene solo demostración y sigue sin uso. Tras comprobar respaldo/dump y ensayar localmente, se aplicaron exclusivamente `20260928090000_add_repair_resolution`, `20260928100000_contract_repair_workflow` y `20261211220000_whatsapp_intake_h1` en `production`, fuera del build. Salida 0; 17 migraciones/checksums exactos, cero pendientes/fallidas; registros preservados y siete órdenes transformadas exactamente. 22 FKs sin huérfanos, 57 índices válidos y tres tablas H1 vacías. TLS estricto y endpoint directo verificados. Sin escritores observados; el responsable autorizó no pausar Vercel y no usará el piloto hasta publicar la versión compatible. Webhook/recuperación siguen 404. Sin nuevos servicios, proveedores, configuración cloud ni despliegues; no se probó una restauración de rama Neon.

Publicación: lote cloud ya aplicado y verificado; solo H1 fue aditiva, las anteriores transformaron el workflow. No reaplicar ni resolver migraciones automáticamente. El responsable autorizó el commit documental, squash merge de esta PR y despliegue automático, condicionado a CI del último head y ausencia de conflictos. Mantener los tres modos apagados; no modificar variables, Schedules o proveedores. El build conserva `npx prisma generate && npm run build`, sin migraciones. El ensayo cloud H1 y la recuperación programada requieren autorización posterior.

Rollback: deshabilitar suscripción/procesamiento/recuperación con autorización y publicar esa configuración; conservar tablas aditivas y datos, sin resets ni eliminación de ingresos. Si la migración falla, detener publicación e inspeccionar esquema/registro de migraciones antes de resolver/reintentar.
```

## Pasos para probar Hito 1 en la nube — no ejecutados

1. Completar comprobaciones manuales de [Hito 0](./milestone0-checklist.md), especialmente deployments históricos, operador, tokens, cuota y recursos de prueba.
2. **Completado el 12/12:** autorización del lote, respaldo/restauración ensayados y migraciones cloud aplicadas fuera del build mediante configuración privada sin dotenv. No repetirlas; revisar el informe y el estado antes de la publicación. La configuración descartable continúa sin admitir cloud.
3. Aprobar flujo Git/PR/publicación. Reutilizar Vercel existente, main y Only build production; no conectar Preview al piloto ni modificar el Build Command para migrar.
4. Configurar secretos en Production y activar únicamente Hito 1/dry run. Mantener flag POC en `false`. Publicar esa configuración con autorización.
5. Preparar un **Schedule estático** del proyecto existente que invoque POST de recuperación. Ejemplo para una futura configuración revisada; **no se creó `vercel.json` ni se activó el scheduler en esta entrega**:

```json
{
  "schedules": {
    "intake-recovery": {
      "schedule": "*/15 * * * *",
      "path": "/api/intake-assistant/recover",
      "requestMethod": "POST"
    }
  }
}
```

Vercel envía `CRON_SECRET` en Authorization para los targets de ruta. Schedules beta Hobby admite frecuencia de 15 minutos, jitter de 15 y 5.000 ejecuciones mensuales compartidas; las ejecuciones consumen Functions y base. Verificar cuota y suspenderlo fuera de los ensayos. No usar cron legacy cada 15 minutos. Referencias: [handler](https://vercel.com/docs/schedules/handle-runs), [límites](https://vercel.com/docs/schedules/limits). No se necesita SDK de Schedules para este target.

6. Tras publicación autorizada, verificar GET/challenge y rechazos de firma; recuperación sin secreto → 401 cuando esté habilitada, 404 apagada. Suscribir `messages` en Meta solo con autorización. Enviar un único audio ficticio desde el operador y recibir vista previa sin computadora de soporte.
7. Verificar un evento, un borrador y una salida lógica con acceso autorizado y metadatos mínimos; cero clientes/máquinas/órdenes/historial nuevos. Validar invocación programada y pendientes sin llamadas por CI al piloto. No comparar audio arbitrario con un fixture fijo para aprobar el flujo.
8. Presentar resultados de Hito 1 antes de autorizar Hito 2. Al terminar el ensayo, desuscribir y deshabilitar flags/scheduler con autorización, publicar esa configuración y comprobar 404; no borrar datos ni tablas. Una variable modificada no afecta por sí sola a versiones ya desplegadas.
