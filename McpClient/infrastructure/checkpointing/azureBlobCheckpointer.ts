import {
  BlobServiceClient,
  StorageSharedKeyCredential,
} from "@azure/storage-blob";
import type { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseCheckpointSaver,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointTuple,
  type ChannelVersions,
  type PendingWrite,
} from "@langchain/langgraph-checkpoint";
import type { ICheckpointer } from "../../application/interface/checkpointerTypes";
import { AppConstants } from "../../utilities/appConstants";

function nsKey(ns: string | undefined): string {
  return ns || AppConstants.BLOB.CHECKPOINT_NS_ROOT;
}

function checkpointBlobName(
  threadId: string,
  ns: string,
  checkpointId: string
): string {
  return `checkpoints/${threadId}/${nsKey(ns)}/${checkpointId}.json`;
}

function latestBlobName(threadId: string, ns: string): string {
  return `checkpoints/${threadId}/${nsKey(ns)}/_latest`;
}

function writesBlobName(
  threadId: string,
  ns: string,
  checkpointId: string,
  taskId: string,
  idx: number
): string {
  return `writes/${threadId}/${nsKey(ns)}/${checkpointId}/${taskId}_${idx}.json`;
}

function writesPrefix(
  threadId: string,
  ns: string,
  checkpointId: string
): string {
  return `writes/${threadId}/${nsKey(ns)}/${checkpointId}/`;
}

function threadPrefix(threadId: string): string {
  return `checkpoints/${threadId}/`;
}

function threadWritesPrefix(threadId: string): string {
  return `writes/${threadId}/`;
}

interface StoredCheckpoint {
  checkpointId: string;
  parentCheckpointId: string | null;
  lastModified: string;
  checkpoint: [string, Uint8Array | string];
  metadata: [string, Uint8Array | string];
}

interface StoredWrite {
  taskId: string;
  idx: number;
  channel: string;
  type: string;
  value: string;
}

