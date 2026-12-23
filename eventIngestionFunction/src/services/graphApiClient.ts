import { ApiConstants } from "../utilities/apiConstants";
import { AppConstants } from "../utilities/appConstants";
import { ErrorMessages } from "../utilities/errorMessages";

interface TokenResponse {
  access_token: string;
  expires_in?: number;
}

export interface GraphUsedRangeResponse {
  address?: string;
  values?: unknown[][];
}

export interface GraphDriveItem {
  id: string;
  name: string;
  webUrl?: string;
  "@microsoft.graph.downloadUrl"?: string;
  file?: { mimeType: string };
  deleted?: { state: string };
  parentReference?: { path?: string; name?: string };
}

export interface GraphListItem {
  id: string;
  driveItem?: GraphDriveItem;
}

export interface GraphDeltaResponse {
  value: GraphListItem[];
  "@odata.deltaLink"?: string;
  "@odata.nextLink"?: string;
}

export abstract class BaseGraphApiClient {
  // Resolved once per instance — avoids multiple token fetches within a single service call.
  private tokenPromise: Promise<string> | null = null;

  protected acquireAccessToken(): Promise<string> {
    if (!this.tokenPromise) {
      this.tokenPromise = this.fetchToken();
    }
    return this.tokenPromise;
  }

  protected abstract fetchToken(): Promise<string>;

  async getSiteId(siteUrl: string): Promise<string> {
    const token = await this.acquireAccessToken();
    const normalized = siteUrl.replace(/\/+$/, "");
    const parsed = new URL(normalized);
    const res = await fetch(
      `${ApiConstants.GRAPH.BASE}/sites/${parsed.hostname}:${parsed.pathname}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      throw new Error(`Failed to resolve siteId for "${siteUrl}": ${res.status} ${await res.text()}`);
    }
    return ((await res.json()) as { id: string }).id;
  }

  async getDriveId(siteId: string): Promise<string> {
    const token = await this.acquireAccessToken();
    const res = await fetch(`${ApiConstants.GRAPH.BASE}/sites/${siteId}/drive`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Failed to resolve driveId: ${res.status} ${await res.text()}`);
    }
    return ((await res.json()) as { id: string }).id;
  }
}

export class AppOnlyGraphApiClient extends BaseGraphApiClient {
  constructor(
    private readonly tenantId: string,
    private readonly clientId: string,
    private readonly clientSecret: string
  ) {
    super();
  }

