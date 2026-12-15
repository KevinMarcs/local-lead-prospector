<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo.svg">
    <img alt="Local Lead Prospector" src="public/logo-claro.svg" width="320">
  </picture>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Node.js 20 or newer" src="https://img.shields.io/badge/node-%3E%3D20-339933.svg">
</p>

# Local Lead Prospector

[English](README.md) · [Português](README.pt-BR.md) · **Español**

Herramienta local que encuentra negocios de tu zona en Google Places, puntúa cada uno según su madurez digital (los que no tienen sitio web suben en la lista), guarda tu embudo de ventas y puede enviar el primer mensaje por WhatsApp. Se ejecuta en tu propio ordenador en `http://127.0.0.1:5757` y los datos que recopila se quedan en tu máquina (salvo lo que pase por los servicios que actives, listados más abajo).

<p align="center"><img alt="Pantalla de leads de Local Lead Prospector con datos ficticios de ejemplo" src="docs/screenshot.png" width="900"></p>

> La interfaz está en portugués de Brasil. Las plantillas de mensajes, la lista de categorías y el tratamiento de teléfonos están pensados para Brasil.

## Uso responsable (léelo primero)

- El acceso a WhatsApp usa la biblioteca [`whatsapp-web.js`](https://www.npmjs.com/package/whatsapp-web.js), que **no es oficial**. WhatsApp puede **banear el número** conectado. Usa un número que puedas permitirte perder.
- El envío automático viene **desactivado y arranca desactivado cada vez que se abre el programa**, aunque lo hubieras dejado encendido la última vez. No se envía nada hasta que pulses **Iniciar disparo** en la pantalla Automação.
- Los límites de ritmo siguen vigentes: intervalo aleatorio entre mensajes (40 a 60 s por defecto), tope diario (15 por defecto), ventana de horario comercial (09:00 a 18:00, solo días laborables por defecto) y lista de exclusión. Quien responde pidiendo que pares entra solo en la lista. El servidor impone mínimos y topes (al menos 5 segundos entre mensajes, como máximo 200 por día). Todo mensaje enviado por la cola sale con una línea de baja al final ("Se não quiser receber mensagens, responda SAIR." por defecto; editable en *Saída*, dentro de Automação). Subir los límites aumenta el riesgo de baneo.
- **Tú** respondes por los [términos de Google Maps Platform](https://cloud.google.com/maps-platform/terms), por los [términos de servicio de WhatsApp](https://www.whatsapp.com/legal/terms-of-service) y por la ley de protección de datos de tu país (LGPD en Brasil, RGPD en la UE, etc.). La prospección en frío está regulada en muchos lugares.
- El asistente de IA opcional escribe con retraso humano, pero responde con honestidad si le preguntan si es un bot (ver `atendente/constituicao.md`). Decide tú si avisas de la automatización desde el principio; puede ser obligatorio donde vives.
- Los datos recopilados permanecen en tu ordenador, en la carpeta `dados/` (ignorada por git). Los únicos servicios externos con los que habla la herramienta son los que tú actives: Google Places (búsquedas), WhatsApp Web (mensajes) y, de forma opcional, OpenAI (asistente de IA) y la Cloud API de Meta. Tu navegador también descarga los mosaicos del mapa de OpenStreetMap, que ve tu dirección IP.

## Qué hace

- **Búsqueda** (*Buscar leads*): marca una zona en el mapa y las categorías; la herramienta consulta Google Places (Text Search) e importa los resultados.
- **Puntuación**: cada lead recibe de 0 a 100 puntos (ver [Cómo funciona la puntuación](#cómo-funciona-la-puntuación)). Los leads calientes son los que más probablemente necesitan un sitio web.
- **Embudo** (*Leads*): etapas de `novo` a `fechado` o `perdido`, notas, favoritos, alta manual, importación y exportación de CSV.
- **Contacto** (*Automação* y *WhatsApp*): plantillas con variables y variaciones, cola de envío con ritmo, programaciones y pantalla de conversaciones.
- **Exclusión**: lista de quienes no quieren ser contactados, alimentada automáticamente.
- **Asistente de IA opcional** (*Atendente*): desactivado por defecto y, cuando se activa, envía el texto de la conversación (con teléfonos y correos enmascarados) a OpenAI; requiere tu propia `OPENAI_API_KEY`, y antes de activarlo debes reescribir `atendente/constituicao.md` y `atendente/estilo.md` para tu negocio.

## Requisitos

- [Node.js](https://nodejs.org) 20 o superior.
- Un proyecto de Google Cloud con facturación activa y la **Places API (New)** habilitada (ver abajo).
- Google Chrome instalado, **solo si vas a usar WhatsApp**. La herramienta busca Chrome en las rutas habituales de instalación; define `CHROME_PATH` en `.env` si el tuyo está en otro sitio.

## Instalación

```bash
git clone https://github.com/KevinMarcs/local-lead-prospector.git
cd local-lead-prospector
npm ci
```

`whatsapp-web.js` depende de Puppeteer, que descarga su propio Chromium durante la instalación. Para omitir esa descarga y usar el Chrome ya instalado, define `PUPPETEER_SKIP_DOWNLOAD=1` antes de `npm ci` (en PowerShell: `$env:PUPPETEER_SKIP_DOWNLOAD=1; npm ci`).

Opcional: copia `.env.example` a `.env` y rellena solo lo que necesites. Las variables se leen al iniciar.

| Variable | Para qué sirve |
| --- | --- |
| `GOOGLE_MAPS_API_KEY` | Clave de la Places API (alternativa a pegarla en la interfaz) |
| `PORT` | Puerto del servidor (por defecto `5757`) |
| `PROSPECCAO_DADOS` | Carpeta de la base de datos y de la sesión de WhatsApp (por defecto `./dados`) |
| `CHROME_PATH` | Ruta de Chrome, si no se encuentra solo |
| `OPENAI_API_KEY` | Solo para el asistente de IA opcional |
| `META_*` | Solo para el canal opcional de la Cloud API de WhatsApp |

Nunca subas `.env` al repositorio; ya está en `.gitignore`.

## Cómo crear la clave de la Places API

1. En la [Google Cloud Console](https://console.cloud.google.com), crea o elige un proyecto y **activa la facturación**. Sin facturación la Places API rechaza las peticiones, incluso dentro de la cuota gratuita.
2. Ve a **APIs y servicios → Biblioteca**, busca **Places API (New)** y habilítala. (La "Places API" antigua es otro producto y aquí no funciona.)
3. Ve a **APIs y servicios → Credenciales → Crear credenciales → Clave de API**.
4. Restringe la clave. Ábrela y configura:
   - **Restricciones de API** → *Restringir clave* → selecciona solo **Places API (New)**.
   - **Restricciones de aplicación** → *Ninguna*, o *Direcciones IP* si tu conexión tiene IP fija. **No** uses *Sitios web (referentes HTTP)*: las llamadas salen del servidor local, no de una página del navegador, y Google las rechazaría.
5. Crea una **alerta de presupuesto** (Facturación → Presupuestos y alertas) para detectar consumos inesperados.
6. Abre la herramienta, ve a **Configurações → Google Places**, pega la clave, pulsa **Salvar chave** y luego **Testar conexão**. La clave se guarda en `dados/db.json`, en tu máquina (o se lee de `GOOGLE_MAPS_API_KEY`). Nunca llega a la página del navegador: las búsquedas pasan por el servidor local.

Si la prueba falla, el mensaje indica cuál es el problema: API no habilitada, clave inválida, restricción que bloquea la llamada o facturación desactivada.

### Cuánto cuesta una búsqueda

Cada página de hasta 20 resultados es una petición de Text Search. La herramienta solicita campos de contacto (teléfono, sitio web, valoración), lo que puede situar cada petición en un nivel de precios de Google más caro que el de una búsqueda básica. La opción **Profundidade** define cuántas páginas por categoría: *Raso* = 1, *Médio* = 2, *Fundo* = 3 (Google devuelve como máximo 3), y la pantalla muestra la previsión de peticiones antes de buscar. La herramienta lleva un contador mensual local, suponiendo una cuota gratuita de 1.000 peticiones (editable en la base de datos como `limiteMensal`), pero **los precios y cuotas de Google cambian y el contador es solo una estimación**: consulta los [precios actuales](https://developers.google.com/maps/billing-and-pricing/pricing) y tu informe de facturación.

## Cómo ejecutarla

```bash
npm start
```

Abre <http://127.0.0.1:5757>. El servidor escucha solo en `127.0.0.1`, así que otras máquinas de tu red no pueden acceder. Detenlo con `Ctrl+C`. Define `ABRIR_NAVEGADOR=1` para que abra el navegador automáticamente.

### Flujo típico

1. **Configurações**: guarda y prueba la clave de Google.
2. **Buscar leads**: escribe la ciudad, marca una zona en el mapa si quieres, elige las categorías, deja *Só com telefone*, pulsa **Buscar** e importa los resultados que te interesen.
3. **Leads**: revisa la puntuación y sus motivos, marca favoritos, añade notas y muévelos por las etapas.
4. **Automação**: revisa las plantillas (las incluidas son ejemplos genéricos con `[seu nome]`: reescríbelas), comprueba el ritmo y añade leads a la cola.
5. **WhatsApp**: pulsa **Conectar** y escanea el código QR con el número que aceptas arriesgar (la sesión se guarda en `dados/sessao/`, así que se escanea una sola vez).
6. De vuelta en **Automação**, pulsa **Iniciar disparo** solo cuando estés listo. El mismo botón detiene el envío en cualquier momento.

## Cómo funciona la puntuación

Máximo 100 puntos (`src/score.js`):

| Señal | Puntos |
| --- | --- |
| Sin sitio web | +50 |
| Sitio web que no carga (comprobado por la herramienta) | +50 |
| Solo red social o creador de sitios gratuito (Instagram, Facebook, Linktree, Wix, etc.) | +35 |
| Tiene sitio web propio | +0 |
| Móvil (se puede contactar por WhatsApp) | +20 |
| Solo teléfono fijo | +8 |
| 30 o más reseñas / 10 a 29 / 3 a 9 / 1 a 2 | +15 / +12 / +8 / +4 |
| Valoración 4,3 o más / 3,8 a 4,29 / menos | +10 / +6 / +2 |
| Negocio en funcionamiento | +5 |

Franjas: **quente** (caliente) 75 o más, **morno** (templado) de 50 a 74, **frio** (frío) por debajo de 50.

## Problemas comunes

- **"Sem a chave do Google Places"**: guarda una clave en Configurações o define `GOOGLE_MAPS_API_KEY`.
- **La prueba de conexión falla con HTTP 403 / facturación**: activa la facturación del proyecto y confirma que la Places API (New) está habilitada.
- **Error de restricción**: la clave está restringida por referente HTTP o a otras APIs; mira el paso 4.
- **WhatsApp no conecta / Chrome no encontrado**: instala Chrome o define `CHROME_PATH`. Si usaste `PUPPETEER_SKIP_DOWNLOAD=1`, Chrome instalado es obligatorio.
- **No se envía nada**: el envío está apagado hasta pulsar *Iniciar disparo*; revisa también la ventana de horario, la opción de solo días laborables, el tope diario y que WhatsApp aparezca como conectado.
- **Puerto en uso**: define `PORT` en `.env`.
- **Empezar de cero**: detén el servidor y borra la carpeta `dados/` (esto elimina tus leads y la sesión de WhatsApp).

## Desarrollo

```bash
npm test      # ejecuta los autotests (sin red, sin WhatsApp)
```

El servidor solo responde a peticiones dirigidas a `127.0.0.1`/`localhost`; exponerlo mediante un túnel (ngrok, Cloudflare, etc.) no abre el panel, solo la ruta del webhook opcional de Meta.

No hay paso de compilación. El código es Node.js puro (módulos ES) y archivos estáticos de front-end en `public/`.

## Licencia

MIT, ver [LICENSE](LICENSE). Este proyecto no está afiliado a Google ni a WhatsApp.
