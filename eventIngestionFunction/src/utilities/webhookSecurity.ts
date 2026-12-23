import { createHmac } from "crypto";
import { AppConstants } from "./appConstants";
import { ErrorMessages } from "./errorMessages";

export function generateClientState(tenantId: string): string {
  const masterSecret = process.env[AppConstants.ENV.WEBHOOK_MASTER_SECRET];
  if (!masterSecret) {
    throw new Error(ErrorMessages.CONFIG.WEBHOOK_MASTER_SECRET_NOT_CONFIGURED);
  }
  return createHmac("sha256", masterSecret).update(tenantId).digest("hex");
}

export function validateClientState(tenantId: string, receivedClientState: string): boolean {
  try {
    return receivedClientState === generateClientState(tenantId);
  } catch {
    return false;
  }
}
