import { Router } from "express";
import { ChatController } from "../controllers/chatController";
import type { Mediator } from "../../application/mediator/mediator";
import { AppConstants } from "../../utilities/appConstants";

export function createChatRouter(mediator: Mediator): Router {
  const router = Router();
  const controller = new ChatController(mediator);

  router.post(AppConstants.ROUTES.CHAT, controller.chat.bind(controller));

  return router;
}
