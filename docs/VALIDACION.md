# Validación ejecutada

Actualización del 1 de diciembre de 2026 (UTC). Entorno Linux, Python 3.12, Node 24 y Chromium administrado. Las revisiones anteriores conservan sus resultados históricos.

## Revisión 0.6.10 · Capturas y límite del recorrido

Chromium tomó tres capturas JPEG distintas de los ejercicios de prueba. El puente de producción reutilizó la primera vista previa, autorizó hasta dos llamadas para el segundo ejercicio y una para el tercero, y escribió 12, 20 y 30 en el editor. El recorrido recibió tres calificaciones «Correcta», pulsó Siguiente dos veces y se detuvo al llegar a tres ejercicios.

La API de prueba adjuntó a Gemini una captura con las dimensiones de un rectángulo y los tres botones de unidades. La respuesta simulada identificó los botones y propuso 18 cm². El servidor comprobó la cuenta y solicitó una segunda revisión. Con una sola llamada autorizada para un diagrama que requiere revisión, conservó las indicaciones visuales y explicó la detención sin publicar una respuesta. Reticle verificó la carga de la web local y la respuesta de la API de sesión. El flujo usa una cuenta de prueba, un editor de ALEKS simulado y respuestas de Gemini simuladas. Falta validar la interpretación con un modelo y una clave configurados y la entrega en ALEKS real.

Pasaron 491 pruebas de backend, 352 unitarias, 24 de navegador del puente y 31 de navegador de la web. Se omitieron seis pruebas de PostgreSQL. Compilaron la web y la extensión.

## Revisión 0.5.4: dos recuadros comprobados con Reticle

Reticle se conectó a la web Vite y a FastAPI locales con una cuenta de prueba. La conexión con Chrome se sustituyó en una pestaña aislada: el registro produjo `POST /web-api/register` 201 y la capacidad del puente `POST /web-api/bridge-token` 201. La vista previa recibió las respuestas en orden invertido. Antes de corregirla, `reticle_assert` devolvió `verified: "no"` para `P(A): 13/18`; Reticle mostraba `P(A): La suma es mayor que 5.: 13/18`. Tras la corrección, `reticle_act` confirmó `verified: "yes"` en los cinco pasos de conexión, selección, lectura y vista previa: aparecen `P(A): 13/18` y `P(B): 1/2`. Otro recorrido de cinco pasos confirmó `verified: "yes"` cuando falta un editor: se ven ambos resultados, se explica el bloqueo y la casilla de autorización permanece deshabilitada.

En una segunda página local instrumentada con el HTML de dos filas aportado y el escritor de producción, Reticle devolvió `verified: "yes"` al observar ambas fracciones, un único clic de Verificar y el rechazo de un segundo envío. Al simular que el segundo recuadro no refleja la fracción, devolvió `verified: "yes"` para la detención con cero clics. La página y su renderizador eran dispositivos temporales de prueba, retirados tras la comprobación. Estos veredictos no acreditan el editor ni la sesión real de ALEKS.

La auditoría encontró textos antiguos en el panel lateral que llamaban «respuestas» a un límite de ejercicios completos. Se actualizaron el límite, los mensajes de continuación y la propuesta para identificar P(A)/P(B). Un ejercicio con dos recuadros cuenta una entrega aceptada. Las guías activas se ajustaron a ese comportamiento. La versión de web y extensión subió a 0.5.4 para exigir componentes compatibles tras actualizar.

Pasaron **260 pruebas unitarias**, **71 pruebas de navegador de la extensión**, **20 pruebas de navegador de la web** y **3 pruebas del iniciador local**. Compilaron la extensión y la web.

## Revisión 0.5.3: dos probabilidades con etiquetas P(A) y P(B)

**420 pruebas de backend y 259 unitarias pasadas; 390 pruebas de navegador de la extensión y 20 de la web pasadas.** Se omitieron las seis pruebas PostgreSQL sin base de prueba. Compilaron la extensión y la web; pasaron tres pruebas del iniciador local.

El HTML aportado usa inputs `aria-label="P(A) = "` y `aria-label="P(B) = "`. El selector anterior solo aceptaba `Answer Editor`, por lo que contaba cero recuadros y enviaba un único campo a la IA. El nuevo reconocimiento contrasta la etiqueta del input con las fórmulas MathML de su fila; los paréntesis pueden estar dibujados en canvas y no aparecer en `textContent`. Se excluyen los árboles decorativos y se conserva el rechazo de estructuras ambiguas.

Las claves siguen el orden visual de las filas, con la definición del suceso correcto, incluso si B aparece antes que A. La petición explícita de la probabilidad de cada suceso conserva respuestas separadas cuando faltan los editores o su asociación con A y B no está confirmada, sin autorizar escritura. El backend exige todas las claves, únicas, antes de publicar una propuesta. La web muestra cada resultado asociado a su campo, explica el bloqueo junto a la casilla de autorización desde la lectura inicial y denomina el límite «Máximo de ejercicios».

El fixture reproduce la tabla aportada, con dos filas, cuatro celdas por fila, etiquetas MathML bajo `aria-hidden` y buffers invisibles. Las regresiones comprueban fracciones verticales en ambos campos antes de una única entrega, respuesta del proveedor y filas invertidas, pérdida de foco, cancelación, cambio del primer valor y cambios de identidad de las filas, incluso manteniendo los mismos nodos. El diagnóstico cuenta ahora ambos editores y añade contadores acotados para distinguir futuros cambios de selector, sin exportar texto libre, valores ni atributos privados.

Las pruebas usan Chromium y el código de producción de lectura, escritura, entrega y puente. El renderizador ALEKS, las APIs de extensión y el proveedor de IA se simulan donde corresponde; los resultados `13/18` y `1/2` son datos de prueba para este ejercicio, no una nueva regla matemática incorporada al producto. No se operó una cuenta ALEKS real ni se ejecutaron Windows o llamadas facturables. Esta compatibilidad corresponde al HTML aportado y a los formatos previamente probados; otros diseños pueden requerir adaptación.

## Revisión 0.5.2: cuentas persistentes y auditoría con Reticle

**416 pruebas de backend, 257 unitarias, 18 de navegador web y 3 del comprobador de inicio pasadas**. TypeScript y compilaciones de extensión y web correctos. Se omitieron seis pruebas PostgreSQL porque no se configuró una base de prueba; queda la advertencia existente de Starlette/httpx. No se modificó el escritor ALEKS ni se repitió su suite completa.

Se confirmó que una instalación ZIP nueva creaba una base de cuentas vacía al usar una ruta relativa. El iniciador de Windows utiliza ahora `%LOCALAPPDATA%\ALEKS-Project` para los datos y `.env`. Doce regresiones de perfil incluyen registro real, migración, reinicio, otro ZIP y acceso con el mismo identificador y contraseña; copia de transacciones WAL mediante SQLite backup; conservación de configuración; y rechazo de sobrescritura de cuentas o sesiones/datos del panel. `restore-local-data.cmd` recupera una instalación anterior detenida y `edit-local-config.cmd` abre la configuración que realmente usa el servidor. Los originales permanecen disponibles.

La web utiliza cuentas propias de correo y contraseña, incluso cuando el correo es Gmail. Google OAuth pertenece al panel de extensión. Se aclaró esa diferencia en el formulario. Se corrigió además el login con contraseña corta: respondía 422 antes de comprobar credenciales y contabilizar el intento; ahora devuelve el rechazo 401 habitual y permite reintentar. El registro mantiene el mínimo de doce caracteres.

