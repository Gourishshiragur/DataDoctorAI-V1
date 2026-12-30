import { listLakeTables, getLakeTable } from "./localLake";
import { buildRAGDocuments, searchRAGIndex } from "./ragEngine";
import { evaluateDataContracts } from "./dataEngine";
import { appendAuditLog, scanRowsForPII, verifyAuditChain } from "./enterpriseSecurity";
import { executeReadOnlyLakeSql, listSyncedSqlTables } from "./sqlWorkbench";
import { listIncidentMemory, searchIncidentMemory, recordTraceSpan, createTraceId } from "./incidentMemory";
import type { Pipeline, PipelineRun } from "../src/types";

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_SERVER_INFO = {
  name: "datadoctor-ai-mcp",
  version: "1.0.0"
};

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, any>;
}

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: "list_lake_tables",
    description: "Lists all persisted Bronze, Silver, Quarantine, and Gold tables plus their SQLite table names.",
    inputSchema: {
      type: "object",
      properties: {
        layer: {
          type: "string",
          enum: ["bronze", "silver", "quarantine", "gold"],
          description: "Optional Medallion layer filter"
        }
      }
    }
  },
  {
    name: "query_lake_sql",
    description: "Runs a read-only SQL SELECT/WITH query against synced Medallion lake tables in SQLite.",
    inputSchema: {
      type: "object",
      properties: {
        sql: {
          type: "string",
          description: "Read-only SQL statement (e.g. SELECT * FROM lake_gold_... LIMIT 10)"
        }
      },
      required: ["sql"]
    }
  },
  {
    name: "get_pipeline_runs",
    description: "Returns recent pipeline execution runs, step statuses, row counts, and quality scores.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max runs to return (default 10)" }
      }
    }
  },
  {
    name: "search_rag_knowledge",
    description: "Searches the hybrid BM25 + semantic vector RRF index across tables, logs, and custom docs.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Natural language question or error keyword" },
        topK: { type: "number", description: "Number of citations to return (default 5)" }
      },
      required: ["query"]
    }
  },
  {
    name: "get_data_contracts",
    description: "Evaluates freshness, row-count, and null-rate SLA contracts for every lake table.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "scan_table_pii",
    description: "Scans a specific lake table for EMAIL, SSN, PHONE, CREDIT_CARD, or API_TOKEN patterns.",
    inputSchema: {
      type: "object",
      properties: {
        layer: { type: "string", enum: ["bronze", "silver", "quarantine", "gold"] },
        tableId: { type: "string" }
      },
      required: ["layer", "tableId"]
    }
  },
  {
    name: "search_incident_memory",
    description: "Searches closed-loop resolved incident memory for similar past pipeline failures and fixes.",
    inputSchema: {
      type: "object",
      properties: {
        errorQuery: { type: "string", description: "Error message or symptom to match" }
      },
      required: ["errorQuery"]
    }
  },
  {
    name: "diagnose_latest_failure",
    description: "Finds the most recent failed pipeline run and combines its error log with matching incident memory.",
    inputSchema: { type: "object", properties: {} }
  }
];

export const MCP_PROMPTS = [
  {
    name: "triage_pipeline_failure",
    description: "Structured root-cause triage prompt for a failed Medallion pipeline run.",
    arguments: [{ name: "pipelineName", description: "Optional pipeline name to focus on", required: false }]
  },
  {
    name: "audit_gold_data_quality",
    description: "Audits Gold layer KPI tables against data contracts and PII exposure rules.",
    arguments: []
  }
];

export interface McpRuntimeContext {
  pipelines: Pipeline[];
  runs: PipelineRun[];
  logs: any[];
}

function textResult(data: unknown, isError = false) {
  return {
    content: [
      {
        type: "text",
        text: typeof data === "string" ? data : JSON.stringify(data, null, 2)
      }
    ],
    isError
  };
}

