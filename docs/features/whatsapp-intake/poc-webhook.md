# Webhook temporal de WhatsApp — Etapa 1

**Guía histórica del modo POC:** el nuevo [Hito 1 local](./milestone1.md) comparte seguridad HTTP y agrega un modo durable con flag independiente. No fue publicado; el flag de POC y las variables cloud permanecen sin cambios. El [plan MVP](./plan.md) define el alcance vigente.

Estado: **POC técnicamente completada; receptor deshabilitado en la configuración vigente**, según confirmación manual del responsable. La base se publicó mediante merge autorizado de la PR #14 a `main` (`f73ba68`); Vercel informó Production exitoso. Durante las pruebas se comprobaron GET sin parámetros → 400, POST sin firma → 401, validación del callback/Verify Token y suscripción a `messages` en Meta, audio entrante y retorno del botón. Después del retiro confirmado, GET y POST devuelven 404. La ampliación en `fix/whatsapp-audio-diagnostic` modifica utilidades locales, comparación diagnóstica, rotulado opcional de demo en el adaptador Meta y pruebas/documentación, sin cambiar el código del receptor ni variables cloud. Consolidación Git autorizada hasta la PR y CI, sin merge ni nuevos despliegues. No autoriza Etapa 2. Evidencia y revisión histórica pendiente: [cierre técnico](./stage1-closeout.md).

Revisión previa: [stage1-review.md](./stage1-review.md), con evidencia del build y procedimiento de publicación/rollback. El merge y su despliegue automático se autorizaron después de ese informe y finalizaron correctamente. Esta entrega local no autoriza una nueva publicación ni cambios en Vercel/Meta.

Última muestra real: descarga del OGG de **19,1735 s** y transcripción exitosas; última latencia de Whisper **558 ms** (ejecuciones previas: 527/534 ms), **7/8 campos correctos** por revisión manual, WER estricto **22,22%** y de contenido **18,52%**. El diagnóstico identificó **Ana → A** y guiones en lugar de espacios en el teléfono. GPT-OSS: **1140 ms**, **1316 tokens totales**, esquema válido, **6/8 campos semánticamente correctos**, nombre/apellido nulos ante ambigüedad. El teléfono del audio difiere del fixture original y sus dígitos se conservaron correctamente en ambos pasos. Conservar los esperados; una diferencia contra el fixture no es por sí sola un fallo semántico. Evidencia ampliada: [POC de proveedores](./poc-providers.md).

Los siguientes comandos quedan como referencia de las pruebas ya completadas, no como solicitud de repetirlas. Para evaluar el extractor sobre el texto obtenido aunque exista diferencia literal, sin enviar mensajes:

```powershell
node --import tsx scripts/poc-whatsapp-intake.ts whatsapp --diagnostic --confirm-fictitious-audio --evaluate-extraction
```

Sin `--evaluate-extraction`, el diagnóstico sigue limitado a Whisper. Con esa opción ejecuta una extracción y registra sus resultados por separado; ambos modos exigen consentimiento y nunca envían, aunque `POC_SEND_DEMO=true`. Para probar solo el transporte del fixture `complete`, con destinatario/ventana vigentes y confirmaciones globales ya verificadas:

```powershell
$env:POC_SEND_DEMO = 'true'
node --import tsx scripts/poc-whatsapp-intake.ts whatsapp-demo
Remove-Item Env:POC_SEND_DEMO
```

`whatsapp-demo` envía una demo técnica rotulada como fixture, sin Whisper ni GPT-OSS. No modifica este receptor. El responsable confirmó manualmente la recepción en WhatsApp y pulsó Confirmar: Vercel observó `whatsapp_poc_button`, `action=confirm`, `version=1`, `demoId` presente y HTTP 200. No se guarda el valor de ese ID. La evidencia de entrega/retorno es externa al CLI, que solo informa aceptación. Se probaron audio/extracción y transporte del fixture por separado, sin validar un ingreso automático ni crear órdenes. Estas pruebas reales fueron ejecutadas por el responsable, no por el agente.

## Alcance y decisiones

Endpoint preparado: `https://bagnus-platform-pilot.vercel.app/api/webhooks/whatsapp` en el proyecto existente **bagnus-platform-pilot**, plan Hobby. El responsable confirmó que el dominio es público desde incógnito, `main` es la rama de Production y `DATABASE_URL` está únicamente en Production. No se inspeccionó la configuración cloud desde esta sesión.

