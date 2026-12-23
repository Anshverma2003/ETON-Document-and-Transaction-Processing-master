import express from "express";
import type { Application } from "express";
import { createChatRouter } from "./api/routes/chatRoutes";
import type { Mediator } from "./application/mediator/mediator";
import { AppConstants } from "./utilities/appConstants";

export function createApp(mediator: Mediator): Application {
  const app = express();

  app.use(express.json());

  app.get(AppConstants.ROUTES.HEALTH, (_req, res) => {
    res.json({ status: "healthy", timestamp: new Date().toISOString() });
  });

  app.use(AppConstants.ROUTES.API, createChatRouter(mediator));

  return app;
}