Se usó Reticle mediante su transporte MCP HTTP local, sobre Vite y FastAPI reales con cuentas sintéticas. `reticle_act` devolvió `verified: "yes"` para registro (POST 201 y acceso visible), consulta del ejemplo (POST 202 y resultado 12), cierre de sesión, rechazo de contraseña incorrecta (POST 401 y aviso) y entrada posterior correcta (POST 200 y acceso visible). Después de reiniciar el backend y recargar la pestaña, `reticle_assert` confirmó el control de sesión visible con `verified: "yes"`; esta última comprobación acredita presencia, no todos los canales de la aplicación.

Reticle encontró texto con contraste insuficiente en el acceso y el área de trabajo. Se ajustaron los colores; la última inspección de la vista autenticada devolvió `audit: []`. Esa inspección visual no equivale a una certificación completa de accesibilidad. La instrumentación web es opcional en desarrollo (`RETICLE_ENABLED=true`), no captura cuerpos de solicitudes y no se incluye en la compilación de producción. El servidor Reticle 3.10.2 advirtió que el SDK instalado es 3.9.0; los recorridos citados sí emitieron sus veredictos.

No se ejecutaron Windows, Google OAuth real ni una cuenta ALEKS autenticada. La recuperación necesita la base de la instalación anterior; un ZIP de GitHub no contiene los usuarios del equipo. Las pruebas de interfaz adicionales conservan cancelación, sesión vencida, eliminación, imagen, cuota y compatibilidad del puente con uno o dos campos.

## Revisión 0.5.1: versiones compatibles, decimales y recorrido web

- **257 pruebas unitarias pasadas**, TypeScript y compilaciones de extensión y web correctos. El paquete local declara la versión 0.5.1 y autoriza únicamente `http://127.0.0.1:8000/*` para el puente.
- **10 pruebas de la interfaz web pasadas** con backend real y puerto Chrome simulado: el botón de inicio permite uno o dos campos, incluidas propuestas `169,56 cm²`, y una extensión antigua muestra instrucciones de actualización.
- La pasada completa ejecutó **372 casos de navegador**: 371 pasaron y uno conservaba la expectativa obsoleta de rechazar `1.5`. Se corrigió esa expectativa para admitir decimales y rechazar separadores mezclados; la repetición del archivo completo pasó sus **23 casos**. No quedaron fallos sin resolver.
- **3 pruebas del comprobador de inicio pasadas**: puerto ocupado sin cerrar el servidor existente, liberación del puerto de prueba y rechazo de compilación antigua o incompleta. El informe muestra la ruta exacta de `dist` sin leer la clave de `.env`.

Las nuevas regresiones recorren el puente y el escritor de producción con `169,56 cm²`, representación con punto, dos respuestas en orden invertido, fracción con cm³, decimal con unidad fija y respuestas sin unidad. Comprueban ambos campos antes de una única entrega. Cambios en el número, unidad o primer campo impiden verificar. Se reprodujo y corrigió también una pérdida de foco durante la escritura escalar; ahora se vuelve a comprobar el foco, la identidad del input y la lectura después de cada espera relevante.

El error antiguo de formato no se reproduce con el escritor actualizado. La web, el worker y el adaptador de la pestaña intercambian su versión: se rechaza un componente antiguo antes de consultar IA y se hace otra comprobación sin escritura antes de enviar órdenes que modifican ALEKS. Detener y cancelar siguen disponibles. La web muestra **Web 0.5.1 · Extensión 0.5.1** para identificar la instalación conectada.

La actualización de Windows conserva `.env` y `.runtime`, compila ambos componentes y exige recargar la extensión y las pestañas. Se revisaron los archivos `.cmd`, pero no se ejecutaron en Windows. Los editores ALEKS, el transporte Chrome y la IA de estas regresiones son sintéticos; no se operó una cuenta ALEKS autenticada ni el navegador local del usuario. El backend no cambió y no se repitió su suite.

## Decimal y unidad en un solo recuadro

251 pruebas unitarias y 106 de navegador pasadas; TypeScript y compilaciones de extensión y web correctos.

Se reprodujo el bloqueo de la propuesta `169,56 cm²`: el contrato de escritura rechazaba decimales y solo seleccionaba unidades en ejercicios con dos campos. Ahora el mismo adaptador admite uno o dos campos con cm/cm²/cm³. El número conserva su separador al escribir; la lectura admite punto o coma decimal equivalentes sin redondeo ni conversión de unidades. Hasta doce dígitos a cada lado del separador; se rechazan separadores mezclados, signos y expresiones. El separador se interpreta como decimal, nunca como agrupación de miles.

La regresión usa la propuesta exacta y comprueba el número representado, el clic en cm² y una única entrega, tanto si el editor muestra coma como punto. El worker conserva la unidad como metadato y el teclado de Chrome emite solo el número. Se conservan las comprobaciones de foco, cancelación, enunciado, lectura visual y entrega única. Pruebas sintéticas; la representación real de ALEKS debe coincidir con la estructura reconocida.

## Selección de cm, cm² y cm³ (12 de noviembre)

**247 pruebas unitarias y 104 de navegador pasadas**; compilaciones de extensión y web y TypeScript correctos. Las pruebas de navegador cubren escritura asistida, lectura del editor, unidades fijas y entrega, incluidas 11 nuevas variantes de selección de unidad.

Los botones se reconocen por las etiquetas accesibles del HTML aportado: «Centímetros», «Centímetros cuadrados» y «Centímetros cúbicos». No se usan IDs dinámicos ni URLs de imágenes. En dos recuadros se conserva el número como valor y la unidad como metadato por campo, incluido el puente web. El teclado de Chrome escribe solamente el número; el adaptador selecciona la unidad con un clic y exige leerla en el mismo árbol visual antes de entregar.

Las pruebas cubren botones ausentes, deshabilitados o duplicados, unidad sin reflejo visual, exponente equivocado, escritura en otro campo, pérdida de foco, cancelación y cambio del número. Una unidad inesperada tampoco confirma la escritura del editor único. Son escenarios sintéticos; falta comprobar la selección en una sesión autenticada de ALEKS. Si la representación real difiere del número seguido de cm y un exponente elevado, se detiene sin verificar; se necesitará su HTML renderizado para adaptarla. No se amplía el soporte a expresiones con pi ni a otras unidades interactivas.

## Dos recuadros ALEKS (12 de noviembre)

- Compilaciones de extensión y web y TypeScript correctos; **241 pruebas unitarias pasadas** sobre la versión actual del puente web.
- **116 pruebas de navegador pasadas**: 108 ALEKS (incluidas 14 de dos campos) y 8 del puente web. Una respuesta por clave, orden de respuestas intercambiado, campos ausentes o duplicados, lectura incorrecta o ausente, pérdida de foco, cancelación, sustitución y reordenación de editores, cambio del primer valor y cambio del enunciado. Se conserva la regresión de unidades fijas, resultados nuevos, avance y continuación de ruta.
- El teclado conserva autorización por pestaña y comprueba un índice de un uso por campo: repetir el primer índice no consume ni escribe el segundo valor. El puente web transporta las dos respuestas estructuradas.
- Editores y transporte de Chrome sintéticos: no prueba una sesión autenticada de ALEKS. La selección de unidades como cm² en dos recuadros sigue pendiente del HTML.

