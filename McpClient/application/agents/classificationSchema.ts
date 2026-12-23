import { z } from "zod";

export const ClassificationOutputSchema = z.object({
  DocumentType: z.string().describe("The primary document type classification"),
  DocumentSubType: z.string().optional().describe("The document subtype, if applicable and available"),
  documentName: z.string().optional().describe("Name of the classified document"),
  EntityList: z.array(
    z.object({
      Entity: z.string(),
      EntityType: z.string(),
    })
  ).optional().describe("Entities extracted from the document"),
  matchedEntities: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      name: z.string(),
    })
  ).optional().describe("Matched EDT entities returned by validateEntity"),
  matchedSecurities: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      name: z.string(),
    })
  ).optional().describe("Matched security entities returned by validateSecurity"),
  edt_id: z.string().optional().describe("Resolved entity ID from EDT match"),
  edt_name: z.string().optional().describe("Resolved entity name from EDT match"),
  ism_row_id: z.string().optional().describe("Resolved security ID from security match"),
  ism_desc: z.string().optional().describe("Resolved security description from security match"),
  labels: z.array(z.string()).optional().describe("Key indicators from the document that determined the DocumentType and DocumentSubType classification"),
  contentMarkdown: z.string().optional().describe("Full markdown content of the document as extracted by fetchDocument"),
}).passthrough();

export type ClassificationOutput = z.infer<typeof ClassificationOutputSchema>;
