import { ApiConstants } from "./apiConstants";
import { AppConstants } from "./appConstants";

interface AzureAdTokenResponse {
  access_token: string;
}

interface GraphSite {
  id: string;
}

interface GraphDrive {
  id: string;
}

export async function getSharePointAccessToken(tenantId: string): Promise<string> {
  const clientId = process.env[AppConstants.ENV.SHAREPOINT_CLIENT_ID];
  const clientSecret = process.env[AppConstants.ENV.SHAREPOINT_CLIENT_SECRET];

  if (!clientId || !clientSecret) {
    throw new Error("Missing SharePoint credentials: SHAREPOINT_CLIENT_ID and SHAREPOINT_CLIENT_SECRET must be set.");
  }

  const res = await fetch(
    `${ApiConstants.AAD.BASE}/${tenantId}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
        scope: ApiConstants.GRAPH.DEFAULT_SCOPE,
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`Failed to acquire Azure AD token: ${res.status} ${res.statusText}`);
  }

  const token = await res.json() as AzureAdTokenResponse;
  return token.access_token;
}

export async function getSharePointSiteId(siteUrl: string, accessToken: string): Promise<string> {
  const url = new URL(siteUrl);
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${url.hostname}:${url.pathname}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!res.ok) {
    throw new Error(`Failed to resolve site "${siteUrl}": ${res.status} ${res.statusText}`);
  }

  const site = await res.json() as GraphSite;
  return site.id;
}

export async function getSharePointDriveId(siteId: string, accessToken: string): Promise<string> {
  const res = await fetch(
    `${ApiConstants.GRAPH.BASE}/sites/${siteId}/drive`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!res.ok) {
    throw new Error(`Failed to get drive: ${res.status} ${res.statusText}`);
  }

  const drive = await res.json() as GraphDrive;
  return drive.id;
}