## Revisión 0.5.0: puente web, extensión y ALEKS (11 de noviembre)

- Compilación de extensión y web, TypeScript y **231 pruebas unitarias pasadas**. El manifiesto generado permite solo `http://127.0.0.1:8000/*` cuando se configura explícitamente el desarrollo local. Las pruebas de configuración rechazan HTTP ajeno, comodines, credenciales y rutas.
- **401 pruebas del backend pasadas**; la pasada general omitió cinco pruebas que requieren una URL PostgreSQL. Después se ejecutaron por separado **6 pruebas con PostgreSQL 17 real y TLS `verify-full`**, incluida la nueva regresión de capacidades: rotación, revocación tardía, persistencia al reiniciar y borrado en cascada al cerrar sesión. Se mantiene la advertencia de deprecación Starlette/httpx.
- **325 pruebas anteriores de navegador pasadas**, incluidas lectura, unidades, fracciones, entrega, Correcta nueva, siguiente, continuación de ruta y teclado de Chromium mediante CDP sobre un editor de prueba.
- **8 pruebas nuevas del recorrido pasadas**: worker y content script de producción sobre DOM de prueba, dos entregas y un avance, mensajes duplicados, pestaña ajena, cancelación, desconexión, navegación, devolución incorrecta y resultado incierto. El transporte Chrome y el proveedor están simulados; este arnés usa el escritor DOM, no el teclado nativo.
- **12 pruebas de la web pasadas**: cuentas y backend reales, cálculo determinista, cancelación, sesión vencida, imagen, móvil y cinco recorridos de la interfaz con puerto Chrome simulado. La revocación tardía se retuvo en la red y se comprobó que la nueva capacidad seguía siendo válida en el backend.

Las regresiones unitarias prueban además la conexión del background con el escritor de teclado, sin sesión del panel local: activa la ventana y pestaña autorizadas, emite únicamente teclas acotadas y bloquea el envío si pierde foco o se revoca la capacidad. Las APIs de Chrome están simuladas en esas pruebas. Se verifican también cambio de huella antes de consultar, cambio de pestaña durante captura, reinicio con varios diarios, fallo de almacenamiento y disponibilidad de Detener al agotar la caché de mensajes.

Se reprodujeron y corrigieron el bloqueo de Detener durante una respuesta pendiente y la revocación de un vínculo nuevo por una desconexión tardía. La interfaz distingue llamadas confirmadas de presupuesto reservado y consumo incierto. Las claves permanecen en el backend.

**Pendiente de comprobación real:** instalar la extensión 0.5.0 en Chrome del usuario, conceder permisos y ejecutar una actividad ALEKS autenticada con una respuesta como límite inicial. La política de Chromium administrado bloquea extensiones no autorizadas; no se alteró esa política. No se ejecutó Gemini real ni el lanzador en Windows. Se revisó su uso de `npm.cmd` y `.venv\\Scripts\\python.exe`, y sus compilaciones se ejecutaron en Linux. No se publicó un servidor web. La compatibilidad sigue limitada a los [formatos documentados](WEB_BRIDGE.md); no hay garantía de acierto universal.

## Revisión 0.4.5: varias ventanas y foco del teclado (8 de noviembre)

- Compilación y TypeScript correctos; **188 pruebas unitarias pasadas**.
- **66 pruebas de navegador pasadas** sobre panel, teclado, unidades, contenido
  y recorrido. Incluyen la selección de la pestaña activa entre dos destinos,
  la ausencia de selección si ambos están inactivos y la conservación de una
  selección explícita al actualizar.
- El worker diferencia pestaña inactiva, ventana sin foco y sesión perdida.
  Las pruebas comprueban que no envía teclas en esos estados, que un inicio
  bloqueado no gasta IA ni resetea el editor y que una continuación sin foco
  conserva la confirmación para intentarla después.
- El paquete generado contiene ocho archivos idénticos a `dist/` y manifest
  **0.4.5**, sin cambios de permisos. El backend permanece en **0.4.2**.

Las APIs de pestañas, ventanas y sesión de Chrome están simuladas. Los casos
de teclado usan eventos CDP reales contra un editor de prueba; la política de
Chromium administrado impide cargar la extensión nativa aquí. No se operó la
cuenta ALEKS ni el Chrome del usuario. El aviso anterior agrupaba varias causas:
las capturas y respuestas recibidas no permiten determinar cuál ocurrió.

## Revisión 0.4.4: piscina y unidad predefinida (8 de noviembre)

- Compilación y TypeScript correctos; **181 pruebas unitarias pasadas**.
- **218 pruebas de navegador pasadas** sobre lectura, contexto, panel, escritura,
  entrega, avance, fracciones y ruta; **6 de diagnóstico pasadas** después de
  añadir la unidad reconocida al informe. Incluyen 11 casos de teclado de
  Chromium mediante CDP, dos nuevos para conservar la unidad e interrumpir una
  escritura parcial cuando cambia.
- El fragmento de la piscina conserva los MathML aportados: `&nbsp;`, separación
  de unidad y `msup` con base vacía después de `mstyle[fontface="unit"]`. No se
  interpretan bases vacías aisladas, entidades desconocidas ni expresiones solo
  de espacios. Se eliminaron enlaces de sesión e identificadores dinámicos.
- El sufijo `hora(s)` se distingue del número mediante el formato y la geometría
  observados. Se rechazan texto desconocido, variables en cursiva, unidades
  duplicadas, solapadas o distintas de la propuesta, y cambios durante la escritura.

El recorrido de prueba habilita el inicio, recibe una propuesta simulada `7`
con unidad `horas`, escribe únicamente el número, conserva el sufijo, confirma
un feedback simulado y pasa al siguiente ejercicio. El modelo real no se ejecutó
y no se operó la cuenta ALEKS del usuario. `fixed_unit` permanece fuera del
contrato del backend; sus capacidades se conservan en la etiqueta del campo.
La versión de la extensión es **0.4.4**, con los mismos permisos. El backend no
cambió y no se repitió su suite; la última ejecución conserva **293 pruebas**.

## Integración de Reticle para desarrollo (8 de noviembre)

Reticle se conecta al simulador servido por Vite en `127.0.0.1:5173/simulator/`.
El proxy de desarrollo usa el backend real del puerto 8000. Se comprobó que el
origen local funciona y que uno ajeno sigue obteniendo 403. La CSP original del
backend y el manifest Chrome permanecen intactos; el paquete compilado no
contiene el runtime ni las conexiones de Reticle. Sus registros se excluyen de Git.

Reticle detectó un fallo real: `0.3` recibía `accepted:false` porque el oráculo
comparaba texto con `3/10`. Cuatro regresiones fallaron antes de corregirlo.
Tras usar comparación racional acotada para números de ejercicios exactos,
pasaron **293 pruebas del backend**, compilación y **175 pruebas unitarias**.
Se conservan unidades, formatos de redondeo, rechazos de aproximaciones e
idempotencia.

