import { TableClient, TableEntity } from "@azure/data-tables";
import { AppConstants } from "../utilities/appConstants";
import { ErrorMessages } from "../utilities/errorMessages";
import type { IDeltaTokenService } from "./interfaces/iDeltaTokenService";

interface DeltaTokenEntity extends TableEntity {
  deltaLink: string;
}

export class DeltaTokenService implements IDeltaTokenService {
  private async getClient(): Promise<TableClient> {
    const connectionString = process.env[AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING];
    if (!connectionString) {
      throw new Error(ErrorMessages.CONFIG.AZURE_STORAGE_CONNECTION_STRING_NOT_CONFIGURED);
    }
    const client = TableClient.fromConnectionString(
      connectionString,
      AppConstants.TABLE_STORAGE.DELTA_TOKEN_TABLE
    );
    await client.createTable();  
    return client;
  }

  // RowKey: encoded siteUrl__encoded resource
  private buildRowKey(siteUrl: string, resource: string): string {
    return `${encodeURIComponent(siteUrl)}__${encodeURIComponent(resource)}`;
  }

  async getToken(tenantId: string, siteUrl: string, resource: string): Promise<string | null> {
    const client = await this.getClient();
    const rowKey = this.buildRowKey(siteUrl, resource);

    try {
      const entity = await client.getEntity<DeltaTokenEntity>(tenantId, rowKey);
      return entity.deltaLink ?? null;
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes("ResourceNotFound")) {
        return null;
      }
      throw err;
    }
  }

  async saveToken(tenantId: string, siteUrl: string, resource: string, deltaLink: string): Promise<void> {
    const client = await this.getClient();
    const rowKey = this.buildRowKey(siteUrl, resource);

    const entity: DeltaTokenEntity = {
      partitionKey: tenantId,
      rowKey,
      deltaLink,
    };

    await client.upsertEntity(entity, "Replace");
  }
}