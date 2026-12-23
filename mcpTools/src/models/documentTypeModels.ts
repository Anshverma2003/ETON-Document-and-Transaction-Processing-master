export interface DocumentTypeConfig {
  documentTypeId: number;
  documentType: string;
  requiredFields: string[];
}

export interface DocumentSubType {
  subTypeId: number;
  subType: string;
}

export interface DocumentSubTypeItem {
  SubTypeID: number;
  SubType: string;
}

export interface DocumentSubTypeWithParent {
  SubTypeID: number;
  SubType: string;
  ContentTypeID: number;
  ContentType: string;
}

export interface DocumentTypeWithSubTypes {
  ContentTypeID: number;
  ContentType: string;
  SubTypes: DocumentSubTypeItem[];
}

export interface DocumentSubTypesMap {
  [documentTypeId: string]: DocumentSubType[];
}

export interface GetDocumentTypesRequest {
  tenantId: string;
}

export interface GetDocumentSubTypesRequest {
  tenantId: string;
  documentTypeId: number;
}

export interface GetDocumentTypeFromSubTypeRequest {
  tenantId: string;
  subTypeId: number;
}

export interface GetDocumentTypesResponse {
  tenantId: string;
  documentTypes: DocumentTypeConfig[];
}

export interface GetDocumentSubTypesResponse {
  tenantId: string;
  documentTypeId: number;
  subTypes: DocumentSubType[];
}

export interface GetDocumentTypeFromSubTypeResponse {
  tenantId: string;
  subTypeId: number;
  ContentTypeID: number;
  ContentType: string;
}