La repetición con Reticle pasó **7 de 7 comprobaciones**: reinicio, fracción,
aceptación por POST real, siguiente, decimal, aceptación y siguiente con avance
persistente tras recargar. El resumen histórico de la sesión conserva el fallo
anterior: **12 comprobaciones correctas y 1 fallida**. No se presenta ese
historial como una pasada limpia. Los veredictos posteriores son `verified:yes`,
con cobertura parcial: se observan DOM y red, sin almacén de estado registrado.
No se probó una cuenta ALEKS ni Ollama. Véase [la guía de Reticle](RETICLE.md).

## Revisión 0.4.3: continuar al terminar un tema (8 de noviembre)

- `npm run check`: compilación, TypeScript y **175 pruebas unitarias pasadas**.
- Primera pasada: **110 pruebas de navegador pasadas**, cubriendo transición, panel, entrega, contenido, avance y diagnóstico.
- La revisión reprodujo un bloqueo adicional: un `#algoPrompt` vacío, con altura cero, contaba como ejercicio visible. La regresión falló antes de corregirlo. Después de una corrección local que conserva la protección de enunciados con contenido, pasaron **80 pruebas de navegador**, incluidas las 34 variantes de transición, el recorrido del panel, la entrega y el diagnóstico.
- La extensión y el ZIP local compilado identifican **0.4.3**. Backend y sus dependencias no cambiaron; continúa en **0.4.2**.

El usuario aportó los textos **Temas restantes** y **Continuar en Mi ruta**, y confirmó que el botón abre otro ejercicio directamente. Las pruebas reconstruyen el intermedio usando esos fragmentos y un ancestro semántico de botón, sin inventar selectores propios del sitio. Se comprueban clic único, nuevo ejercicio vacío, duplicados, controles ocultos/deshabilitados, cambio de nodos, cancelación, pantalla persistente y conservación de los límites y contadores. El diagnóstico de la ruta exporta únicamente estado y conteos.

La transición queda vinculada a una entrega aceptada dentro del recorrido activo. Una recarga en la pantalla de fin de tema necesita un primer avance manual antes de iniciar otro recorrido. El navegador ejecuta el código de producción sobre DOM y APIs de Chrome simulados; no se operó la cuenta ALEKS del usuario ni se ejecutó Ollama. La compatibilidad con el ancestro real del botón sigue pendiente de comprobar en su instalación.

## Revisión 0.4.2: fracciones y ruleta (30 de octubre)

- Backend: suite completa de **279 pruebas pasadas** y **2 regresiones visuales adicionales pasadas** después de la revisión, sin cambios posteriores de producción. Cubren equivalencia exacta, límites de formato, unidades conservadas, ruleta con cero llamadas IA, formatos ambiguos y dependencia de diagramas. Se mantiene la advertencia de deprecación Starlette/httpx.
- `npm run check`: compilación, TypeScript y **175 pruebas unitarias pasadas**. Worker, coordinador y panel comparten el diagnóstico y admiten `15/64` sin atribuir verificación matemática al modelo.
- **126 pruebas de navegador afectadas pasadas**: contexto/escritura, fracciones, contenido, entrega, siguiente, panel, recorrido y teclado nativo. Incluyen la nueva propuesta después de un recorrido detenido, escritura y aceptación de `15/64` seguida de otro ejercicio, y nueve casos de teclado mediante CDP.
- Manifest, backend y archivo local de extensión identifican **0.4.2**. Sin permisos ni dependencias nuevas.

El usuario aclaró que el aviso genérico ocurrió antes de obtener la propuesta válida de `15/64`; todavía no había probado su botón. No se observó el valor que rechazó el intento anterior, por lo que no se atribuye ese rechazo a una variante concreta de formato. El panel ahora distingue el recorrido anterior y conserva sus contadores. La normalización admite representaciones completas equivalentes sin extraer números de una explicación. El cálculo exacto de la plantilla de ruleta utiliza `(3/8) × (5/8) = 15/64`. Se corrigió además una normalización de texto que podía convertir superíndices en dígitos ordinarios.

Las pruebas visuales adicionales comprueban que una fracción normalizada sigue pasando por contraste aritmético y revisión visual, y que una contradicción se descarta antes de la revisión. La salida del modelo sigue sin verificación independiente.

Las APIs de extensión, el editor y el feedback de ALEKS están simulados; en la prueba nativa, Chromium entrega teclas reales mediante CDP a ese editor de prueba. No se cargó la extensión en el navegador administrado, ni se operó una cuenta ALEKS, ni se ejecutó Qwen desde este entorno. El siguiente paso es actualizar backend y extensión en el equipo del usuario y comprobar el recorrido real. Los apartados siguientes conservan resultados históricos.

## Revisión 0.4.1: continuación e interpretación (30 de octubre)

- **181 pruebas del backend pasadas**, incluidas variantes de la plantilla de dos cajas, rechazo de condiciones no equivalentes, clasificación de datos faltantes, una corrección de formato contabilizada por `/assist` y `/assist/jobs`, y versión de `/health`. Permanece la advertencia de deprecación Starlette/httpx.
- **162 pruebas unitarias pasadas**: continuación tras el límite, totales acumulados, conservación de Correcta ante un inicio inválido, guardado/cancelación concurrentes y rechazo de recuperación a partir de un contador persistido. Se conservan las 26 regresiones del teclado nativo.
- **115 casos de navegador comprobados** entre las ejecuciones afectadas. La primera pasada tuvo 113/114: el fixture nuevo de Siguiente tema omitía el borde del alert observado; se corrigió el fixture, manteniendo las comprobaciones de producción. La repetición de 34 casos de contenido y panel pasó completa e incorporó un caso adicional de avance manual. No quedan fallos pendientes.
- Compilación y TypeScript correctos; manifest y backend identifican **0.4.1**, sin dependencias ni permisos nuevos.

La captura del usuario confirma una entrega real de **12**, devolución **Correcta** y contador de una aceptada. El máximo visible era **01**, que autoriza una sola respuesta: no debía avanzar después. Se corrigió el intento posterior de inicio, que borraba el estado completado al fallar el requisito de recuadro vacío. La continuación explícita mantiene la evidencia del mismo recorrido; las pruebas rechazan botones/feedback sustituidos, duplicados y cancelaciones, y comprueban una segunda entrega después de Siguiente tema.

El segundo reporte muestra una llamada a IA y «Falta información» pese a que la explicación calcula **1/5**. El texto completo mostrado sí se reconoce en el backend actual con cero llamadas. No se comprobó qué versión de backend ejecutaba el usuario ni el texto exacto enviado; `/health` y el panel ahora permiten distinguir la revisión cargada. El comprobador se amplió a separaciones y redacciones equivalentes acotadas. Para texto general, las pruebas verifican que la corrección de formato usa el enunciado original, no copia la prosa previa, consume como máximo dos llamadas y no convierte la propuesta del modelo en verificación matemática.

La escritura aceptada en ALEKS fue reportada por el usuario; el agente no operó su cuenta. La continuación y las salidas de Ollama se probaron con fixtures y transporte simulado. La prueba de teclado sí entrega eventos confiables de Chromium mediante CDP, conservando el puente de extensión simulado descrito debajo. Los apartados siguientes mantienen los resultados históricos.

## Revisión 0.4.0: teclado de Chrome (29 de octubre)

