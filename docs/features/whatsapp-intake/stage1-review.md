# Revisión final de Etapa 1 — GO técnico para despliegue piloto de la POC

**Informe histórico previo a la publicación de la PR #14.** El merge y despliegue de esa base se autorizaron posteriormente y las pruebas reales de comunicación bidireccional se completaron. Los pendientes descritos abajo corresponden a aquel momento. Estado actual, revisión de `fix/whatsapp-audio-diagnostic`, retiro vigente confirmado manualmente y accesibilidad histórica pendiente: [cierre técnico de Etapa 1](./stage1-closeout.md). La consolidación actual está autorizada hasta commit, push, PR y verificación de CI; no autoriza merge, nuevos despliegues ni Etapa 2.

Fecha: 11/12/2026. Rama: `feat/whatsapp-intake`. Revisión local, sin despliegue. **El responsable autorizó el flujo Git hasta la creación de la PR inclusive y la ejecución habitual de CI con su PostgreSQL descartable. No autoriza merge, despliegue manual, cambios cloud, acceso al piloto ni Etapa 2.**

## Dictamen y pendientes

**GO técnico dentro del alcance temporal de la POC de Etapa 1.** Quedan cerrados los dos impedimentos del dictamen anterior:

1. **Build completo aprobado, salida 0.** Se reprodujo exactamente `npx prisma generate && npm run build` en Docker Linux con PostgreSQL ficticio y salida exclusiva a Google Fonts. Prisma Client, compilación Turbopack, TypeScript y prerender finalizaron correctamente. `/api/webhooks/whatsapp` aparece como ruta dinámica en la salida y en el manifiesto compilado. No se modificaron fuentes, layout, arquitectura, código funcional ni comparadores.
2. **Preview confirmado manualmente.** El responsable verificó **Ignored Build Step → Only build production** en `bagnus-platform-pilot`. Se registra su confirmación, sin acceso al dashboard ni cambios cloud por el agente. El flag y la ausencia de base en Preview siguen siendo protecciones adicionales, sin sustituir ese ajuste.

La revisión previa de seguridad, las 157 pruebas, lint y TypeScript conservan su validez: en esta continuación solo se cambió documentación. No se repitieron pruebas ni la auditoría; el build ejecutó su propio chequeo completo de TypeScript. La evidencia de aislamiento y del cierre del build se detalla abajo, conservando los intentos fallidos anteriores.

**No hay impedimentos técnicos pendientes de esta revisión para solicitar autorización de publicación de la POC.** El flujo Git hasta la PR ya está autorizado; siguen pendientes la aprobación explícita del merge/publicación y, después de publicar, las comprobaciones HTTPS y recepción real en Meta. Este GO no acredita el pipeline remoto ni completa la recepción de extremo a extremo, no habilita operación del taller y no autoriza Etapa 2. Antes de publicar deben mantenerse la configuración Production confirmada y los controles del procedimiento final.

## Inventario y comparación con main

Las referencias locales `HEAD`, `main` y `origin/main` apuntaban a `5eb5eb6ae9ade5cedc7677dd30c76c8e544bc79b`. No se hizo fetch. **La implementación está en el working tree, sin commits nuevos:** `git diff main` por sí solo omite los archivos nuevos no rastreados.

Se revisaron los dos archivos modificados y los 18 archivos nuevos existentes al comenzar esta revisión; este informe agrega un archivo de documentación adicional.

