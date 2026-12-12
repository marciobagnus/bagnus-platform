# Cierre técnico de Etapa 1 — POC WhatsApp

**Registro histórico:** la PR #15 se integró mediante squash en `e4c97e2`, con CI y despliegue automático exitosos; GET/POST 404 del dominio principal comprobados después. El nuevo alcance aprobado es el [MVP por hitos](./plan.md), con implementación local de Hito 1 en otra rama; no reactiva el webhook ni habilita Hito 2. Se conserva abajo la evidencia y autorizaciones correspondientes al cierre de la POC.

Fecha: 11/12/2026. Rama revisada: `fix/whatsapp-audio-diagnostic`. Base publicada: `main`, `f73ba68`, PR #14. El responsable autorizó la consolidación de estos cambios mediante commit, push y PR hacia `main`, con verificación de CI; no autorizó merge, nuevos despliegues ni Etapa 2.

## Dictamen

**GO de viabilidad tecnológica y cierre técnico de la POC de Etapa 1. Fiabilidad operativa todavía no demostrada.** Se verificaron compatibilidad de proveedores, audio de WhatsApp y transporte bidireccional de una demostración. No se demostró un ingreso automático completo, preciso, recuperable y confirmado transaccionalmente. No está habilitado para crear órdenes ni operar el taller.

El responsable ejecutó y reportó las pruebas reales. Esta revisión contrastó implementación, cambios locales y pruebas automatizadas; no repitió llamadas a proveedores ni inspeccionó las consolas cloud. Los resultados se conservan como evidencia reportada, sin transcripciones completas, credenciales, media IDs, números personales, identificadores de mensajes ni valores de `demoId`.

**Cierre operativo de la configuración vigente confirmado manualmente:** el responsable desuscribió `messages` en Meta, desactivó el flag en Production y publicó esa configuración; GET y POST devolvieron 404. Fecha: 11/12/2026, aproximadamente 18:20 de Argentina (UTC-3). **Sigue pendiente revisar la accesibilidad de despliegues históricos.** El agente no realizó estos cambios cloud ni repitió las solicitudes HTTPS. Etapa 2, merge, nuevos despliegues y modificaciones cloud requieren autorización explícita independiente.

## Evidencia real consolidada

| Comprobación | Resultado reportado | Alcance de la evidencia |
|---|---|---|
| Preflight Groq/Meta | Ambos modelos disponibles; número de prueba perteneciente a la WABA | Acceso y pertenencia; no certifica cuota restante ni facturación |
| HTTPS | GET sin parámetros: 400; POST sin firma: 401 | Comprobaciones puntuales del receptor publicado |
| Configuración Meta | Callback URL y Verify Token validados; suscripción a `messages` | Suscripción real establecida para la POC |
| Audio entrante | Evento `whatsapp_poc_audio` en Vercel y descarga desde Meta exitosa | Recepción y transferencia del medio; sin persistencia de eventos |
| Whisper Large V3 | OGG de 19,1735 s; última latencia 558 ms | Transcripción aceptada; latencia de esa invocación, no del flujo total |
| Calidad de Whisper | WER estricto 22,22%; de contenido 18,52%; revisión manual: 7/8 campos correctos | Se identificó Ana → A; el formato del teléfono cambió sin perder dígitos |
| GPT-OSS 20B | 1140 ms; 1316 tokens totales; esquema válido; revisión manual: 6/8 campos semánticamente correctos | Nombre/apellido nulos ante transcripción ambigua; no se inventó identidad, pero faltan datos obligatorios |
| Teléfono de esta nota | Difiere del fixture original; transcripción y extracción conservaron los dígitos reales del audio | Discrepancia de referencia, no error semántico demostrado del proveedor |
| Envío independiente | `whatsapp-demo` envió el resumen interactivo del fixture `complete`; recepción confirmada manualmente en WhatsApp | Demuestra transporte de un mensaje fijo, sin Whisper ni GPT-OSS |
| Retorno del botón | Confirmar produjo `whatsapp_poc_button`, `action=confirm`, `version=1`, `demoId` presente y HTTP 200 en Vercel | Interacción de demostración observada; no confirmación de negocio ni escritura |
| Retiro operativo vigente | `messages` desuscrito; flag Production en `false`; redeploy realizado; GET y POST posteriores: 404 y texto `Not found` | Confirmación manual del responsable, 11/12/2026 aproximadamente 18:20 UTC-3; no acredita el estado de despliegues históricos |