  protected async fetchToken(): Promise<string> {
    const res = await fetch(
      `${ApiConstants.AAD.BASE}/${this.tenantId}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: this.clientId,
          client_secret: this.clientSecret,
          scope: ApiConstants.GRAPH.DEFAULT_SCOPE,
        }),
      }
    );
    if (!res.ok) {
      throw new Error(`Failed to acquire Azure AD token: ${res.status} ${res.statusText}`);
    }
    return ((await res.json()) as TokenResponse).access_token;
  }

  async getSiteId(siteUrl: string): Promise<string> {
    if (!siteUrl.startsWith("http")) {
      const resolvedUrl = await this.resolveFullSiteUrl(siteUrl);
      return super.getSiteId(resolvedUrl);
    }
    return super.getSiteId(siteUrl);
  }

  private async resolveFullSiteUrl(relativePath: string): Promise<string> {
    const token = await this.acquireAccessToken();
    const res = await fetch(`${ApiConstants.GRAPH.BASE}/organization`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Failed to resolve tenant info: ${res.status} ${res.statusText}`);
    }
    const org = (await res.json()) as {
      value: Array<{ verifiedDomains: Array<{ name: string; isDefault: boolean }> }>;
    };
    const domains = org.value[0]?.verifiedDomains ?? [];
    const primaryDomain =
      domains.find((d) => d.isDefault)?.name ??
      domains.find((d) => d.name.endsWith(".onmicrosoft.com"))?.name;
    if (!primaryDomain) {
      throw new Error(ErrorMessages.GRAPH.NO_TENANT_DOMAIN);
    }
    const tenantPrefix = primaryDomain.replace(".onmicrosoft.com", "");
    return `https://${tenantPrefix}.sharepoint.com${relativePath}`;
  }

  async getListDelta(siteId: string, listId: string, deltaUrl?: string): Promise<GraphDeltaResponse> {
    const token = await this.acquireAccessToken();
    const url = deltaUrl ?? `${ApiConstants.GRAPH.BASE}/sites/${siteId}/lists/${listId}/items/delta`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      throw new Error(`Failed to get delta for list "${listId}": ${res.status} ${res.statusText}`);
    }
    return (await res.json()) as GraphDeltaResponse;
  }

  async getListItemWithDriveItem(siteId: string, listId: string, itemId: string): Promise<GraphListItem> {
    const token = await this.acquireAccessToken();
    const res = await fetch(
      `${ApiConstants.GRAPH.BASE}/sites/${siteId}/lists/${listId}/items/${itemId}?$expand=driveItem`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch list item ${itemId}: ${res.status}`);
    }
    return (await res.json()) as GraphListItem;
  }
}

export class DelegatedGraphApiClient extends BaseGraphApiClient {
  constructor(
    private readonly tenantId: string,
    private readonly username: string,
    private readonly password: string
  ) {
    super();
  }

  protected async fetchToken(): Promise<string> {
    const clientId = process.env[AppConstants.ENV.SHAREPOINT_CLIENT_ID];
    const clientSecret = process.env[AppConstants.ENV.SHAREPOINT_CLIENT_SECRET];
    const scope =
      process.env[AppConstants.ENV.GRAPH_DELEGATED_SCOPES] ?? "https://graph.microsoft.com/.default";

    if (!clientId) throw new Error(ErrorMessages.CONFIG.SHAREPOINT_CLIENT_ID_MISSING);

    const form = new URLSearchParams({
      grant_type: "password",
      client_id: clientId,
      username: this.username,
      password: this.password,
      scope,
    });
    if (clientSecret) form.set("client_secret", clientSecret);

    const res = await fetch(
      `${ApiConstants.AAD.BASE}/${this.tenantId}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      }
    );
    if (!res.ok) {
      throw new Error(`Failed to acquire delegated token: ${res.status} ${await res.text()}`);
    }
    return ((await res.json()) as TokenResponse).access_token;
  }

  async getTrackerItemId(siteId: string, driveId: string): Promise<string> {
    const token = await this.acquireAccessToken();
    const fileName =
      process.env[AppConstants.ENV.ACTIVITY_TRACKER_FILE_NAME] ?? "ActivityTracker.xlsx";
    const res = await fetch(
      `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drives/${driveId}/root:/${encodeURIComponent(fileName)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      throw new Error(`Failed to locate ${fileName}: ${res.status} ${await res.text()}`);
    }
    return ((await res.json()) as { id: string }).id;
  }

  async createWorkbookSession(driveId: string, itemId: string): Promise<string> {
    const token = await this.acquireAccessToken();
    const res = await fetch(
      `${ApiConstants.GRAPH.BASE}/drives/${driveId}/items/${itemId}/workbook/createSession`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ persistChanges: true }),
      }
    );
    if (!res.ok) {
      throw new Error(`Failed to create workbook session: ${res.status} ${await res.text()}`);
    }
    return ((await res.json()) as { id: string }).id;
  }

  async closeWorkbookSession(driveId: string, itemId: string, sessionId: string): Promise<void> {
    const token = await this.acquireAccessToken();
    await fetch(
      `${ApiConstants.GRAPH.BASE}/drives/${driveId}/items/${itemId}/workbook/closeSession`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "workbook-session-id": sessionId,
        },
      }
    );
  }

  async getWorksheetId(driveId: string, itemId: string, sessionId: string): Promise<string> {
    const token = await this.acquireAccessToken();
    const res = await fetch(
      `${ApiConstants.GRAPH.BASE}/drives/${driveId}/items/${itemId}/workbook/worksheets?$top=1`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "workbook-session-id": sessionId,
        },
      }
    );
    if (!res.ok) {
      throw new Error(`Failed to list worksheets: ${res.status} ${await res.text()}`);
    }
    const data = (await res.json()) as { value: Array<{ id: string; name: string }> };
    if (!data.value?.length) {
      throw new Error(ErrorMessages.GRAPH.NO_WORKSHEET_FOUND);
    }
    return data.value[0].id;
  }

  async getUsedRange(
    driveId: string,
    itemId: string,
    worksheetId: string,
    sessionId: string
  ): Promise<GraphUsedRangeResponse | null> {
    const token = await this.acquireAccessToken();
    const res = await fetch(
      `${ApiConstants.GRAPH.BASE}/drives/${driveId}/items/${itemId}/workbook/worksheets('${worksheetId}')/usedRange(valuesOnly=true)`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "workbook-session-id": sessionId,
        },
      }
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Failed to read usedRange: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as GraphUsedRangeResponse;
  }

  async writeRow(
    driveId: string,
    itemId: string,
    worksheetId: string,
    rowNumber: number,
    values: (string | number | null)[],
    sessionId: string
  ): Promise<void> {
    const token = await this.acquireAccessToken();
    const address = `A${rowNumber}:U${rowNumber}`;
    const res = await fetch(
      `${ApiConstants.GRAPH.BASE}/drives/${driveId}/items/${itemId}/workbook/worksheets('${worksheetId}')/range(address='${address}')`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "workbook-session-id": sessionId,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ values: [values] }),
      }
    );
    if (!res.ok) {
      throw new Error(`Failed writing ${address}: ${res.status} ${await res.text()}`);
    }
  }
}
