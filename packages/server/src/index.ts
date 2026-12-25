import { createGameServer } from "./app.ts";

const port = Number(process.env.PORT ?? 2567);
await createGameServer().listen(port);
console.log(`Pliegue escuchando en http://localhost:${port}`);