El receptor solo verifica la suscripción y observa audios/botones ficticios. No descarga medios, llama a Meta/Groq, crea órdenes, interpreta confirmaciones de negocio ni almacena eventos. Los botones de la utilidad local permanecen inertes.

Se revisaron `src/app/(internal)/layout.tsx`, `src/lib/current-internal-user.ts`, las rutas API existentes y la configuración Next.js. La sesión protege las páginas internas y cada API autentica explícitamente; no existe un archivo global `proxy`/`middleware`. No se modificó autenticación, autorización, layouts, cookies ni configuración de rutas existentes. Este endpoint externo usa autenticación propia: token de verificación para GET y firma Meta para POST, sin sesión interactiva ni acceso a Prisma.

El código está separado en:

- `src/app/api/webhooks/whatsapp/route.ts`: exports GET/POST, runtime Node.js, respuesta dinámica y sink mínimo de logs.
- `src/app/api/webhooks/whatsapp/handlers.ts`: entrada HTTP, límites de lectura, respuestas y errores genéricos.
- `src/modules/intake-assistant/infrastructure/whatsapp-poc-webhook.ts`: configuración cerrada por defecto, HMAC y proyección validada de eventos Meta con Zod existente.
- `tests/intake-assistant/whatsapp-poc-webhook.test.mjs`: pruebas determinísticas sin red/base.

## Configuración necesaria antes del futuro despliegue

Estas variables son **solo de servidor**, en **Production** del proyecto existente. No usar `NEXT_PUBLIC_`, Preview, archivos `.env` ni valores en Git/chat/comandos. Guardar secretos con el gestor disponible e ingresarlos en los campos privados del dashboard; marcarlos sensibles cuando Vercel lo permita.

| Variable | Valor o propósito |
|---|---|
| `WHATSAPP_POC_WEBHOOK_ENABLED` | `true` únicamente durante la ventana de pruebas; ausente/`false` responde 404 |
| `POC_FICTITIOUS_DATA_CONFIRMED` | `true` tras confirmar que el operador enviará solo datos ficticios; si falta con webhook habilitado, responde 503 |
| `WHATSAPP_VERIFY_TOKEN` | Secreto aleatorio elegido para esta POC, entre 32 y 256 caracteres; recomendado 32 bytes aleatorios representados como 64 caracteres hexadecimales |
| `WHATSAPP_APP_SECRET` | App Secret de **la misma app Meta** que emite las notificaciones; no es el access token. Entre 16 y 256 caracteres |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | WABA de pruebas verificada en el preflight; ID de 1–30 dígitos |
| `WHATSAPP_PHONE_NUMBER_ID` | ID del número de pruebas perteneciente a esa WABA; 1–30 dígitos |
| `WHATSAPP_TEST_RECIPIENT` | El único operador autorizado; 8–15 dígitos internacionales, sin `+` ni espacios. Se reutiliza el destinatario autorizado de la utilidad local |

No requiere `GROQ_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_API_VERSION` ni `DATABASE_URL` para ejecutar el receptor. Las credenciales Meta/Groq permanecen en el proceso local que realiza la POC. No modificar ni copiar la configuración de PostgreSQL del proyecto por este cambio.

`VERCEL_ENV` lo proporciona Vercel: si existe y no vale `production`, el receptor responde 404 aunque se copien las variables habilitantes. Localmente puede probarse sin esa variable. La configuración se evalúa por solicitud, sin cargar secretos al importar el módulo. No se activa `INTAKE_ASSISTANT_ENABLED`: la integración del asistente queda para etapas posteriores.

Generar el verify token en el gestor de secretos, guardarlo allí y pegar **el mismo valor** en Vercel y Meta. Obtener el App Secret desde los ajustes privados de la app Meta. No imprimirlos ni compartir capturas de esos campos. Si el verify token previo es más corto que 32 caracteres, reemplazarlo coherentemente en ambos lugares antes de verificar la suscripción.

## Comportamiento HTTP y seguridad

