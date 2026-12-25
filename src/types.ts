export interface PipelineStep {
  id: string;
  name: string;
  stage: 'Bronze' | 'Silver' | 'Gold' | 'Custom';
  stepType: 'source' | 'transform' | 'sink';
  code: string;
  depends_on: string[];
  qualityChecks?: QualityCheckConfig;
}

export interface QualityCheckConfig {
  nullDetection: boolean;
  duplicateDetection: boolean;
  schemaDrift: boolean;
  dataDrift: boolean;
  accuracyScoring: boolean;
  customRules?: string;
}

export interface DatasetProfile {
  file_name: string;
  row_count: number;
  column_count: number;
  duplicate_rows: number;
  missing_cells: number;
  data_quality_score: number;
  completeness_percentage: number;
  uniqueness_percentage: number;
  columns: Array<{
    name: string;
    type: string;
    nullCount: number;
    uniqueCount: number;
  }>;
  business_metrics?: Record<string, number>;
}

export interface Pipeline {
  id: string;
  name: string;
  description: string;
  pipelineType: 'Batch' | 'Incremental' | 'Streaming' | 'CDC' | 'Snapshot' | 'MicroBatch' | 'EventDriven';
  executionTarget: 'Local' | 'DatabricksFree' | 'EnterpriseDatabricks';
  owner: string;
  environment: 'Development' | 'Staging' | 'Production';
  version: string;
  tags: string[];
  retryPolicy: {
    maxRetries: number;
    backoffSeconds: number;
  };
  steps: PipelineStep[];
  datasetProfile?: DatasetProfile;
}

export interface StepRun {
  step_id: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'SKIPPED';
  started_at?: string;
  ended_at?: string;
  error_message?: string;
  rows_processed?: number;
  execution_details?: any;
}

export interface PipelineRun {
  id: string;
  pipeline_id: string;
  pipeline_name: string;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED';
  started_at: string;
  ended_at?: string;
  pipeline_mode: 'Demo' | 'Enterprise';
  execution_backend: string;
  step_runs: StepRun[];
  dataset_profile?: DatasetProfile;
  business_metrics?: Record<string, number>;
  rows_read?: number;
  quality_score?: number;
}

export interface ExecutionLog {
  run_id: string;
  step_id: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  timestamp: string;
}

export interface CredentialSettings {
  mode: 'Demo' | 'Enterprise';
  openaiApiKey?: string;
  claudeApiKey?: string;
  geminiApiKey?: string;
  azureOpenaiEndpoint?: string;
  databricksHost?: string;
  databricksToken?: string;
  databricksUser?: string;
  databricksClusterId?: string;
  snowflakeAccount?: string;
  postgresUrl?: string;
  ollamaEnabled?: boolean;
  ollamaUrl?: string;
  ollamaModel?: string;
}

export interface LakeTableSummary {
  id: string;
  name: string;
  layer: 'bronze' | 'silver' | 'quarantine' | 'gold';
  pipelineId?: string;
  pipelineName?: string;
  sourceFile?: string;
  rowCount: number;
  columnCount: number;
  sizeBytes: number;
  updatedAt: string;
  schema: Array<{ name: string; type: string; nullCount: number; uniqueCount: number }>;
  lineage?: {
    bronzeRows: number;
    duplicatesRemoved: number;
    nullsQuarantined: number;
    schemaDriftFixed: number;
    silverRows: number;
    goldGroups: number;
  };
}

export interface LakeTableDetail extends LakeTableSummary {
  rows: Record<string, any>[];
}

export interface AnalyticsResponse {
  totalRuns: number;
  completedRuns: number;
  successRate: string;
  totalVolume: number;
  avgQualityScore: string;
  totalDurationSeconds: number;
  computeCostUSD: number;
  goldRevenue: number;
  goldTableCount: number;
  quarantinedRows: number;
  slaCompliance: string;
  throughputData: Array<{
    name: string;
    runId: string;
    Volume: number;
    Quality: number;
    Duration: number;
  }>;
}

export interface SystemStats {
  cpuCores: number;
  cpuModel: string;
  totalMemoryGB: number;
  freeMemoryGB: number;
  usedMemoryPct: number;
  heapUsedMB: number;
  heapTotalMB: number;
  uptimeSeconds: number;
  lakeStorageBytes: number;
  lakeTableCount: number;
  ragIndexedDocs: number;
  activeAiProvider: 'local-rag-free' | 'ollama-local' | 'gemini-free-tier';
  ollamaConfigured: boolean;
  geminiServerKeyPresent: boolean;
  executionEngine: string;
  mode: 'Demo' | 'Enterprise';
}

export interface RAGHit {
  id: string;
  sourceType: 'pipeline' | 'run' | 'log' | 'lake_table' | 'runbook' | 'custom_doc';
  title: string;
  snippet: string;
  score: number;
  meta?: Record<string, any>;
}

export interface AgentToolTrace {
  tool: string;
  input: string;
  outputSummary: string;
  status: 'ok' | 'warn' | 'error';
  durationMs: number;
}

export interface PatchValidationResult {
  valid: boolean;
  checks: Array<{ name: string; status: 'PASS' | 'WARN' | 'FAIL'; detail: string }>;
  safetyScore: number;
}

export interface ProposedPatch {
  pipelineId: string;
  stepId: string;
  stepName: string;
  errorMessage: string;
  repairedCode: string;
  explanation: string;
  validation?: PatchValidationResult;
}

export interface TableVersionMeta {
  version: number;
  savedAt: string;
  rowCount: number;
  note: string;
}

export interface ColumnLineageEdge {
  sourceColumn: string;
  targetColumn: string;
  sourceLayer: string;
  targetLayer: string;
  transform: string;
}

export interface PIIScanReport {
  hasPII: boolean;
  totalFindings: number;
  columns: Array<{ column: string; types: string[]; count: number }>;
}