Los experimentos están separados: **A** transcribe y evalúa extracción sobre el texto obtenido sin enviar; **B** envía exclusivamente el fixture fijo. El resumen entregado no proviene del audio recibido. Los campos `deliveryVerified=false` y `webhookReplyVerified=false` del CLI siguen expresando que ese proceso solo observa la aceptación de Meta; la entrega y el retorno se acreditaron manualmente fuera del CLI.

### Historial que se conserva

- Extracción inicial `complete`: diferencias en `reportedIssue` y `receivedAccessories`, 971 ms y 1176 tokens totales. No se conservaron valores divergentes suficientes para establecer la causa exacta.
- Quinto fixture, `untrusted-instructions`: HTTP 400 inicial, sin causa del proveedor acreditada retrospectivamente. No atribuirlo como hecho a un filtro de seguridad o al esquema.
- Los cinco fixtures consiguieron coincidencia exacta al menos una vez en ejecuciones individuales posteriores; los dos casos inicialmente problemáticos pasaron sin cambiar prompt ni modelo. Esto no demuestra determinismo ni elimina los fallos iniciales.
- Otra muestra de Whisper, de 24,25 s, omitió un cero del teléfono: 7/8 campos manuales, WER 17,39% estricto y 13,04% sin puntuación exterior; latencias reportadas 536/552 ms. Es una muestra distinta: ese cero omitido no se atribuye a la nota actual.
- Para la nota de 19,1735 s se informaron previamente 527/534 ms y finalmente 558 ms. No promediar esas mediciones como si constituyeran un benchmark controlado.

Detalle y comandos conservados como referencia, sin necesidad de repetir llamadas para cerrar esta etapa: [poc-providers.md](./poc-providers.md).

## Limitaciones y conclusiones

1. **Exactitud:** WER mide diferencias de palabras, no exactitud de campos. Los guiones internos pueden contar aun con todos los dígitos correctos. Los resultados 7/8 y 6/8 son revisiones manuales de una muestra, no precisión estadística del sistema ni exactitud independiente de cada proveedor. La extracción recibe errores o ambigüedades de Whisper.
2. **Referencias:** el fixture y la referencia de transcripción permanecen intactos. La comparación contra el fixture original puede señalar el teléfono aunque el modelo haya preservado el número efectivamente grabado. El diagnóstico distingue formato/dígitos y contenido/ausencia de forma auxiliar; no certifica equivalencia semántica ni resuelve identidades.
3. **Esquema e identidad:** un JSON válido no garantiza datos correctos ni suficientes. Los nulos ante ambigüedad evitan inventar nombres, pero obligan a aclarar antes de un ingreso. No completar automáticamente desde el fixture ni elegir un cliente por semejanza.
4. **Entrega y recuperación:** el receptor es observacional, sin inbox/outbox, borradores, deduplicación durable, orden garantizado, protección de replay ni recuperación. Un 200 significa validado/observado, no guardado ni procesado. Los reintentos pueden duplicar observaciones y los logs pueden perderse.
5. **Botones:** son inertes. El UUID/versionado de una demo no se coteja con un borrador emitido y no autoriza operaciones. La pulsación de Confirmar no crea ni confirma una reparación.
6. **Operación y costo:** faltan mediciones representativas de errores, concurrencia, recuperación, percentiles y costo sostenido. Se conserva el objetivo de costo incremental USD 0; no hay un nuevo reporte de cuota restante o consumo facturable que lo certifique. Las declaraciones manuales de cuota/datos ficticios no son garantías de las APIs.

