# Cómo funciona la red

El servidor decide todo. Simula 30 pasos por segundo y, al terminar cada uno, envía a cada jugador solo lo que ha cambiado.

## Tu personaje: predicción

1. Al hacer clic, el cliente numera la orden, la envía y la aplica en ese mismo instante con el código de `packages/sim`, el mismo que usa el servidor.
2. El servidor la aplica en su siguiente tick y publica `ackSeq` (la orden) y `ackTick` (cuándo la aplicó).
3. El cliente calcula cuántos pasos lleva el servidor con esa orden y mira qué posición había predicho él para ese paso.
4. Si coinciden, no hace nada. Si no, vuelve a la posición del servidor, repite los pasos posteriores y reparte la diferencia visible en unas décimas de segundo.

Mientras una orden nueva va de camino, el servidor sigue informando de la anterior. Esos datos no se comparan: no hay nada equivalente hasta que confirme la nueva.

Las diferencias aparecen sobre todo al cambiar de dirección, cuando la red irregular hace que la orden llegue un paso antes o después.

Colyseus trae su propia predicción, pero necesita que el cliente envíe una entrada en cada tick. En un juego de clic para mover basta con enviar las órdenes, así que `packages/client/src/net/predictor.ts` hace lo justo para eso.

**Regla para no romperla:** el código de `sim` tiene que dar el mismo resultado en todos los navegadores. En el movimiento y las rutas se pueden usar sumas, restas, multiplicaciones, divisiones y `Math.sqrt`. No se pueden usar `Math.sin`, `Math.cos`, `Math.atan2`, `Math.hypot`, `Math.random` ni la hora.

## Los demás: interpolación

Se dibujan un poco en el pasado, entre dos posiciones conocidas. Ese retraso se adapta a la red: 50 ms si es estable y hasta 250 ms si los paquetes llegan muy irregulares.

## El bucle del servidor

`packages/server/src/loop.ts` sustituye al de Colyseus. Aquel usa `setInterval(33)` para pasos de 33,33 ms, por lo que cada pocos segundos se saltaría uno.

## Límites conocidos

- Colyseus usa WebSocket, que va sobre TCP: si se pierde un paquete, los siguientes esperan. En redes con muchas pérdidas habrá tirones. Colyseus ofrece WebTransport, que lo evitaría, pero lo marca como experimental y Safari no lo admite.
- Todos los jugadores reciben la posición de todos. La niebla de guerra, en la fase 1, filtrará en el servidor lo que cada equipo no ve.
