<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo.svg">
    <img alt="Local Lead Prospector" src="public/logo-claro.svg" width="320">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/KevinMarcs/local-lead-prospector/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/KevinMarcs/local-lead-prospector/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Node.js 20 or newer" src="https://img.shields.io/badge/node-%3E%3D20-339933.svg">
</p>

# Local Lead Prospector

[English](README.md) · [Português](README.pt-BR.md) · **Español**

Herramienta local que encuentra negocios en Google Places, puntúa cada uno según su madurez digital (los que no tienen sitio web suben en la lista), guarda tu embudo de ventas y puede enviar el primer mensaje por WhatsApp. Se ejecuta en tu ordenador en `http://127.0.0.1:5757`, y los datos que recopila se quedan en tu máquina (salvo lo que pase por los servicios que actives).

<p align="center"><img alt="Pantalla de leads con datos ficticios de ejemplo" src="docs/screenshot.png" width="900"></p>

> La interfaz está en portugués de Brasil. Las plantillas de mensajes, la lista de categorías y el tratamiento de teléfonos están pensados para Brasil.

## Guía completa

**[Guía paso a paso (español)](docs/es/GUIDE.md)**: instalar Node y Chrome, descargar el proyecto, cuenta, proyecto, facturación, clave y límites de gasto en Google Cloud, `.env`, primera búsqueda, puntuación, WhatsApp, copia y borrado de datos, actualización y problemas comunes con los mensajes de error exactos. No exige saber programar y cubre Windows y macOS.

## Inicio rápido

Requiere Node.js 20 o superior y, para WhatsApp, Google Chrome.

```bash
git clone https://github.com/KevinMarcs/local-lead-prospector.git
cd local-lead-prospector
npm ci
npm start
```

Después abre <http://127.0.0.1:5757> y añade la clave de la Places API (New) en **Configurações**. Si no programas: haz doble clic en `iniciar.bat` (Windows) o `iniciar.command` (macOS); la guía lo explica.

## Windows, macOS y Linux

Un [workflow de GitHub Actions](.github/workflows/ci.yml) ejecuta `npm ci`, `npm test` y arranca el servidor con la base de datos vacía en Windows, macOS y Linux. Esa ejecución automática es la **única** verificación en macOS: no se ejecutó a mano en un Mac real, y la conexión de WhatsApp en macOS y Linux **no se probó**.

## Uso responsable

- El acceso a WhatsApp usa `whatsapp-web.js`, **no oficial**. WhatsApp puede **banear el número** conectado. Usa un número que puedas perder.
- El envío automático viene **desactivado y arranca desactivado cada vez que se abre el programa**. Solo funciona después de pulsar **Iniciar disparo**. Los límites de ritmo (intervalo aleatorio, tope diario, ventana horaria, lista de exclusión) siguen vigentes.
- **Tú** respondes por los términos de Google Maps Platform, los de WhatsApp y la ley de protección de datos de tu país (LGPD en Brasil, RGPD en la UE).
- Los datos recopilados permanecen en la carpeta local `dados/` (ignorada por git). Los servicios opcionales (asistente de IA de OpenAI, Cloud API de Meta) vienen desactivados y envían datos a esos proveedores cuando se activan.

## Licencia

MIT, ver [LICENSE](LICENSE). Contribuciones: [CONTRIBUTING.md](CONTRIBUTING.md). Sin afiliación con Google ni WhatsApp.