Las tecnologías actuales sirven para continuar la evaluación autorizada en el futuro. No hay evidencia que justifique agregar proveedores, cambiar modelos/prompts para forzar resultados, instalar dependencias o introducir infraestructura permanente adicional.

## Revisión de todos los cambios locales

Se revisaron el diff de archivos rastreados y el contenido completo de los dos tests nuevos no rastreados, además de la documentación nueva de cierre. No se encontraron bloqueos para el alcance experimental de Etapa 1.

| Archivos | Cambio revisado |
|---|---|
| `scripts/poc-audio.ts` | Reutilización de comparación auxiliar de contenido; criterio estricto y cálculo WER conservados |
| `scripts/poc-extraction.ts` | Presentación sanitizada de esperados/obtenidos, diferencias de formato/contenido y dígitos del teléfono; errores compartidos sin cuerpos libres |
| `scripts/poc-whatsapp-intake.ts` | Diagnóstico WhatsApp consentido y sin envío; extracción explícita sobre texto divergente; comando independiente `whatsapp-demo` |
| `src/modules/intake-assistant/infrastructure/poc-providers.ts` | Rotulado opcional de demo técnica del fixture; comportamiento normal del adaptador conservado |
| `tests/intake-assistant/poc-extraction.test.mjs` | Ajuste de la expectativa de rechazo de diagnóstico sin consentimiento |
| `tests/intake-assistant/poc-extraction-diagnostic.test.mjs` — nuevo | Comparación estricta/auxiliar, ceros/prefijos, valores faltantes y privacidad |
| `tests/intake-assistant/poc-whatsapp-audio.test.mjs` — nuevo | CLI con HTTP simulado: consentimiento, WER, extracción, errores, prohibición de envío diagnóstico y demo sin IA |
| `docs/features/whatsapp-intake/poc-providers.md` | Uso, evidencia real, fallos históricos, límites y cierre |
| `docs/features/whatsapp-intake/poc-webhook.md` | HTTPS/audio/botón comprobados, retiro vigente confirmado y revisión histórica pendiente |
| `docs/features/whatsapp-intake/plan.md` | Estado actualizado y autorizaciones históricas diferenciadas de la restricción actual |
| `docs/features/whatsapp-intake/stage1-review.md` | Referencia al cierre actual; se conserva la auditoría histórica previa al despliegue |
| `docs/features/whatsapp-intake/stage1-closeout.md` — nuevo | Dictamen, consolidación, mejoras futuras y propuesta de commit/PR |

La consolidación Git no introduce cambios funcionales adicionales: los cambios de código provienen de las ampliaciones anteriores autorizadas de Etapa 1. Se preservan consentimiento, sanitización, autorización Meta, cuota declarada, ventana de conversación y comparaciones estrictas. El diagnóstico nunca envía, incluso con `POC_SEND_DEMO=true`; la demo independiente exige autorización explícita y datos ficticios, y usa únicamente `complete`.

No hay cambios locales al webhook publicado, autenticación, modelos/prompts/parámetros de Groq, fixtures esperados, dependencias, esquema/migraciones Prisma, casos de uso existentes, configuración cloud o CI. La selección contiene únicamente archivos de texto de documentación, utilidades/adaptador y pruebas; no se incluyen archivos de entorno, credenciales reales, audios, logs ni artefactos generados.

## Mejoras pendientes para etapas posteriores — sin implementar

**Etapa 2, recepción recuperable, requiere aprobación nueva:**

- Sustituir la observación de logs por persistencia validada anterior al ACK, deduplicación por evento y adquisición atómica con lease. Probar reentrega, concurrencia, caídas y worker vencido sin repetir efectos. No usar memoria global como garantía serverless.
- Incorporar recuperación autenticada exclusiva de ADMIN y estados/errores técnicos mínimos, sin pantalla adicional. Mantener firmas, autorización exacta de recursos/operador, límites y privacidad; definir retención sin guardar payloads completos por defecto.
- Validar la vinculación del operador al usuario interno real y sus permisos vigentes antes de efectos futuros. Un número autorizado para una demo no reemplaza atribución/validación de usuario.
- Revisar esquema y migraciones aditivas propuestas solo cuando exista aprobación para esa etapa. Antes de modificar `bagnus_pilot`: acreditar datos de prueba, respaldo/restauración verificables y autorización específica. Integración siempre contra PostgreSQL descartable; nunca contra el piloto.