**GET:** exige exactamente una aparición de `hub.mode=subscribe`, `hub.verify_token` y `hub.challenge`. Compara hashes SHA-256 del token mediante `timingSafeEqual`; devuelve el challenge exacto como texto, nunca HTML. Token incorrecto: 403; parámetros incompletos/duplicados o challenge vacío/excesivo: 400. Token/challenge se acotan a 256 caracteres. No lista eventos ni permite obtener media IDs por GET.

**POST:** exige `application/json` y `X-Hub-Signature-256: sha256=<64 hex>`. Calcula HMAC-SHA256 con `WHATSAPP_APP_SECRET` sobre los **bytes originales**, antes de decodificar UTF-8 o parsear JSON; compara dos buffers de 32 bytes mediante `timingSafeEqual`. No reserializa JSON ni acepta cookies como sustituto de la firma. Firma ausente/malformada/incorrecta: 401. Es el mecanismo documentado por [Meta para crear el endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint).

Antes de emitir cualquier observación valida todo el lote: `object=whatsapp_business_account`, cada `entry.id` coincide con la WABA, y en cambios `messages` coinciden `messaging_product=whatsapp`, `metadata.phone_number_id` y cada `messages[].from` con el operador configurado. Recurso u operador diferente: 403 y cero capturas, incluso si otro mensaje del lote era válido. No identifica al operador usando `contacts` ni aproxima prefijos telefónicos. Payload inválido: 400. Una identidad basada solo en BSUID sin `from` se rechaza: esa modalidad requiere evaluación futura, no un fallback permisivo.

Límites deliberados de POC: 64 KiB reales, hasta 5 segundos de lectura del cuerpo, 10 entradas/10 cambios por entrada/20 mensajes por cambio y hasta 20 capturas totales. Tamaño excesivo: 413; lectura lenta: 408. No se confía en `Content-Length`; también se cuenta el stream. JSON inválido/UTF-8 inválido/cuerpo vacío: 400. Contenido comprimido o no JSON: 415. Un fallo inesperado o del sink produce 500 genérico, sin imprimir el error. La configuración incompleta habilitada produce 503.

Las respuestas incluyen `Cache-Control: private, no-store`, texto plano, `nosniff` y `Referrer-Policy: no-referrer`; no contienen media ID, cuenta, operador, firma ni datos recibidos. Solo se exportan GET/POST: Next.js gestiona los métodos restantes, incluido HEAD/OPTIONS automáticos, sin agregar rutas de lectura o CORS permisivo.

## Obtener el media ID de forma restringida

No se agrega un endpoint público de diagnóstico ni un buffer global en memoria. El mecanismo es **Runtime Logs del proyecto Vercel**, disponibles únicamente para cuentas con acceso a ese proyecto. La posesión del verify token no permite consultar eventos. La sesión ADMIN de Bagnus no se usa para acceder a estos logs; hacerlo introduciría PostgreSQL y una API de recuperación fuera del alcance actual.

Tras firma, autorización y validación completas, cada audio produce una sola línea con cuatro campos. Ejemplo **simulado**, no evidencia real:

```json
{"event":"whatsapp_poc_audio","messageRef":"0123456789abcdef01234567","sentAt":"2026-12-11T15:00:00.000Z","mediaId":"333"}
```

`messageRef` son los primeros 24 hexadecimales del hash SHA-256 del mensaje; no se registra el `wamid` original, que puede codificar el teléfono. `sentAt` proviene del timestamp del mensaje firmado, no del instante de una eventual reentrega. El media ID es un identificador técnico necesario para la prueba, no una URL ni una credencial: descargarlo sigue requiriendo el access token Meta en el proceso local. No compartirlo fuera del responsable ni exportar logs completos.

No se registran payloads, perfiles, teléfono del operador, teléfonos de clientes, textos, títulos, captions, URLs, contactos, estados, headers, querystrings ni errores arbitrarios desde el código de la aplicación. La infraestructura puede registrar metadatos HTTP por su cuenta: en particular, el protocolo GET de Meta lleva el verify token en la query. No compartir/exportar la URL de verificación ni logs de acceso sin sanitizarlos.

Pasos manuales **después de la autorización y publicación**:

