import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateReadOnlySql, executeReadOnlyLakeSql } from "../server/sqlWorkbench";
import { handleMcpJsonRpc, MCP_PROTOCOL_VERSION, MCP_TOOLS } from "../server/mcpServer";
import { redactPII, verifyAuditChain } from "../server/enterpriseSecurity";
import { validatePatchDryRun } from "../server/ragEval";
import { searchIncidentMemory, evaluateAnswerGroundedness } from "../server/incidentMemory";
import { isAllowedExternalApiUrl, listSources, buildGoldReport, buildDatabricksSyncScript } from "../server/multiSourceEngine";

describe("SQL Workbench Read-Only Guardrails", () => {
  it("allows single SELECT, WITH, EXPLAIN, and PRAGMA table_info statements", () => {
    assert.equal(validateReadOnlySql("SELECT * FROM lake_gold_demo LIMIT 10;").ok, true);
    assert.equal(validateReadOnlySql("WITH cte AS (SELECT 1 AS a) SELECT * FROM cte").ok, true);
    assert.equal(validateReadOnlySql("EXPLAIN SELECT 1").ok, true);
    assert.equal(validateReadOnlySql("PRAGMA table_info('lake_gold_demo')").ok, true);
  });

  it("blocks destructive DDL/DML and stacked multi-statement SQL", () => {
    assert.equal(validateReadOnlySql("").ok, false);
    assert.equal(validateReadOnlySql("DROP TABLE lake_gold_demo").ok, false);
    assert.equal(validateReadOnlySql("DELETE FROM lake_gold_demo WHERE id = 1").ok, false);
    assert.equal(validateReadOnlySql("SELECT 1; DROP TABLE lake_gold_demo").ok, false);
    assert.equal(validateReadOnlySql("INSERT INTO lake_gold_demo VALUES (1)").ok, false);
    assert.equal(validateReadOnlySql("ATTACH DATABASE '/tmp/x.db' AS x").ok, false);
  });

  it("executes a real read-only SQLite query", () => {
    const res = executeReadOnlyLakeSql("SELECT 42 AS answer, 'ok' AS status");
    assert.equal(res.ok, true);
    assert.equal(res.rowCount, 1);
    assert.equal(res.rows[0].answer, 42);
    assert.equal(res.rows[0].status, "ok");
  });
});

describe("MCP JSON-RPC 2.0 Server", () => {
  const ctx = { pipelines: [], runs: [], logs: [] };

  it("handles initialize and advertises protocol & capabilities", () => {
    const res = handleMcpJsonRpc({ jsonrpc: "2.0", id: 1, method: "initialize" }, ctx);
    assert.equal(res.status, 200);
    assert.equal(res.payload.result.protocolVersion, MCP_PROTOCOL_VERSION);
    assert.equal(res.payload.result.serverInfo.name, "datadoctor-ai-mcp");
  });

  it("lists all 8 MCP tools and MCP resources", () => {
    const toolsRes = handleMcpJsonRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, ctx);
    assert.equal(toolsRes.payload.result.tools.length, MCP_TOOLS.length);
    assert.ok(toolsRes.payload.result.tools.length >= 8);

    const resourcesRes = handleMcpJsonRpc({ jsonrpc: "2.0", id: 3, method: "resources/list" }, ctx);
    assert.ok(Array.isArray(resourcesRes.payload.result.resources));
    assert.ok(resourcesRes.payload.result.resources.some((r: any) => r.uri === "datadoctor://contracts"));
  });

  it("executes query_lake_sql tool and rejects write SQL", () => {
    const okCall = handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "query_lake_sql", arguments: { sql: "SELECT 100 AS total" } }
      },
      ctx
    );
    assert.equal(okCall.payload.result.isError, false);
    assert.ok(okCall.payload.result.content[0].text.includes("100"));

    const blockedCall = handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "query_lake_sql", arguments: { sql: "DROP TABLE lake_gold" } }
      },
      ctx
    );
    assert.equal(blockedCall.payload.result.isError, true);
  });

  it("executes get_data_contracts and rejects malformed JSON-RPC", () => {
    const contracts = handleMcpJsonRpc(
      { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "get_data_contracts", arguments: {} } },
      ctx
    );
    assert.equal(contracts.payload.result.isError, false);

    const bad = handleMcpJsonRpc({ foo: "bar" }, ctx);
    assert.equal(bad.status, 400);
    assert.equal(bad.payload.error.code, -32600);
  });
});