export function listMcpResources() {
  const tables = listLakeTables();
  const base = [
    {
      uri: "datadoctor://contracts",
      name: "Data Contracts & Freshness SLAs",
      mimeType: "application/json",
      description: "Live SLA check status for all Medallion lake tables."
    },
    {
      uri: "datadoctor://audit/verify",
      name: "Audit Chain Verification",
      mimeType: "application/json",
      description: "Cryptographic integrity check for the immutable SHA-256 audit log."
    },
    {
      uri: "datadoctor://incidents/memory",
      name: "Resolved Incident Memory",
      mimeType: "application/json",
      description: "Historical resolved pipeline incidents used by the diagnostic agent."
    }
  ];
  const tableResources = tables.slice(0, 20).map((t) => ({
    uri: `datadoctor://lake/${t.layer}/${t.id}`,
    name: `[${t.layer.toUpperCase()}] ${t.name}`,
    mimeType: "application/json",
    description: `${t.rowCount} rows · ${t.columnCount} columns`
  }));
  return [...base, ...tableResources];
}

export function handleMcpJsonRpc(
  body: any,
  ctx: McpRuntimeContext
): { status: number; payload: any } {
  const started = Date.now();
  const traceId = createTraceId();

  if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return {
      status: 400,
      payload: {
        jsonrpc: "2.0",
        id: body?.id ?? null,
        error: { code: -32600, message: "Invalid JSON-RPC 2.0 request." }
      }
    };
  }

  const { id, method, params } = body;
  const reply = (result: any) => ({ status: 200, payload: { jsonrpc: "2.0", id: id ?? null, result } });
  const fail = (code: number, message: string) => ({
    status: 200,
    payload: { jsonrpc: "2.0", id: id ?? null, error: { code, message } }
  });

  if (method === "notifications/initialized") {
    return { status: 204, payload: null };
  }

  if (method === "ping") {
    return reply({});
  }

  if (method === "initialize") {
    return reply({
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        prompts: { listChanged: false }
      },
      serverInfo: MCP_SERVER_INFO
    });
  }

  if (method === "tools/list") {
    return reply({ tools: MCP_TOOLS });
  }

  if (method === "resources/list") {
    return reply({ resources: listMcpResources() });
  }

  if (method === "prompts/list") {
    return reply({ prompts: MCP_PROMPTS });
  }

  if (method === "prompts/get") {
    const pName = String(params?.name || "");
    if (pName === "triage_pipeline_failure") {
      const target = String(params?.arguments?.pipelineName || "latest failed pipeline");
      return reply({
        description: "Root-cause triage workflow",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Call diagnose_latest_failure and search_incident_memory for "${target}". Cite exact step logs, propose a safe patch, and validate data contracts.`
            }
          }
        ]
      });
    }
    if (pName === "audit_gold_data_quality") {
      return reply({
        description: "Gold layer quality & PII audit",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "Call list_lake_tables (layer='gold'), get_data_contracts, and scan_table_pii for each Gold table. Summarize freshness, anomalies, and PII risk."
            }
          }
        ]
      });
    }
    return fail(-32602, `Unknown prompt: ${pName}`);
  }

  if (method === "resources/read") {
    const uri = String(params?.uri || "");
    let text: string | null = null;

    if (uri === "datadoctor://contracts") {
      text = JSON.stringify(evaluateDataContracts(), null, 2);
    } else if (uri === "datadoctor://audit/verify") {
      text = JSON.stringify(verifyAuditChain(), null, 2);
    } else if (uri === "datadoctor://incidents/memory") {
      text = JSON.stringify(listIncidentMemory(), null, 2);
    } else if (uri.startsWith("datadoctor://lake/")) {
      const parts = uri.replace("datadoctor://lake/", "").split("/");
      if (parts.length === 2 && ["bronze", "silver", "quarantine", "gold"].includes(parts[0])) {
        const tbl = getLakeTable(parts[0] as "bronze" | "silver" | "quarantine" | "gold", parts[1]);
        if (tbl) {
          text = JSON.stringify({ ...tbl, rows: tbl.rows.slice(0, 25) }, null, 2);
        }
      }
    }

    if (text === null) {
      return fail(-32002, `Resource not found: ${uri}`);
    }

    recordTraceSpan({
      traceId,
      component: "mcp",
      operation: `resources/read:${uri}`,
      status: "OK",
      durationMs: Date.now() - started,
      attributes: { uri }
    });
    appendAuditLog({
      action: "MCP_RESOURCE_READ",
      resource: uri,
      details: "Served MCP resource payload"
    });
    return reply({ contents: [{ uri, mimeType: "application/json", text }] });
  }

  if (method === "tools/call") {
    const toolName = String(params?.name || "");
    const args = (params?.arguments && typeof params.arguments === "object") ? params.arguments : {};
    let resPayload: { content: any[]; isError: boolean };

    switch (toolName) {
      case "list_lake_tables": {
        const layer = args.layer ? String(args.layer) : undefined;
        const synced = listSyncedSqlTables().filter((t) => !layer || t.layer === layer);
        resPayload = textResult(synced);
        break;
      }
      case "query_lake_sql": {
        const sql = String(args.sql || "");
        const result = executeReadOnlyLakeSql(sql, 100);
        resPayload = textResult(result, !result.ok);
        break;
      }
      case "get_pipeline_runs": {
        const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 30);
        const recent = [...ctx.runs].reverse().slice(0, limit).map((r) => ({
          id: r.id,
          pipeline_id: r.pipeline_id,
          pipeline_name: r.pipeline_name,
          status: r.status,
          rows_read: r.rows_read,
          quality_score: r.quality_score,
          backend: r.execution_backend,
          started_at: r.started_at
        }));
        resPayload = textResult(recent);
        break;
      }
      case "search_rag_knowledge": {
        const query = String(args.query || "");
        const topK = Math.min(Math.max(Number(args.topK) || 5, 1), 10);
        const docs = buildRAGDocuments(ctx.pipelines, ctx.runs, ctx.logs);
        const hits = searchRAGIndex(query, docs, topK);
        resPayload = textResult(hits);
        break;
      }
      case "get_data_contracts": {
        resPayload = textResult(evaluateDataContracts());
        break;
      }
      case "scan_table_pii": {
        const layer = String(args.layer || "");
        const tableId = String(args.tableId || "");
        if (!["bronze", "silver", "quarantine", "gold"].includes(layer)) {
          resPayload = textResult({ error: `Invalid layer "${layer}".` }, true);
          break;
        }
        const tbl = getLakeTable(layer as "bronze" | "silver" | "quarantine" | "gold", tableId);
        if (!tbl) {
          resPayload = textResult({ error: `Table ${layer}/${tableId} not found.` }, true);
        } else {
          resPayload = textResult(scanRowsForPII(tbl.rows));
        }
        break;
      }
      case "search_incident_memory": {
        const errorQuery = String(args.errorQuery || "");
        resPayload = textResult(searchIncidentMemory(errorQuery, 5));
        break;
      }
      case "diagnose_latest_failure": {
        const failed = [...ctx.runs].reverse().find((r) => r.status === "FAILED");
        if (!failed) {
          resPayload = textResult({ status: "HEALTHY", message: "No failed pipeline runs found." });
        } else {
          const failedStep = failed.step_runs.find((s) => s.status === "FAILED");
          const similar = searchIncidentMemory(failedStep?.error_message || failed.pipeline_name, 3);
          resPayload = textResult({
            runId: failed.id,
            pipelineName: failed.pipeline_name,
            failedStepId: failedStep?.step_id,
            errorMessage: failedStep?.error_message,
            matchingIncidents: similar
          });
        }
        break;
      }
      default:
        return fail(-32601, `Unknown MCP tool: ${toolName}`);
    }

    recordTraceSpan({
      traceId,
      component: "mcp",
      operation: `tools/call:${toolName}`,
      status: resPayload.isError ? "ERROR" : "OK",
      durationMs: Date.now() - started,
      attributes: { toolName }
    });
    appendAuditLog({
      action: "MCP_TOOL_CALL",
      resource: `mcp/tool/${toolName}`,
      status: resPayload.isError ? "WARN" : "OK",
      details: `Executed MCP tool ${toolName} (trace ${traceId})`
    });

    return reply(resPayload);
  }

  return fail(-32601, `Method not found: ${method}`);
}