| Archivos | Cambio revisado |
|---|---|
| `package.json`, `package-lock.json` | Zod 4.6.5 pasa de dependencia transitiva de desarrollo a dependencia directa de ejecución. No hay actualizaciones de versiones ni cambios de scripts |
| `scripts/fixtures/whatsapp-intake.ts` | Cinco referencias ficticias cerradas: completo, faltantes, corrección, números e instrucciones no confiables |
| `scripts/poc-whatsapp-intake.ts` | CLI explícito de configuración/preflight/audio/extracción/WhatsApp, sin servidor ni Prisma |
| `scripts/poc-extraction.ts`, `scripts/poc-audio.ts`, `scripts/poc-diagnostic-values.ts` | Selección individual, diagnóstico consentido, sanitización y WER sin flexibilizar comparadores |
| `src/modules/intake-assistant/application/intake-extraction.ts` | Esquema Zod/JSON Schema y prompt; propuestas sin IDs internos ni acciones ejecutables |
| `src/modules/intake-assistant/infrastructure/poc-providers.ts` | Adaptadores HTTP de POC, límites, errores sanitizados, descarga restringida y envío manual de demo |
| `src/modules/intake-assistant/infrastructure/whatsapp-poc-webhook.ts` | Firma, configuración, autorización y proyección mínima de eventos Meta |
| `src/app/api/webhooks/whatsapp/route.ts`, `handlers.ts` | Única ruta nueva, GET/POST observacional, sin operaciones de negocio |
| Los cuatro archivos `tests/intake-assistant/*.test.mjs` | 56 pruebas nuevas de proveedores, diagnóstico, privacidad y seguridad del webhook |
| `docs/features/whatsapp-intake/{brief,plan,poc-providers,poc-webhook}.md` | Alcance, evidencia con fallos, límites y configuración manual del piloto existente |

No se modificaron casos de uso, repositorios de negocio, autenticación, cookies, páginas/layouts, schema Prisma, migraciones, scripts administrativos, workflow CI ni configuración Next.js. Las 157 pruebas incluyen la suite previa del taller. No se observaron regresiones en esas pruebas; no se ejecutó integración contra PostgreSQL ni pruebas del sitio desplegado.

## Seguridad y limitaciones revisadas

No se identificaron hallazgos bloqueantes de seguridad en el código del receptor temporal dentro de este alcance. Se verificó lo siguiente:

- GET exige modo/parametrización válidos y token correcto, comparado con hashes de longitud fija y `timingSafeEqual`. El challenge vuelve como texto plano, sin caché y con `nosniff`.
- POST exige firma SHA-256 de formato exacto. HMAC se calcula sobre bytes originales antes de interpretar JSON; se comparan buffers de 32 bytes. Tokens de sesión/cookies no sustituyen la firma.
- Se validan WABA, número y remitente exacto de cada mensaje antes de registrar el lote. Un mensaje o entrada no autorizados rechaza todo el lote sin observaciones parciales. No hay aproximación de teléfonos ni confianza en `contacts`.
- El cuerpo está limitado a 64 KiB y cinco segundos de lectura, con control del stream además de Content-Length. Errores y respuestas no revelan payloads/configuración.
- Se observan únicamente audios y IDs `poc:<UUID-v4>:1:<acción>` de la demo existente. No se interpretan títulos, se descargan medios, se invoca IA ni se ejecutan confirmaciones de negocio.
- El media ID se recupera desde los logs privados del proyecto, sin API pública de lectura. Se proyectan campos mínimos; el wamid original se reemplaza por un hash y no se guardan teléfonos, nombres, textos, captions, URLs ni credenciales.
- El webhook queda apagado por defecto y bloqueado en Vercel Preview/Development. No se cambió ninguna autorización de las otras rutas; se inspeccionó el layout interno y la autenticación por API.
- Los clientes locales conservan las confirmaciones de datos ficticios/cuota, timeout, tamaño máximo, validación de salida y ausencia de reintentos/fallback. La descarga de medios exige host/ruta HTTPS admitidos y rechaza redirecciones; no usa URLs propuestas por el modelo.

**Límites aceptados solo para POC:** no hay persistencia, deduplicación durable, garantías de orden, recuperación ni protección de replay de mensajes firmados. Un 200 acredita observación, no durabilidad. Las reentregas pueden repetir logs; un fallo entre log y ACK puede duplicar o perder la observación. Los botones no se cotejan con un registro de demos emitidas y jamás autorizan operaciones. La detección de diferencias críticas en audio es heurística; toda discrepancia estricta continúa fallando. La declaración de datos ficticios es manual, no un clasificador automático. No está soportada una identidad solo BSUID sin `from`.