- Compilación y TypeScript correctos; **151 pruebas unitarias pasadas**. Las 37 nuevas cubren el escritor nativo y su coordinación con el worker: teclas acotadas, permiso/sesión/origen, pestaña activa, ventana enfocada, token de un uso, cancelación y desconexión. Los avisos de Rollup sobre anotaciones de Zod no impiden compilar.
- **107 pruebas de navegador afectadas pasadas**: contexto y escritura, fracciones, entrega/avance, contenido, panel y teclado. Ocho casos de teclado usan CDP real de Chromium; seis nuevas regresiones comprueban el intercambio de mensajes del contenido y la elección del panel.
- Backend sin cambios; no se repitió su suite en esta revisión. La última ejecución registrada conserva **164 pruebas pasadas**.

El nuevo editor de prueba rechaza eventos sintéticos y acepta únicamente teclas con `isTrusted`. Se reprodujo el árbol vacío con el escritor anterior y se confirmó lectura de `12` y `1/5` con las teclas de Chromium. Los cambios de campo, enunciado y la cancelación interrumpen una respuesta parcial sin entregar. Se simula un documento sin foco de ventana para comprobar que iniciar desde el panel no exige `document.hasFocus()`; se conserva la comprobación de `activeElement` y la selección de pestaña/ventana en el worker.

El permiso requerido `debugger` se añade al manifest 0.4.0. El código solo envía `Input.dispatchKeyEvent`, no Enter ni comandos de ejecución. La elección por pestaña se activa desde el panel y no se conserva al reiniciar el worker. Chrome no admite declarar este permiso como opcional. La conexión se libera al terminar o ante un error, sin desconectar una sesión ajena si `attach` fue rechazado.

**Límite de la evidencia:** el navegador administrado no permite cargar la extensión. Las pruebas simulan `chrome.debugger` con un puente a CDP de Playwright; las teclas son reales, pero el editor y el feedback son fixtures. No se ejecutó en ALEKS autenticado, no se probó el aviso nativo de permisos ni una inferencia real de Ollama. Falta la comprobación del usuario con la extensión recargada y un recuadro vacío. Los apartados siguientes conservan resultados históricos.

## Revisión 0.3.0: fracciones (28 de octubre)

- Backend: **164 pruebas pasadas**, incluidas 28 nuevas sobre probabilidad de dos cajas, `/assist`, trabajos y formato de salida; advertencia conocida de Starlette/httpx.
- Frontend: compilación y TypeScript correctos; **114 pruebas unitarias pasadas**.
- Navegador: **111 pruebas afectadas pasadas** (contexto, lectura entera/fracción, entrega, panel y diagnóstico). Incluyen conversión de a/b, fracción errónea/no representada, cancelación, ausencia de menú, envío confirmado y diagnóstico sin HTML/buffers/URLs.

El usuario confirmó que escribir manualmente `1/5` crea una fracción vertical. El escritor solicita esa conversión con eventos públicos y exige una lectura visual coincidente; el comportamiento de eventos sintéticos en su instalación sigue pendiente. Las pruebas simulan el editor, Chrome y las respuestas de ALEKS. No se evaluó una sesión autenticada del usuario ni un modelo real de Ollama desde este entorno. No se añadieron permisos para funciones internas ni acceso global al navegador. El diagnóstico se prepara y copia por acción expresa.

La plantilla de las dos cajas calcula exactamente `4/(1+4) × 3/(9+3) = 1/5` y variantes numéricas; rechaza condiciones y categorías no reconocidas. No se ha añadido una respuesta fija ni un solucionador universal. Los apartados siguientes conservan resultados de revisiones anteriores.

| Comprobación | Resultado observado |
| --- | --- |
| `bash scripts/setup.sh` | Correcta, incluida reinstalación con lockfiles y conservación de `.env` existente |
| TypeScript + `npm run build` | Correctos; `dist/` incluye manifest MV3, panel, opciones, worker modular y content script IIFE |
| `npm test` | **111 pasadas**: 20 del controlador original, 55 del worker y 36 del coordinador ALEKS |
| `.venv/bin/python -m pytest backend/tests -q` | **136 pasadas en la revisión previa**, backend sin cambios en 0.2.0; incluidas 23 regresiones nuevas de formato/compatibilidad del modelo; una advertencia de deprecación Starlette/httpx en el cliente de pruebas |
| Recorrido 0.2.0: entrega, contenido y panel | **44 pasadas** al cerrar la revisión: 23 de entrega/avance, 4 de identificación de recorrido en contenido, 5 del panel automático y 12 del copiloto |
| Pasada completa durante 0.2.0 | **195 de 197 pasadas** inicialmente; dos aserciones conservaban el botón antiguo del simulador y se actualizaron al control nuevo. Ambos casos pasaron en la repetición de 44 anterior, que también incorpora siete casos nuevos. No hubo fallos pendientes |
| `npm run test:e2e` | **150 pasadas** en la revisión anterior: 10 del simulador, 98 del diagnóstico de editor, 28 del lector de enunciados y 14 del contexto/escritura/panel del copiloto |
| `npm run test:e2e -- tests/e2e/aleks-assist.spec.ts tests/e2e/aleks-panel.spec.ts` | **27 pasadas** en la corrección de elegibilidad: 20 de contexto/escritura y 7 del panel; incluyen los 14 casos anteriores y 13 regresiones nuevas |
| Copiloto, panel y lector de enunciados tras añadir adjuntos | **62 casos comprobados**: 24 de contexto/escritura, 10 del panel y 28 del lector. Pasaron 61 en la primera ejecución; se actualizó una aserción del mensaje de dibujo y el caso restante pasó al reejecutarlo |
| `npm run test:e2e -- tests/e2e/aleks-panel.spec.ts` | **12 pasadas** para la revisión visual 0.1.2, incluidas propuesta visual sin verificación de geometría y respuesta incoherente descartada |
| `pip check` | Sin dependencias incompatibles |
| Sintaxis Python | `compileall` correcto |


## Recorrido ALEKS 0.2.0 (28 de octubre)

Se implementó la solicitud de escribir, verificar y continuar con cada respuesta correcta. El coordinador hace una fase por mensaje del panel; guarda progreso antes de acciones, reserva presupuesto de consultas y permite cancelar durante lectura, envío o avance. El worker mantiene el origen, la sesión y el identificador de recorrido. El content script invalida ese identificador al detenerse, para rechazar comandos tardíos. Reiniciar el worker deja el recorrido detenido, sin recuperación automática de una entrega incierta.

La entrega reutiliza el escritor de entero y comprueba el árbol visual antes de pulsar una sola vez Verificar/Entregar. Exige una devolución nueva Correcta en el alert observado y el botón de continuación; mostrar un alert antiguo oculto no basta. Al avanzar exige otro enunciado y recuadro vacío. Las pruebas cubren rechazo, resultado ausente/antiguo, duplicados, cambios de contexto, cancelación, límites y dos ejercicios consecutivos. El panel incluye los límites y el botón Detener recorrido. Los dibujos declarados por el usuario conservan la consulta individual.

Alcance: entero no negativo de hasta doce dígitos, sin unidad, en un único recuadro vacío y un enunciado textual sin diagramas. Los modelos pueden equivocarse; una propuesta de Ollama no se convierte en verificación matemática. La señal que permite avanzar proviene de ALEKS después de la entrega. No se ejecutaron consultas reales a Ollama ni escrituras en una cuenta ALEKS desde este entorno. Los eventos del editor, las APIs Chrome y las calificaciones en las pruebas están simulados.