1. Iniciar sesión en Vercel con la cuenta autorizada y abrir **bagnus-platform-pilot → Logs**; seleccionar Production, modo Live y ruta `/api/webhooks/whatsapp`.
2. Enviar una nota de voz ficticia desde el único operador permitido al número de prueba.
3. Buscar `whatsapp_poc_audio`. Comprobar `sentAt` y `messageRef`, y copiar únicamente `mediaId` al proceso local privado. No confundirlo con Phone Number ID, WABA o messageRef.
4. Con las credenciales y confirmaciones locales ya cargadas, ejecutar:

```powershell
$env:WHATSAPP_POC_MEDIA_ID = Read-Host 'Media ID del audio ficticio observado'
node --import tsx scripts/poc-whatsapp-intake.ts whatsapp
```

Mantener `WHATSAPP_POC_EXPECTED_TRANSCRIPT` y `WHATSAPP_POC_REFERENCE_CASE` con las referencias originales. Esta utilidad hace llamadas reales y debe ejecutarla el responsable, no CI. Si falla la comparación estricta —por ejemplo, el cero omitido en la muestra anterior— el modo normal se detiene sin enviar resumen. No alterar la referencia para habilitarlo. El diagnóstico explícito con `--evaluate-extraction` permite evaluar GPT-OSS sin enviar; `whatsapp-demo` comprueba el transporte con el fixture fijo por separado. La revisión manual distingue los dígitos reales del audio de los del fixture, sin reinterpretar una diferencia de referencia como error del modelo.

El envío sigue requiriendo `POC_SEND_DEMO=true`, destinatario autorizado y `WHATSAPP_POC_LAST_INBOUND_AT` dentro de la ventana permitida. Usar el `sentAt` del mensaje entrante observado cuando corresponde, sin reemplazarlo por la hora actual ni la de una reentrega. No se habilita el envío por desplegar el receptor.