Los logs dependen de los permisos y retención de Vercel y no reemplazan un inbox. La infraestructura puede registrar metadatos HTTP; el GET de verificación lleva el verify token en la query por protocolo. No exportar esos logs/URLs sin sanitización. La [guía del receptor](./poc-webhook.md) documenta captura, reintentos y retiro. Esas limitaciones no habilitan a anticipar Etapa 2.

La revisión de archivos nuevos combinó lectura de fuente y búsqueda de patrones de claves/tokens/JWT, teléfonos y archivos binarios/audio. **No se detectaron credenciales reales, teléfonos personales ni audios.** Los literales encontrados son fixtures explícitamente falsos, incluidos el teléfono de operador simulado y su variante con `+` para probar rechazo. No se inspeccionaron variables secretas del responsable ni archivos `.env` para compararlos. No deben agregarse grabaciones o salidas reales a la futura selección de Git.

## Build y verificación ejecutados

El responsable confirmó en Vercel: proyecto `bagnus-platform-pilot`, plan Hobby, framework Next.js, **Node.js 24.x**, Override activo con **`npx prisma generate && npm run build`**, Ignored Build Step **Only build production**, Production en `main`, `DATABASE_URL` únicamente en Production y variables del webhook preparadas. Se toma su confirmación manual del 11/12/2026 como evidencia de configuración, sin inspeccionar valores ni modificar el proyecto.

La búsqueda del repositorio, incluidos archivos ignorados relevantes, no encontró `vercel.json`, `vercel.ts`, `vercel.toml`, `now.json`, `.vercelignore`, `.vercel/project.json`, `.npmrc`, `turbo.json` o `nx.json` que sobrescriban ese comando. `public/vercel.svg` es una imagen. `next.config.ts` está vacío de personalizaciones y `package.json` define `build=next build`, sin `prebuild`, `postbuild` o postinstall propio.

`prisma.config.ts` importa `dotenv/config`, selecciona el schema y declara la carpeta de migraciones; declararla no las aplica. El schema contiene únicamente el generador oficial `prisma-client`, sin generadores ejecutables personalizados, seeds o SQL tipado. `prisma generate` produce archivos del cliente y no migra/introspecta la base. Los métodos de escritura existentes permanecen dentro de repositorios/casos de uso invocados por solicitudes, sin una llamada nueva desde el build.

El workflow CI **sí contiene** `prisma migrate deploy` como paso separado previo al build, sobre su servicio PostgreSQL descartable `bagnus_ci`. Es preexistente, no fue modificado ni ejecutado durante la revisión local; su ejecución habitual en la PR está ahora autorizada. No es parte del comando de Vercel ni apunta al piloto. No afirmar que el repositorio carece de migraciones: carece de migraciones nuevas en esta rama y el build revisado no las ejecuta.

### Aislamiento de los intentos anteriores

