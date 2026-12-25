# Pliegue

MOBA 3v3 para navegador. Lee `docs/plan.md` (diseño y fases) y `docs/red.md` (red) antes de cambios grandes.

- Interfaz, documentación, comentarios y mensajes de commit en español; identificadores del código en inglés.
- Rendimiento antes que estética. Objetivos en `docs/plan.md`; compruébalos con `pnpm carga`.
- `packages/sim` no importa nada de red, gráficos ni Node. Su código se ejecuta igual en cliente y servidor: nada de `Math.random`, relojes ni trigonometría en el movimiento y las rutas.
- El servidor decide. Todo mensaje del cliente se valida en `packages/protocol`.
- En el bucle de dibujo no se crean objetos por fotograma. Las figuras se generan una vez en `render/shapes.ts`.
- Antes de subir cambios: `pnpm check`.
