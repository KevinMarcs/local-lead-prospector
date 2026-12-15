# Local Lead Prospector: guía paso a paso

[English](../en/GUIDE.md) · [Português](../pt-BR/GUIDE.md) · **Español** · [Volver al README](../../README.es.md)

Esta guía te lleva de "nada instalado" a un sistema funcionando, en **Windows** o **macOS**, sin saber programar. Sigue los pasos numerados en orden.

**Qué se probó y qué no.** La instalación, `npm test` y el arranque del servidor con la base de datos vacía se comprueban automáticamente en Windows, macOS y Linux mediante el [workflow de GitHub Actions](../../.github/workflows/ci.yml) del proyecto. Todo lo demás se contrastó con el código y con la documentación oficial de Google, **sin ejecutarlo a mano**:

- una búsqueda real en Google Places (necesita tu clave y la facturación): **no probada**;
- conectar WhatsApp y enviar un mensaje: **no probado**;
- los pasos de macOS no se ejecutaron en un Mac real, solo en el runner automático de macOS.

Donde un paso depende de un sitio cuyas pantallas cambian (Google Cloud), el nombre de los botones puede diferir un poco de lo que ves.

## Índice

1. [Instalar lo que falta](#1-instalar-lo-que-falta)
2. [Descargar el proyecto e instalarlo](#2-descargar-el-proyecto-e-instalarlo)
3. [Google Cloud desde cero: cuenta, proyecto, facturación, clave, límites](#3-google-cloud-desde-cero)
4. [Crear el archivo `.env`](#4-crear-el-archivo-env)
5. [Ejecutar, primera búsqueda, puntuación y embudo](#5-ejecutar-primera-búsqueda-puntuación-y-embudo)
6. [Conectar WhatsApp y activar el envío](#6-conectar-whatsapp-y-activar-el-envío)
7. [Dónde están tus datos: copia y borrado](#7-dónde-están-tus-datos-copia-y-borrado)
8. [Actualizar a una versión nueva](#8-actualizar-a-una-versión-nueva)
9. [Problemas comunes](#9-problemas-comunes)

## 1. Instalar lo que falta

Necesitas **Node.js 20 o superior** y **Google Chrome**. Git es opcional.

1. **Node.js.** Entra en <https://nodejs.org>, descarga el instalador **LTS** de tu sistema y ejecútalo aceptando las opciones por defecto.
2. **Compruébalo.** Abre una terminal:
   - Windows: pulsa la tecla Windows, escribe `PowerShell` y pulsa Enter.
   - macOS: pulsa `Cmd + Espacio`, escribe `Terminal` y pulsa Enter.

   Escribe y pulsa Enter:

   ```bash
   node -v
   ```

   Debe mostrar `v20.` o superior (por ejemplo `v22.11.0`). Si dice que no encuentra el comando, cierra y abre la terminal; si sigue igual, reinstala Node.
3. **Google Chrome.** Instálalo desde <https://www.google.com/chrome> si no lo tienes. Solo se usa para conectar WhatsApp; el sistema se abre en cualquier navegador.
4. **Git (opcional).** Windows: <https://git-scm.com/download/win>. macOS: al escribir `git --version` en Terminal se ofrece instalar las herramientas de desarrollo. Sin Git, descargarás un ZIP en la siguiente sección.

## 2. Descargar el proyecto e instalarlo

1. **Consigue los archivos**, de una de estas formas:
   - Con Git: en la terminal ejecuta
     ```bash
     git clone https://github.com/KevinMarcs/local-lead-prospector.git
     cd local-lead-prospector
     ```
   - Sin Git: abre <https://github.com/KevinMarcs/local-lead-prospector>, pulsa el botón verde **Code** y **Download ZIP**. Descomprímelo y entra en la carpeta desde la terminal, por ejemplo `cd Downloads/local-lead-prospector-main`.
2. **Instala las dependencias** (dentro de la carpeta del proyecto). Por defecto el proyecto descarga un navegador incluido que no necesitas, porque el sistema usa tu Chrome, así que omite esa descarga:
   - Windows (PowerShell):
     ```powershell
     $env:PUPPETEER_SKIP_DOWNLOAD=1; npm ci
     ```
   - macOS:
     ```bash
     PUPPETEER_SKIP_DOWNLOAD=1 npm ci
     ```

   Tarda uno o dos minutos y termina con una línea como `added 301 packages`. Algunas líneas `npm warn` son normales.
3. **Atajo opcional.** En vez de escribir comandos después, puedes hacer doble clic en un lanzador de la carpeta del proyecto. Instala las dependencias la primera vez y arranca el sistema:
   - Windows: `iniciar.bat`.
   - macOS: `iniciar.command`. La primera vez, en Terminal ejecuta `chmod +x iniciar.command`; si macOS lo bloquea, clic derecho sobre el archivo, elige **Abrir** y **Abrir** otra vez.

   Los lanzadores se escribieron para esta guía, pero **no se ejecutaron a mano** en una máquina real.

## 3. Google Cloud desde cero

El sistema encuentra negocios con la **Places API (New)** de Google. Necesitas tu propia clave. Google cobra por el uso después de una cuota gratuita mensual, así que lee la parte de costes antes de buscar.

1. **Crea o inicia sesión en una cuenta de Google** y abre la [Google Cloud Console](https://console.cloud.google.com). Acepta los términos.
2. **Crea un proyecto.** Pulsa el selector de proyecto arriba, luego **Proyecto nuevo**, ponle un nombre (por ejemplo `lead-prospector`) y pulsa **Crear**. Asegúrate de que sea el proyecto seleccionado.
3. **Activa la facturación.** En el menú abre **Facturación**, crea una cuenta de facturación (pide un método de pago) y vincúlala al proyecto. Sin facturación la Places API rechaza las peticiones, incluso dentro de la cuota gratuita.
4. **Activa la Places API (New).** Menú **APIs y servicios → Biblioteca**, busca **Places API (New)**, ábrela y pulsa **Habilitar**. La antigua "Places API" es otro producto y no funciona con esta herramienta.
5. **Crea la clave.** Menú **APIs y servicios → Credenciales → Crear credenciales → Clave de API**. Copia la clave y mantenla en secreto: quien la tenga puede gastar tu dinero.
6. **Restringe la clave.** Pulsa el nombre de la clave y luego:
   - **Restricciones de API → Restringir clave**, marca solo **Places API (New)**.
   - **Restricciones de aplicación:** elige **Ninguna**, o **Direcciones IP** y añade tu IP pública si es fija (busca "cuál es mi IP"; las IP domésticas suelen cambiar, y entonces la clave deja de funcionar, que es el precio de esta seguridad extra). **No** elijas **Sitios web (referentes HTTP)**: las llamadas salen del servidor local, no de una página web, y Google las rechazaría.
   - Pulsa **Guardar**.
7. **Crea una alerta de presupuesto.** Menú **Facturación → Presupuestos y alertas → Crear presupuesto**, define un importe bajo y alertas al 50 %, 90 % y 100 %. El presupuesto solo **avisa**; no detiene el gasto.
8. **Reduce la cuota (lo más parecido a un tope de gasto).** Menú **APIs y servicios → Places API (New) → Cuotas y límites del sistema** y reduce el límite de peticiones por día del método de búsqueda a un número que aceptes pagar. Los nombres de las cuotas cambian con el tiempo: comprueba lo que muestra la página.

### Cuánto cuesta una búsqueda

Tabla de precios de Google, **consultada el 15/12/2026**: <https://developers.google.com/maps/billing-and-pricing/pricing#places-pricing>.

- La herramienta pide a Google teléfono, sitio web y valoración. Google cobra la petición por el campo de mayor precio que contiene ([detalle de SKU](https://developers.google.com/maps/billing-and-pricing/sku-details/places)), y esos campos entran en **Text Search Enterprise**.
- En esa fecha la tabla mostraba **1.000 peticiones gratuitas al mes** en ese nivel y **35,00 USD por 1.000 peticiones** después, en el primer nivel de volumen. Los precios, niveles y cuotas gratuitas cambian: revisa siempre la página.
- Una petición devuelve hasta 20 negocios (una página). La opción **Profundidade** elige 1, 2 o 3 páginas por categoría (*Raso*, *Médio*, *Fundo*), y la pantalla muestra la previsión de peticiones antes de pulsar **Buscar**. Cuenta rápida: 3 categorías en *Médio* = 6 peticiones.
- El contador mensual de la propia herramienta supone 1.000 peticiones gratuitas y es **solo una estimación**. La factura real está en Google Cloud, en **Facturación → Informes**.

## 4. Crear el archivo `.env`

El archivo `.env` guarda ajustes opcionales. Puedes omitirlo y pegar la clave de Google en la pantalla (paso 5). Si quieres usarlo:

1. En la carpeta del proyecto, copia `.env.example` a un archivo nuevo llamado `.env`:
   - Windows (PowerShell): `Copy-Item .env.example .env`
   - macOS: `cp .env.example .env`
2. Abre `.env` en un editor de texto (Bloc de notas, TextEdit en modo texto plano, VS Code) y rellena solo lo que necesites. Cada línea es `NOMBRE=valor`, sin espacios ni comillas:

| Campo | Qué poner |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | La clave del paso 3. Déjalo vacío si la vas a pegar en la interfaz |
| `PORT` | Otro puerto, solo si el `5757` está ocupado. Vacío en caso contrario |
| `PROSPECCAO_DADOS` | Otra carpeta para los datos. Vacío usa `dados/` |
| `CHROME_PATH` | Ruta completa de Chrome, solo si WhatsApp dice que no lo encuentra (paso 9) |
| `OPENAI_API_KEY` | Déjalo vacío. Solo para el asistente de IA opcional |
| `META_TOKEN`, `META_PHONE_NUMBER_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_WABA_ID` | Déjalos vacíos. Solo para el canal opcional de la Cloud API oficial de WhatsApp |

3. Guarda. Nunca compartas ni subas este archivo; git ya lo ignora.

## 5. Ejecutar, primera búsqueda, puntuación y embudo

1. **Arranca el sistema** en la carpeta del proyecto:
   ```bash
   npm start
   ```
   Imprime `Local Lead Prospector rodando em http://127.0.0.1:5757`. Deja la terminal abierta: cerrarla apaga el sistema. (Los lanzadores del paso 2 lo hacen por ti y abren el navegador.)
2. **Abre** <http://127.0.0.1:5757> en el navegador. La interfaz está en portugués de Brasil.
3. **Guarda la clave** (omítelo si está en `.env`): **Configurações → Google Places**, pega la clave, pulsa **Salvar chave** y luego **Testar conexão**. Un mensaje de éxito significa que funciona. Si no, mira el paso 9.
4. **Primera búsqueda:** **Buscar leads**.
   - Escribe la ciudad en **Cidade** (por ejemplo `Campinas, SP`). Si quieres, haz clic en el mapa para marcar una zona y ajusta el **Raio**.
   - En **O que procurar**, marca una o dos categorías.
   - Deja **Só com telefone** y **Médio**. Mira la línea de coste previsto.
   - Pulsa **Buscar**, selecciona los resultados que quieras y pulsa **Importar selecionados**.
5. **Puntuación.** Cada lead recibe de 0 a 100 puntos (`src/score.js`):

   | Señal | Puntos |
   | --- | --- |
   | Sin sitio web | +50 |
   | Sitio web que no carga (comprobado por la herramienta) | +50 |
   | Solo red social o creador de sitios gratuito (Instagram, Facebook, Linktree, Wix y similares) | +35 |
   | Tiene sitio web propio | +0 |
   | Móvil (se puede contactar por WhatsApp) | +20 |
   | Solo teléfono fijo | +8 |
   | 30 o más reseñas / 10 a 29 / 3 a 9 / 1 a 2 | +15 / +12 / +8 / +4 |
   | Valoración 4,3 o más / 3,8 a 4,29 / menor | +10 / +6 / +2 |
   | Negocio en funcionamiento | +5 |

   Franjas: **quente** (caliente) 75 o más, **morno** (templado) de 50 a 74, **frio** (frío) por debajo de 50.
6. **Embudo.** En **Leads**, usa el menú de etapa de cada fila para moverlo: `novo` → `contatado` → `follow-up` → `proposta` → `negociando` → `fechado` (ganado) o `perdido`. Usa la estrella para marcar favoritos, **Novo lead** para añadir uno a mano, **Exportar CSV** e **Importar CSV** para sacar y meter datos.

## 6. Conectar WhatsApp y activar el envío

**Lee esto antes de conectar nada.**

- La conexión usa `whatsapp-web.js`, que **no es oficial**. WhatsApp puede **banear el número** conectado. Usa un número que puedas perder, nunca el principal.
- Tú respondes por los términos de Google Maps Platform, por los términos de WhatsApp y por la ley de protección de datos de tu país (LGPD en Brasil, RGPD en la UE). Los mensajes comerciales no solicitados están regulados en muchos lugares.

Pasos:

1. Ve a **WhatsApp** y pulsa **Conectar**. Aparece un código QR.
2. En el móvil: WhatsApp → **Ajustes → Dispositivos vinculados → Vincular un dispositivo** y escanea el código. La sesión se guarda en `dados/sessao/`, así que se escanea una sola vez. El móvil debe seguir con internet.
3. Si dice que no encontró Chrome, mira el paso 9.
4. Revisa el texto en **Automação → Mensagem**. Las plantillas incluidas son ejemplos genéricos con `[seu nome]`: **reescríbelas** con tus palabras y mantén algunas variaciones, porque los mensajes idénticos bloquean números.
5. Comprueba el **Ritmo do disparo**. Valores por defecto: de 40 a 60 segundos aleatorios entre mensajes, 15 por día, de 09:00 a 18:00, solo días laborables. El servidor impone mínimos y topes (al menos 5 segundos entre mensajes, como máximo 200 por día). Subir los límites aumenta el riesgo de baneo.
6. El texto de **Saída** se añade al final de todo mensaje enviado por la cola (por defecto: "Se não quiser receber mensagens, responda SAIR."). Quien responde pidiendo parar entra solo en **Quem pediu para sair** y nunca vuelve a recibir nada.
7. En **Leads**, selecciona leads y pulsa **Adicionar à fila**.
8. **El envío viene desactivado.** Arranca desactivado cada vez que se abre el programa. Solo cuando estés listo, ve a **Automação** y pulsa **Iniciar disparo**. El mismo botón lo detiene.

El envío y la conexión con WhatsApp **no se probaron** a mano.

## 7. Dónde están tus datos: copia y borrado

- Todo está en la carpeta `dados/` dentro del proyecto (o en la carpeta definida en `PROSPECCAO_DADOS`): `db.json` (leads, embudo, ajustes y la clave de Google si la pegaste en la interfaz) y `sessao/` (la sesión de WhatsApp). Quien obtenga esta carpeta puede usar tu sesión de WhatsApp y tu clave: no la compartas ni la subas a internet.
- **Copia de seguridad:** detén el sistema (`Ctrl+C` en la terminal) y copia la carpeta `dados/` entera a un lugar seguro. Para restaurar, ponla de nuevo en su sitio.
- **Borrar todo:** detén el sistema y borra la carpeta `dados/`. Para quitar también el programa, borra la carpeta del proyecto. Para solo desconectar WhatsApp, pulsa antes **Desconectar** en la pantalla WhatsApp.
- No se envía nada fuera salvo a los servicios que actives: Google (búsquedas), WhatsApp (mensajes) y, si los habilitas, OpenAI y Meta. Tu navegador también carga los mosaicos del mapa de OpenStreetMap.

## 8. Actualizar a una versión nueva

1. Detén el sistema y **haz copia de `dados/`** (paso 7).
2. Con Git, dentro de la carpeta del proyecto:
   ```bash
   git pull
   ```
   y reinstala (comando del paso 2.2). Sin Git, descarga el ZIP nuevo, descomprímelo en otro sitio, copia a él tu carpeta `dados/` antigua y el `.env`, e instala allí.
3. Arráncalo de nuevo. Mira las versiones y los commits en GitHub para ver notas antes de actualizar.

## 9. Problemas comunes

| Qué ves | Causa y solución |
| --- | --- |
| `node` no se reconoce / `command not found: node` | Node no está instalado o la terminal se abrió antes de instalarlo. Instala Node (paso 1) y abre una terminal nueva |
| `npm warn EBADENGINE` o errores de sintaxis al arrancar | Node es anterior a la 20. Ejecuta `node -v` y actualiza |
| `Error: listen EADDRINUSE: address already in use 127.0.0.1:5757` | Hay otra copia en marcha u otro programa usa el puerto. Cierra la otra terminal, o define `PORT` en `.env` con otro número y abre ese puerto |
| La página no abre | Se cerró la terminal o el servidor se detuvo. Arráncalo de nuevo y usa exactamente `http://127.0.0.1:5757` |
| `Sem a chave do Google Places a busca não roda.` | No hay clave guardada. Paso 5.3 o `.env` |
| `Chave do Google Places não configurada.` | Lo mismo que arriba |
| `HTTP 403.` en **Testar conexão** | Facturación desactivada o la clave sin acceso a Places API (New). Pasos 3.3, 3.4 y 3.6 |
| `A Places API (New) não está ativa no projeto.` | Habilítala (paso 3.4) |
| `A chave não existe ou foi apagada.` | La clave se copió mal o se borró. Cópiala de nuevo en Credenciales |
| `A chave existe mas tem restrição que bloqueia esta chamada.` | La restricción de aplicación es referente HTTP, o cambió la IP. Usa **Ninguna** o actualiza la IP (paso 3.6) |
| `O faturamento do projeto não está ativo.` | Activa la facturación (paso 3.3) |
| `Google Places respondeu 429` | Demasiadas peticiones o una cuota que redujiste. Espera, o sube la cuota |
| `Google Chrome não encontrado. Instale o Chrome ou aponte a variável CHROME_PATH no .env.` | Instala Chrome. Si está en un sitio no estándar, define `CHROME_PATH` en `.env` con la ruta completa, por ejemplo `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` en macOS o `C:\Program Files\Google\Chrome\Application\chrome.exe` en Windows |
| `WhatsApp não está conectado.` | Conecta primero en la pantalla **WhatsApp** |
| El QR no aparece o caduca | Pulsa **Desconectar** y luego **Conectar** otra vez. Borra `dados/sessao/` si sigue fallando |
| No se envía nada | El envío está desactivado hasta pulsar **Iniciar disparo**. Revisa también la ventana horaria, la opción de solo días laborables, el tope diario, que WhatsApp aparezca conectado y que el lead no esté en la lista de exclusión |
| macOS dice que no puede abrir el `.command` | `chmod +x iniciar.command` y luego clic derecho → Abrir |
| Quieres empezar de cero | Detén el sistema y borra `dados/` |

¿Sigues atascado? Abre un issue en GitHub con los pasos que seguiste y el texto del error. Nunca pegues tu clave de API, tu `.env` ni datos de personas reales.
