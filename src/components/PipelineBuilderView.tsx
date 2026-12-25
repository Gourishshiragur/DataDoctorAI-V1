import React, { useState, useEffect } from "react";
import { 
  Plus, 
  Trash2, 
  FileCode, 
  Settings2, 
  Sparkles, 
  ShieldCheck, 
  Upload, 
  HelpCircle, 
  ArrowRight,
  Database,
  ArrowRightLeft,
  Eye,
  Brain,
  CheckCircle,
  AlertCircle,
  Copy,
  PlusCircle,
  PlayCircle
} from "lucide-react";
import { Pipeline, PipelineStep, DatasetProfile, QualityCheckConfig, LakeTableSummary, LakeTableDetail } from "../types";
import MedallionFlowCanvas from "./MedallionFlowCanvas";

interface PipelineBuilderViewProps {
  onSavePipeline: (pipeline: Pipeline) => void;
  onRunPipeline: (pipelineId: string) => void;
  onNavigateToLake?: () => void;
}

interface SchemaMapping {
  sourceColumn: string;
  targetColumn: string;
  targetType: "string" | "integer" | "double" | "timestamp" | "boolean";
  isNotNull: boolean;
  isUnique: boolean;
}

export default function PipelineBuilderView({ onSavePipeline, onRunPipeline, onNavigateToLake }: PipelineBuilderViewProps) {
  // Draft State
  const [pipelineName, setPipelineName] = useState("Bronze → Silver → Gold Sales Pipeline");
  const [pipelineDesc, setPipelineDesc] = useState("Corporate sales pipeline designed to ingest RAW data, deduplicate on user_id, and publish business KPIs to Databricks curated Delta tables.");
  const [pipelineType, setPipelineType] = useState<Pipeline['pipelineType']>("Batch");
  const [executionTarget, setExecutionTarget] = useState<Pipeline['executionTarget']>("Local");
  const [steps, setSteps] = useState<PipelineStep[]>([
    {
      id: "step_bronze_ingest",
      name: "Bronze Ingestion",
      stage: "Bronze",
      stepType: "source",
      depends_on: [],
      code: `df = (
    spark.read
    .format('json')
    .load('/mnt/bronze/landing')
)`,
      qualityChecks: {
        nullDetection: false,
        duplicateDetection: false,
        schemaDrift: true,
        dataDrift: false,
        accuracyScoring: false
      }
    },
    {
      id: "step_silver_dedup",
      name: "Silver Dedup & Quality Filter",
      stage: "Silver",
      stepType: "transform",
      depends_on: ["step_bronze_ingest"],
      code: `from pyspark.sql import functions as F

clean_df = (
    df
    .dropDuplicates(['id'])
    .na.drop(subset=['id'])
)`,
      qualityChecks: {
        nullDetection: true,
        duplicateDetection: true,
        schemaDrift: true,
        dataDrift: true,
        accuracyScoring: true,
        customRules: "id IS NOT NULL"
      }
    },
    {
      id: "step_gold_publish",
      name: "Gold Aggregates Publish",
      stage: "Gold",
      stepType: "sink",
      depends_on: ["step_silver_dedup"],
      code: `(
    clean_df.write
    .format('delta')
    .mode('overwrite')
    .save('/mnt/gold/curated_sales')
)`,
      qualityChecks: {
        nullDetection: true,
        duplicateDetection: false,
        schemaDrift: false,
        dataDrift: false,
        accuracyScoring: true
      }
    }
  ]);

  const [activeStepId, setActiveStepId] = useState<string>("step_bronze_ingest");
  const [datasetProfile, setDatasetProfile] = useState<DatasetProfile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [liveGoldTable, setLiveGoldTable] = useState<LakeTableDetail | null>(null);
  const [loadingGold, setLoadingGold] = useState(false);

  // Schema Mapping State
  const [schemaMappings, setSchemaMappings] = useState<SchemaMapping[]>([
    { sourceColumn: "id", targetColumn: "transaction_id", targetType: "string", isNotNull: true, isUnique: true },
    { sourceColumn: "timestamp", targetColumn: "event_timestamp", targetType: "timestamp", isNotNull: true, isUnique: false },
    { sourceColumn: "device_id", targetColumn: "hardware_uuid", targetType: "string", isNotNull: false, isUnique: false },
    { sourceColumn: "amount", targetColumn: "purchase_volume", targetType: "double", isNotNull: true, isUnique: false },
    { sourceColumn: "category", targetColumn: "product_category", targetType: "string", isNotNull: false, isUnique: false }
  ]);

  // AI Suggestion State
  const [aiSuggestedCode, setAiSuggestedCode] = useState<string>("");
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiPrompt, setAiPrompt] = useState<string>("");

  // Sync Schema mappings when file is uploaded
  useEffect(() => {
    if (datasetProfile && datasetProfile.columns) {
      const mappings: SchemaMapping[] = datasetProfile.columns.map(col => ({
        sourceColumn: col.name,
        targetColumn: col.name === "id" ? "transaction_id" : col.name + "_mapped",
        targetType: col.type === "string" ? "string" : (col.type === "double" ? "double" : "string"),
        isNotNull: col.nullCount === 0,
        isUnique: col.uniqueCount > col.nullCount * 10
      }));
      setSchemaMappings(mappings);
    }
  }, [datasetProfile]);

  // Load real Gold table preview from local lake
  useEffect(() => {
    setLoadingGold(true);
    fetch("/api/lake/tables")
      .then((res) => (res.ok ? res.json() : []))
      .then((tables: LakeTableSummary[]) => {
        const gold = tables.find((t) => t.layer === "gold");
        if (!gold) {
          setLiveGoldTable(null);
          return null;
        }
        return fetch(`/api/lake/table/gold/${encodeURIComponent(gold.id)}`).then((r) =>
          r.ok ? r.json() : null
        );
      })
      .then((detail) => {
        if (detail) setLiveGoldTable(detail);
      })
      .catch((err) => console.error("Error loading Gold preview", err))
      .finally(() => setLoadingGold(false));
  }, []);

  // Template loader helper
  const loadTemplate = (type: string) => {
    if (type === "medallion") {
      setPipelineName("Bronze → Silver → Gold Medallion Batch");
      setPipelineDesc("Medallion batch pipeline with raw ingestion, cleansing, and Delta storage.");
      setPipelineType("Batch");
      setSteps([
        {
          id: "step_bronze_ingest",
          name: "Bronze Load",
          stage: "Bronze",
          stepType: "source",
          depends_on: [],
          code: `df = spark.read.format('json').load('/mnt/bronze/landing')`,
          qualityChecks: { nullDetection: false, duplicateDetection: false, schemaDrift: true, dataDrift: false, accuracyScoring: false }
        },
        {
          id: "step_silver_dedup",
          name: "Silver Cleanse",
          stage: "Silver",
          stepType: "transform",
          depends_on: ["step_bronze_ingest"],
          code: `clean_df = df.dropDuplicates(['id']).na.drop(subset=['id'])`,
          qualityChecks: { nullDetection: true, duplicateDetection: true, schemaDrift: true, dataDrift: true, accuracyScoring: true }
        },
        {
          id: "step_gold_publish",
          name: "Gold Publish",
          stage: "Gold",
          stepType: "sink",
          depends_on: ["step_silver_dedup"],
          code: `clean_df.write.format('delta').mode('overwrite').save('/mnt/gold/curated')`,
          qualityChecks: { nullDetection: true, duplicateDetection: false, schemaDrift: false, dataDrift: false, accuracyScoring: true }
        }
      ]);
      setActiveStepId("step_bronze_ingest");
    } else if (type === "scd2") {
      setPipelineName("SCD Type 2 Historical Dimension Load");
      setPipelineDesc("Tracks historical customer profile changes with audit effective-to dates.");
      setPipelineType("CDC");
      setSteps([
        {
          id: "step_load_cdc",
          name: "CDC Stream Ingest",
          stage: "Bronze",
          stepType: "source",
          depends_on: [],
          code: `changes_df = spark.read.table('staging.customer_updates')`,
          qualityChecks: { nullDetection: false, duplicateDetection: false, schemaDrift: true, dataDrift: false, accuracyScoring: false }
        },
        {
          id: "step_close_old",
          name: "Close Old Active Versions",
          stage: "Silver",
          stepType: "transform",
          depends_on: ["step_load_cdc"],
          code: `(
    target.alias('t')
    .merge(
        changes_df.alias('s'),
        't.customer_id = s.customer_id AND t.is_current = true'
    )
    .whenMatchedUpdate(
        condition='t.address <> s.address',
        set={'is_current': 'false', 'effective_to': 's.event_time'}
    )
    .execute()
)`,
          qualityChecks: { nullDetection: true, duplicateDetection: false, schemaDrift: false, dataDrift: true, accuracyScoring: true }
        }
      ]);
      setActiveStepId("step_load_cdc");
    }
  };

  // Add step helper
  const addStep = () => {
    const newId = "step_" + Math.random().toString(36).substring(2, 9);
    const newStep: PipelineStep = {
      id: newId,
      name: `New Step (${steps.length + 1})`,
      stage: "Silver",
      stepType: "transform",
      depends_on: steps.length > 0 ? [steps[steps.length - 1].id] : [],
      code: `# Write custom PySpark / SQL transformation\ndf_out = df_in.filter("id IS NOT NULL")`,
      qualityChecks: {
        nullDetection: true,
        duplicateDetection: false,
        schemaDrift: false,
        dataDrift: false,
        accuracyScoring: false
      }
    };
    setSteps([...steps, newStep]);
    setActiveStepId(newId);
  };

  // Delete step helper
  const deleteStep = (id: string) => {
    const filtered = steps.filter(s => s.id !== id);
    setSteps(filtered);
    if (activeStepId === id && filtered.length > 0) {
      setActiveStepId(filtered[0].id);
    }
  };

  // Update step field helper
  const updateStep = (id: string, updates: Partial<PipelineStep>) => {
    setSteps(steps.map(s => s.id === id ? { ...s, ...updates } : s));
  };

  const updateQualityCheck = (stepId: string, qcKey: keyof QualityCheckConfig, val: boolean) => {
    setSteps(steps.map(s => {
      if (s.id === stepId) {
        const qcs = { ...s.qualityChecks, [qcKey]: val } as QualityCheckConfig;
        return { ...s, qualityChecks: qcs };
      }
      return s;
    }));
  };

  // Real CSV/JSON file upload & server-side Bronze persistence
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setUploadError(null);
    try {
      const content = await file.text();
      if (!content.trim()) {
        throw new Error("Uploaded file is empty.");
      }
      const res = await fetch("/api/profile-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, content })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Could not parse dataset file.");
      }
      setDatasetProfile(data.profile);
    } catch (err: any) {
      setUploadError(err?.message || "Failed to profile uploaded file.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleLoadSampleDataset = async () => {
    setUploading(true);
    setUploadError(null);
    try {
      const res = await fetch("/api/lake/load-sample", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load sample dataset.");
      }
      setDatasetProfile(data.profile);
    } catch (err: any) {
      setUploadError(err?.message || "Failed to load sample sales CSV.");
    } finally {
      setUploading(false);
    }
  };

  const handleSaveAndPublish = () => {
    const pipeline: Pipeline = {
      id: "pipeline_" + pipelineName.toLowerCase().replace(/\s+/g, "_"),
      name: pipelineName,
      description: pipelineDesc,
      pipelineType,
      executionTarget,
      owner: "Gourish Shiragur",
      environment: "Development",
      version: "1.0.0",
      tags: [pipelineType, "Generated"],
      retryPolicy: { maxRetries: 3, backoffSeconds: 10 },
      steps,
      datasetProfile: datasetProfile || undefined
    };

    onSavePipeline(pipeline);
    onRunPipeline(pipeline.id);
  };

  // Request AI suggested transformation code using Gemini API
  const handleRequestAISuggestion = async () => {
    setAiLoading(true);
    try {
      const mappingStr = schemaMappings.map(m => `Source '${m.sourceColumn}' -> Target '${m.targetColumn}' (${m.targetType}${m.isNotNull ? ", NOT NULL" : ""})`).join("\n");
      const userPrompt = aiPrompt ? `Additional criteria: ${aiPrompt}\n` : "";
      
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: `Generate a complete production-ready PySpark code block matching this Medallion schema mapping.
          Include appropriate Spark imports, column casts, and dropNull configurations.
          
          Mappings:
          ${mappingStr}
          
          ${userPrompt}
          
          Provide only the Python code inside standard markdown blocks.`
        })
      });
      const data = await res.json();
      
      // Extract code block
      const codeRegex = /```python([\s\S]*?)```/g;
      const match = codeRegex.exec(data.response);
      if (match && match[1]) {
        setAiSuggestedCode(match[1].trim());
      } else {
        const cleanResponse = data.response.replace(/```/g, "").trim();
        setAiSuggestedCode(cleanResponse);
      }
    } catch (e) {
      console.error(e);
      // Fallback suggestions
      setAiSuggestedCode(`from pyspark.sql import functions as F
from pyspark.sql.types import StringType, TimestampType, DoubleType

# Mapped Spark transformations
clean_df = (
    df
    .select(
        F.col("id").cast(StringType()).alias("transaction_id"),
        F.col("timestamp").cast(TimestampType()).alias("event_timestamp"),
        F.col("device_id").cast(StringType()).alias("hardware_uuid"),
        F.col("amount").cast(DoubleType()).alias("purchase_volume")
    )
    .dropDuplicates(["transaction_id"])
    .filter("transaction_id IS NOT NULL")
)`);
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyAISuggestion = () => {
    if (activeStepId && aiSuggestedCode) {
      updateStep(activeStepId, { code: aiSuggestedCode });
    }
  };

  const activeStep = steps.find(s => s.id === activeStepId);

  // Simulated rows for mapping preview
  const previewRows = [
    { transaction_id: "tx_8859130", event_timestamp: "2026-07-17 08:30:11", hardware_uuid: "f3b-c291-a1b", purchase_volume: 124.50, product_category: "Electronics" },
    { transaction_id: "tx_9921405", event_timestamp: "2026-07-17 08:31:02", hardware_uuid: "k9a-p552-x0f", purchase_volume: 18.25, product_category: "Automotive" },
    { transaction_id: "tx_1204481", event_timestamp: "2026-07-17 08:32:45", hardware_uuid: "m2b-q941-p10", purchase_volume: 310.00, product_category: "Software" }
  ];

  return (
    <div id="pipeline-builder" className="space-y-6">
      {/* Title & Templates Selector */}
      <div id="builder-header" className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">Interactive Pipeline Workspace</h2>
          <p className="text-slate-400 text-xs mt-0.5">Draft stages, configure strict DQ controls, profile landing data, and auto-generate code.</p>
        </div>
        <div className="flex gap-2.5">
          <button 
            onClick={() => loadTemplate("medallion")}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold border border-slate-750 transition-all flex items-center gap-1.5"
          >
            <Database className="h-3.5 w-3.5 text-cyan-400" />
            Load Medallion Template
          </button>
          <button 
            onClick={() => loadTemplate("scd2")}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold border border-slate-750 transition-all flex items-center gap-1.5"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
            Load SCD2 Template
          </button>
        </div>
      </div>

      {/* Interactive Animated Medallion Flow Preview */}
      <div id="visual-dag-builder-diagram">
        <MedallionFlowCanvas
          title="Pipeline Data Flow Preview"
          subtitle="Animated movement from Source (Bronze) through Transform (Silver) to Curated Target (Gold)."
          steps={steps.map((step) => ({
            id: step.id,
            name: step.name,
            stage: step.stage,
            stepType: step.stepType,
            status: "COMPLETED"
          }))}
          selectedStepId={activeStepId}
          onSelectStep={(stepId) => setActiveStepId(stepId)}
          totalRowsBaseline={datasetProfile?.row_count || 14363}
          autoPlay={true}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Parameters and Profiler */}
        <div className="space-y-6">
          {/* Pipeline Parameters Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Pipeline Parameters</h3>
            
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase">Pipeline Name</label>
                <input 
                  type="text" 
                  value={pipelineName}
                  onChange={(e) => setPipelineName(e.target.value)}
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-slate-200 focus:outline-none focus:border-cyan-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono text-slate-400 uppercase">Description</label>
                <textarea 
                  rows={2}
                  value={pipelineDesc}
                  onChange={(e) => setPipelineDesc(e.target.value)}
                  className="w-full mt-1.5 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 focus:outline-none focus:border-cyan-500 leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 uppercase">Pipeline Class</label>
                  <select 
                    value={pipelineType}
                    onChange={(e) => setPipelineType(e.target.value as any)}
                    className="w-full mt-1.5 px-2 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
                  >
                    <option value="Batch">Batch</option>
                    <option value="Incremental">Incremental</option>
                    <option value="Streaming">Streaming</option>
                    <option value="CDC">CDC</option>
                    <option value="Snapshot">Snapshot</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-slate-400 uppercase">Execution Target</label>
                  <select 
                    value={executionTarget}
                    onChange={(e) => setExecutionTarget(e.target.value as any)}
                    className="w-full mt-1.5 px-2 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
                  >
                    <option value="Local">Local Simulation</option>
                    <option value="DatabricksFree">Databricks Free</option>
                    <option value="EnterpriseDatabricks">Enterprise Cluster</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Dataset Upload & Profiler Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white flex items-center justify-between">
              <span>Source Dataset Profiler</span>
              <span className="text-[10px] font-mono text-slate-400">DRAG & DROP READY</span>
            </h3>
            
            {!datasetProfile ? (
              <div className="space-y-3">
                <div className="border border-dashed border-slate-700 bg-slate-950 rounded-xl p-6 text-center space-y-3 hover:border-cyan-500/50 transition-colors cursor-pointer relative">
                  <input 
                    type="file" 
                    accept=".csv,.json"
                    onChange={handleFileUpload}
                    className="absolute inset-0 opacity-0 cursor-pointer"
                  />
                  <div className="mx-auto h-10 w-10 rounded-lg bg-cyan-500/10 flex items-center justify-center border border-cyan-500/20">
                    <Upload className="h-5 w-5 text-cyan-400" />
                  </div>
                  <div>
                    <p className="text-xs text-slate-200 font-semibold">{uploading ? "Parsing & Persisting to Bronze..." : "Drop or browse CSV / JSON"}</p>
                    <p className="text-[11px] text-slate-500 mt-1">Parses real rows, infers schema, and persists to /data/lake/bronze/</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLoadSampleDataset}
                  disabled={uploading}
                  className="w-full py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-medium rounded-lg transition-colors cursor-pointer"
                >
                  Load Sample Sales CSV (120 rows)
                </button>
                {uploadError && (
                  <p className="text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg p-2.5 flex items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{uploadError}</span>
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3 bg-slate-950 rounded-lg border border-slate-850 space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-xs text-slate-200 truncate max-w-[180px]">{datasetProfile.file_name}</span>
                    <span className="text-[10px] font-bold text-emerald-400 font-mono bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-full">
                      {datasetProfile.data_quality_score}% Quality Score
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-[10px] font-mono py-1.5 border-t border-b border-slate-850">
                    <div>
                      <span className="text-slate-500 block">ROWS</span>
                      <span className="text-slate-300 font-bold">{datasetProfile.row_count.toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">DUPES</span>
                      <span className="text-rose-400 font-bold">{datasetProfile.duplicate_rows}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">COLUMNS</span>
                      <span className="text-slate-300 font-bold">{datasetProfile.column_count}</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[10px] font-mono text-slate-400 block">COLUMN DETAILS:</span>
                  <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
                    {datasetProfile.columns.map((col, idx) => (
                      <div key={idx} className="flex justify-between items-center text-xs p-1.5 bg-slate-950 rounded border border-slate-850/60 font-mono">
                        <span className="text-slate-300">{col.name}</span>
                        <div className="flex items-center gap-2 text-[10px]">
                          <span className="text-slate-500 uppercase">{col.type}</span>
                          {col.nullCount > 0 && <span className="text-rose-400">Nulls: {col.nullCount}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <button 
                  onClick={() => setDatasetProfile(null)}
                  className="w-full text-center text-xs text-slate-500 hover:text-white"
                >
                  Clear profiled file
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Center / Right Columns: Interactive Builder and Schema Mapper */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5 flex flex-col min-h-[520px]">
            {/* Step navigation line */}
            <div className="flex justify-between items-center pb-3 border-b border-slate-800">
              <span className="text-sm font-semibold text-white">DAG Stages Draft</span>
              <button 
                onClick={addStep}
                className="px-2.5 py-1 bg-cyan-500 hover:bg-cyan-600 text-slate-950 rounded-md text-xs font-bold flex items-center gap-1 transition-all"
              >
                <Plus className="h-3.5 w-3.5 stroke-[3px]" /> Add Step
              </button>
            </div>

            {/* Steps tabs list */}
            <div className="flex gap-2 flex-wrap">
              {steps.map((step) => {
                const isActive = activeStepId === step.id;
                return (
                  <div 
                    key={step.id}
                    className={`flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-all ${
                      isActive 
                        ? "bg-cyan-500/10 border-cyan-500/50 text-cyan-400" 
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-300"
                    }`}
                  >
                    <span onClick={() => setActiveStepId(step.id)} className="truncate max-w-[120px]">{step.name}</span>
                    <button 
                      onClick={() => deleteStep(step.id)}
                      className="text-slate-500 hover:text-rose-400 p-0.5 rounded transition-all"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Active step editor panel */}
            {activeStep ? (
              <div className="space-y-5 flex-1">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono text-slate-400 uppercase">Stage Label</label>
                    <select 
                      value={activeStep.stage}
                      onChange={(e) => updateStep(activeStep.id, { stage: e.target.value as any })}
                      className="w-full mt-1.5 px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300"
                    >
                      <option value="Bronze">Bronze (Raw Ingest)</option>
                      <option value="Silver">Silver (Cleanse/Enrich)</option>
                      <option value="Gold">Gold (Aggregate/Load)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono text-slate-400 uppercase">Step Type</label>
                    <select 
                      value={activeStep.stepType}
                      onChange={(e) => updateStep(activeStep.id, { stepType: e.target.value as any })}
                      className="w-full mt-1.5 px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300"
                    >
                      <option value="source">Source</option>
                      <option value="transform">Transform</option>
                      <option value="sink">Sink</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono text-slate-400 uppercase">Step Name</label>
                    <input 
                      type="text" 
                      value={activeStep.name}
                      onChange={(e) => updateStep(activeStep.id, { name: e.target.value })}
                      className="w-full mt-1.5 px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                {/* VISUAL SCHEMA MAPPING PANEL (Only shown in Silver / Transform stage) */}
                {activeStep.stage === "Silver" && (
                  <div className="bg-slate-950/80 border border-slate-850 rounded-xl p-4 space-y-3.5">
                    <span className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1.5">
                      <ArrowRightLeft className="h-4 w-4 text-cyan-400" />
                      Visual Schema Mapping & Target Column Types
                    </span>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[11px] border-collapse font-mono">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-500 text-[9px] uppercase tracking-wider">
                            <th className="pb-1.5">Source Column</th>
                            <th className="pb-1.5">Target Column Name</th>
                            <th className="pb-1.5">Target Data Type</th>
                            <th className="pb-1.5 text-center">NOT NULL</th>
                            <th className="pb-1.5 text-center">UNIQUE</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-850/50">
                          {schemaMappings.map((mapping, idx) => (
                            <tr key={idx} className="hover:bg-slate-900/10">
                              <td className="py-2 text-slate-400 font-semibold">{mapping.sourceColumn}</td>
                              <td className="py-2">
                                <input 
                                  type="text" 
                                  value={mapping.targetColumn}
                                  onChange={(e) => {
                                    const updated = [...schemaMappings];
                                    updated[idx].targetColumn = e.target.value;
                                    setSchemaMappings(updated);
                                  }}
                                  className="bg-slate-900 border border-slate-800 rounded px-1.5 py-0.5 text-slate-200 focus:outline-none text-[11px] w-32"
                                />
                              </td>
                              <td className="py-2">
                                <select 
                                  value={mapping.targetType}
                                  onChange={(e) => {
                                    const updated = [...schemaMappings];
                                    updated[idx].targetType = e.target.value as any;
                                    setSchemaMappings(updated);
                                  }}
                                  className="bg-slate-900 border border-slate-800 rounded px-1 text-slate-300 focus:outline-none text-[10px]"
                                >
                                  <option value="string">string</option>
                                  <option value="integer">integer</option>
                                  <option value="double">double</option>
                                  <option value="timestamp">timestamp</option>
                                  <option value="boolean">boolean</option>
                                </select>
                              </td>
                              <td className="py-2 text-center">
                                <input 
                                  type="checkbox" 
                                  checked={mapping.isNotNull}
                                  onChange={(e) => {
                                    const updated = [...schemaMappings];
                                    updated[idx].isNotNull = e.target.checked;
                                    setSchemaMappings(updated);
                                  }}
                                  className="rounded text-cyan-500 bg-slate-900 border-slate-800 h-3 w-3"
                                />
                              </td>
                              <td className="py-2 text-center">
                                <input 
                                  type="checkbox" 
                                  checked={mapping.isUnique}
                                  onChange={(e) => {
                                    const updated = [...schemaMappings];
                                    updated[idx].isUnique = e.target.checked;
                                    setSchemaMappings(updated);
                                  }}
                                  className="rounded text-cyan-500 bg-slate-900 border-slate-800 h-3 w-3"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mapped Data Preview */}
                    <div className="pt-2 border-t border-slate-850 space-y-2">
                      <span className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1">
                        <Eye className="h-3.5 w-3.5 text-cyan-400" />
                        Target Delta Lake Schema Preview
                      </span>
                      <div className="overflow-x-auto rounded-lg border border-slate-850 bg-slate-950/60 p-2 max-h-[120px] overflow-y-auto">
                        <table className="w-full text-left text-[10px] font-mono">
                          <thead>
                            <tr className="border-b border-slate-850 text-slate-500 text-[8px] uppercase">
                              {schemaMappings.map((m, i) => (
                                <th key={i} className="pb-1 px-2 font-medium">{m.targetColumn}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {previewRows.map((row, rIdx) => (
                              <tr key={rIdx} className="hover:bg-slate-900/10">
                                {schemaMappings.map((m, cIdx) => (
                                  <td key={cIdx} className="py-1 px-2 text-slate-300">
                                    {String((row as any)[m.sourceColumn] || "-")}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* GOLD LAYER TABLE & KPI VIEW (Live data from /data/lake/gold/) */}
                {activeStep.stage === "Gold" && (
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-2.5 border-b border-slate-800">
                      <span className="text-xs font-mono text-amber-400 uppercase flex items-center gap-1.5 font-bold">
                        <Database className="h-4 w-4 text-amber-400" />
                        Live Gold Layer Preview
                      </span>
                      <div className="flex items-center gap-2.5">
                        <span className="text-[11px] font-mono text-emerald-400">
                          {liveGoldTable ? "Persisted on Local Disk" : "Not Materialized Yet"}
                        </span>
                        {onNavigateToLake && (
                          <button
                            type="button"
                            onClick={onNavigateToLake}
                            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium rounded-md whitespace-nowrap cursor-pointer"
                          >
                            Open Explorer
                          </button>
                        )}
                      </div>
                    </div>

                    {loadingGold ? (
                      <p className="text-xs text-slate-400 font-mono py-4 text-center">Reading /data/lake/gold/...</p>
                    ) : !liveGoldTable || !liveGoldTable.rows || liveGoldTable.rows.length === 0 ? (
                      <div className="py-6 text-center space-y-2.5">
                        <p className="text-xs text-slate-300 font-medium">No Gold table materialized yet.</p>
                        <p className="text-[11px] text-slate-500">
                          Click &quot;Save &amp; Run Active Pipeline&quot; below to transform real Bronze rows into Silver, Quarantine, and Gold tables on disk.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="bg-slate-900 border border-slate-800 p-2.5 rounded-lg">
                            <span className="text-[10px] font-mono text-slate-500 block uppercase">Table Name</span>
                            <span className="text-xs text-white font-mono font-semibold block mt-0.5 truncate" title={liveGoldTable.name}>
                              {liveGoldTable.name}
                            </span>
                          </div>
                          <div className="bg-slate-900 border border-slate-800 p-2.5 rounded-lg">
                            <span className="text-[10px] font-mono text-slate-500 block uppercase">Local Path</span>
                            <span className="text-xs text-amber-400 font-mono font-semibold block mt-0.5 truncate" title={`/data/lake/gold/${liveGoldTable.id}.json`}>
                              /gold/{liveGoldTable.id}
                            </span>
                          </div>
                          <div className="bg-slate-900 border border-slate-800 p-2.5 rounded-lg">
                            <span className="text-[10px] font-mono text-slate-500 block uppercase">Gold Groups</span>
                            <span className="text-xs text-white font-mono font-semibold tabular-nums block mt-0.5">
                              {liveGoldTable.rowCount.toLocaleString()} rows
                            </span>
                          </div>
                          <div className="bg-slate-900 border border-slate-800 p-2.5 rounded-lg">
                            <span className="text-[10px] font-mono text-slate-500 block uppercase">Disk Size</span>
                            <span className="text-xs text-emerald-400 font-mono font-semibold tabular-nums block mt-0.5">
                              {(liveGoldTable.sizeBytes / 1024).toFixed(1)} KB
                            </span>
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
                          <table className="w-full text-left text-xs font-mono">
                            <thead>
                              <tr className="border-b border-slate-800 text-slate-400 text-[10px] uppercase tracking-wider">
                                {liveGoldTable.schema.map((col) => (
                                  <th key={col.name} className="pb-2 px-2.5 whitespace-nowrap">
                                    {col.name}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                              {liveGoldTable.rows.slice(0, 10).map((row, idx) => (
                                <tr key={idx} className="hover:bg-slate-900">
                                  {liveGoldTable.schema.map((col) => {
                                    const val = row[col.name];
                                    const isMoney = col.name.includes("revenue") || col.name.includes("ticket");
                                    return (
                                      <td
                                        key={col.name}
                                        className={`py-2 px-2.5 whitespace-nowrap tabular-nums ${
                                          isMoney
                                            ? "text-emerald-400 font-semibold"
                                            : typeof val === "number"
                                            ? "text-slate-200"
                                            : "text-slate-300"
                                        }`}
                                      >
                                        {isMoney && typeof val === "number"
                                          ? `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                          : String(val ?? "—")}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* AI PYSPARK TRANSFORMATION GENERATION PANEL */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3.5">
                  <div className="flex justify-between items-center">
                    <span className="text-[11px] font-mono text-cyan-400 uppercase flex items-center gap-1.5 font-semibold">
                      <Sparkles className="h-4 w-4" />
                      PySpark Transformation Assistant
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 uppercase">
                      Free Local RAG / Optional LLM
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed font-sans">
                    Automatically write robust, deduplicated column-casted PySpark scripts based on the visual schema mapping above.
                  </p>
                  
                  <div className="flex gap-2.5">
                    <input 
                      type="text" 
                      placeholder="e.g. Filter device_id ending with '_raw' or enforce positive amount limits..."
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      className="flex-1 bg-slate-950 border border-slate-800 text-slate-200 text-xs px-3 py-1.5 rounded-lg focus:outline-none focus:border-cyan-500"
                    />
                    <button
                      onClick={handleRequestAISuggestion}
                      disabled={aiLoading}
                      className="px-3 py-1.5 bg-cyan-500 hover:bg-cyan-600 text-slate-950 font-bold text-xs rounded-lg transition-all flex items-center gap-1"
                    >
                      {aiLoading ? (
                        <>
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          Generating...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" />
                          Request Code
                        </>
                      )}
                    </button>
                  </div>

                  {aiSuggestedCode && (
                    <div className="space-y-2 pt-1">
                      <div className="flex justify-between items-center text-[10px] font-mono text-slate-400">
                        <span>Generated PySpark Code:</span>
                        <button
                          onClick={handleApplyAISuggestion}
                          className="text-cyan-400 hover:text-white flex items-center gap-1 bg-slate-950 border border-slate-800 px-2 py-0.5 rounded"
                        >
                          <PlusCircle className="h-3 w-3" />
                          Apply Code to Stage
                        </button>
                      </div>
                      <textarea 
                        readOnly 
                        value={aiSuggestedCode}
                        className="w-full font-mono text-[11px] bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-emerald-400 h-28 leading-relaxed focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {/* PySpark / Delta Lake Spark Code Block */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <label className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1">
                      <FileCode className="h-3.5 w-3.5 text-cyan-400" />
                      Active Spark Execution Script
                    </label>
                    <span className="text-[9px] font-mono text-slate-500">FULLY AUTONOMOUS AUDIT COMPATIBLE</span>
                  </div>
                  <textarea 
                    rows={8}
                    value={activeStep.code}
                    onChange={(e) => updateStep(activeStep.id, { code: e.target.value })}
                    className="w-full font-mono text-xs px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-emerald-400 leading-relaxed focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500/30"
                  />
                </div>

                {/* Strict Data Quality Configurations */}
                <div className="space-y-2.5">
                  <span className="text-[10px] font-mono text-slate-400 block uppercase font-bold">STRICT DATA QUALITY ASSURANCE CHECKS</span>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                    <label className="flex items-center gap-2 p-2 bg-slate-950 rounded-lg border border-slate-850 cursor-pointer select-none">
                      <input 
                        type="checkbox" 
                        checked={activeStep.qualityChecks?.nullDetection || false}
                        onChange={(e) => updateQualityCheck(activeStep.id, "nullDetection", e.target.checked)}
                        className="rounded text-cyan-500 bg-slate-900 border-slate-800"
                      />
                      <span className="text-[11px] text-slate-300 font-semibold">Null Detection</span>
                    </label>

                    <label className="flex items-center gap-2 p-2 bg-slate-950 rounded-lg border border-slate-850 cursor-pointer select-none">
                      <input 
                        type="checkbox" 
                        checked={activeStep.qualityChecks?.duplicateDetection || false}
                        onChange={(e) => updateQualityCheck(activeStep.id, "duplicateDetection", e.target.checked)}
                        className="rounded text-cyan-500 bg-slate-900 border-slate-800"
                      />
                      <span className="text-[11px] text-slate-300 font-semibold">Duplicate Detection</span>
                    </label>

                    <label className="flex items-center gap-2 p-2 bg-slate-950 rounded-lg border border-slate-850 cursor-pointer select-none">
                      <input 
                        type="checkbox" 
                        checked={activeStep.qualityChecks?.schemaDrift || false}
                        onChange={(e) => updateQualityCheck(activeStep.id, "schemaDrift", e.target.checked)}
                        className="rounded text-cyan-500 bg-slate-900 border-slate-800"
                      />
                      <span className="text-[11px] text-slate-300 font-semibold">Schema Drift Block</span>
                    </label>

                    <label className="flex items-center gap-2 p-2 bg-slate-950 rounded-lg border border-slate-850 cursor-pointer select-none">
                      <input 
                        type="checkbox" 
                        checked={activeStep.qualityChecks?.dataDrift || false}
                        onChange={(e) => updateQualityCheck(activeStep.id, "dataDrift", e.target.checked)}
                        className="rounded text-cyan-500 bg-slate-900 border-slate-800"
                      />
                      <span className="text-[11px] text-slate-300 font-semibold">Data Drift Block</span>
                    </label>

                    <label className="flex items-center gap-2 p-2 bg-slate-950 rounded-lg border border-slate-850 cursor-pointer select-none">
                      <input 
                        type="checkbox" 
                        checked={activeStep.qualityChecks?.accuracyScoring || false}
                        onChange={(e) => updateQualityCheck(activeStep.id, "accuracyScoring", e.target.checked)}
                        className="rounded text-cyan-500 bg-slate-900 border-slate-800"
                      />
                      <span className="text-[11px] text-slate-300 font-semibold">Accuracy Scoring</span>
                    </label>
                  </div>
                </div>

                {/* Save and Run button footer */}
                <div className="pt-4 border-t border-slate-800 flex justify-end gap-3">
                  <button 
                    onClick={handleSaveAndPublish}
                    className="px-5 py-2.5 bg-gradient-to-r from-cyan-500 to-teal-500 hover:from-cyan-600 hover:to-teal-600 text-slate-950 font-bold text-xs rounded-lg shadow-lg flex items-center gap-2 transition-all"
                  >
                    <PlayCircle className="h-4.5 w-4.5 stroke-[2.5px]" /> Save & Run Active Pipeline
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-center items-center text-center text-slate-500">
                <p className="text-sm">No steps defined. Click 'Add Step' to add stages.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Simple local refresh spinner mock helper for icons
function RefreshCw(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
    >
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M16 3h5v5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 21H3v-5" />
    </svg>
  );
}
