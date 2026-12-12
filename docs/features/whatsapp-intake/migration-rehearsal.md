# Hito 1 — ensayo de migraciones sobre el respaldo

Fecha: 12/12/2026. Rama `feat/whatsapp-intake-h1`; PR #16 abierta, sin merge. El alcance inicial fue exportar `backup-pre-intake-h1`, restaurar una copia local descartable y ensayar el lote; ya está completado. La aplicación cloud recibió después la autorización específica que sigue. **No se autoriza desplegar ni implementar Hito 2.**

**Autorización posterior — 12/12/2026:** el responsable aprobó el ensayo y autorizó expresamente aplicar en Neon `production` / `bagnus_pilot` las tres migraciones enumeradas en este documento mediante `migrate deploy`, fuera del build. Esta autorización reemplaza la restricción anterior solo respecto de ese lote, una vez verificadas sus precondiciones. No autoriza seeds, resets, `migrate resolve` automático, merge, publicación, habilitación del asistente ni Hito 2.

**Estado de ejecución cloud — completada el 12/12/2026:** las tres migraciones autorizadas se aplicaron sobre Neon `production` / `bagnus_pilot` mediante `migrate deploy`, salida **0**. Historial final: **17 aplicadas, checksums exactos, cero fallidas y cero pendientes**. Preservación y transformación verificadas; ningún alta de negocio. Detalle al final de este documento. No se hizo merge, despliegue ni habilitación del asistente.

## Estado y evidencia

- El responsable confirmó datos exclusivamente demo y los diez conteos coincidentes registrados en [Hito 0](./milestone0-checklist.md).
- CI remoto #38 aprobado: 199 unitarias y 58 integraciones. Incluye migración desde base vacía y pruebas de transformación del workflow con fixtures. No sustituye el ensayo del respaldo real.
- PostgreSQL 18 está instalado en `C:\Program Files\PostgreSQL\18\bin`: disponibles `pg_dump`, `pg_restore`, `initdb`, `pg_ctl`, `createdb` y `psql`. No se requieren instalaciones ni nueva infraestructura cloud.
- El responsable generó el dump personalmente y confirmó su origen en `backup-pre-intake-h1`. El 12/12 se verificaron su checksum SHA-256 y formato custom, se restauró localmente y se completó el ensayo descrito más abajo. No se solicitaron credenciales por chat ni se leyeron `.env`.
- La descripción de la PR #16 se corrigió: se retiró el prefijo `undefined`, se restituyó el texto completo y se actualizaron CI y evidencia manual. Head sin cambios: `4f411489b564bffe85487188824d5f057dd47cc0`.

**Dictamen: migración cloud aplicada y verificada correctamente.** El responsable autorizó expresamente proceder sin pausa formal de Vercel tras comprobar las precondiciones, y mantendrá el piloto sin uso hasta publicar una versión compatible. No se probó una restauración de rama Neon. Merge, publicación y habilitación continúan sin autorización.

## Exportación manual segura del respaldo

En la consola Neon seleccionar explícitamente proyecto `bagnus-platform-pilot`, rama **`backup-pre-intake-h1`**, base `bagnus_pilot` y conexión **directa, sin pooling**. Verificar que el host es el de esa rama y distinto del de `production`; el nombre de la base es igual en ambas ramas y no basta para identificarlas. No modificar configuración ni crear ramas adicionales. No compartir contraseña, URL, host privado ni el contenido del dump en el chat.

Abrir una consola PowerShell local sin transcripción/registro de terminal. El bloque pide host y rol en forma interactiva para no incluir sus valores en el historial de comandos; la contraseña la solicita `pg_dump -W`, sin mostrarla ni pasarla como argumento o variable. Verificar el origen en Neon antes de confirmar: el hostname por sí solo no demuestra el nombre de la rama.