**Calidad y conversación, respetando la secuencia del [plan](./plan.md):** preparar una evaluación representativa con referencia del audio separada del fixture fijo y métricas por campo, especialmente nombres, teléfonos, DNI, modelos y series. Conservar la comparación estricta y reportar formato/dígitos por separado. Los aproximadamente treinta audios y metas estadísticas pertenecen a la evaluación posterior, no se consideran satisfechos por estas muestras.

Las aclaraciones de datos nulos/ambiguos y borradores versionados corresponden a Etapa 3 en dry run. La confirmación vinculada a ID/versión y operador, con revalidación y transacción compartida de los casos de uso existentes, corresponde a Etapa 4. Preservar la restricción de una reparación abierta por máquina. La salida recuperable no debe recrear órdenes tras un fallo de notificación. Ninguna de estas mejoras se implementa ni queda autorizada por este cierre.

## Retiro operativo vigente y pendiente histórico

Responsable de las acciones y de su verificación: titular de las cuentas de prueba y del proyecto. Evidencia comunicada el **11 de diciembre de 2026, aproximadamente a las 18:20, hora de Argentina (UTC-3; 21:20 UTC)**:

| Comprobación manual | Resultado informado |
|---|---|
| Meta | Campo `messages` del webhook de pruebas desuscrito |
| Vercel Production, proyecto `bagnus-platform-pilot` | `WHATSAPP_POC_WEBHOOK_ENABLED=false` |
| Publicación de la configuración | Redeploy completado por el responsable |
| GET `/api/webhooks/whatsapp` posterior al redeploy | 404 Not Found, texto `Not found` |
| POST `/api/webhooks/whatsapp` posterior al redeploy | 404 Not Found, texto `Not found` |

Se registra el apagado comprobado en el dominio vigente `https://bagnus-platform-pilot.vercel.app`. No se infiere desactivación de todas las URL/versiones anteriores. **Pendiente operativo restante: revisar la accesibilidad de los despliegues históricos**, sin comprobarlos ni modificar su configuración desde esta consolidación. No se afirma que sean accesibles o inaccesibles sin evidencia.

El agente únicamente registra la confirmación recibida: no accedió a Meta/Vercel ni ejecutó el redeploy o las solicitudes. No se incluyen URLs históricas privadas ni identificadores de deployments. Procedimiento general y límites: [poc-webhook.md](./poc-webhook.md). Una eventual reactivación o intervención sobre versiones anteriores requiere autorización; esta PR conserva el apagado por defecto y no cambia variables cloud.

## Validación local del cierre

Ejecutado en esta revisión, sin `.env`, proveedores reales ni PostgreSQL:

| Comando | Resultado |
|---|---|
| `node --import tsx --test tests/*/*.test.mjs` | 178 aprobadas, 0 fallos, 0 omitidas; incluye los 77 casos de POC y los 18 del webhook |
| `npm run lint -- --max-warnings 0` | Salida 0 |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | Salida 0, chequeo completo |
| Revisión de diff, archivos nuevos, privacidad y whitespace | Sin cambios ajenos al alcance ni datos privados reales detectados |

Las pruebas de proveedores emplean HTTP simulado; no demuestran calidad de IA real. No se repitieron build ni generación de tipos de Next.js para esta consolidación documental y las utilidades locales. La base publicada ya aprobó build aislado y CI según [stage1-review.md](./stage1-review.md); esa evidencia histórica no reemplaza el CI de la nueva PR. La validación local no ejecutó integraciones, migraciones o escrituras de negocio. El CI habitual autorizado de la PR genera tipos, compila y ejecuta migraciones/integración únicamente sobre su PostgreSQL descartable `bagnus_ci`, con URL explícita del servicio del runner, sin secretos de proveedores ni acceso al piloto. Su resultado se comprobará e informará en GitHub.