- Se creó una copia temporal a partir de la lista explícita de archivos Git rastreados y no rastreados no ignorados: 263 archivos, con hashes de contenido. Se rechazaron rutas `.env*`, symlinks y estado local; no se copiaron `.git`, `.next`, `node_modules` ni `.vercel`.
- Tras build/typegen/pruebas/lint se verificaron nuevamente los 263 hashes del snapshot: cero archivos Git modificados por esas herramientas. Los artefactos generados permanecieron fuera de esa lista y no se alteró el código para el chequeo.
- Las dependencias exactas del lockfile se prepararon en un contenedor separado, con solo los dos manifiestos montados. Se usó `npm ci --ignore-scripts --no-audit --no-fund` y se preparó el motor oficial Prisma; no se modificaron manifiestos ni dependencias del checkout.
- La ejecución del proyecto usó Docker en WSL, imagen `node:24-bookworm-slim`, digest `sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8`: Node 24.24.0, npm 11.21.3, Next.js 16.3.5 y Prisma 7.9.1. El Windows local usa Node 24.19.0. El responsable confirmó posteriormente **Node.js 24.x en Vercel**, la misma versión mayor validada localmente y utilizada por CI; no se modificó esa configuración.
- Se comprobó `NetworkMode=none`, capacidades eliminadas y `no-new-privileges`; solo existía la interfaz loopback y no había rutas de red. No se montaron checkout original, directorio del usuario, credenciales, sockets Docker ni sockets de base dentro del contenedor del build.
- Solo se proporcionó una URL ficticia de PostgreSQL en loopback/puerto 1, sin servidor de base, más controles de telemetría/offline. No se inyectaron claves Meta/Groq ni secretos reales. La carga dotenv informó cero variables y no había archivos de entorno que leer.
- El primer intento, sobre el bind mount de Windows, falló por una operación de escritura de Turbopack no soportada. Se repitió sobre un volumen Linux nativo con el mismo snapshot/comando, eliminando ese problema de filesystem. El resultado posterior fue el fallo de fuentes señalado arriba.

### Reejecución del 11/12/2026: cierre del impedimento del build

Se reutilizaron la imagen Node fijada por digest y el directorio temporal de la revisión anterior. Los volúmenes descartables anteriores habían sido eliminados. El responsable **autorizó expresamente** restaurar las mismas dependencias del lockfile en un contenedor separado, con salida limitada a `registry.npmjs.org:443` y `binaries.prisma.sh:443`. Solo se montaron los manifiestos públicos, el puente de red y volúmenes vacíos; no las fuentes de la aplicación, configuraciones privadas, credenciales ni archivos `.env`. `npm ci --ignore-scripts --no-audit --no-fund` restauró 493 paquetes y después se ejecutó únicamente el preparador del motor oficial de Prisma. Salida 0; 15 túneles a npm y tres a Prisma. No se cambiaron versiones ni se instalaron dependencias nuevas en el checkout.

Ese proxy se retiró antes del build. La ejecución de la aplicación tuvo esta política independiente:

- **Contenedor del build con `--network none`, `--cap-drop ALL` y `no-new-privileges`.** Solo interfaz `lo`, sin rutas externas. Un volumen Linux nativo recibió un snapshot nuevo de 264 archivos Git permitidos, con hashes; se excluyeron `.env*`, enlaces simbólicos y estado local. El directorio original, el home, configuraciones privadas, sockets Docker y sockets de base no se montaron.
- **Única salida mediante un socket Unix a un proxy temporal separado.** Un puente local en `127.0.0.1:3128` atendió `HTTP_PROXY`/`HTTPS_PROXY`. El socket se montó de solo lectura; el build no podía modificar la política del proxy. Se reutilizó el Python ya disponible en una imagen local, con entrypoint explícito que no inicia su aplicación, sin instalar herramientas ni agregar dependencias al repositorio.
- **Lista cerrada:** únicamente `CONNECT fonts.googleapis.com:443` y `CONNECT fonts.gstatic.com:443`. Otros métodos, autoridades, puertos, IP literales y sufijos similares se rechazan con 403 antes de resolver DNS. Los destinos admitidos se resuelven en el proxy y se exige una dirección pública. El proxy no sigue redirecciones ni intercepta TLS; Next.js descargó las fuentes originales con su validación TLS normal. No hubo mocks, certificados sustitutos, cambio de bundler ni cambio visual.
- **Pruebas negativas dentro del mismo contenedor, antes del comando:** Meta, Groq, PostgreSQL simulado, loopback:5432, metadata de red, dominio con sufijo falso, puerto 80 de Fonts, npm y Prisma recibieron 403 sin consulta DNS. Conexiones TCP directas a la dirección documental TEST-NET-1 en 443 y 5432 devolvieron `ENETUNREACH`. Ninguna de estas pruebas contactó un proveedor ni una base reales.
- **Configuración ficticia y mínima:** `DATABASE_URL` exclusivamente en loopback/puerto 1, sin servidor; cero variables `WHATSAPP_*`/`GROQ_*`. No se leyeron, copiaron o montaron archivos de entorno. El mensaje normal de dotenv indicó cero variables; no había archivos que cargar. npm estuvo en modo offline durante el build; incluso una consulta adicional al registro fue rechazada por el proxy.

