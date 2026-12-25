# Jugar por internet

Un solo proceso sirve la página y las partidas, en un solo puerto.

## Desde tu ordenador, para una tarde

Sirve para jugar sin contratar nada. Tu ordenador hace de servidor mientras dure la partida.

1. `pnpm install`, `pnpm build` y `pnpm start`.
2. En otra terminal, abre un túnel hacia el puerto 2567. Por ejemplo, con [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/): `cloudflared tunnel --url http://localhost:2567`.
3. Entra en la dirección que muestra y comparte el enlace de la sala.

El túnel añade algo de latencia, y la dirección cambia cada vez. Cualquiera que tenga la dirección puede entrar.

## En un alojamiento

El `Dockerfile` construye la imagen completa:

```bash
docker build -t pliegue .
```

```bash
docker run -p 2567:2567 pliegue
```

Lo que tiene que ofrecer el alojamiento:

- **Un centro de datos cerca de los jugadores.** Es lo que más influye en el lag.
- **WebSocket y HTTPS.**
- **Una sola instancia siempre encendida.** Las partidas viven en memoria: con varias instancias, los amigos podrían acabar en procesos distintos, y si se apaga o se actualiza se pierden las partidas en curso.
- 512 MB de memoria son suficientes. La CPU importa más que la memoria, y conviene que no sea compartida.

| Variable | Uso | Valor inicial |
|---|---|---|
| `PORT` | Puerto en el que escucha | 2567 |
| `MAX_SALAS` | Partidas a la vez | 20 |

`/salud` responde `{"ok":true}` cuando el servidor está listo.