Correcciones comprobadas durante la exportación manual: `icacls` requiere el prefijo literal `*` al pasar un SID numérico; se utilizó `/grant:r "*${sid}:(OI)(CI)F" /inheritance:r`. `PGSSLROOTCERT=system` falló en esta instalación Windows; el responsable descargó el bundle Mozilla por HTTPS desde [curl CA Extract](https://curl.se/ca/cacert.pem) y usó ese archivo conservando **`sslmode=verify-full`**. No se relajó la validación TLS.

Para futuras exportaciones, descargar previamente ese bundle mediante HTTPS en `$env:LOCALAPPDATA\Bagnus\cacert.pem`, fuera del repositorio, y verificar que no se obtuvo una página de error. La ruta del ejemplo es local, no un secreto ni una URL de conexión. El bundle es un archivo de autoridades públicas y no debe contener claves privadas.

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\18\bin'
$dumpDir = Join-Path $env:LOCALAPPDATA ('Bagnus\backup-pre-intake-h1-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $dumpDir -ErrorAction Stop | Out-Null
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $dumpDir /grant:r "*${sid}:(OI)(CI)F" /inheritance:r | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudo restringir el directorio; detenerse.' }
$caPath = Join-Path $env:LOCALAPPDATA 'Bagnus\cacert.pem'
if (!(Test-Path -LiteralPath $caPath -PathType Leaf)) { throw 'Falta el bundle CA descargado por HTTPS desde curl.se.' }
if (!(Select-String -LiteralPath $caPath -SimpleMatch '-----BEGIN CERTIFICATE-----' -Quiet)) {
    throw 'El archivo CA no contiene certificados PEM; detenerse.'
}

$backupHost = (Read-Host 'Host DIRECTO de backup-pre-intake-h1, sin URL').Trim()
$backupRole = (Read-Host 'Rol de esa conexión').Trim()
if ($backupHost -notmatch '^[a-zA-Z0-9.-]+\.neon\.tech$' -or $backupHost -match '-pooler\.' -or !$backupRole) {
    throw 'Host directo o rol inválido; revisar la selección en Neon.'
}
if ((Read-Host 'Tras verificar la rama en Neon, escribir backup-pre-intake-h1') -cne 'backup-pre-intake-h1') {
    throw 'Origen no confirmado.'
}
$dumpPath = Join-Path $dumpDir 'backup-pre-intake-h1.dump'

# Aislar parámetros libpq anteriores; no leer archivos de configuración/credenciales.
$previousPg = @{}
Get-ChildItem Env: | Where-Object Name -Like 'PG*' | ForEach-Object {
    $previousPg[$_.Name] = $_.Value
    [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process')
}
try {
    $env:PGSSLMODE = 'verify-full'
    $env:PGSSLROOTCERT = $caPath
    $env:PGCONNECT_TIMEOUT = '15'
    $env:PGPASSFILE = Join-Path $dumpDir 'unused.pgpass'
    $env:PGSERVICEFILE = Join-Path $dumpDir 'unused.pg_service.conf'
    $env:PGOPTIONS = '-c default_transaction_read_only=on -c lock_timeout=5000'
    & "$pgBin\pg_dump.exe" --host $backupHost --port 5432 --username $backupRole `
        --dbname bagnus_pilot --password --format custom --no-owner --no-privileges --file $dumpPath
    if ($LASTEXITCODE -ne 0) { throw 'Exportación fallida; no usar el archivo parcial.' }
    if ((Get-Item -LiteralPath $dumpPath -ErrorAction Stop).Length -eq 0) { throw 'Archivo vacío.' }
    (Get-FileHash -LiteralPath $dumpPath -Algorithm SHA256).Hash |
        Set-Content -LiteralPath (Join-Path $dumpDir 'backup-pre-intake-h1.sha256') -Encoding ASCII
    Write-Output "Dump guardado fuera del repositorio: $dumpPath"
}
finally {
    Get-ChildItem Env: | Where-Object Name -Like 'PG*' | ForEach-Object {
        [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process')
    }
    foreach ($key in $previousPg.Keys) {
        [Environment]::SetEnvironmentVariable($key, $previousPg[$key], 'Process')
    }
}
```

No ejecutar el bloque si el directorio de destino ya existe o tiene permisos compartidos. Se deshabilita la herencia y se concede acceso al SID indicado; revisar sus permisos antes de exportar. No mover el dump al repositorio ni a carpetas sincronizadas. Conservar también su checksum fuera de Git. Compartir con el agente **solo la ruta local del dump y el resultado/código de salida**, sin adjuntar su contenido ni la salida de una URL de conexión.

La exportación es una lectura consistente del respaldo. No incluye roles ni configuración del proyecto Neon; se conserva la rama cloud y no se promete que el archivo sea una copia completa de la infraestructura. `--no-owner --no-privileges` evita depender de roles de Neon al restaurar localmente. Referencias: [pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html), [backup Neon](https://neon.com/docs/manage/backup-pg-dump).

Si falla la validación con el bundle CA, detenerse y revisar su origen/actualización y el hostname. No reducir `verify-full`, deshabilitar TLS ni instalar certificados obtenidos del propio servidor sin verificar. Si el servidor tiene una versión mayor principal que pg_dump 18 o hay advertencias de objetos no exportados, detenerse y revisar; no aceptar silenciosamente un dump incompleto. [Verificación TLS de libpq](https://www.postgresql.org/docs/18/libpq-ssl.html).

## Procedimiento local ejecutado

Reutilizar los binarios y el patrón de aislamiento de `scripts/test-intake-disposable.mjs`, no ejecutar ese runner sobre el respaldo: sus tests generan fixtures y no constituyen este ensayo. No usar `bagnus_dev`, `bagnus_e2e`, servidores existentes ni una conexión recibida por fallback.

1. Comprobar origen confirmado, archivo custom `PGDMP`, checksum, versiones y contenido del archivo con `pg_restore --list`, sin imprimir filas, hashes de contraseñas, propietarios o identificadores privados. Inspeccionar privadamente el SQL de esquema si contiene extensiones, funciones o dependencias cloud; un dump puede ejecutar código al restaurarlo. Si requiere extensiones no disponibles localmente, detenerse sin omitir objetos o errores.
2. Crear un directorio privado nuevo, un clúster con `initdb`, escucha únicamente `127.0.0.1`, puerto libre y una base nueva `bagnus_intake_test_rehearsal`. Mantener separados el dump original y los datos descartables. No reutilizar ni eliminar directorios anteriores.
3. Eliminar del entorno de los hijos todas las variables de conexión cloud, `PG*`, credenciales de proveedores y `NODE_OPTIONS`; establecer explícitamente la conexión local. Verificar por SQL `current_database()`, `current_user`, `host(inet_server_addr())`, `inet_server_port()` y el identificador del clúster nuevo antes de restaurar o migrar. Usar valores esperados creados por el propio arnés, no aceptar cualquier IP privada. No se necesitan proveedores ni acceso cloud durante el ensayo.
4. Restaurar únicamente allí mediante `pg_restore --no-owner --no-privileges --exit-on-error --single-transaction`, con host/puerto/rol/base local explícitos. Usar una base vacía creada desde template0; cualquier conflicto de esquema debe resolverse solo en esa instancia nueva y revisando el archivo, sin ignorar errores. No usar `--create`, que podría recuperar el nombre `bagnus_pilot` del archivo. [pg_restore](https://www.postgresql.org/docs/18/app-pgrestore.html).
5. Antes de migrar, verificar los diez conteos confirmados; inventariar **todas** las tablas de aplicación, extensiones e índices. Comparar nombres y SHA-256 del SQL de las 14 migraciones aplicadas con el repositorio y comprobar `finished_at`, `rolled_back_at` y ausencia de intentos fallidos. Solo deben faltar los tres nombres aprobados. Diferencias detienen el ensayo; no ejecutar `resolve` automáticamente.
6. Capturar en memoria o archivos privados una línea de base de IDs, filas completas y relaciones. Registrar en documentación solo conteos, comparaciones booleanas y distribución agregada de estados. No imprimir datos de clientes, sesiones o hashes de usuarios. No ejecutar seeds ni tests que cambien registros de negocio en esta copia.
7. Establecer `INTAKE_TEST_DATABASE_URL` únicamente con la URL de la instancia recién verificada y ejecutar desde la raíz el CLI ya instalado, con configuración **sin dotenv**:

   ```powershell
   node node_modules/prisma/build/index.js migrate deploy --config prisma/disposable.config.ts
   ```

   No usar `npx prisma migrate deploy` sin configuración: `prisma.config.ts` importa `dotenv/config`. La configuración descartable rechaza cloud y nombres distintos de `bagnus_intake_test_*`. No copiar `.env`, introducir credenciales en argumentos, instalar paquetes ni ejecutar `migrate dev`, `db push`, `seed` o `reset`.
8. Exigir salida 0 y validar las postcondiciones siguientes. Después, repetir `migrate deploy` en la misma copia: debe informar que no hay migraciones pendientes y no alterar registros.
9. Detener el clúster propio aun ante error. Conservar el dump original y un informe sanitizado. La retirada de los datos descartables debe comprobar ruta absoluta, padre privado y nombre propio; no eliminar directorios de otros ensayos. No registrar el ensayo como aprobado hasta finalizar las comprobaciones.

## Postcondiciones obligatorias

| Área | Resultado requerido sobre el respaldo restaurado |
|---|---|
| Registros | Los nueve conteos de negocio/usuarios permanecen idénticos: 3/5/7/33/7/5/2/4/4. Comparar también filas e IDs, no solo conteos, y todas las tablas adicionales inventariadas |
| Inmutabilidad | Clientes, máquinas, historial, presupuestos, decisiones previas, pagos, cargos legacy, usuarios/sesiones/auditorías conservan sus datos. `quote_decisions.recordedByUserId` es nuevo y queda `NULL`; sus demás campos no cambian |
| Órdenes | Solo pueden variar `status` y los dos campos nuevos `resolution`/`deliveredAt`, exactamente según la transformación descrita abajo; preservar cada otro campo e ID |
| Historial | 33 filas idénticas; sus valores históricos originales siguen representados por `RepairHistoryStatus`; no reescribir historial para imitar el estado nuevo |
| Integridad | Todas las FKs validadas, sin referencias huérfanas. Enum operativo de cinco estados y una reparación abierta por máquina; índice parcial activo válido y único |
| Migraciones | 17 aplicadas correctamente; las 14 filas previas sin cambios, exactamente tres nuevas y sin migraciones fallidas o pendientes |
| H1 | Tres tablas técnicas inicialmente vacías, enums, secuencia, índices, checks y FKs compuestas instalados. Probar inserciones técnicas y rechazos por duplicado, operador inconsistente y segundo borrador activo en una transacción que se revierte; no crear clientes, máquinas ni reparaciones |
| Repetición | Segundo `migrate deploy` sin cambios y salida 0. No confundirlo con prueba de recuperación de una aplicación parcial |

Transformación que debe verificarse por cada orden:

- `DIAGNOSING` → `RECEIVED`; `AWAITING_PICKUP_UNREPAIRED` → `READY_FOR_PICKUP`; `CANCELLED` → `DELIVERED`. Los otros estados conservan su valor.
- Si el estado original era `AWAITING_PICKUP_UNREPAIRED` o `CANCELLED`, resolución `QUOTE_REJECTED`; si era `READY_FOR_PICKUP` o `DELIVERED`, `REPAIRED` al partir de la columna nueva nula; en los demás, `NULL`.
- Para estado original `DELIVERED` o `CANCELLED`, `deliveredAt` toma el máximo `changedAt` del historial con destino `DELIVERED`/`CANCELLED`, o `updatedAt` si falta; el resto queda `NULL`.
- Los dos cargos de diagnóstico legacy se preservan. No crear cargos ni exenciones sintéticas.

## Procedimiento para `production` — autorizado sujeto a precondiciones

1. Completar este ensayo, emitir GO sobre su evidencia y obtener autorización específica para las **tres migraciones**, identificando proyecto, rama, endpoint directo y base. Verificar nuevamente que no hubo escrituras desde el respaldo; si hubo cambios, actualizar el respaldo y repetir las comparaciones pertinentes.
2. Acordar una ventana breve sin escritores: detener efectivamente el uso del piloto, solicitudes con escrituras y cualquier automatización. Apagar solo los flags de WhatsApp no detiene las operaciones normales del taller. Mantener POC/asistente/recuperación apagados y Meta desuscrito. No confiar en la ausencia de uso operativo como sustituto de esta comprobación.
3. Fijar la versión de las migraciones revisadas. Comparar checksums/historial y confirmar la identidad de la conexión privada directa de `production`. Preparar una configuración Prisma temporal **sin dotenv**, con schema/migrations absolutos del checkout revisado y URL inyectada de forma segura. No modificar `prisma/disposable.config.ts` para admitir cloud ni utilizar credenciales en argumentos o logs.
4. Aplicar una sola vez `migrate deploy --config <configuración-privada-revisada>`, fuera del build, sin seeds. Son tres migraciones en orden, **no una transacción global**. Detenerse al primer fallo; no hacer merge/publicar mientras el esquema esté incompleto.
5. Exigir salida 0, 17 aplicadas, integridad y las mismas comprobaciones de preservación/transformación del ensayo. Informar el resultado antes de autorizar merge y despliegue por separado. El build sigue siendo `npx prisma generate && npm run build`, sin migraciones automáticas.
6. Solo después de autorización de publicación y revisión de compatibilidad de la versión activa, reabrir el piloto. La habilitación del ensayo WhatsApp/recuperación y configuración cloud requiere su autorización propia; no forma parte de migrar el esquema.

### Fallos y recuperación

| Punto de fallo | Actuación prevista, sujeta a inspección y autorización |
|---|---|
| `add_repair_resolution` | No declara `BEGIN/COMMIT`; no asumir rollback total. Inspeccionar tipos, columnas, índice, FK y registro fallido. No reenviar el SQL a ciegas: puede fallar por objetos existentes. Resolver mediante reparación exacta revisada o restauración autorizada del respaldo |
| `contract_repair_workflow` | Tiene transacción explícita: verificar rollback y que la primera migración sí puede haber quedado aplicada. Mantener escritores detenidos; investigar causa antes de decidir reintento |
| `whatsapp_intake_h1` | Tiene transacción explícita y timeouts: verificar ausencia de objetos parciales y estado real del historial; las dos anteriores pueden haber quedado aplicadas correctamente |
| Lote aplicado, publicación falla | Mantener flags apagados; no eliminar las tablas H1 ni revertir estados a mano. Evaluar compatibilidad de la versión anterior con el nuevo enum. Volver a un deployment anterior no deshace las migraciones |

Guardar evidencia sanitizada; inspeccionar errores detallados solo fuera de Git. `migrate resolve` requiere diagnóstico y autorización nuevos: `--rolled-back` solo si se verificó/revirtió todo efecto de esa migración, `--applied` solo si cada efecto está realmente instalado. No usarlo para ocultar un fallo. No editar migraciones históricas ni ejecutar resets.

El respaldo cloud existente y el dump se conservan como fuentes de recuperación. Una restauración de `production` es una operación separada que requiere aprobación explícita, escritores detenidos y procedimiento Neon revisado para conservar el destino correcto; no cambiar la URL del piloto hacia la rama de respaldo ni restaurar automáticamente. Registrar cualquier escritura posterior al respaldo antes de elegir esa opción. Este ensayo local no prueba todavía una restauración de rama Neon ni autoriza ejecutarla.

### Credenciales y ventana de mantenimiento — preparación actual

No hay conexión cloud disponible en el entorno del proceso ni conector Neon en esta sesión. Se preparó un helper temporal fuera del repositorio, en un directorio privado de `%LOCALAPPDATA%\Bagnus\h1-production-migration-*`. `prepare-credentials.ps1` solicita interactivamente los hosts directos de `production` y `backup-pre-intake-h1`, exige endpoints distintos y confirmación del destino, y pide la URI de `production` mediante `Read-Host -AsSecureString`. La guarda como `PSCredential` con `Export-Clixml`, cifrada por Windows DPAPI para el mismo usuario/equipo; no escribe la URI en texto plano, argumentos, logs o Git y no realiza llamadas de red. El cifrado/descifrado se comprobó con un valor descartable; no con credenciales reales. La validación completa de URI, endpoint y base debe repetirse al consumirla, sin imprimir valores privados.

El responsable debe ejecutar el helper desde una consola local sin transcripción y comunicar solo que terminó, nunca la URL ni la contraseña. La conexión se recuperará en memoria y se inyectará al proceso verificador/migrador, sin `.env`. La vigencia del respaldo cloud requiere confirmación actual del responsable desde la consola: comprobar que sigue existiendo y no fue modificado/restaurado. La frescura respecto de `production` se comprobará comparando registros, no solo los conteos.

Se propuso inicialmente una ventana con el proyecto pausado. El responsable prefirió no modificar Vercel y autorizó expresamente proceder **sin exigir 503**, sujeto a verificar ausencia de automatismos/escritores; confirmó que nadie usaría el piloto hasta terminar la migración y publicar una versión compatible. No se pausó ni reanudó el proyecto, ni se modificaron sus variables. Se comprobaron código desplegable, endpoints desactivados y sesiones/transacciones/locks antes y después; no constituyen un bloqueo técnico de futuras solicitudes. No confundir flags apagados con un modo de mantenimiento general ni afirmar que se inspeccionaron configuraciones de deployments históricos inaccesibles al agente. No finalizar sesiones ajenas ni cambiar roles/permisos automáticamente. [Pausa/reanudación de Vercel](https://vercel.com/docs/projects/managing-projects).

**TLS:** los clientes libpq conservan `sslmode=verify-full` y el bundle Mozilla local. El motor nativo de Prisma Migrate 7.9.1, commit `e922089b7d7502aff4249d5da3420f6fa55fc6ad`, solo reconoce `disable`, `prefer` y `require`; un valor desconocido vuelve a `prefer`. Para ese motor, la configuración temporal debe exigir **`sslmode=require&sslaccept=strict`**, con `sslcert` apuntando al CA local, de modo que TLS sea obligatorio y se validen certificado y hostname. No pasar simplemente `verify-full` al motor ni usar `accept_invalid_certs`. Es una traducción de la validación estricta, no una relajación de seguridad. Comprobar TLS también antes de la aplicación y detenerse ante cualquier error de confianza/hostname, sin fallback. Fuentes del motor instalado: [parámetros](https://github.com/prisma/prisma-engines/blob/e922089b7d7502aff4249d5da3420f6fa55fc6ad/quaint/src/connector/postgres/url.rs), [conector TLS](https://github.com/prisma/prisma-engines/blob/e922089b7d7502aff4249d5da3420f6fa55fc6ad/quaint/src/connector/postgres/native/mod.rs).

## Resultado ejecutado — 12/12/2026

Se usó el archivo custom de 45.858 bytes proporcionado por el responsable, fuera del repositorio. Coincidió exactamente el SHA-256 con su archivo acompañante; no se copiaron dump, claves, certificados ni datos privados a Git. Se verificaron permisos privados del archivo, directorio de respaldo y directorio del ensayo. El archivo fue exportado por pg_dump 18.6 desde PostgreSQL 18.7; el destino local fue PostgreSQL 18.6, misma versión principal. El esquema inspeccionado no contenía extensiones adicionales, funciones, triggers, servidores externos ni otros objetos ejecutables externos detectados por el preflight.

Se preparó un arnés temporal **fuera del repositorio**, reutilizando Node, `pg`, Prisma y los binarios PostgreSQL instalados. No se incorporaron dependencias ni scripts al producto. Creó un clúster nuevo con autenticación SCRAM-SHA-256 y contraseña local aleatoria, directorio privado y escucha en `127.0.0.1:54559`; base nueva `bagnus_intake_test_rehearsal`. Antes de restaurar y migrar se verificaron base, usuario, host, puerto, directorio de datos e identificador del clúster contra los valores de la instancia recién creada.

Los procesos hijos recibieron un entorno explícito sin conexiones cloud ni credenciales de proveedores; se usó `prisma/disposable.config.ts`, sin dotenv. El arnés Node limitó sus sockets al endpoint local y bloqueó `fetch`; no se configuró un firewall global del equipo. Los clientes nativos recibieron únicamente el destino local explícito. No hubo consultas a Neon ni llamadas a Meta/Groq. No se ejecutaron seeds ni la batería que crea fixtures de negocio.

| Comprobación ejecutada | Resultado |
|---|---|
| Restauración | `pg_restore --no-owner --no-privileges --exit-on-error --single-transaction`, salida **0**; 14 tablas originales restauradas |
| Historial previo | 14 migraciones terminadas, sin rollback ni intentos fallidos; nombres y **14/14 checksums exactos de bytes** coincidentes con el repositorio, sin normalización de finales de línea |
| Primer `migrate deploy` | Salida **0**, aplicadas exactamente las tres migraciones pendientes en el orden aprobado |
| Preservación | Comparación de filas completas/IDs de las 14 tablas originales, con solo los cambios previstos en órdenes y el nuevo campo nulo en decisiones. Sesiones, usuarios, auditorías, importes, cargos y demás datos originales preservados |
| Transformación | Las siete órdenes coinciden exactamente con el cálculo esperado de estado/resolución/fecha por registro. Los 33 registros de historial conservan todos sus valores |
| Integridad | 22 FKs validadas, **0 referencias huérfanas**, 57 índices válidos/listos; índice único de reparación abierta y enum operativo de cinco estados correctos. Columnas históricas usan `RepairHistoryStatus` |
| Tablas H1 | Tres tablas vacías; 11 índices técnicos y 11 restricciones explícitas del SQL verificadas, más enums y secuencia |
| Prueba técnica | **15 comprobaciones** sobre secuencia, escritura válida con lease y rechazos por claves duplicadas, FK de usuario/evento, segundo borrador activo, versión/intentos inválidos y estados de lease incompletos. Todo dentro de una transacción revertida; cero filas técnicas al terminar. Ninguna alta de negocio |
| Historial posterior | 17 migraciones terminadas, **17/17 checksums exactos** y las 14 filas previas sin cambios |
| Idempotencia | Segundo `migrate deploy`: salida **0**, `No pending migrations to apply`; comparación de todas las tablas sin cambios |
| Detención | `pg_ctl stop` correcto; comprobación posterior `pg_ctl status` salida **3** y ausencia de `postmaster.pid`. Instancia detenida |

La prueba de secuencia consume valores aunque se revierta la transacción; esto afecta solo la secuencia técnica de la copia descartable, sin dejar registros. No se restauró ni alteró una secuencia cloud.

Conteos antes/después de migrar:

| Tabla | Antes | Después |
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
| `internal_sessions` | 14 | 14 |
| `internal_login_attempt_buckets` | 2 | 2 |
| `internal_password_reset_audits` | 0 | 0 |
| `internal_user_creation_audits` | 2 | 2 |
| `_prisma_migrations` | 14 | 17 |
| `intake_events` / `intake_drafts` / `intake_outbox_messages` | No existían | 0 / 0 / 0 |

Distribución agregada de órdenes: antes `CANCELLED=2`, `DELIVERED=2`, `READY_FOR_PICKUP=1`, `WAITING_APPROVAL=2`; después `DELIVERED=4`, `READY_FOR_PICKUP=1`, `WAITING_APPROVAL=2`. La copia real no contiene órdenes actualmente en `DIAGNOSING` o `AWAITING_PICKUP_UNREPAIRED`; esas ramas tienen cobertura de fixtures en el CI previo, no evidencia adicional en este respaldo. El ensayo exitoso no sustituye las pruebas de fallos parciales ya existentes ni una restauración cloud.

El dump original y el informe sanitizado se conservan fuera de Git; el clúster local detenido permanece en su directorio privado hasta su retirada autorizada/revisada. No quedaron servidores nuevos activos. Solo se actualizó documentación: sin cambios funcionales, schema, SQL versionado, commits, push, merge ni despliegues. Las 199 unitarias/58 integraciones son evidencia del CI previo; no se repitieron por estos cambios documentales.

Las precondiciones del lote cloud se comprobaron posteriormente y se ejecutó la aplicación documentada a continuación. El resultado del ensayo local anterior permanece como evidencia separada; no se repitió para realizar la migración cloud.

## Aplicación cloud ejecutada — 12/12/2026

**Resultado: `MIGRATIONS_APPLIED_AND_VERIFIED`.** Proyecto `bagnus-platform-pilot`, rama `production`, base `bagnus_pilot`. Aplicación y verificación final entre **03:51:52 y 03:52:49, Argentina (UTC-3)**. Los SQL se mantuvieron idénticos al commit revisado `4f411489b564bffe85487188824d5f057dd47cc0`.

### Precondiciones verificadas sin escrituras

- Credencial proporcionada mediante Windows DPAPI, leída en memoria e inyectada al proceso. No se leyeron `.env` ni se imprimieron claves, URLs, hosts privados, filas o identificadores. Configuración Prisma temporal explícita, fuera de Git y sin dotenv.
- Endpoints **directos** de `production` y `backup-pre-intake-h1` distintos. Se verificaron base, rol y `neon.endpoint_id` de cada conexión contra su host esperado. No hubo fallback a otra base o rama.
- Dump original intacto: SHA-256 coincidente, 45.858 bytes; bundle CA local disponible. El respaldo cloud seguía accesible y las filas de sus **14 tablas** coincidieron exactamente con el dump. Las 14 tablas de `production` también coincidieron exactamente, independientemente del orden de filas: no solo los conteos, sino todos los registros originales. La comparación se repitió inmediatamente antes de la aplicación.
- TLS del cliente comprobado con libpq y `verify-full` más el CA. En Neon, `pg_stat_ssl` reflejó `false` en el tramo interno del proxy: el primer chequeo temporal se detuvo sin ejecutar migraciones por confundirlo con el TLS del cliente. Se corrigió exclusivamente esa medición y se verificó la conexión TLS real del cliente mediante `\conninfo`, conservando validación estricta de cadena y hostname. El endpoint del servidor también coincidió. No se deshabilitó TLS ni se aceptaron certificados inválidos.
- Antes, inmediatamente antes de aplicar y después: **0 otros clientes activos o idle, 0 transacciones ajenas abiertas/preparadas, 0 locks de escritura o en espera y 0 clientes con actividad no visible**. Nadie utilizó la aplicación, según confirmación expresa del responsable. No se terminaron sesiones ni cambiaron roles/permisos.
- El código de `origin/main` revisado no contiene worker H1, Schedules/cron ni tareas de escritura en segundo plano; no hay `vercel.json`/configuración de cron versionada. GitHub Actions usa URL literal de su servicio PostgreSQL descartable, sin conexión al piloto. Los únicos temporizadores POC encontrados son timeouts del receptor.
- PostgreSQL solo tiene `plpgsql`: sin extensiones de planificación, sin triggers de usuario y sin suscripciones de replicación. GET/POST de `/api/webhooks/whatsapp` y POST de `/api/intake-assistant/recover` devolvieron **404** antes y después. No se inspeccionaron por API las consolas Vercel/Meta, ni se afirma una auditoría de sus configuraciones remotas; el flujo H1 desplegable estaba ausente y sus entradas comprobadas, desactivadas.
- Historial inicial: **14 migraciones terminadas, 14 checksums exactos y ninguna fallida**. `migrate status` identificó únicamente las tres pendientes autorizadas; su salida **1** correspondió a pendientes esperadas, no a un error de conexión/TLS.

### Aplicación y postcondiciones

Se ejecutó una sola aplicación del lote, fuera del build, con el CLI ya instalado:

```text
node node_modules/prisma/build/index.js migrate deploy --config <configuración-temporal-privada-sin-dotenv>
```

El marcador representa la ruta local privada de configuración, no un archivo por crear en Git. La URL se inyectó en el proceso; no fue un argumento del comando. El motor Prisma exigió TLS mediante `sslmode=require`, `sslaccept=strict` y `sslcert` al bundle local, más channel binding requerido. Se rechazaban otros destinos y parámetros que desviaran la conexión. No se modificó `prisma/disposable.config.ts` para admitir cloud.

| Comprobación | Evidencia cloud |
|---|---|
| Lote aplicado | Exactamente `20260928090000_add_repair_resolution`, `20260928100000_contract_repair_workflow` y `20261211220000_whatsapp_intake_h1`; salida **0** |
| Historial final | **17 aplicadas, 17 checksums exactos, cero fallidas/pendientes**; las 14 filas originales de `_prisma_migrations` permanecen idénticas |
| Preservación | Comparación de las 14 tablas originales por filas completas e IDs; solo los cambios autorizados en órdenes y el nuevo `quote_decisions.recordedByUserId=NULL` |
| Negocio | Clientes **3**, máquinas **5**, órdenes **7**, historial **33**, presupuestos **7**, decisiones **5**, cargos legacy **2**, pagos **4**, usuarios **4**: mismos conteos y datos salvo la transformación prevista |
| Identidad y auditoría | Sesiones **14**, buckets de login **2**, auditorías de creación **2**, auditorías de reset **0**, sin cambios de filas o hashes |
| Órdenes | Las siete coinciden exactamente con la transformación esperada de estado, resolución y fecha; todos los demás campos preservados |
| Estados agregados | Antes `CANCELLED=2`, `DELIVERED=2`, `READY_FOR_PICKUP=1`, `WAITING_APPROVAL=2`; después `DELIVERED=4`, `READY_FOR_PICKUP=1`, `WAITING_APPROVAL=2` |
| Integridad | **22 FKs validadas, 0 huérfanos, 57 índices válidos/listos**. Índice único de una reparación abierta correcto; enum operativo y enums históricos/técnicos correctos |
| H1 | Tres tablas con **0 filas**, secuencia presente, 11 índices técnicos y 11 restricciones explícitas verificadas. No se ejecutaron inserts de prueba cloud ni se consumió la secuencia para un smoke test |
| Estado Prisma | `migrate status` final: salida **0**, esquema al día. No se repitió `migrate deploy` en cloud; su idempotencia ya estaba demostrada localmente |
| Entradas del asistente | Webhook GET/POST y recuperación POST siguen en **404**. No se habilitaron flags, suscripciones ni Schedules |

El informe sanitizado y los scripts operativos temporales se conservan fuera de Git. El archivo DPAPI temporal se retira tras completar las comprobaciones; no se cambia ni revoca la credencial del servidor. Se conservan el respaldo cloud y el dump local original. Ningún dato privado ni artefacto de validación se incorpora al repositorio.

**Cierre:** migración aplicada correctamente; piloto sigue sin uso por compromiso del responsable hasta publicar una versión compatible. No se hizo commit, push, merge, despliegue, seed, reset, `migrate resolve`, restauración cloud, llamada a Meta/Groq ni modificación de Vercel. No se avanzó a Hito 2. La revisión y autorización del flujo Git/publicación son pasos separados.

## Autorización posterior de integración y publicación — 12/12/2026

El responsable aprobó el resultado cloud y autorizó publicar exclusivamente los tres documentos pendientes, actualizar PR #16 y hacer squash merge una vez aprobados CI y compatibilidad. Se autoriza únicamente el despliegue automático consecuente en `bagnus-platform-pilot`: no nuevas migraciones, seeds, resets ni habilitación del asistente/recuperación/POC, Schedules o proveedores. No repetir los ensayos anteriores. Los respaldos se conservan.

Antes del merge se registra como referencia estable `e4c97e217cf60779d54f97184be0a9e764b03e8e`. Es una referencia de código, **no un rollback del esquema**: Neon ya tiene 17 migraciones. Si el despliegue falla, detenerse y diagnosticar su compatibilidad antes de elegir recuperación; no restaurar la base ni volver automáticamente a otra versión. El build revisado genera Prisma Client y compila Next, sin scripts lifecycle de seeds/migración ni configuración Vercel versionada que cambie ese comando. Su ejecución remota debe comprobarse con la evidencia de publicación disponible.
