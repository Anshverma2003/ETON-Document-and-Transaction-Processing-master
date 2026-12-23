import { SecretClient } from "@azure/keyvault-secrets";
import { DefaultAzureCredential } from "@azure/identity";
import { AppConstants } from "../utilities/appConstants";
import { ErrorMessages } from "../utilities/errorMessages";

let secretClient: SecretClient | null = null;

function getSecretClient(): SecretClient {
  if (secretClient) return secretClient;

  const vaultUrl = process.env[AppConstants.ENV.KEY_VAULT_URL];
  if (!vaultUrl) {
    throw new Error(ErrorMessages.CONFIG.KEY_VAULT_URL_NOT_SET);
  }

  const uamiClientId = process.env["UAMI_CLIENT_ID"];
  const credential = new DefaultAzureCredential(
    uamiClientId ? { managedIdentityClientId: uamiClientId } : undefined
  );

  secretClient = new SecretClient(vaultUrl, credential);
  return secretClient;
}

export async function getTenantCredentials(
  tenantId: string
): Promise<{ username: string; password: string }> {
  const client = getSecretClient();

  const [usernameSecret, passwordSecret] = await Promise.all([
    client.getSecret(`${tenantId}-username`),
    client.getSecret(`${tenantId}-password`),
  ]);

  const username = usernameSecret.value;
  const password = passwordSecret.value;

  if (!username || !password) {
    throw new Error(
      `Tenant credentials missing or empty in Key Vault for tenant "${tenantId}".`
    );
  }

  return { username, password };
}
