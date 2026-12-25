# Pliegue

MOBA 3v3 de papel y tinta para navegador. Dos clanes de origami, Índigo y Bermellón, se disputan un escritorio gigante.

**Estado: fase 1.** Se pueden jugar partidas completas de hasta 3 contra 3 en una calle, con dos campeones (Dardo y Grapa), súbditos, torres y niebla de guerra. El [plan completo](docs/plan.md) explica lo que viene después.

## Empezar

Necesitas Node 22 o posterior y [pnpm](https://pnpm.io/installation).

```bash
pnpm install
```

```bash
pnpm dev
```

Abre http://localhost:5173, entra en la sala y copia el enlace en otra ventana. Elegid campeón y pulsad **Empezar partida**. Gana quien derribe el Gran Sello del rival; antes hay que tirar sus dos tinteros, en orden.

| Control | Acción |
|---|---|
| Clic derecho | Moverse, o atacar si hay un enemigo bajo el cursor |
| `Q` `W` `E` `R` | Habilidades, hacia el cursor |
| `A` | Atacar al enemigo más cercano al cursor |
| `S` | Parar |

Los amigos que estén en tu misma red pueden entrar cambiando `localhost` por la IP de tu ordenador. Jugar por internet requiere desplegar el servidor, que forma parte de la fase 2.

### Probar con una red lenta

Con `pnpm dev` en marcha, ejecuta en otra terminal:

```bash
pnpm dev:lag
```

Añade `&puerto=2568` a la dirección del juego. Esa ventana tendrá 100 ms de latencia y llegadas irregulares.

### Como en producción

Un solo proceso sirve el juego y las partidas en el puerto 2567 (o el de la variable `PORT`):

```bash
pnpm build
```

```bash
pnpm start
```

## Comprobaciones

| Orden | Qué hace |
|---|---|
| `pnpm test` | Reglas, combate, predicción, interpolación, niebla y salas |
| `pnpm e2e` | Dos navegadores en la misma sala con 100 ms de latencia (requiere `pnpm build`) |
| `pnpm carga` | Red y CPU con 6 campeones y 54 súbditos peleando a la vez |
| `pnpm check` | Tipos, pruebas, compilación y navegadores |

La primera vez, `pnpm e2e` necesita `pnpm exec playwright install chromium`.

## Estructura

| Carpeta | Contenido |
|---|---|
| `packages/sim` | Reglas del juego: mapa, movimiento, combate y campeones. Sin red ni gráficos |
| `packages/protocol` | Estado sincronizado y mensajes entre cliente y servidor |
| `packages/server` | Salas y bucle de la partida (Colyseus) |
| `packages/client` | Dibujo (PixiJS), interfaz (Preact), predicción e interpolación |
| `tools` | Simulador de red lenta |

[docs/red.md](docs/red.md) explica cómo funciona la red.
