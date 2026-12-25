import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { ROOM_NAME } from "@pliegue/protocol";
import compression from "compression";
import express from "express";
import { MatchRoom } from "./MatchRoom.ts";

const CLIENT_DIST = fileURLToPath(new URL("../../client/dist", import.meta.url));

export function createGameServer(): Server {
  const server = new Server({
    greet: false,
    transport: new WebSocketTransport(),
    express: (app) => {
      app.get("/salud", (_req, res) => {
        res.json({ ok: true });
      });
      // En producción, el mismo proceso sirve el juego: un solo puerto que desplegar.
      if (existsSync(CLIENT_DIST)) {
        app.use(compression());
        app.use("/assets", express.static(`${CLIENT_DIST}/assets`, { immutable: true, maxAge: "1y" }));
        app.use(express.static(CLIENT_DIST));
      }
    },
  });
  server.define(ROOM_NAME, MatchRoom).filterBy(["sala"]);
  return server;
}