Los apartados siguientes conservan la historia de validación de versiones anteriores; sus restricciones de envío describen aquellas revisiones.

La secuencia del navegador resolvió y consiguió **diez aceptaciones de diez envíos**, sin intervención entre ejercicios: fracciones, decimales exactos, porcentaje, proporción, ecuación lineal, cuadrática, restricción de denominador, alternativa única, redondeo y raíces irracionales. La calificación del simulador usa un oráculo de respuestas original separado del motor.

Las otras cinco pruebas de navegador verificaron vista previa sin escritura, detener durante una respuesta remota tardía, recarga y recuperación sin repetir una entrega, cambio de actividad durante el cálculo y sesión perdida/verificación humana. Las pruebas unitarias añaden revocación de permisos, errores de red, ambigüedad, rechazo de respuesta, límite temporal/de llamadas, dominio/actividad fuera de autorización y bloqueo de mensajes desde páginas/marcos ajenos. El backend prueba gramática no ejecutable, dominio, formato, múltiples soluciones, raíces excluidas y redondeo exacto cerca de un empate.

La ampliación de cilindros añade cuatro pruebas de navegador: secuencia con **dos aceptaciones** que exige número y unidad cúbica, vista previa sin modificar ninguno, cambio manual del número antes de entregar y cambio manual de unidad antes de entregar. El motor comprueba la regresión r=2 cm, h=18 cm, pi=3,14: resultado exacto 5652/25, salida redondeada **226 cm³**. También se rechazan altura no confirmada como perpendicular, dimensiones incompatibles/no positivas, pi ausente y unidad de área o longitud. La idempotencia incluye número y unidad sin colisiones de concatenación.

Las cinco pruebas de fragmentos comprueban atributos observados (`Answer Editor`, `Centímetros cúbicos` y etiqueta «Entregar»), independencia de IDs dinámicos y ausencia de escritura/clics, bloqueo de operaciones reales y detección de controles ocultos, duplicados y deshabilitados. Se ejecutan contra un fixture desidentificado derivado del HTML proporcionado, sin scripts o assets remotos. **No son pruebas sobre la interfaz autenticada en vivo.**

Las catorce pruebas adicionales sobre el nuevo contenedor leen **226 cm³** de los spans visuales con `aria-hidden`, incluso con el buffer del input vacío o distinto, y reconocen el botón completo de Entregar aportado por el usuario. Se comprueba que no ocurren eventos de escritura/clic y que el adaptador sigue bloqueado para operaciones reales. Se rechazan cm², un 3 en la misma línea, tokens extra, glifos recortados/ocultos, editores duplicados y botones con ID/etiqueta distintos, ocultos, duplicados o deshabilitados. Las posiciones son las del fragmento aportado; se evalúa su relación geométrica y no se interactúa mediante coordenadas.

Siete pruebas del nuevo botón `learningCorrect` identifican «Siguiente» sin hacer clic, declarar aceptación o habilitar el adaptador. También rechazan otra etiqueta/clase, controles ocultos, duplicados y deshabilitados. El fixture solo acredita la estructura de ese botón; no contiene una transición observada de la entrega ni una identidad de ejercicio. No se interpreta el nombre de clase como feedback confirmado.

Diez pruebas del mensaje «Correcta» reconocen la señal positiva aportada junto a Siguiente, y comprueban que no se acredita una entrega de la extensión ni se produce un clic/avance. Se rechazan mensaje oculto, aria-hidden, texto parcial, estilo diferente, estructura no observada, duplicados, ausencia de Siguiente, Siguiente deshabilitado y Entregar simultáneo. La confirmación de que apareció después de enviar 226 cm³ corresponde a la prueba manual reportada por el usuario; el agente no ejecutó esa entrega en ALEKS.

Las catorce pruebas del enunciado usan el fragmento de dados desidentificado en `#algoPrompt`. Comprueban la lectura exacta de texto y MathML sin duplicados, sin contador/título, clics, escritura o solicitudes de red; conservación estructural de fracciones, exponentes y raíces; exclusión de URLs, IDs y anotaciones; huella estable ante cambios ajenos al enunciado y descarte si este cambia durante el hash. Rechazan enunciados ausentes/duplicados, XML inválido, MathML ausente o no admitido, imágenes, tamaños excesivos y declaraciones de entidades. El diagnóstico permanece separado de un `Exercise` ejecutable y no activa la resolución ni el envío de los dos sucesos.

Dos pruebas unitarias adicionales verifican el origen confirmado `https://latam-awu.aleks.com`: adjuntar el diagnóstico con permiso, rechazar inicio/transporte real y orígenes parecidos con otro sufijo, protocolo o puerto, y retirar su permiso al revocar. Las APIs de permisos están simuladas en estas pruebas; el diálogo nativo de Chrome requiere comprobación manual.

La corrección de «Los límites no coinciden con la autorización» añade cinco pruebas del worker. La regresión reprodujo ese mismo error antes del cambio al devolver los límites autorizados con sus propiedades en otro orden. Ahora se comparan los cuatro valores validados, en lugar de sus cadenas JSON, y la ejecución se guarda correctamente. Las otras cuatro pruebas comprueban que cambiar ejercicios, minutos, presupuesto de IA o vista previa continúa rechazándose sin sobrescribir la ejecución anterior.

Tras el reporte de «Estructura MathML no admitida: mstyle», se añadieron seis pruebas del lector: lectura sin duplicados ni escritura, conservación de agrupación/orden y omisión de atributos de formato, rechazo de contenido vacío, texto fuera de tokens, hijos desconocidos y profundidad excesiva. La lectura válida reprodujo el rechazo antes del cambio y pasó al admitir `mstyle` como agrupación.

El reporte posterior incluía un input con los mismos atributos observados y dos recuadros, aunque el contador seguía en cero. Cuatro pruebas del diagnóstico distinguen entradas visibles múltiples, entradas pintadas pero `aria-hidden`, entradas ocultas por CSS y ausencia en el documento principal con un marco presente. Los casos de visibilidad y marcos son escenarios sintéticos para validar el diagnóstico; no se ha confirmado cuál ocurre en la página del usuario. No se explora contenido de marcos ni se publican valores. Los dos campos no se asocian automáticamente a incisos ni habilitan escritura.

El reporte siguiente identificó dos inputs en el documento, ninguno pintado y ninguno excluido por `aria-hidden`, sin marcos. Cinco pruebas nuevas detallan `display:none`, `visibility:hidden`, `opacity:0` propia o de un ancestro y atributo `hidden`, y cuentan el contenedor visual por separado sin permitir escribir en la entrada oculta. Son escenarios sintéticos; el diagnóstico posterior del usuario confirmó `opacity:0` en los dos inputs.

El HTML posterior del círculo aporta `∠`, `°`, `π`, el arco en `mover` y un `mn` de espaciado. Ocho pruebas del lector comprueban la lectura exacta del fragmento desidentificado, conservación de ángulo/arco/espacio, advertencia de diagrama pendiente, rechazo de tokens vacíos y aridad incorrecta de `mover`, y diagnóstico Unicode acotado de operadores desconocidos (también fuera del plano básico). Se omiten URLs de diccionario e identificadores opacos. La prueba reconstruye por DOM el párrafo final con su renderizador anidado, porque volver a parsear ese HTML como texto repararía el anidado generado por la plataforma y separaría la copia visual de su MathML. No se debilitó el rechazo de matemáticas sin fuente.

