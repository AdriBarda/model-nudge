# Cómo usar Asset Review

[English](guide.md) · **Español**

Asset Review es una app de escritorio para dar feedback sobre modelos 3D. Miras un modelo, escribes qué hay que cambiar y pulsas un botón. Tu agente de programación recibe la nota junto con una imagen de lo que estabas viendo, cambia el archivo, y la versión nueva aparece en la ventana.

Esta guía va desde instalar la app hasta trabajar con un agente. Lee las tres primeras secciones en orden y consulta el resto cuando lo necesites. La app está en inglés, así que los botones aparecen aquí con su nombre original. La referencia completa está en el [README](../README.md), también en inglés.

1. [Instálala](#1-instálala)
2. [Tu primera review](#2-tu-primera-review)
3. [Conecta tu agente](#3-conecta-tu-agente)
4. [Conoce la ventana](#4-conoce-la-ventana)
5. [Escribe notas que un agente entienda](#5-escribe-notas-que-un-agente-entienda)
6. [Bloquea los modelos terminados](#6-bloquea-los-modelos-terminados)
7. [Mira los modelos como en tu juego](#7-mira-los-modelos-como-en-tu-juego)
8. [Prepara la carpeta de tu proyecto](#8-prepara-la-carpeta-de-tu-proyecto)
9. [Cuando algo va mal](#9-cuando-algo-va-mal)
10. [Coste y seguridad](#10-coste-y-seguridad)

## 1. Instálala

La app se compila en tu propio ordenador. Necesitas [Node.js](https://nodejs.org) 22.12 o posterior, [Rust](https://rustup.rs) 1.94 o posterior y los [paquetes de sistema de Tauri](https://v2.tauri.app/start/prerequisites/). Después, en la carpeta de este repositorio:

```sh
npm install
npm run build
```

La primera compilación tarda un rato. Deja dos programas en `target/release`:

- **`asset-review-app`** es la ventana en la que trabajas.
- **`asset-review`** es un pequeño comando que ejecuta tu agente para recibir tus reviews.

Déjalos en la misma carpeta. Así la app sabe dónde está el comando y se lo dice a tu agente.

## 2. Tu primera review

Pruébalo una vez sin agente, para ver qué recibiría.

1. Abre `target/release/asset-review-app`.
2. Pulsa **Open folder…** y elige la carpeta `examples` de este repositorio. Si la app se abre con otra carpeta, pulsa **Open…**.
3. Haz clic en **Desk lamp** en la lista. Arrastra sobre el modelo para girarlo.
4. En **What should change?**, escribe `Haz la pantalla más ancha.` El modelo queda marcado en la lista: ya forma parte de tu review.
5. Pulsa **Send 1 model**.

La ventana dice que hay una review esperando. Ahora haz tú de agente. En una terminal, en la carpeta de este repositorio, ejecuta:

```sh
target/release/asset-review next --now examples
```

El comando imprime tu review:

```text
Asset review, 1 item. Look at each picture, then change the model as its note asks.

1. Desk lamp
   file: /home/me/asset-review/examples/furniture/desk_lamp.glb
   note: Haz la pantalla más ancha.
   triangles: do not reduce them
   picture: /home/me/asset-review/examples/.asset-review/pictures/1767225600000-1.jpg
   view: camera at (-0.279, 0.228, 1.026) looking at (0.113, 0.194, 0.000), glTF axes, studio light, final channel
```

Eso es todo lo que recibe un agente: qué archivo es, qué hay que cambiar y una imagen desde tu ángulo. Tú escribes las notas en el idioma que quieras. Si ejecutas el comando otra vez, no imprime nada, porque cada review se entrega una sola vez.

## 3. Conecta tu agente

Sirve cualquier agente que pueda ejecutar comandos en tu ordenador. No hay que instalar ni configurar nada en él.

1. Abre en la app la carpeta con tus modelos.
2. Pulsa **Copy instructions for an agent**.
3. Pega el texto en el chat con tu agente.

El agente lanza `asset-review next` en segundo plano. El comando espera a que envíes una review, la imprime y termina, y así el agente sabe que tiene trabajo. Cuando aparezcan un punto verde y **An agent is listening**, ya estás conectado.

![Una review de dos modelos lista para enviar, con un agente escuchando](guide-review.png)

A partir de ahí, se trabaja así:

1. Escribes notas en todos los modelos que quieras y pulsas **Send**.
2. El agente cambia los modelos uno a uno. Cada versión nueva aparece sola en la ventana, desde el ángulo que tenías.
3. El agente vuelve a esperar y tú envías la siguiente review.

No hace falta que esperes al agente. Si envías una review mientras está ocupado, se queda en la carpeta hasta que pida la siguiente.

**¿Tu agente no puede ejecutar comandos en segundo plano?** Entonces la espera lo bloquea, y puede que se rinda a los pocos minutos. Dile que no espere. Después de pulsar **Send**, pídele que ejecute esto:

```sh
asset-review next --now
```

Usa el comando con la ruta completa y la carpeta que salen en las instrucciones copiadas, y añade `--now`.

**¿Tu agente no puede ejecutar ningún comando?** Pulsa **Copy as text** y pega la review en el chat. Va sin imágenes, y el agente seguirá necesitando alguna forma de cambiar los archivos.

## 4. Conoce la ventana

![La ventana, con números en sus seis partes](guide-window.png)

1. **Lista.** Todos los modelos de la carpeta, agrupados por subcarpeta. Haz clic en un nombre para ver el modelo, o en su casilla para añadirlo a la review. Un candado indica que el modelo es definitivo.
2. **Vista.** El modelo.
3. **Herramientas.** Qué se ve alrededor del modelo y cómo.
4. **Datos.** Triángulos, tamaño, texturas y demás, para comprobar que el modelo cumple tus límites.
5. **Nota.** Qué hay que cambiar en este modelo.
6. **Envío.** Si hay un agente escuchando, y el botón que envía todos los modelos marcados.

### Moverse

| Haz esto | Para |
| --- | --- |
| Arrastrar | Girar alrededor del modelo |
| Arrastrar con el botón derecho | Desplazar la vista |
| Usar la rueda o pellizcar | Hacer zoom |
| Pulsar <kbd>F</kbd> | Volver a ver el modelo entero |
| Pulsar <kbd>↑</kbd> o <kbd>↓</kbd> | Ir al modelo anterior o siguiente |

### Herramientas

- **Light** cambia lo que ilumina el modelo: **Studio** (estudio), **Day** (día), **Dusk** (atardecer), **Dark** (oscuridad) o [la luz de tu juego](#7-mira-los-modelos-como-en-tu-juego).
- **Channel** muestra una sola textura, como **Normal** o **Roughness**, o la malla con **Wireframe**. **Shaded** es el modelo acabado.
- **Floor** muestra una cuadrícula o un suelo tuyo.
- **Turn** hace que la vista gire sin parar.
- **Animate** reproduce la primera animación. Este botón solo sale si el modelo tiene alguna.
- **Scale** pone al lado una figura de 1,8 m de alto.

## 5. Escribe notas que un agente entienda

**Enseña el problema.** El agente ve el modelo desde el ángulo que guardaste, así que gíralo hasta que el problema se vea bien antes de escribir. El ángulo se guarda cuando el modelo entra en la review. Si luego encuentras uno mejor, pulsa **Use this view**. Con **Go to saved view** vuelves al que guardaste.

**Aprovecha también la luz y el canal.** Se guardan con el ángulo. Si un mapa de normales está mal, elige **Normal** en **Channel** y pulsa **Use this view**: la imagen mostrará el mapa de normales.

**Di qué quieres, no solo qué está mal.** «Haz la pantalla un tercio más ancha» deja menos que adivinar que «la pantalla queda rara».

**Pide ideas.** Marca un modelo y deja la nota vacía. El agente lo revisa y propone mejoras.

**Decide sobre los triángulos.** Cada nota le dice al agente si puede reducirlos. Marca **Reduce triangles** cuando un modelo pese demasiado. Puedes [cambiar esta casilla por las tuyas](#8-prepara-la-carpeta-de-tu-proyecto).

Tres cosas que conviene saber:

- Si marcas un modelo en la lista sin abrirlo, no se guarda ningún ángulo. El agente recibe una imagen desde el ángulo habitual.
- **Send** envía todos los modelos marcados, cada uno con su nota. Para dejar uno para más tarde, desmárcalo. Su nota se conserva.
- Las notas sin enviar siguen ahí cuando vuelves a abrir la app. Si las enviaste demasiado pronto, **Keep the notes** las recupera tras el envío, pero no retira la review.

## 6. Bloquea los modelos terminados

Cuando un modelo te convenza, pulsa **Mark as final**. Le sale un candado, queda fuera de las reviews, y las instrucciones le dicen a tu agente que no lo toque. Para volver a trabajar en él, pulsa **Allow changes again**.

Es un acuerdo con el agente, no un bloqueo del archivo. Guarda tus modelos en Git para poder volver atrás si algo cambia por error.

## 7. Mira los modelos como en tu juego

Un modelo puede verse bien con una luz neutra y mal en tu juego. Hay dos formas de revisarlo en su entorno real, y ninguna necesita que el juego esté en marcha.

**Deja que lo haga tu agente.** Es la forma más fiel, y tu agente necesita acceso al código del juego.

1. Abre **Light** y elige **Look like my game…**. Así se copian unas instrucciones.
2. Pégalas en el chat con tu agente.
3. Deja la carpeta abierta en la app. El agente comprueba cada resultado y lo corrige.

Copia el cielo, el sol, la niebla, el suelo, los materiales y los colores de tu juego en una carpeta llamada `look`. Cuando esté listo, las luces de tu juego aparecerán al principio de **Light**.

**Usa tus propios archivos.** Es más rápido y menos exacto.

- Para el cielo, abre **Light** y elige **Choose a sky…**. Tiene que ser una imagen de 360°, el doble de ancha que de alta. Los `.hdr` y `.exr` dan la mejor luz.
- Para el suelo, abre **Floor** y elige **Choose a file…**. Puede ser un `.glb` con un trozo de terreno o una imagen que se repite.

El README explica [cómo exportar un cielo](../README.md#sky) desde Godot, Unity, Unreal y Blender.

## 8. Prepara la carpeta de tu proyecto

La app funciona con cualquier carpeta tal como está. Para adaptarla a tu proyecto, pon un archivo llamado `asset-review.json` en la carpeta que abres. Todo lo que lleva es opcional, y la app lo vuelve a leer cada vez que lo guardas.

```json
{
  "title": "Objetos del puerto",
  "models": "art/export",
  "ignore": ["old"],
  "groups": [
    { "name": "Barcos", "models": ["boat_*", "raft"] },
    { "name": "Muelle", "models": ["pier/*", "rope*"] }
  ],
  "choices": [
    {
      "id": "collision",
      "label": "Actualizar colisión",
      "on": "actualiza la malla de colisión para que coincida",
      "off": "deja la malla de colisión como está"
    }
  ]
}
```

| Ajuste | Qué hace |
| --- | --- |
| `title` | El nombre que se ve en la ventana |
| `models` | Dónde están los modelos, si no es en toda la carpeta |
| `ignore` | Carpetas que se saltan. Tu lista sustituye a la habitual, `node_modules` y `target` |
| `groups` | Grupos propios para la lista, sin mover archivos. `*` vale por cualquier cosa |
| `choices` | Casillas junto a cada nota. El agente lee el texto `on` si la marcas y el texto `off` si no. Las tuyas sustituyen a **Reduce triangles** |

En el README están [los demás ajustes](../README.md#settings).

### Qué archivos abre

`.glb`, `.gltf` y `.vrm` son los que mejor funcionan, porque definen el tamaño, los materiales y las texturas. También abre `.fbx`, `.dae`, `.usdz`, `.obj`, `.ply` y `.stl`, [con algunos límites](../README.md#formats).

### Qué subir a Git

| Sube | Para que tu equipo comparta |
| --- | --- |
| `asset-review.json` | Los ajustes |
| `.asset-review/final.json` | Qué modelos son definitivos |
| `look/` | El aspecto de tu juego, si lo has creado |

Lo demás, como las reviews y las imágenes, la app lo guarda en `.asset-review`, y Git lo ignora.

## 9. Cuando algo va mal

**La ventana dice que no hay ningún agente escuchando.** Tu agente está trabajando en una review o ha dejado de esperar. Si está parado, pídele que ejecute el comando otra vez. Las reviews que envíes mientras tanto se guardan.

**La ventana dice que hay un agente escuchando, pero no pasa nada.** Puede que el comando siga en marcha para un chat que ya cerraste. Ha recogido tu review y nadie la ha leído. Cierra el proceso `asset-review` y recupera la review como se explica a continuación.

**Se ha perdido una review.** Mueve su archivo de `.asset-review/done` a `.asset-review/inbox`. Los archivos se llaman según la hora de envío, así que el último es el más reciente. La recibirá el próximo agente que pregunte.

**El agente dice que el comando no existe.** `npm run dev` no lo compila. Ejecuta `npm run build` y abre la app desde `target/release`, o ejecuta `cargo install --path crates/cli`. Después, copia las instrucciones de nuevo.

**Un modelo no sale en la lista.** Comprueba que la app [abre ese tipo de archivo](#qué-archivos-abre) y que `ignore` o `models` no lo dejan fuera. Las carpetas que empiezan por punto se saltan siempre.

**Un modelo sale sin texturas.** Busca **Missing files** en los datos. Las texturas tienen que estar dentro de la carpeta que abres.

**Un modelo no se abre por culpa de KTX2.** Esas texturas todavía no son compatibles. Expórtalo con texturas PNG, JPEG o WebP.

**Los ajustes no funcionan.** La ventana muestra qué falla en `asset-review.json`. Un ajuste con el nombre mal escrito también es un error.

## 10. Coste y seguridad

**¿Esperar gasta tokens?** No, si tu agente ejecuta el comando en segundo plano. No hace nada hasta que el comando termina, y el comando solo mira unas tres veces por segundo si hay un archivo nuevo. En una prueba de un minuto en Windows usó cerca del 0,1 % de un núcleo del procesador y 4 MB de memoria.

**¿Qué gasta tokens, entonces?** Leer cada review con sus imágenes, y el trabajo en los modelos.

**¿Sale algo de mi ordenador?** La app y el comando no hacen peticiones de red. Tu agente es otra historia: lo que lee, imágenes incluidas, va a donde ese agente envíe sus datos.

**¿Puede una review hacer que mi agente haga otra cosa?** Las instrucciones dicen que una review solo pide cambios en los modelos. Eso ayuda, pero lo que de verdad limita a un agente son los permisos que le das.

**¿Es seguro abrir la carpeta de otra persona?** La ventana no puede usar la red ni iniciar programas, así que puedes mirar los modelos. Antes de conectar un agente, revisa dos sitios, porque su texto le llega: `choices` en `asset-review.json` y cualquier review que ya esté en `.asset-review/inbox`.