Vercel documenta actualmente **una hora de retención de Runtime Logs en Hobby**: observar/copiar el identificador durante la sesión, sin contratar almacenamiento. Los logs no son una cola ni un historial recuperable. Verificar ese límite al ejecutar la prueba en [Runtime Logs](https://vercel.com/docs/logs/runtime).

## Recepción de botones

La utilidad existente genera `interactive.button_reply` con ID `poc:<UUID-v4>:1:confirm|correct|cancel`. Solo esas respuestas se proyectan como `whatsapp_poc_button`, con `messageRef`, `sentAt`, `demoId`, `version=1` y `action`. Se ignora el título; no se ejecuta ninguna instrucción del mensaje.

Para verificar manualmente la ida y vuelta, enviar una demo válida mediante la utilidad local, pulsar uno de sus botones desde el operador autorizado y comprobar el evento correspondiente y el mismo `demoId` en los logs. La observación acredita que llegó una interacción firmada del operador; no confirma una reparación. Sin persistencia no se comprueba que ese UUID haya sido emitido anteriormente, ni su vigencia/versionado de negocio. Nunca reutilizar esto como autorización de una operación futura.

Textos, estados de envío, campos no suscritos y botones que no correspondan al formato de demo se ignoran con 200, sin registrar contenido. Esta POC no acredita entrega del resumen a partir de `statuses`: la entrega/recepción debe verificarse manualmente en WhatsApp y con el botón.

## Futuro despliegue y configuración Meta — ejecutar solo con autorización

**Procedimiento conservado como referencia:** la base se publicó con autorización mediante la PR #14. No repetir estos pasos para usar el nuevo diagnóstico local; esta ampliación no publica ni modifica Vercel/Meta. Cualquier publicación o cambio cloud posterior necesita autorización específica.

1. Revisar este cambio y sus pruebas. Verificar en Vercel que el proyecto y dominio sean los indicados, Production siga apuntando a `main` y Preview continúe omitido. No crear un proyecto o base adicional, ni conectar Preview a `bagnus_pilot`.
2. El responsable confirmó Override activo con `npx prisma generate && npm run build`. Mantenerlo: genera cliente y compila, sin migraciones, seeds ni comandos de base. No agregar ninguno al build. No es necesario verificar/respaldar la base para este receptor porque no accede a ella; la condición sigue vigente para futuras migraciones.
3. Preparar las variables de la tabla únicamente en Production y confirmar acceso restringido a los logs. Publicarlas y desplegar solo después de obtener autorización; no ejecutar `vercel --prod` ni cambiar la rama de Production por cuenta propia. Los cambios de variables de Vercel se aplican a un nuevo despliegue, según su [documentación de variables](https://vercel.com/docs/environment-variables).
4. Cuando se autorice el flujo Git, revisar la PR hacia `main` y autorizar su merge teniendo en cuenta que puede disparar automáticamente el despliegue Production. No publicar desde la rama feature para evitar esa revisión. No contratar servicios ni habilitar Preview como atajo.
5. Confirmar que la versión publicada contenga este cambio. Desde una ventana sin sesión de Bagnus, abrir `https://bagnus-platform-pilot.vercel.app/api/webhooks/whatsapp` sin query: con configuración completa/habilitada debe responder **400** y texto genérico, no login ni HTML. Si responde 404, revisar flag/entorno/deployment; 503 indica configuración incompleta. Revisar que otras páginas internas sigan requiriendo sesión. No desactivar protecciones globales del sitio para resolver un bloqueo; detener y revisar la causa.
6. En Meta, abrir la **misma app de pruebas** → WhatsApp → Configuration; para apps basadas en el caso de uso, Use cases → Customize → Configuration. Configurar Callback URL exacta `https://bagnus-platform-pilot.vercel.app/api/webhooks/whatsapp` y pegar el verify token privado. Elegir **Verify and save**. El GET debe responder 200 con el challenge.
7. Suscribirse únicamente al campo **messages** de `whatsapp_business_account`. Confirmar que esa app esté suscrita a la WABA de pruebas correspondiente; tener la URL verificada por sí solo no acredita esa suscripción. Si no llegan eventos, revisar la suscripción y los IDs en Meta antes de cambiar código o permisos. No suscribir una cuenta/número comercial ni otros campos innecesarios. Referencia oficial: [webhooks WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview/).
8. Ejecutar una única nota ficticia y comprobar la captura como se indicó arriba. Los ejemplos sintéticos del dashboard pueden usar una WABA/teléfono/remitente distintos: la aplicación los rechazará deliberadamente. No ampliar la autorización para aceptar esos ejemplos.
9. Evaluar audio/extracción con el diagnóstico consentido y el envío/botón con `whatsapp-demo` por separado, conservando la validación estricta normal. Ambas comprobaciones ya fueron reportadas como completadas; no es necesario repetirlas para este cierre. No presentar el fixture enviado como resultado del audio ni habilitar Etapa 2.

El primer build del snapshot Linux sin red falló al obtener las fuentes Google existentes. La continuación permitió únicamente Google Fonts por un proxy separado, manteniendo el build sin rutas externas directas, con base ficticia y sin archivos de entorno: el comando exacto de Vercel terminó con **salida 0**, incluido `/api/webhooks/whatsapp` como ruta dinámica. La regeneración normal de tipos y TypeScript completo también pasaron. Después del merge autorizado, Vercel informó un despliegue Production exitoso. El responsable acreditó posteriormente las dos comprobaciones HTTPS indicadas, la configuración Meta, el audio y el botón. Estos ensayos puntuales no reemplazan las pruebas de seguridad ni demuestran entrega durable. La prueba local invoca los exports reales de la ruta y comprueba la ausencia de imports de autenticación/Prisma.

Si falta la suscripción de la app a la WABA, estas son las operaciones oficiales de [Subscribed Apps](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-account/subscribed-apps-api). Ejecutarlas manualmente **solo después de autorizar la configuración Meta**, en la terminal privada con las variables Meta del preflight. No ejecutarlas automáticamente ni con cuentas ajenas al recurso de pruebas:

```powershell
$pocSubscriptionUrl = 'https://graph.facebook.com/' + $env:WHATSAPP_API_VERSION + '/' + $env:WHATSAPP_BUSINESS_ACCOUNT_ID + '/subscribed_apps'
$pocMetaHeaders = @{ Authorization = 'Bearer ' + $env:WHATSAPP_ACCESS_TOKEN }
Invoke-RestMethod -Method Get -Uri $pocSubscriptionUrl -Headers $pocMetaHeaders
```

Comprobar que la respuesta incluya la app de pruebas esperada. **Solo si falta y está autorizada su suscripción**, ejecutar una vez:

```powershell
Invoke-RestMethod -Method Post -Uri $pocSubscriptionUrl -Headers $pocMetaHeaders
Remove-Variable pocMetaHeaders, pocSubscriptionUrl
```

El token debe pertenecer a la app correcta y tener permisos vigentes sobre la WABA. Ante 401/403 o necesidad de otros permisos, detenerse y revisar en Meta; no ampliar permisos automáticamente. El header se arma en memoria, sin incluir el token en URL ni argumentos de un proceso externo. No imprimir las variables de headers/entorno ni pegar errores sin sanitizar.

## Duplicados, reintentos y retiro del receptor

No hay inbox, outbox, deduplicación persistente, leases, recuperación, orden garantizado ni protección contra replay de una notificación firmada. Una reentrega produce otra observación con el mismo `messageRef`; el receptor no genera efectos de negocio ni respuestas de WhatsApp por esa reentrega. No agregar memoria global como falsa garantía de idempotencia entre funciones serverless.

El 200 solo significa **validado y observado**, no persistido ni procesado. Un corte entre validación/log/ACK, un fallo del sink o la retención del hosting puede perder la observación o duplicarla. No se promete exactly-once. Si se pierde el media ID, reenviar un audio ficticio para una nueva prueba; no hay recuperación administrativa en esta etapa.

La documentación específica de [WhatsApp sobre fallos de entrega](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview/) indica reintentos ante respuestas distintas de 200 o fallos de red, hasta siete días, con posibilidad de duplicados. Configuración incorrecta, firma rechazada, lote excesivo o remitente no autorizado también pueden ocasionar reintentos; no responder 200 a mensajes no autenticados para ocultar el problema. El límite de 64 KiB es menor al máximo general de Meta y deliberado para estas pruebas pequeñas.

Al terminar la sesión o ante tráfico inesperado, **desuscribir primero el webhook de pruebas en Meta** y luego, con autorización de configuración/publicación, quitar o poner en `false` `WHATSAPP_POC_WEBHOOK_ENABLED` y publicar ese cambio de entorno. El flag devuelve 404; no hay aceptación silenciosa de nuevos mensajes con el receptor apagado. Una modificación de variables de Vercel no cambia una función ya desplegada hasta desplegar de nuevo. No tocar los datos ni otras rutas. Conservar el registro de resultados ficticios, no dumps de eventos.

**Retiro de la configuración vigente confirmado manualmente el 11/12/2026, aproximadamente a las 18:20 de Argentina (UTC-3):** el responsable desuscribió `messages` en Meta, puso `WHATSAPP_POC_WEBHOOK_ENABLED=false` en Production y publicó esa configuración mediante redeploy. GET y POST posteriores sobre `/api/webhooks/whatsapp` en el dominio vigente devolvieron 404 Not Found y texto `Not found`. El agente solo registra la evidencia recibida, sin repetir solicitudes ni realizar cambios cloud. **Pendiente restante:** revisar la accesibilidad de los despliegues históricos; no se infiere su estado desde el 404 del dominio vigente. Detalle en [stage1-closeout.md](./stage1-closeout.md).

Antes de operación real, reemplazar este receptor observacional por la recepción durable de Etapa 2 bajo nueva aprobación, y revisar privacidad, identidades, hosting y recuperación. No presentar este webhook temporal como el receptor definitivo del asistente.

## Verificación local

```powershell
node --import tsx --test tests/intake-assistant/whatsapp-poc-webhook.test.mjs
node --import tsx --test tests/*/*.test.mjs
npm run lint -- --max-warnings 0
```

Los tests usan cuerpos, IDs y credenciales ficticios y bloquean llamadas externas en la prueba de la ruta. Cubren GET, HMAC/bytes originales, firmas malformadas, cierre por configuración, autorización de lotes completos, límites/timeout, privacidad de logs, botones existentes, ignorados, duplicados y errores del sink. No necesitan servidor, `.env` ni PostgreSQL.

Resultados de la base publicada: **18/18 pruebas del webhook** y **157/157 de la suite unitaria completa**, sin fallos; lint correcto. También pasaron `next typegen`, TypeScript completo, build aislado y los CI de PR/main. En el cierre local se volvió a ejecutar la suite completa ampliada: **178/178**, con lint y TypeScript completo correctos, incluidas las pruebas del receptor sin cambios. El responsable reportó audio y retorno real de Confirmar. El diagnóstico local y sus nuevas pruebas se documentan en [poc-providers.md](./poc-providers.md); no se volvió a publicar ni se modificó el código del receptor.