El botón «Verificar» aportado para el tema de arcos y sectores añade nueve pruebas: reconocimiento de `checkAnswer` con independencia de la clase con hash y sin clics/envíos, rechazo por etiqueta/ID/clase/tipo diferentes, deshabilitación u ocultación, ambigüedad entre Verificar y Entregar, y descarte de una señal positiva si Verificar sigue visible. Las pruebas reprodujeron la ausencia de reconocimiento antes del cambio. El diagnóstico conserva la variante Entregar y ahora comunica la etiqueta realmente encontrada.

El usuario completó la colección con la tabla final deshabilitada, el menú de fracción/pi/unidades deshabilitado, el botón completo «Siguiente tema» y el bloque `#result_feedback_alert` con «Correcta». La tabla final representa **8π/3 cm** y **4π cm²**. La muestra previa de `5π` y `7π` era una prueba de escritura y el usuario cambió esos valores antes de verificar. No se atribuye aceptación a esas muestras ni a una entrega de la extensión. El diagnóstico previo del usuario confirmó `opacity:0` en ambos inputs.

Las 26 pruebas nuevas asocian los dos recuadros por sus etiquetas accesibles y visuales, leen vacío, muestras sin unidad y valores finales, y conservan la asociación al invertir filas/cambiar IDs. Rechazan tablas duplicadas, etiquetas contradictorias o repetidas, raíces ocultas, inputs extra, denominador cero o en línea, tokens adicionales/ocultos/recortados, unidad distinta y exponente en la línea base. Comprueban el menú recibido con cuatro controles deshabilitados y ambigüedad entre menús duplicados. La señal Correcta más Siguiente tema requiere el alert completo observado: se rechazan ID/aria-live/borde/texto distintos, duplicados, avance deshabilitado o mezclado con Siguiente, y Verificar simultáneo. La lectura no modifica el DOM ni genera eventos; las operaciones reales siguen bloqueadas. Los fixtures omiten IDs dinámicos, handlers y assets remotos. Su CSS mínimo reproduce la transparencia reportada, sin emular el comportamiento de ALEKS.

El reporte de nadadores mostró lectura correcta del texto, un contenedor visual y ausencia de botones de cm³. Dieciocho pruebas nuevas separan el diagnóstico de editor único del formato de cilindro. Reconocen vacío o entero simple con input transparente y cero unidades, no leen el buffer y no desbloquean operaciones. Rechazan raíces duplicadas/ocultas/ausentes o dentro del enunciado, inputs/árboles extra, signo, unidad, glifos ocultos/recortados, superíndice, dígitos separados, texto suelto y longitud excesiva. También conservan el bloqueo readOnly y leen dígitos contiguos en varios spans. El fixture combina el texto reportado con la estructura de editor aportada anteriormente: **es un escenario sintético**, no el HTML actual de los nadadores ni una prueba de eventos reales.

El usuario eligió modelo local. El copiloto Ollama añade quince pruebas de backend con transporte HTTP simulado: autenticación/configuración, propuesta general sin restricción de familia, salida sin verificación automática ni historial, diagrama ausente sin consulta, transporte de imagen solo a loopback, formatos/campos múltiples, rechazo de campos incorrectos/duplicados, JSON/código extra, captura inválida, modelos cloud/remotos y trabajos con propiedad por sesión, cancelación, concurrencia acotada y errores sin filtrar la salida del modelo. Once pruebas del worker añaden fronteras de UI, propuestas no persistentes, consumo de un solo uso, descarte por cambio de contexto, rechazo de código/fracción/unidad para escritura, captura solo de pestaña activa por elección expresa, detención de una escritura al cerrar sesión incluso sin diario automático, sondeo de trabajos lentos sin repetir inferencia y cancelación de consultas pendientes.

Once pruebas de navegador del copiloto comprueban contexto sin HTML/buffer/URLs, huella cambiante, tentativa de escritura solo con reflejo visual y sin clic de Verificar, rechazo de un buffer no reflejado, captura como alternativa ante MathML desconocido, cambios de enunciado/ocupación/readOnly/foco, cancelación antes de escribir y durante beforeinput, y texto ejecutable. Una prueba del panel ejecuta la UI de producción con APIs de Chrome y respuesta de modelo simuladas: lectura, comprobación de Ollama, propuesta, escritura reflejada y conservación del bloqueo de inicio autónomo. No se prueba un modelo real ni las APIs nativas con ese puente.

El siguiente reporte del usuario confirmó Ollama conectado y `gemma3:4b` instalado. El modelo devolvió «Falta información» sin enumerar datos ausentes, y una explicación con el cálculo erróneo 4C2=6. La corrección incorpora catorce pruebas del reconocimiento/cálculo de premios: varias cantidades y puestos, cero asignaciones si faltan participantes, normalización Unicode, rechazo de premios idénticos, repetición de ganadores, instrucciones/condiciones añadidas, conteos y puestos incoherentes y límites. Cinco pruebas adicionales del copiloto reproducen el enunciado literal tanto en `/assist` como en trabajos: devuelve **12**, `verified:true`, comprobador explícito y cero llamadas al modelo, aunque el transporte simulado esté preparado para devolver la respuesta incorrecta. También separan incapacidad de información faltante concreta e impiden atribuir verificación a la IA.

Dos pruebas nuevas del worker aceptan únicamente la procedencia y coherencia de la comprobación matemática, y rechazan verificación inventada por el modelo o información faltante vacía. Dos pruebas del panel diferencian resultado comprobado con escritura asistida disponible e incapacidad del modelo sin botón de escritura. No habilitan el inicio autónomo.

Para esta corrección se ejecutaron compilación, las 48 pruebas unitarias, las 83 de backend y la pasada completa de 150 casos de navegador. Ollama no está instalado en esta máquina y el agente no ejecutó pesos reales. La respuesta errónea corresponde a la prueba del usuario; la regresión automática usa ese texto en un transporte simulado y el nuevo comprobador exacto. La calidad general del modelo y compatibilidad de eventos en ALEKS siguen pendientes de validación.

Después, el usuario confirmó que el cálculo ya mostraba **12**, pero se exigía introducción manual incluso sin marcar la captura. La revisión encontró requisitos innecesarios de reconocimiento de Verificar y ausencia de controles matemáticos. Se retiraron para la escritura de enteros y se añadieron motivos concretos de bloqueo. Las trece regresiones nuevas de navegador cubren menús presentes, Verificar ausente, su aparición al enfocar sin invalidar la huella, bloqueo por ocupación/readOnly/estructura/varios editores/resultado/avance, explicación en el panel y política de captura diferenciada. Dos pruebas nuevas del worker comprueban la excepción del cálculo exacto con captura y que un cálculo correcto no omita el bloqueo del editor ni envíe diagnósticos extra al backend. En esta corrección se ejecutaron compilación, las **50 pruebas unitarias** y las **27 del navegador afectadas**, todas correctas. El backend no cambió. El editor y las APIs Chrome siguen siendo sintéticos en estas pruebas; no acreditan escritura o entrega en ALEKS real.

