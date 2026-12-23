import { ServiceBusClient, ServiceBusReceiver } from "@azure/service-bus";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import ExcelJS from "exceljs";
import type { DocumentProcessingMessage, LoadTestResult, SiteInfo, UploadedFileInfo, DocumentStatus } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export class LoadTest {
    private static async getAccessToken(
        tenantId: string,
        clientId: string,
        clientSecret: string
    ): Promise<string> {
        const response = await fetch(
            `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
            {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({
                    grant_type: "client_credentials",
                    client_id: clientId,
                    client_secret: clientSecret,
                    scope: "https://graph.microsoft.com/.default",
                }).toString(),
            }
        );

        const data = (await response.json()) as any;
        if (!data.access_token) {
            throw new Error(`Token request failed: ${JSON.stringify(data)}`);
        }
        return data.access_token;
    }

    private static async getSiteId(
        token: string,
        hostname: string,
        siteName: string
    ): Promise<string> {
        const response = await fetch(
            `https://graph.microsoft.com/v1.0/sites/${hostname}:/sites/${siteName}`,
            { headers: { Authorization: `Bearer ${token}` } }
        );

        const data = (await response.json()) as any;
        if (!data.id) {
            throw new Error(`Could not get site ID for ${siteName}: ${JSON.stringify(data)}`);
        }
        return data.id;
    }

    private static async getDriveId(token: string, siteId: string): Promise<string> {
        const response = await fetch(
            `https://graph.microsoft.com/v1.0/sites/${siteId}/drives`,
            { headers: { Authorization: `Bearer ${token}` } }
        );

        const data = (await response.json()) as any;
        const drive = (data.value as any[])?.find((d) => d.name === "Documents");
        if (!drive) {
            throw new Error(`Documents drive not found for site ${siteId}`);
        }
        return drive.id;
    }

    private static async uploadFile(
        token: string,
        siteId: string,
        driveId: string,
        fileName: string,
        content: Buffer
    ): Promise<void> {
        const response = await fetch(
            `https://graph.microsoft.com/v1.0/sites/${siteId}/drives/${driveId}/root:/Upload/${fileName}:/content`,
            {
                method: "PUT",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "text/plain",
                },
                body: content,
            }
        );

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Upload failed for ${fileName}: ${error}`);
        }
    }

    private static async deleteFile(
        token: string,
        siteId: string,
        driveId: string,
        fileName: string
    ): Promise<void> {
        const response = await fetch(
            `https://graph.microsoft.com/v1.0/sites/${siteId}/drives/${driveId}/root:/Upload/${fileName}`,
            {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
            }
        );

        if (!response.ok && response.status !== 404) {
            const error = await response.text();
            throw new Error(`Delete failed for ${fileName}: ${error}`);
        }
    }

    private static async cleanupFiles(
        token: string,
        uploadedFiles: UploadedFileInfo[]
    ): Promise<void> {
        if (uploadedFiles.length === 0) {
            return;
        }

        console.log(`\nCleaning up ${uploadedFiles.length} uploaded files...`);
        let deleted = 0;
        let failed = 0;

        for (const file of uploadedFiles) {
            try {
                await this.deleteFile(token, file.siteId, file.driveId, file.fileName);
                deleted++;
                process.stdout.write(`\r  Cleanup: ${deleted + failed}/${uploadedFiles.length}`);
            } catch (error) {
                failed++;
                process.stdout.write(`\r  Cleanup: ${deleted + failed}/${uploadedFiles.length}`);
            }
        }

        console.log(`\n  Deleted: ${deleted}, Failed: ${failed}`);
    }

    private static async peekQueueMessages(
        connectionString: string,
        queueName: string,
        maxMessages: number = 100
    ): Promise<DocumentProcessingMessage[]> {
        const client = new ServiceBusClient(connectionString);
        const receiver: ServiceBusReceiver = client.createReceiver(queueName, {
            receiveMode: "peekLock",
        });

        try {
            const peekedMessages = await receiver.peekMessages(maxMessages);
            return peekedMessages.map((msg) => msg.body as DocumentProcessingMessage);
        } finally {
            await receiver.close();
            await client.close();
        }
    }

    private static async monitorQueue(
        connectionString: string,
        queueName: string,
        uploadedFileNames: Set<string>,
        expectedFileCount: number,
        maxDurationMs: number = 300000
    ): Promise<Set<string>> {
        const seenFiles = new Set<string>();
        const startTime = Date.now();
        const intervalMs = 1000;
        let lastLoggedCount = 0;

        console.log(`Monitoring queue (max ${maxDurationMs / 1000}s or until all ${expectedFileCount} files found)...`);

        while (Date.now() - startTime < maxDurationMs) {
            try {
                const messages = await this.peekQueueMessages(connectionString, queueName, 200);
                for (const msg of messages) {
                    if (msg.fileName && uploadedFileNames.has(msg.fileName)) {
                        seenFiles.add(msg.fileName);
                    }
                }

                if (seenFiles.size !== lastLoggedCount) {
                    process.stdout.write(`\r  Found: ${seenFiles.size}/${expectedFileCount}`);
                    lastLoggedCount = seenFiles.size;
                }

                if (seenFiles.size === expectedFileCount) {
                    const elapsedSeconds = ((Date.now() - startTime) / 1000).toFixed(1);
                    console.log(`\n  All files found in ${elapsedSeconds}s!`);
                    break;
                }
            } catch (error) {
                console.error(`\n  Queue monitoring error: ${error}`);
            }
            await new Promise((resolve) => setTimeout(resolve, intervalMs));
        }

        if (seenFiles.size < expectedFileCount) {
            const elapsedSeconds = ((Date.now() - startTime) / 1000).toFixed(1);
            console.log(`\n  Monitoring ended after ${elapsedSeconds}s (${seenFiles.size}/${expectedFileCount} found)`);
        }

        return seenFiles;
    }

    private static async generateExcelReport(
        documentStatuses: DocumentStatus[],
        outputPath: string
    ): Promise<void> {
        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet("Load Test Results");

        worksheet.columns = [
            { header: "Document ID", key: "documentId", width: 40 },
            { header: "File Name", key: "fileName", width: 30 },
            { header: "Site URL", key: "siteUrl", width: 50 },
            { header: "Upload Status", key: "uploadStatus", width: 15 },
            { header: "Enqueued Status", key: "enqueuedStatus", width: 15 },
            { header: "Timestamp", key: "timestamp", width: 25 },
        ];

        worksheet.getRow(1).font = { bold: true };
        worksheet.getRow(1).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFD3D3D3" },
        };

        documentStatuses.forEach((status) => {
            const row = worksheet.addRow(status);

            if (status.uploadStatus === "failed") {
                row.getCell("uploadStatus").fill = {
                    type: "pattern",
                    pattern: "solid",
                    fgColor: { argb: "FFFFCCCC" },
                };
            }

            if (status.enqueuedStatus === "not_found") {
                row.getCell("enqueuedStatus").fill = {
                    type: "pattern",
                    pattern: "solid",
                    fgColor: { argb: "FFFFCCCC" },
                };
            }
        });

        await workbook.xlsx.writeFile(outputPath);
    }

    static async runWebhookLoadTest(config: {
        tenantId: string;
        clientId: string;
        clientSecret: string;
        hostname: string;
        siteNames: string[];
        serviceBusConnectionString: string;
        queueName: string;
        mockFilesDir: string;
        peekDelayMs?: number;
    }): Promise<LoadTestResult> {
        const peekDelayMs = config.peekDelayMs || 10000;
        const startTime = Date.now();

        console.log("Authenticating with Microsoft Graph...");
        const token = await this.getAccessToken(
            config.tenantId,
            config.clientId,
            config.clientSecret
        );

        console.log(`Resolving ${config.siteNames.length} SharePoint sites...`);
        const sites: SiteInfo[] = await Promise.all(
            config.siteNames.map(async (name) => {
                const siteId = await this.getSiteId(token, config.hostname, name);
                const driveId = await this.getDriveId(token, siteId);
                console.log(`  ${name} ready`);
                return { name, siteId, driveId };
            })
        );

        const files = fs.readdirSync(config.mockFilesDir);
        if (files.length === 0) {
            throw new Error(`No files found in ${config.mockFilesDir}`);
        }

        console.log(`\nUploading ${files.length} files across ${sites.length} sites in parallel...`);
        const distribution: Record<string, number> = {};
        const uploadedFiles: UploadedFileInfo[] = [];
        const documentStatuses: DocumentStatus[] = [];
        const uploadedFileNames = new Set<string>();

        try {
            const uploadPromises = files.map(async (file) => {
                const site = sites[Math.floor(Math.random() * sites.length)];
                const content = fs.readFileSync(path.join(config.mockFilesDir, file));
                const documentId = `${site.name}-${file}-${Date.now()}`;
                const siteUrl = `https://${config.hostname}/sites/${site.name}`;

                try {
                    await this.uploadFile(token, site.siteId, site.driveId, file, content);
                    distribution[site.name] = (distribution[site.name] ?? 0) + 1;
                    uploadedFiles.push({
                        fileName: file,
                        siteId: site.siteId,
                        driveId: site.driveId,
                    });
                    uploadedFileNames.add(file);
                    documentStatuses.push({
                        documentId,
                        fileName: file,
                        siteUrl,
                        uploadStatus: "success",
                        enqueuedStatus: "not_found",
                        timestamp: new Date().toISOString(),
                    });
                    return true;
                } catch (error) {
                    documentStatuses.push({
                        documentId,
                        fileName: file,
                        siteUrl,
                        uploadStatus: "failed",
                        enqueuedStatus: "not_found",
                        timestamp: new Date().toISOString(),
                    });
                    console.error(`\n  Failed to upload ${file}: ${error}`);
                    return false;
                }
            });

            const monitoringPromise = this.monitorQueue(
                config.serviceBusConnectionString,
                config.queueName,
                uploadedFileNames,
                files.length,
                300000
            );

            const uploadResults = await Promise.all(uploadPromises);
            const successCount = uploadResults.filter((r) => r).length;
            console.log(`\n  Completed: ${successCount}/${files.length}`);

            console.log("\nDistribution:");
            for (const [site, count] of Object.entries(distribution).sort()) {
                console.log(`  ${site}: ${count} file(s)`);
            }

            const seenFiles = await monitoringPromise;

            documentStatuses.forEach((status) => {
                if (seenFiles.has(status.fileName)) {
                    status.enqueuedStatus = "found";
                }
            });

            console.log("\nFinal queue peek...");
            const messages = await this.peekQueueMessages(
                config.serviceBusConnectionString,
                config.queueName,
                uploadedFiles.length
            );

            const finalMatchedMessages = messages.filter((msg) =>
                uploadedFiles.some((file) => msg.fileName === file.fileName)
            ).length;

            const maxMatchedMessages = seenFiles.size;

            const durationMs = Date.now() - startTime;
            const passed = maxMatchedMessages === uploadedFiles.length;

            const result: LoadTestResult = {
                totalRequests: uploadedFiles.length,
                successfulRequests: uploadedFiles.length,
                failedRequests: files.length - uploadedFiles.length,
                messagesInQueue: messages.length,
                matchedMessages: finalMatchedMessages,
                maxMatchedMessages,
                durationMs,
                passed,
                documentStatuses,
            };

            const reportPath = path.join(__dirname, "..", `load-test-report-${Date.now()}.xlsx`);
            await this.generateExcelReport(documentStatuses, reportPath);
            console.log(`\nExcel report generated: ${path.basename(reportPath)}`);

            console.log("\n--- Load Test Results ---");
            console.log(`Total Files: ${result.totalRequests}`);
            console.log(`Uploaded Successfully: ${result.successfulRequests}`);
            console.log(`Upload Failed: ${result.failedRequests}`);
            console.log(`Messages in Queue (final peek): ${result.messagesInQueue}`);
            console.log(`Matched Messages (final peek): ${result.matchedMessages}`);
            console.log(`Max Matched Messages (during monitoring): ${result.maxMatchedMessages}`);
            console.log(`Duration: ${result.durationMs}ms`);
            console.log(`Status: ${result.passed ? "PASSED" : "FAILED"}`);

            return result;
        } finally {
            await this.cleanupFiles(token, uploadedFiles);
        }
    }
}
