export interface RecoveryStep {
  eventId: string;
  table: string;
  key: string;
  row: string;
  dependsOn: string[];
  reason: 'selected' | 'required-parent';
}

export interface RecoveryReference {
  child: string;
  constraint: string;
  parentTable: string;
  parentKey: string;
  status: 'existing' | 'restore';
  parentEventId: string | null;
}

export interface RecoveryPreview {
  branch: string;
  database: string;
  eventId: string;
  transactionId: string;
  steps: RecoveryStep[];
  references: RecoveryReference[];
  token: string;
}

export interface RecoveryResult {
  branch: string;
  database: string;
  restored: number;
  transactionId: string;
  eventIds: string[];
}