El registro del proxy del build acredita **15 conexiones permitidas: dos a `fonts.googleapis.com` y trece a `fonts.gstatic.com`, todas en 443**. Registró diez rechazos: nueve sondas negativas y la consulta adicional a npm. No hubo errores de conexión ni otros destinos permitidos. Los logs contienen solo metadatos de política, sin payloads ni secretos.

Comando ejecutado, sin sustituir ningún paso:

```sh
npx prisma generate && npm run build
```

Resultado: **salida 0**. Prisma Client 7.9.1 se generó en 398 ms; Next.js 16.3.5 compiló con Turbopack en 8,7 s, completó TypeScript en 12,1 s y generó 21/21 páginas estáticas. La salida incluyó:

```text
├ ƒ /api/webhooks/whatsapp
EXACT_BUILD_EXIT_CODE: 0
```

El manifiesto `.next/server/app-paths-manifest.json` confirmó `/api/webhooks/whatsapp/route` → `app/api/webhooks/whatsapp/route.js`. Los 264 hashes del snapshot fueron iguales antes y después del build, sin archivos de entorno. Los artefactos generados quedaron en el volumen temporal. La advertencia de Prisma sobre autodetección de OpenSSL no impidió generar el cliente ni compilar; esta comprobación no evalúa conexiones de base en runtime.