describe("Security, Patch Validation & Incident Memory", () => {
  it("redacts sensitive PII and API tokens", () => {
    const sample = "Email alice@example.com, SSN 123-45-6789, key sk-abcdefghijklmnopqrstuvwxyz1234";
    const result = redactPII(sample);
    assert.ok(result.sanitized.includes("[REDACTED_EMAIL]"));
    assert.ok(result.sanitized.includes("[REDACTED_SSN]"));
    assert.ok(result.sanitized.includes("[REDACTED_SECRET]"));
    assert.equal(result.redactedCount, 3);
  });

  it("validates safe patches and blocks unsafe or unbalanced code", () => {
    const safe = validatePatchDryRun("df = df.na.drop(subset=['order_id']).dropDuplicates(['order_id'])");
    assert.equal(safe.valid, true);
    assert.equal(safe.safetyScore, 100);

    const unsafe = validatePatchDryRun("import os\nos.system('rm -rf /')");
    assert.equal(unsafe.valid, false);

    const unbalanced = validatePatchDryRun("df.filter((col('a') > 1)");
    assert.equal(unbalanced.valid, false);
  });

  it("retrieves similar incidents from closed-loop memory", () => {
    const hits = searchIncidentMemory("AnalysisException deviceId schema drift", 3);
    assert.ok(hits.length > 0);
    assert.ok(hits[0].similarity > 0);
  });

  it("scores answer groundedness accurately", () => {
    const high = evaluateAnswerGroundedness(
      "Gold revenue is 4250 with 18 clean rows.",
      "Table gold_summary has total_revenue=4250, clean_rows=18."
    );
    assert.equal(high.verdict, "HIGH");
    assert.equal(high.score, 100);

    const low = evaluateAnswerGroundedness(
      "Gold revenue is 999999 with 88888 rows.",
      "Table gold_summary has total_revenue=4250, clean_rows=18."
    );
    assert.equal(low.verdict, "LOW");
    assert.equal(low.score, 0);
  });

  it("verifies immutable SHA-256 audit log chain integrity", () => {
    const check = verifyAuditChain();
    assert.equal(typeof check.valid, "boolean");
    assert.equal(check.valid, true);
  });
});

describe("Multi-Source Ingestion, Gold Report & Databricks SQL Sync", () => {
  it("blocks private/non-HTTPS URLs and allows valid public HTTPS APIs", () => {
    assert.equal(isAllowedExternalApiUrl("https://fakestoreapi.com/products"), true);
    assert.equal(isAllowedExternalApiUrl("https://open.er-api.com/v6/latest/USD"), true);
    assert.equal(isAllowedExternalApiUrl("http://fakestoreapi.com/products"), false);
    assert.equal(isAllowedExternalApiUrl("https://localhost:3000/api/health"), false);
    assert.equal(isAllowedExternalApiUrl("https://169.254.169.254/latest/meta-data"), false);
    assert.equal(isAllowedExternalApiUrl("https://10.0.0.5/internal"), false);
  });

  it("registers all 5 live/free multi-source connectors", () => {
    const sources = listSources();
    assert.ok(sources.length >= 5);
    assert.ok(sources.some((s) => s.id === "src_fakestore_products"));
    assert.ok(sources.some((s) => s.id === "src_fx_rates"));
    assert.ok(sources.some((s) => s.id === "src_amazon_orders"));
    assert.ok(sources.some((s) => s.id === "src_banking_txns"));
  });

  it("builds Gold report shape and Databricks Unity Catalog sync script safely", () => {
    const report = buildGoldReport();
    assert.equal(typeof report.hasData, "boolean");
    assert.ok(Array.isArray(report.revenueByCategory));
    assert.ok(Array.isArray(report.funnel));

    const script = buildDatabricksSyncScript();
    assert.equal(script.schemaName, "workspace.datadoctor_gold");
    assert.ok(script.fullScript.includes("CREATE SCHEMA IF NOT EXISTS workspace.datadoctor_gold"));
  });
});
