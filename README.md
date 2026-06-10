# Sheriff vs Fantasmas

Juego de laberinto arcade multijugador para publicar en GitHub Pages.

## Idea corregida

- El jugador Sheriff crea una sala y controla al personaje diferente con **WASD**.
- El Sheriff come fantasmas con la tecla **E** cuando está cerca.
- El jugador Fantasma entra desde otro dispositivo usando el código de sala.
- Hay 5 fantasmas en total: 1 fantasma real y 4 bots.
- Todos los fantasmas tienen el mismo aspecto para el Sheriff.
- Cada fantasma tiene 3 vidas. Cada vez que el Sheriff lo come, pierde 1 vida. Al llegar a 0, queda eliminado.
- Los fantasmas pueden comer puntos especiales del mapa para obtener habilidades.
- Como GitHub Pages no ejecuta servidor backend, el multijugador se conecta con PeerJS mediante conexión P2P.

## Archivos

- `index.html`: estructura principal.
- `style.css`: diseño visual.
- `game.js`: lógica del juego, bots, controles, habilidades y conexión multijugador.

## Cómo jugar localmente

Puedes abrir `index.html` directamente en el navegador para revisar el juego. Para probar el modo de dos dispositivos, es mejor publicarlo en GitHub Pages o levantar un servidor local.

## Cómo publicar en GitHub Pages

1. Crea un repositorio nuevo en GitHub.
2. Sube `index.html`, `style.css`, `game.js` y este `README.md` a la raíz del repositorio.
3. En GitHub, entra a **Settings > Pages**.
4. En **Build and deployment**, selecciona **Deploy from a branch**.
5. Selecciona la rama `main` y la carpeta `/root`.
6. Guarda los cambios y abre el enlace que GitHub Pages genere.

## Cómo entrar desde dos dispositivos

1. En el primer dispositivo, abre el juego y presiona **Crear sala como Sheriff**.
2. Copia el código de sala que aparece.
3. En el segundo dispositivo, abre el mismo enlace de GitHub Pages.
4. Pega el código y presiona **Entrar como Fantasma**.
5. El Sheriff juega con **WASD + E**.
6. El fantasma usa el control táctil. También puede usar WASD o flechas si está en computadora.

## Nota técnica

Este juego usa PeerJS desde CDN. Si la red de la escuela bloquea conexiones P2P, el modo online puede no conectarse. En ese caso, el modo demo local seguirá funcionando.