Evidencias y utilidades de aislamiento, fuera del repositorio: `%TEMP%\bagnus-stage1-review-3l7xixiy\fonts-validation\`. `build.log` conserva el comando, las sondas, ambas verificaciones de hashes y la salida completa; `fonts-proxy.log` registra la política efectiva; `build-inspect.json` registra imagen, red, mounts y salida. `proxy.py`, `bridge.cjs`, `probe.cjs`, `build.sh` y `run-build.py` permiten revisar la instrumentación. Los contenedores se detuvieron y el volumen de socket se eliminó; se conservaron únicamente los volúmenes locales de snapshot/dependencias para una eventual reproducción, sin servicios ni datos de base.

| Evidencia local | SHA-256 |
|---|---|
| `build.log` | `eeb74079c606e29f5ab03d9c00bab70474183a409332b85de4bd302cf3598ef5` |
| `fonts-proxy.log` | `fea181590b1fef34e72a5931b748ad2e6cc069047d111d28cf434a934d2f6aa5` |
| `build-inspect.json` | `c0bbf8a4ff531e6aaa8a4c98fd771a93cffde68be388dcc910074dff7f4cbdf0` |
| `manifest.json` | `09482b778f449f927a3424b929fbdb1310cb14d170c5cd7546cf260afe667a6e` |
| `proxy.py` | `1e869d8357a217829717f21403b4bf48b4e940a393c0624cefb7d2fd5255e9db` |

### Verificaciones acumuladas

| Verificación | Resultado observado |
|---|---|
| `npx prisma generate && npm run build` sin red, intento anterior | Salida 1: cliente generado; Next falla al obtener Inter/Manrope. Se conserva como evidencia histórica |
| `npx prisma generate && npm run build` con proxy exclusivo de fuentes, continuación | **Salida 0**, compilación, TypeScript y prerender completos; webhook dinámico presente |
| `npx next typegen` | Correcto, en snapshot aislado sin archivos de entorno |
| `npx tsc --noEmit --incremental false` | Correcto, chequeo completo en Linux, sin excluir `.next` ni archivos fuente |
| `node --import tsx --test tests/*/*.test.mjs` | 157 aprobadas, cero fallos, sin red ni base |
| `npm run lint -- --max-warnings 0` | Correcto en Linux aislado |
| `npx tsc --noEmit --incremental false` en el checkout Windows | Correcto después de instalar los artefactos regenerados |
| `git diff --check` y comprobación `--no-index --check` de archivos nuevos | Correctos; se retiraron cuatro finales con espacios del encabezado Markdown del brief, conservando su texto |

Los validadores obsoletos de `.next/types` y `.next/dev/types` se respaldaron fuera del repositorio. Se instalaron `.next/types` y `next-env.d.ts` producidos por el comando normal `next typegen` en el snapshot idéntico, sin editar su contenido. Se retiraron los antiguos tipos de desarrollo; Next los regenerará normalmente al iniciar desarrollo. El chequeo del checkout ya no falla por la ruta inexistente `orden/page`. No se crearon rutas, se cambiaron imports de aplicación ni se excluyeron validadores para ocultar el error.

Se mantuvieron los modelos, prompts, esperados y comparaciones estrictas. Evidencia real previa: cinco fixtures coincidentes al menos una vez, con fallos iniciales; OGG de 24,25 s en 552 ms; siete de ocho campos correctos, teléfono con un cero omitido, WER 17,39%/13,04%. Esa muestra sigue siendo una discrepancia, sin garantía estadística de precisión ni habilitación operativa.

## Preview: confirmación manual antes del primer push

Vercel crea por defecto despliegues Preview para ramas distintas de Production. La [configuración Git oficial](https://vercel.com/docs/project-configuration/git-configuration) activa por defecto los despliegues de ramas no excluidas. No hay una exclusión versionada en esta rama y no se revisó el dashboard remoto. Que el webhook devuelva 404 en Preview no evita el build del resto de la aplicación.

**Confirmado manualmente por el responsable el 11/12/2026:** proyecto `bagnus-platform-pilot`, **Ignored Build Step → Only build production**. Este pendiente queda resuelto; no se accedió al dashboard ni se modificó configuración cloud desde esta revisión. Se conservan Production en `main`, el Build Command `npx prisma generate && npm run build`, variables del webhook en Production y `DATABASE_URL` exclusivamente en Production.

El equivalente documentado para un campo con comando personalizado es:

```sh
if [ "$VERCEL_ENV" == "production" ]; then exit 1; else exit 0; fi
```

En ese campo **0 omite el build y 1 permite construir**: no invertirlos. Se documenta su significado; no se aplicó un comando nuevo. Fuente: [Ignored Build Step de Vercel](https://vercel.com/kb/guide/how-do-i-use-the-ignored-build-step-field-on-vercel). Conserva el Override de Build Command confirmado y no requiere otro proyecto, Preview con base cloud ni un archivo de configuración nuevo.

Ese control omite builds; puede aparecer un registro de despliegue omitido/cancelado. No garantiza que una persona no publique manualmente por CLI. Si el requisito pasa a ser impedir por completo la creación de despliegues automáticos por Git, revisar aparte `git.deploymentEnabled` con autorización. Abrir una PR también debe contemplarse en esa revisión; no confiar en el filtro del workflow GitHub para controlar la integración independiente de Vercel.

## Flujo Git autorizado hasta la PR

El 11/12/2026 el responsable autorizó el commit con el mensaje acordado, push de `feat/whatsapp-intake`, creación de PR hacia `main` y revisión del CI habitual, incluido su servicio PostgreSQL descartable. Se ejecutó `git fetch origin`: `HEAD`, `main` y `origin/main` siguen en `5eb5eb6ae9ade5cedc7677dd30c76c8e544bc79b`, sin commits remotos nuevos ni divergencia. No hace falta merge ni rebase para preparar esta PR. La rama feature no tenía una PR abierta al consultar GitHub.

La selección exacta comprende **21 archivos: dos manifiestos modificados y 19 archivos nuevos**. Se verificaron nombres, contenido de texto y hashes contra el snapshot del build aprobado. Las únicas diferencias posteriores a ese snapshot corresponden a las tres guías actualizadas; no hay cambios funcionales que requieran repetir las verificaciones locales aprobadas.

```text
package.json
package-lock.json
docs/features/whatsapp-intake/brief.md
docs/features/whatsapp-intake/plan.md
docs/features/whatsapp-intake/poc-providers.md
docs/features/whatsapp-intake/poc-webhook.md
docs/features/whatsapp-intake/stage1-review.md
scripts/fixtures/whatsapp-intake.ts
scripts/poc-audio.ts
scripts/poc-diagnostic-values.ts
scripts/poc-extraction.ts
scripts/poc-whatsapp-intake.ts
src/app/api/webhooks/whatsapp/handlers.ts
src/app/api/webhooks/whatsapp/route.ts
src/modules/intake-assistant/application/intake-extraction.ts
src/modules/intake-assistant/infrastructure/poc-providers.ts
src/modules/intake-assistant/infrastructure/whatsapp-poc-webhook.ts
tests/intake-assistant/poc-audio.test.mjs
tests/intake-assistant/poc-extraction.test.mjs
tests/intake-assistant/poc-providers.test.mjs
tests/intake-assistant/whatsapp-poc-webhook.test.mjs
```

Se excluyen `.env*`, credenciales reales, audios, logs, `.next`, cliente Prisma generado y las utilidades temporales de Docker que permanecen fuera del repositorio. Los patrones numéricos de fixtures/pruebas son datos ficticios; los restantes hallazgos son ejemplos técnicos, cuotas o hashes documentados. No se incluyen modificaciones en CI, Prisma/schema/migraciones, autenticación, casos de uso existentes ni otras rutas. Se seleccionarán rutas explícitas, sin `git add .` ni selección automática de archivos ignorados.

Mensaje autorizado:

```text
feat(intake-assistant): prepare stage 1 provider POC and secure WhatsApp webhook
```

Título de PR propuesto: **Preparar POC de proveedores y webhook seguro de WhatsApp — Etapa 1**.

Descripción propuesta, actualizada después de cerrar los impedimentos:

```markdown
Prepara la evaluación del ingreso por voz con Groq/WhatsApp y un receptor temporal para observar audios y botones de demostración. No crea ingresos ni incorpora persistencia o cambios a los casos de uso existentes.

La utilidad local valida Whisper y GPT-OSS 20B contra referencias ficticias, ofrece diagnóstico consentido y permite repetir un único fixture. El webhook exige token GET, firma HMAC sobre bytes originales y autorización exacta de WABA/número/operador; queda apagado por defecto y bloqueado en Preview. El media ID se consulta en logs privados mediante metadatos mínimos. Los botones son inertes y las observaciones no son durables ni están deduplicadas.

Validación local: 157 pruebas unitarias aprobadas, lint y TypeScript completo correctos; tipos regenerados normalmente. El comando exacto de Vercel terminó con salida 0 en Docker Linux con DATABASE_URL ficticia y salida exclusiva a Google Fonts; incluyó /api/webhooks/whatsapp como ruta dinámica. No se modificaron schema/migraciones ni autenticación. No se leyeron archivos de entorno ni se accedió a bases o APIs Meta/Groq reales.

GO técnico para la POC: el build con proxy de fuentes resolvió el fallo previo por falta de red; el responsable confirmó Node.js 24.x, “Only build production”, el Build Command y las variables del webhook en Production sobre el proyecto existente. La preparación separada de dependencias del lockfile tuvo autorización específica y salida limitada a npm/Prisma, sin fuentes de la aplicación ni secretos.

Se verificó origin/main mediante fetch: coincide con la base revisada, sin cambios remotos nuevos. La selección explícita contiene 21 archivos de Etapa 1, sin credenciales, archivos de entorno, audios, logs ni artefactos Docker/generados. El código funcional coincide con el snapshot del build aprobado. El CI existente usa Node 24 y PostgreSQL descartable bagnus_ci; su ejecución habitual está autorizada, sin claves de proveedores ni conexión al piloto. Su resultado se comprobará en esta PR.

Autorización limitada a commit, push y PR: no realizar merge, despliegue manual ni cambios cloud. La publicación sigue requiriendo aprobación expresa del responsable. La recepción real por HTTPS/Meta se comprobará después del despliegue autorizado.

La evidencia de IA conserva fallos iniciales y un cero omitido del teléfono; no acredita fiabilidad operativa. Guías, rollback y revisión: docs/features/whatsapp-intake/stage1-review.md y poc-webhook.md. Alcance exclusivo Etapa 1.
```

Este documento registra la selección y autorización previas al commit; el SHA definitivo, enlace de PR y resultado de CI se informarán desde Git/GitHub al terminar el flujo autorizado. La revisión técnica anterior no había ejecutado acciones Git de publicación. La autorización actual permite detenerse con la PR creada, sin merge ni despliegue manual.

## Procedimiento de publicación y rollback, solo después del GO

1. Revisar el GO técnico y la evidencia de cierre de ambos impedimentos. Node.js 24.x y variables del receptor en Production ya fueron confirmados manualmente. Conservar los permisos privados de logs, el operador autorizado, el proyecto/dominio y la rama Production actuales.
2. Ejecutar el flujo commit/push/PR ya autorizado y comprobar su CI. Conservar **Only build production**, confirmado manualmente. El CI existente puede ejecutar migraciones/integración únicamente sobre su servicio descartable; no copiar `DATABASE_URL` cloud ni claves de proveedores al CI. Ante un fallo de CI, conflicto o cambio remoto incompatible, informar y detenerse antes de introducir correcciones adicionales.
3. Registrar el ID/URL de la versión Vercel estable previa y el commit revisado. Obtener autorización explícita de merge/publicación: merge a `main` puede disparar Production automáticamente. No usar CLI para evitar la PR.
4. Publicar con el Build Command confirmado, sin migraciones, seeds, introspección o scripts administrativos. Los valores nuevos de variables requieren un despliegue nuevo. No cambiar la base ni verificar/restaurar datos para esta POC, que no los usa.
5. En la versión autorizada, confirmar manualmente GET sin parámetros → 400 si el receptor está habilitado y configurado; POST sin firma → 401; páginas/APIs internas siguen exigiendo sesión. Receptor apagado → 404; habilitado con configuración incompleta → 503. No bajar protecciones globales para resolver un bloqueo.
6. Configurar la misma app Meta, Callback URL exacta `https://bagnus-platform-pilot.vercel.app/api/webhooks/whatsapp`, verify token privado, campo `messages` y suscripción a la WABA de pruebas, siguiendo [poc-webhook.md](./poc-webhook.md). Estas acciones y llamadas reales las ejecutará el responsable tras autorización, nunca automáticamente desde CI/Codex.
7. Una nota ficticia permite observar el media ID. La utilidad local conserva sus comparaciones y puede detenerse por el error de teléfono. Verificar botones solo con una muestra válida; no adaptar referencias para conseguir envío. Registrar la recepción real y detenerse para revisión, sin Etapa 2.

**Rollback:** detener la prueba y desuscribir primero la app/campo de pruebas en Meta para evitar reentregas. Con autorización, restaurar en Vercel el deployment estable registrado antes de publicar, o deshabilitar el flag de POC y desplegar esa configuración. Confirmar que el receptor ya no capture y que la aplicación previa siga funcionando. No hay rollback de schema/datos, resets, restauraciones ni eliminación de órdenes. No reescribir ni forzar `main` como rollback; una eventual reversión Git requiere revisión/autorización propia. Cambiar una variable sin nuevo deployment no cambia funciones ya publicadas.
