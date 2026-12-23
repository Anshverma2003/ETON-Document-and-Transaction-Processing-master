import { AppConstants } from "../utilities/appConstants.js";

export function buildPostHeaders(functionKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    [AppConstants.HTTP.CONTENT_TYPE_HEADER]: AppConstants.HTTP.CONTENT_TYPE_JSON,
  };
  if (functionKey) {
    headers[AppConstants.HTTP.FUNCTIONS_KEY_HEADER] = functionKey;
  }
  return headers;
}

export function buildGetHeaders(functionKey?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (functionKey) {
    headers[AppConstants.HTTP.FUNCTIONS_KEY_HEADER] = functionKey;
  }
  return headers;
}
