# Pliegue

MOBA 3v3 para navegador. Lee `docs/plan.md` (diseño y fases) y `docs/red.md` (red) antes de cambios grandes.

- Interfaz, documentación, comentarios y mensajes de commit en español; identificadores del código en inglés.
- Rendimiento antes que estética. Objetivos en `docs/plan.md`; compruébalos con `pnpm carga`.
- `packages/sim` no importa nada de red, gráficos ni Node. Su código se ejecuta igual en cliente y servidor: nada de `Math.random`, relojes ni trigonometría en el movimiento y las rutas.
- El servidor decide. Todo mensaje del cliente se valida en `packages/protocol`.
- Los campeones son datos en `packages/sim/src/champions.ts`. El índice en la lista viaja por la red: los nuevos van al final, con su figura en la misma posición de `render/shapes.ts`.
- Nada que un equipo no vea puede salir hacia él: pasa por `packages/server/src/broadcast.ts`.
- En el bucle de dibujo no se crean objetos por fotograma. Las figuras se generan una vez en `render/shapes.ts`.
- Antes de subir cambios: `pnpm check`.