El reporte posterior de `Either the '<all_urls>' or 'activeTab' permission is required` añadió siete casos del worker: error de permiso sin llamada al backend y recuperación con archivo, dependencia de dibujo detectada o declarada sin imagen, transporte de la indicación manual y rechazo de URLs remotas, imágenes excesivas o fuentes simultáneas. Cuatro regresiones del contexto identifican referencias visuales y el contenedor de figura externo/oculto, sin confundir los canvas del editor. Tres casos del panel prueban el bloqueo por imagen necesaria, conversión real PNG→JPEG en Chromium con vista previa y retirada al cambiar de enunciado, y recuperación de controles tras un archivo ilegible. La compilación y **57 pruebas unitarias** pasaron; los **62 casos de navegador afectados** quedaron comprobados como indica la tabla. No se modificó el backend ni se añadió `<all_urls>`. El transporte de imagen al proveedor y el permiso de captura se simulan; la conversión local de archivos usa las APIs reales del navegador. Estas pruebas no demuestran que Gemma lea correctamente medidas en una imagen ni que Chrome conceda el permiso en la instalación del usuario.

El siguiente reporte confirmó que pulsar el icono tampoco resolvía el permiso. Se consultó el código público de Chromium: `ExtensionActionRunner::RunAction` omite conceder permisos al devolver `kToggleSidePanel`, y en la ruta de action los concede antes de despachar `onClicked`. Se sustituyó la apertura automática por ese evento y una llamada síncrona inicial a `sidePanel.open`. Dos regresiones nuevas comprueban la apertura inmediata de la pestaña pulsada sin captura, consulta, lectura del ejercicio o cambios de permisos por su cuenta, y el rechazo de un identificador ausente/negativo. Pasaron compilación y **59 pruebas unitarias**. El manifest se incrementó a **0.1.1** para distinguir la actualización instalada; mantiene los permisos e identidad. Las APIs de Chrome están simuladas en estas pruebas; la concesión nativa y la captura en la instalación del usuario siguen por confirmar. No se repitieron las suites de navegador o backend, cuyos recorridos no cambiaron.

El usuario aportó después un prisma con hueco y una salida real de Gemma que mostraba **180 cm³** en `answers` y **728 cm³** al final de la explicación. El agente interpretó la imagen del mensaje como prisma exterior `13×15×8` menos hueco `8×(15−7−7)×8`, resultado **1496 cm³**. Se contrastó también con tres prismas no solapados: `13×7×8 + 13×7×8 + (13−8)×(15−7−7)×8`. Esta lectura humana del diagrama no se convierte en una regla fija ni en un resultado predeterminado de la aplicación.

Quince regresiones del proveedor visual comprueban doble transporte de imagen a loopback, rechazo de 180 frente a la fórmula que da 728 antes de la segunda pasada, aritmética coherente insuficiente si el revisor objeta la geometría, medidas/cuentas ausentes, campos extra/duplicados/código, revisión incoherente, datos ilegibles y sustitución de prosa libre por la explicación construida desde cuentas comprobadas. Otras quince del comprobador numérico incluyen ambas descomposiciones de 1496, fracciones, pi, raíces, redondeo cerca de empate, división nula, exponentes/nombres/código fuera de gramática y tiempo agotado; el solver original sigue sin admitir pi por defecto. Dos pruebas nuevas del worker limitan la revisión a dos llamadas y conservan `verified:false` y bloqueo de escritura; dos del panel reflejan propuesta visual o descarte sin una respuesta disponible. Pasaron compilación, **113 pruebas de backend**, **61 unitarias** y **12 del panel**. No se ejecutó Gemma ni un modelo visual real: respuestas y revisiones del proveedor están simuladas. Las pruebas acreditan los filtros, el cálculo y el transporte; no demuestran que Gemma3:4b lea o resuelva esta figura correctamente. El manifest es **0.1.2** y conserva los permisos e identidad.

El usuario confirmó luego Qwen3-VL:4b activo y reportó un rechazo genérico de formato. El mensaje previo no identificaba la causa concreta. Se añadió plantilla de salida, respuesta directa sin razonamiento, contexto configurable y diagnóstico sanitizado. Las 23 regresiones nuevas comprueban aceptación de bloque JSON completo y número sin comillas con comprobación matemática posterior, distinción de diez causas de formato sin filtrar contenido/propiedades privadas, cuatro conversiones numéricas exactas (incluidos decimales largos), rechazo de booleanos/números fuera de límites/NaN/Infinity, tres envolturas con prosa o varios objetos, y envío del contexto configurado. También se comprueba `think:false` y la plantilla en los casos existentes de transporte. Pasó la suite completa de **136 casos de backend**. La extensión, el contrato público y sus paquetes no cambian; no se repitieron pruebas de frontend o navegador. La causa exacta de la salida original sigue sin observarse y el agente no ejecutó Qwen real: la compatibilidad con el modelo y el contexto de 8192 tokens en la GPU del usuario están pendientes de prueba. No se publican candidatos que fallen los controles.

La validación de Google usa firmas RSA reales y certificados de prueba locales, y rechaza firma alterada, emisor/audiencia/caducidad/nonce incorrectos. Se prueban estado OAuth, PKCE de vinculación, códigos caducados/de un uso, revocación y separación demo/Google. No se ha probado el intercambio real con Google.

## Comprobaciones externas pendientes

- **Carga nativa de la extensión en Chrome**: el usuario reportó que la extensión ya funciona correctamente en su instalación y luego probó el diagnóstico en ALEKS. El agente no ejecutó la carga nativa: el Chromium administrado devolvió `Loading of unpacked extensions is disabled by the administrator` y no se modificó esa política. Playwright usa un puente exclusivo de pruebas para ejecutar las clases de producción, por lo que no valida las APIs nativas de extensión ni la autorización del navegador.
- **Google con cuenta real**: faltan las credenciales OAuth del propietario y la configuración de su cliente. El botón y flujo están implementados; no se simula una identidad Google.
- **IA**: proveedor OpenAI conservado sin llamadas facturables. El usuario confirmó una consulta real a Gemma3:4b y reportó un error matemático; el agente valida el protocolo con mocks. El nuevo comprobador acredita solo el formato completo reconocido de premios por puestos, con una procedencia separada de Ollama. Otras propuestas del modelo siguen sin verificación matemática independiente. El recorrido solicitado permite enviarlas si cumplen el formato admitido y espera la calificación real de ALEKS antes de avanzar.
- **ALEKS**: el usuario reportó aceptación manual de 226 cm³ y de las respuestas finales del círculo. Los fixtures validan lectura de símbolos, tabla, enteros, menú y señal positiva. El nuevo copiloto permite consulta local y tentativa de escritura asistida de entero; falta probarla contra los eventos reales de ALEKS y comprobar el modelo en problemas/diagramas reales. El agente no ejecutó escrituras o entregas en una cuenta ALEKS. El controlador original y `/solve` siguen reservados al simulador. El nuevo coordinador ALEKS 0.2.0 usa `/assist` para consultar y comandos separados para escribir, entregar y avanzar. Sus pruebas DOM no acreditan compatibilidad con el editor nativo.
- **Windows**: instrucciones incluidas; no se ha ejecutado Windows en este entorno.
- **CI de GitHub**: workflow incluido; los resultados anteriores corresponden a esta máquina y no acreditan un resultado remoto.

Esta versión permite probar el recorrido matemático del simulador y el recorrido ALEKS de enteros. No acredita compatibilidad con un curso o componente de ALEKS ni funciona con Chrome cerrado.