export class AzureBlobCheckpointer
  extends BaseCheckpointSaver
  implements ICheckpointer
{
  private readonly container: ReturnType<BlobServiceClient["getContainerClient"]>;

  private constructor(
    container: ReturnType<BlobServiceClient["getContainerClient"]>
  ) {
    super();
    this.container = container;
  }

  static async fromEnv(): Promise<AzureBlobCheckpointer> {
    const connectionString =
      process.env[AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING];
    const accountName =
      process.env[AppConstants.ENV.AZURE_STORAGE_ACCOUNT_NAME];
    const accountKey = process.env[AppConstants.ENV.AZURE_STORAGE_ACCOUNT_KEY];
    const containerName =
      process.env[AppConstants.ENV.AZURE_CHECKPOINT_CONTAINER_NAME];

    if (!containerName) {
      throw new Error(
        `Missing required environment variable: ${AppConstants.ENV.AZURE_CHECKPOINT_CONTAINER_NAME}`
      );
    }

    let client: BlobServiceClient;

    if (connectionString) {
      client = BlobServiceClient.fromConnectionString(connectionString);
    } else if (accountName && accountKey) {
      const credential = new StorageSharedKeyCredential(accountName, accountKey);
      client = new BlobServiceClient(
        `https://${accountName}.blob.core.windows.net`,
        credential
      );
    } else {
      throw new Error(
        `Azure Blob Storage is not configured. Set ${AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING} or both ${AppConstants.ENV.AZURE_STORAGE_ACCOUNT_NAME} and ${AppConstants.ENV.AZURE_STORAGE_ACCOUNT_KEY}.`
      );
    }

    const container = client.getContainerClient(containerName);
    await container.createIfNotExists();

    return new AzureBlobCheckpointer(container);
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const checkpointId = config.configurable?.checkpoint_id as string | undefined;

    if (!threadId) {
      return undefined;
    }

    let resolvedCheckpointId: string;

    if (checkpointId) {
      resolvedCheckpointId = checkpointId;
    } else {
      const latestBlobClient = this.container.getBlockBlobClient(
        latestBlobName(threadId, ns)
      );

      try {
        const buffer = await latestBlobClient.downloadToBuffer();
        resolvedCheckpointId = buffer.toString("utf8").trim();
      } catch {
        return undefined;
      }
    }

    const checkpointBlobClient = this.container.getBlockBlobClient(
      checkpointBlobName(threadId, ns, resolvedCheckpointId)
    );

    let stored: StoredCheckpoint;

    try {
      const buffer = await checkpointBlobClient.downloadToBuffer();
      stored = JSON.parse(buffer.toString("utf8")) as StoredCheckpoint;
    } catch {
      return undefined;
    }

    const checkpoint = (await this.serde.loadsTyped(
      stored.checkpoint[0],
      typeof stored.checkpoint[1] === "string"
        ? Buffer.from(stored.checkpoint[1], "base64")
        : stored.checkpoint[1]
    )) as Checkpoint;

    const metadata = (await this.serde.loadsTyped(
      stored.metadata[0],
      typeof stored.metadata[1] === "string"
        ? Buffer.from(stored.metadata[1], "base64")
        : stored.metadata[1]
    )) as CheckpointMetadata;

    const pendingWrites = await this.loadWrites(
      threadId,
      ns,
      resolvedCheckpointId
    );

    const currentConfig: RunnableConfig = {
      configurable: {
        thread_id: threadId,
        checkpoint_ns: ns,
        checkpoint_id: resolvedCheckpointId,
      },
    };

    const parentConfig: RunnableConfig | undefined = stored.parentCheckpointId
      ? {
          configurable: {
            thread_id: threadId,
            checkpoint_ns: ns,
            checkpoint_id: stored.parentCheckpointId,
          },
        }
      : undefined;

    return {
      config: currentConfig,
      checkpoint,
      metadata,
      parentConfig,
      pendingWrites,
    };
  }

  async *list(
    config: RunnableConfig,
    options?: CheckpointListOptions
  ): AsyncGenerator<CheckpointTuple> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";

    if (!threadId) {
      return;
    }

    const prefix = `checkpoints/${threadId}/${nsKey(ns)}/`;
    const blobNames: string[] = [];

    for await (const blob of this.container.listBlobsFlat({ prefix })) {
      if (!blob.name.endsWith("_latest") && blob.name.endsWith(".json")) {
        blobNames.push(blob.name);
      }
    }

    blobNames.sort((a, b) => b.localeCompare(a));

    let count = 0;

    for (const blobName of blobNames) {
      if (options?.limit !== undefined && count >= options.limit) {
        break;
      }

      const beforeCheckpointId = options?.before?.configurable?.checkpoint_id as
        | string
        | undefined;

      const currentCheckpointId = blobName
        .replace(prefix, "")
        .replace(".json", "");

      if (beforeCheckpointId && currentCheckpointId >= beforeCheckpointId) {
        continue;
      }

      const blobClient = this.container.getBlockBlobClient(blobName);

      try {
        const buffer = await blobClient.downloadToBuffer();
        const stored = JSON.parse(buffer.toString("utf8")) as StoredCheckpoint;

        const checkpoint = (await this.serde.loadsTyped(
          stored.checkpoint[0],
          typeof stored.checkpoint[1] === "string"
            ? Buffer.from(stored.checkpoint[1], "base64")
            : stored.checkpoint[1]
        )) as Checkpoint;

        const metadata = (await this.serde.loadsTyped(
          stored.metadata[0],
          typeof stored.metadata[1] === "string"
            ? Buffer.from(stored.metadata[1], "base64")
            : stored.metadata[1]
        )) as CheckpointMetadata;

        const currentConfig: RunnableConfig = {
          configurable: {
            thread_id: threadId,
            checkpoint_ns: ns,
            checkpoint_id: currentCheckpointId,
          },
        };

        const parentConfig: RunnableConfig | undefined =
          stored.parentCheckpointId
            ? {
                configurable: {
                  thread_id: threadId,
                  checkpoint_ns: ns,
                  checkpoint_id: stored.parentCheckpointId,
                },
              }
            : undefined;

        yield {
          config: currentConfig,
          checkpoint,
          metadata,
          parentConfig,
        };

        count++;
      } catch {
        // Skip corrupt checkpoint blobs.
      }
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
    _newVersions: ChannelVersions
  ): Promise<RunnableConfig> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const parentCheckpointId = config.configurable?.checkpoint_id as
      | string
      | undefined;

    if (!threadId) {
      throw new Error("Missing thread_id in checkpoint config.");
    }

    const checkpointId = checkpoint.id;

    const [checkpointType, checkpointData] = await this.serde.dumpsTyped(
      checkpoint
    );
    const [metadataType, metadataData] = await this.serde.dumpsTyped(metadata);

    const stored: StoredCheckpoint = {
      checkpointId,
      parentCheckpointId: parentCheckpointId ?? null,
      lastModified: new Date().toISOString(),
      checkpoint: [
        checkpointType,
        Buffer.from(checkpointData).toString("base64"),
      ],
      metadata: [metadataType, Buffer.from(metadataData).toString("base64")],
    };

    const body = Buffer.from(JSON.stringify(stored));

    const checkpointBlobClient = this.container.getBlockBlobClient(
      checkpointBlobName(threadId, ns, checkpointId)
    );
    const latestBlobClient = this.container.getBlockBlobClient(
      latestBlobName(threadId, ns)
    );

    await Promise.all([
      checkpointBlobClient.upload(body, body.length, {
        blobHTTPHeaders: { blobContentType: AppConstants.HTTP.APPLICATION_JSON },
      }),
      latestBlobClient.upload(Buffer.from(checkpointId), checkpointId.length, {
        blobHTTPHeaders: { blobContentType: AppConstants.HTTP.TEXT_PLAIN },
      }),
    ]);

    return {
      configurable: {
        thread_id: threadId,
        checkpoint_ns: ns,
        checkpoint_id: checkpointId,
      },
    };
  }

  async putWrites(
    config: RunnableConfig,
    writes: PendingWrite[],
    taskId: string
  ): Promise<void> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const checkpointId = config.configurable?.checkpoint_id as
      | string
      | undefined;

    if (!threadId || !checkpointId) {
      throw new Error(
        "Missing thread_id or checkpoint_id in checkpoint write config."
      );
    }

    await Promise.all(
      writes.map(async ([channel, value], idx) => {
        const [type, data] = await this.serde.dumpsTyped(value);

        const stored: StoredWrite = {
          taskId,
          idx,
          channel: channel as string,
          type,
          value: Buffer.from(data).toString("base64"),
        };

        const body = Buffer.from(JSON.stringify(stored));

        const blobClient = this.container.getBlockBlobClient(
          writesBlobName(threadId, ns, checkpointId, taskId, idx)
        );

        await blobClient.upload(body, body.length, {
          blobHTTPHeaders: { blobContentType: AppConstants.HTTP.APPLICATION_JSON },
        });
      })
    );
  }

  async deleteThread(threadId: string): Promise<void> {
    const prefixes = [threadPrefix(threadId), threadWritesPrefix(threadId)];

    await Promise.all(
      prefixes.map(async (prefix) => {
        const deletions: Promise<unknown>[] = [];

        for await (const blob of this.container.listBlobsFlat({ prefix })) {
          deletions.push(
            this.container.getBlockBlobClient(blob.name).deleteIfExists()
          );
        }

        await Promise.all(deletions);
      })
    );
  }

  private async loadWrites(
    threadId: string,
    ns: string,
    checkpointId: string
  ): Promise<[string, string, unknown][]> {
    const prefix = writesPrefix(threadId, ns, checkpointId);
    const tasks: Promise<[string, string, unknown] | null>[] = [];

    for await (const blob of this.container.listBlobsFlat({ prefix })) {
      tasks.push(
        this.container
          .getBlockBlobClient(blob.name)
          .downloadToBuffer()
          .then(async (buffer: Buffer) => {
            const stored = JSON.parse(buffer.toString("utf8")) as StoredWrite;
            const value = await this.serde.loadsTyped(
              stored.type,
              Buffer.from(stored.value, "base64")
            );

            return [stored.taskId, stored.channel, value] as [
              string,
              string,
              unknown
            ];
          })
          .catch(() => null)
      );
    }

    const results = await Promise.all(tasks);
    return results.filter(
      (result): result is [string, string, unknown] => result !== null
    );
  }
}