export interface ValidTagsRequest {
  tenantId: string;
}

export interface ValidTagEntity {
  Entity: string;
  EntityType: "Investor" | "Recipient" | "Security" | "Fund" | "Unknown" | "Account";
}

export interface ValidTagsConfig {
  DocumentType: string;
  DocumentTypeID: number;
  SubType: string;
  SubTypeID: number;
  documentName: string;
  BeginningBalance: string;
  EndingMarketValue: string;
  PaymentAmount: string;
  GS: string;
  asofDate: string;
  periodStartDate: string;
  distributionAmount: string;
  contributionAmount: string;
  advisoryFeeContribution: string;
  recalledDistributions: string;
  EntityList: ValidTagEntity[];
}

export interface ValidTagsConfigResponse {
  tenantId: string;
  fileName: string;
  content: ValidTagsConfig;
  retrievedAt: string;
}