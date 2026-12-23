# ETON Webhook Load Tests

Load testing framework for SharePoint webhook receiver and Service Bus processing pipeline using real SharePoint file uploads.

## Purpose

Validates the complete end-to-end flow:
1. File upload to SharePoint Documents library
2. SharePoint webhook fires automatically
3. `SharePointWebhookReceiver` Azure Function processes webhook
4. Document processing messages are enqueued to Service Bus

## Test Flow

1. Authenticates with Microsoft Graph API using service principal
2. Resolves multiple SharePoint sites (TestSite1-5) and their Documents drives
3. **Uploads files in parallel** from `mock-files/` directory across sites (random distribution)
4. **Continuously monitors** Service Bus queue until **all files are found OR 5 minutes max**
5. Tracks maximum number of matching files seen in the queue during monitoring
6. Performs final queue peek to check remaining messages
7. **Generates Excel report** with detailed status for each document
8. Reports pass/fail status based on max matched messages count
9. **Cleanup**: Deletes all uploaded files from SharePoint (runs even if test fails)

## Setup

1. Copy `.env.template` to `.env`:
   ```bash
   cp .env.template .env
   ```

2. Update `.env` with your configuration:
   - `TENANT_ID`: Azure tenant GUID
   - `CLIENT_ID`: App registration client ID (with Sites.ReadWrite.All permissions)
   - `CLIENT_SECRET`: App registration client secret
   - `HOSTNAME`: SharePoint hostname (e.g., `yourcompany.sharepoint.com`)
   - `SITE_NAMES`: Comma-separated list of site names (e.g., `TestSite1,TestSite2,TestSite3`)
   - `AZURE_SERVICE_BUS_CONNECTION_STRING`: Service Bus connection string
   - `DOCUMENT_QUEUE_NAME`: Target queue name (default: `document-processing-queue`)

3. Create `mock-files/` directory and add test files:
   ```bash
   mkdir mock-files
   # Add 100 .txt or .pdf files for testing
   ```

4. Install dependencies:
   ```bash
   npm install
   ```

## Running the Test

Build and run:
```bash
npm run dev
```

Or build and run separately:
```bash
npm run build
npm run test
```

## Expected Output

```
Authenticating with Microsoft Graph...
Resolving 5 SharePoint sites...
  TestSite1 ready
  TestSite2 ready
  TestSite3 ready
  TestSite4 ready
  TestSite5 ready

Uploading 100 files across 5 sites in parallel...
  Completed: 100/100

Distribution:
  TestSite1: 23 file(s)
  TestSite2: 18 file(s)
  TestSite3: 21 file(s)
  TestSite4: 19 file(s)
  TestSite5: 19 file(s)

Monitoring queue (max 300s or until all 100 files found)...
  Found: 100/100
  All files found in 12.3s!
Final queue peek...

Excel report generated: load-test-report-1719324567890.xlsx

--- Load Test Results ---
Total Files: 100
Uploaded Successfully: 100
Upload Failed: 0
Messages in Queue (final peek): 12
Matched Messages (final peek): 12
Max Matched Messages (during monitoring): 100
Duration: 15234ms
Status: PASSED

Cleaning up 100 uploaded files...
  Cleanup: 100/100
  Deleted: 100, Failed: 0
```

## Exit Codes

- `0`: Test passed (all files enqueued)
- `1`: Test failed (missing messages or errors)

## Prerequisites

- SharePoint sites must exist and have webhooks registered
- Azure Function app must be running (locally or deployed)
- App registration must have `Sites.ReadWrite.All` Graph API permissions
- Service principal must have access to the SharePoint sites

## Notes

- Files are uploaded **in parallel** for faster execution
- **Smart monitoring**: Queue is polled every second and stops when:
  - All uploaded files are found in the queue, OR
  - 5 minutes maximum elapsed
- Live progress shows files found: `Found: 87/100`
- Test uses peek operations (non-destructive) - messages remain in the queue
- Real SharePoint webhooks trigger asynchronously
- Files are distributed randomly across all configured sites
- **Excel report** is generated after each run with document ID, file name, site URL, upload status, and enqueued status
- Failed uploads and missing queue entries are highlighted in red in the Excel report
- **Cleanup is guaranteed**: All uploaded files are deleted after test completion, even if test fails or throws errors

## Excel Report

Each test run generates an Excel report (`load-test-report-{timestamp}.xlsx`) with:

| Column | Description |
|--------|-------------|
| Document ID | Unique identifier: `{siteName}-{fileName}-{timestamp}` |
| File Name | Name of the uploaded file |
| Site URL | SharePoint site where file was uploaded |
| Upload Status | `success` or `failed` |
| Enqueued Status | `found` (seen in queue) or `not_found` |
| Timestamp | ISO timestamp of upload attempt |

Failed uploads and files not found in queue are highlighted in red.
