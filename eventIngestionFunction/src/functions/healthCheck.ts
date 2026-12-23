import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";

async function healthCheck(
  _request: HttpRequest,
  _context: InvocationContext
): Promise<HttpResponseInit> {
  return {
    status: 200,
    jsonBody: { status: "healthy", timestamp: new Date().toISOString() },
  };
}

app.http("healthCheck", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "health",
  handler: healthCheck,
});