Antes del commit se ejecutó `git fetch origin`: `HEAD` y `origin/main` coincidían en `f73ba68e01cc96d647b4e3a38ca42191bd42fdd0`, sin divergencia ni cambios remotos nuevos; no fue necesario merge/rebase. Se revisaron los 12 archivos previstos y se mantuvieron fuera credenciales, identificadores privados reales y artefactos temporales. Vercel conserva **Only build production**, confirmado por el responsable: no modificar ese ajuste ni publicar manualmente desde la rama feature.

## Commit y Pull Request — consolidación autorizada

Mensaje propuesto:

```text
feat(intake-assistant): separate POC extraction and transport checks
```

Título propuesto: **Separar diagnóstico y transporte de WhatsApp y documentar el cierre de Etapa 1**.

Descripción preparada:

```markdown
Permite evaluar GPT-OSS sobre la transcripción ficticia de WhatsApp aunque difiera de la referencia, sin enviar mensajes. Agrega whatsapp-demo para probar el resumen con botones desde el fixture complete, independientemente de Whisper/GPT-OSS. Conserva el modo normal estricto, los modelos, prompts, parámetros y esperados.

El diagnóstico reutiliza el comparador de audio, exige consentimiento y presenta valores sanitizados, WER y diferencias por campo. La comparación auxiliar de dígitos no oculta diferencias estrictas. La demo exige autorización explícita, cuota/datos ficticios declarados, WABA/número y destinatario/ventana válidos; se rotula como fixture técnico. No incorpora persistencia ni modifica el webhook publicado.

Consolida las pruebas reales reportadas por el responsable: HTTPS/Meta, audio entrante, Whisper 558 ms con 7/8 campos manuales, GPT-OSS 1140 ms y 1316 tokens con esquema válido y 6/8 campos, entrega de la demo independiente y retorno de Confirmar con HTTP 200. El teléfono del audio difiere del fixture y sus dígitos se conservaron; nombre/apellido resultaron nulos ante ambigüedad. Conserva los fallos iniciales de extracción y el cero omitido en otra muestra de Whisper.

Validación local: 178 pruebas unitarias aprobadas, lint sin advertencias y TypeScript completo correctos. Pruebas HTTP simuladas, sin llamadas reales, archivos de entorno ni PostgreSQL. Sin nuevas dependencias, migraciones o cambios cloud del agente. El CI habitual de la PR usa únicamente PostgreSQL descartable; se verificará su resultado. No se repitió localmente el build histórico de la base publicada.

Dictamen: viabilidad tecnológica de Etapa 1 demostrada; fiabilidad operativa no demostrada. Se probaron audio/extracción y transporte del fixture por separado; no un ingreso automático confirmado. El responsable confirmó el 11/12/2026 aproximadamente a las 18:20 UTC-3 la desuscripción de messages en Meta, el flag false en Production, su redeploy y GET/POST con 404 y texto Not found en el dominio vigente. Queda pendiente revisar la accesibilidad de despliegues históricos. Etapa 2 requiere aprobación independiente. Evidencia y limitaciones: docs/features/whatsapp-intake/stage1-closeout.md.

origin/main coincide con la base revisada, sin divergencias. La selección explícita comprende 12 archivos, incluidos los nuevos tests/documentación, sin credenciales reales ni artefactos temporales. Autorización limitada a commit, push, PR y verificación de CI; detenerse antes del merge, sin nuevos despliegues ni modificaciones cloud.
```

La lista de archivos revisados es la selección explícita autorizada para el commit y la PR. El SHA resultante, enlace de PR y estado del CI se informarán desde Git/GitHub al completar ese flujo. Detenerse antes del merge; no ejecutar nuevos despliegues ni iniciar Etapa 2.
