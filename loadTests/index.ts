import { config } from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { LoadTest } from "./LoadTest.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

config();

async function main() {
    const requiredEnvVars = [
        "TENANT_ID",
        "CLIENT_ID",
        "CLIENT_SECRET",
        "HOSTNAME",
        "SITE_NAMES",
        "AZURE_SERVICE_BUS_CONNECTION_STRING",
        "DOCUMENT_QUEUE_NAME",
    ];

    const missingVars = requiredEnvVars.filter((v) => !process.env[v]);
    if (missingVars.length > 0) {
        console.error(`Missing required environment variables: ${missingVars.join(", ")}`);
        console.error("Please create a .env file based on .env.template");
        process.exit(1);
    }

    const mockFilesDir = path.join(__dirname, "..", "mock-files");
    const siteNames = process.env.SITE_NAMES!.split(",").map((s) => s.trim());

    try {
        const result = await LoadTest.runWebhookLoadTest({
            tenantId: process.env.TENANT_ID!,
            clientId: process.env.CLIENT_ID!,
            clientSecret: process.env.CLIENT_SECRET!,
            hostname: process.env.HOSTNAME!,
            siteNames,
            serviceBusConnectionString: process.env.AZURE_SERVICE_BUS_CONNECTION_STRING!,
            queueName: process.env.DOCUMENT_QUEUE_NAME!,
            mockFilesDir,
            peekDelayMs: 10000,
        });

        process.exit(result.passed ? 0 : 1);
    } catch (error) {
        console.error("Load test failed with error:", error);
        process.exit(1);
    }
}

main();
