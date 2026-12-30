export interface DatabricksClusterInfo {
  id: string;
  name: string;
  state: string;
  sparkVersion?: string;
}

export interface DatabricksWarehouseInfo {
  id: string;
  name: string;
  state: string;
  size?: string;
  serverless?: boolean;
}

export interface DatabricksTestResult {
  ok: boolean;
  host: string;
  editionHint: string;
  auth: { ok: boolean; user?: string; error?: string };
  clusters: {
    ok: boolean;
    count: number;
    items: DatabricksClusterInfo[];
    configuredClusterFound?: boolean;
    note?: string;
  };
  warehouses: {
    ok: boolean;
    count: number;
    items: DatabricksWarehouseInfo[];
    note?: string;
  };
  sqlProbe?: {
    ok: boolean;
    warehouseId: string;
    warehouseName: string;
    result?: string;
    error?: string;
  };
  recommendation: string;
}

export function normalizeAndValidateDatabricksHost(rawHost: string): string | null {
  const trimmed = (rawHost || "").trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  const candidate = trimmed.startsWith("http://") || trimmed.startsWith("https://")
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") return null;
    const h = parsed.hostname.toLowerCase();
    const isOfficialDomain =
      h.endsWith(".databricks.com") ||
      h.endsWith(".azuredatabricks.net") ||
      h.endsWith(".gcp.databricks.com") ||
      h === "community.cloud.databricks.com";
    if (!isOfficialDomain) return null;
    return `https://${parsed.hostname}`;
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout(url: string, options: RequestInit, timeoutMs = 10000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function testDatabricksConnection(input: {
  host: string;
  token: string;
  clusterId?: string;
}): Promise<DatabricksTestResult> {
  const host = normalizeAndValidateDatabricksHost(input.host);
  const token = (input.token || "").trim();
  const configuredClusterId = (input.clusterId || "").trim();

  if (!host) {
    return {
      ok: false,
      host: (input.host || "").trim(),
      editionHint: "Invalid Host",
      auth: { ok: false, error: "Host must be a valid Databricks workspace URL (e.g. dbc-xxxx.cloud.databricks.com or adb-xxxx.azuredatabricks.net)." },
      clusters: { ok: false, count: 0, items: [] },
      warehouses: { ok: false, count: 0, items: [] },
      recommendation: "Copy the exact workspace URL from your Databricks browser bar (no /login or trailing paths)."
    };
  }

  if (!token) {
    return {
      ok: false,
      host,
      editionHint: "Missing Token",
      auth: { ok: false, error: "Enter your Databricks Personal Access Token (PAT) starting with dapi..." },
      clusters: { ok: false, count: 0, items: [] },
      warehouses: { ok: false, count: 0, items: [] },
      recommendation: "In Databricks, open User Settings → Developer → Access Tokens → Generate New Token."
    };
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  // 1. Verify authentication
  let auth: DatabricksTestResult["auth"] = { ok: false };
  try {
    const meRes = await fetchJsonWithTimeout(`${host}/api/2.0/current-user/me`, { headers });
    if (meRes.ok) {
      const meData = await meRes.json();
      auth = { ok: true, user: meData.userName || meData.displayName || "Authenticated user" };
    } else {
      auth = { ok: false, error: `HTTP ${meRes.status}: Token rejected or expired.` };
    }
  } catch (err: any) {
    auth = { ok: false, error: err?.name === "AbortError" ? "Connection timed out." : (err?.message || "Network error") };
  }

  // 2. Check classic / interactive clusters
  let clusters: DatabricksTestResult["clusters"] = { ok: false, count: 0, items: [] };
  if (auth.ok) {
    try {
      const cRes = await fetchJsonWithTimeout(`${host}/api/2.0/clusters/list`, { headers });
      if (cRes.ok) {
        const cData = await cRes.json();
        const items: DatabricksClusterInfo[] = (cData.clusters || []).map((c: any) => ({
          id: String(c.cluster_id),
          name: String(c.cluster_name || "Unnamed Cluster"),
          state: String(c.state || "UNKNOWN"),
          sparkVersion: c.spark_version ? String(c.spark_version) : undefined
        }));
        const found = configuredClusterId ? items.some((c) => c.id === configuredClusterId) : undefined;
        clusters = {
          ok: true,
          count: items.length,
          items,
          configuredClusterFound: found,
          note:
            items.length === 0
              ? "0 classic clusters detected (normal on Databricks Free Edition, which uses Serverless SQL Warehouses)."
              : configuredClusterId && !found
              ? `Configured Cluster ID "${configuredClusterId}" was not found (it may have expired). Clear it to auto-pick an active cluster.`
              : undefined
        };
      } else {
        clusters = { ok: false, count: 0, items: [], note: `Clusters API returned HTTP ${cRes.status}.` };
      }
    } catch (err: any) {
      clusters = { ok: false, count: 0, items: [], note: err?.message || "Failed to list clusters." };
    }
  }

  // 3. Check Serverless SQL Warehouses (Databricks Free Edition!)
  let warehouses: DatabricksTestResult["warehouses"] = { ok: false, count: 0, items: [] };
  if (auth.ok) {
    try {
      const wRes = await fetchJsonWithTimeout(`${host}/api/2.0/sql/warehouses`, { headers });
      if (wRes.ok) {
        const wData = await wRes.json();
        const items: DatabricksWarehouseInfo[] = (wData.warehouses || []).map((w: any) => ({
          id: String(w.id),
          name: String(w.name || "SQL Warehouse"),
          state: String(w.state || "UNKNOWN"),
          size: w.cluster_size ? String(w.cluster_size) : undefined,
          serverless: Boolean(w.enable_serverless_compute)
        }));
        warehouses = {
          ok: true,
          count: items.length,
          items,
          note:
            items.length === 0
              ? "No SQL Warehouses found yet. Open SQL Warehouses in Databricks to create a free Serverless warehouse."
              : undefined
        };
      } else {
        warehouses = { ok: false, count: 0, items: [], note: `SQL Warehouses API returned HTTP ${wRes.status}.` };
      }
    } catch (err: any) {
      warehouses = { ok: false, count: 0, items: [], note: err?.message || "Failed to list SQL warehouses." };
    }
  }

  // 4. Optional live SQL probe against a RUNNING warehouse
  let sqlProbe: DatabricksTestResult["sqlProbe"] = undefined;
  const activeWarehouse =
    warehouses.items.find((w) => w.state === "RUNNING") || warehouses.items[0];
  if (auth.ok && activeWarehouse && activeWarehouse.state === "RUNNING") {
    try {
      const stmtRes = await fetchJsonWithTimeout(
        `${host}/api/2.0/sql/statements`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            warehouse_id: activeWarehouse.id,
            statement: "SELECT 'DataDoctor AI Connected' AS status, current_timestamp() AS checked_at",
            wait_timeout: "15s"
          })
        },
        18000
      );
      if (stmtRes.ok) {
        const stmtData = await stmtRes.json();
        const row = stmtData?.result?.data_array?.[0];
        if (stmtData?.status?.state === "SUCCEEDED" && row) {
          sqlProbe = {
            ok: true,
            warehouseId: activeWarehouse.id,
            warehouseName: activeWarehouse.name,
            result: row.join(" · ")
          };
        } else {
          sqlProbe = {
            ok: false,
            warehouseId: activeWarehouse.id,
            warehouseName: activeWarehouse.name,
            error: stmtData?.status?.error?.message || `Statement state: ${stmtData?.status?.state || "UNKNOWN"}`
          };
        }
      } else {
        sqlProbe = {
          ok: false,
          warehouseId: activeWarehouse.id,
          warehouseName: activeWarehouse.name,
          error: `HTTP ${stmtRes.status}`
        };
      }
    } catch (err: any) {
      sqlProbe = {
        ok: false,
        warehouseId: activeWarehouse.id,
        warehouseName: activeWarehouse.name,
        error: err?.message || "SQL probe failed"
      };
    }
  }

  const hasRunningCluster = clusters.items.some((c) => c.state === "RUNNING");
  const hasRunningWarehouse = warehouses.items.some((w) => w.state === "RUNNING");
  const editionHint =
    warehouses.count > 0 && clusters.count === 0
      ? "Databricks Free Edition (Serverless SQL)"
      : clusters.count > 0
      ? "Classic / Interactive Cluster Workspace"
      : auth.ok
      ? "Authenticated (No Compute Active)"
      : "Not Connected";

  let recommendation = "";
  if (!auth.ok) {
    recommendation = "Double-check your Databricks Workspace Host and generate a fresh Personal Access Token (PAT).";
  } else if (hasRunningCluster) {
    recommendation = "Classic cluster is RUNNING and ready for pipeline testing.";
  } else if (sqlProbe?.ok) {
    recommendation = `Connected to Free Edition Serverless SQL Warehouse "${sqlProbe.warehouseName}"!`;
  } else if (hasRunningWarehouse) {
    recommendation = "SQL Warehouse is running—you can run SQL checks directly against Databricks Free Edition.";
  } else if (warehouses.count > 0) {
    recommendation = `Found SQL Warehouse "${warehouses.items[0].name}" (${warehouses.items[0].state}). Start it in Databricks and click Test again.`;
  } else if (clusters.count > 0) {
    recommendation = `Found cluster "${clusters.items[0].name}" (${clusters.items[0].state}). Start it in Databricks Compute (takes ~3 min) and retry.`;
  } else {
    recommendation = "Your token works, but no cluster or SQL warehouse exists yet. In Databricks Free Edition, go to SQL Warehouses and start the Serverless Starter Warehouse.";
  }

  return {
    ok: auth.ok && (hasRunningCluster || hasRunningWarehouse || Boolean(sqlProbe?.ok)),
    host,
    editionHint,
    auth,
    clusters,
    warehouses,
    sqlProbe,
    recommendation
  };
}

export interface DatabricksSqlStepResult {
  step: string;
  statement: string;
  ok: boolean;
  columns?: string[];
  rows?: any[][];
  error?: string;
  durationMs: number;
}

export async function runDatabricksSqlPipeline(input: {
  host: string;
  token: string;
  warehouseId?: string;
}): Promise<{ ok: boolean; warehouseId?: string; warehouseName?: string; steps: DatabricksSqlStepResult[]; error?: string }> {
  const host = normalizeAndValidateDatabricksHost(input.host);
  const token = (input.token || "").trim();
  if (!host || !token) {
    return { ok: false, steps: [], error: "Valid Databricks host and PAT token are required in Settings." };
  }

  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  let whId = (input.warehouseId || "").trim();
  let whName = whId;

  if (!whId) {
    try {
      const wRes = await fetchJsonWithTimeout(`${host}/api/2.0/sql/warehouses`, { headers });
      if (!wRes.ok) {
        return { ok: false, steps: [], error: `Could not list SQL Warehouses (HTTP ${wRes.status}).` };
      }
      const wData = await wRes.json();
      const items: any[] = wData.warehouses || [];
      const running = items.find((w) => w.state === "RUNNING") || items[0];
      if (!running) {
        return { ok: false, steps: [], error: "No Serverless SQL Warehouse found in this Databricks workspace." };
      }
      whId = String(running.id);
      whName = String(running.name || whId);
      if (running.state !== "RUNNING") {
        return { ok: false, warehouseId: whId, warehouseName: whName, steps: [], error: `Warehouse "${whName}" is ${running.state}. Start it in Databricks SQL Warehouses first.` };
      }
    } catch (err: any) {
      return { ok: false, steps: [], error: err?.message || "Failed to reach Databricks SQL Warehouses." };
    }
  }

  const statements = [
    {
      step: "1. Bronze — Raw Events Check",
      statement: `SELECT * FROM VALUES ('AMZ-101','Electronics',149.99), ('AMZ-102','Home',64.50), ('AMZ-103','Electronics',299.00) AS bronze(order_id, category, amount)`
    },
    {
      step: "2. Silver — Clean & Deduplicate",
      statement: `SELECT DISTINCT order_id, category, CAST(amount AS DOUBLE) AS clean_amount FROM VALUES ('AMZ-101','Electronics',149.99), ('AMZ-101','Electronics',149.99), ('AMZ-102','Home',64.50), ('AMZ-103','Electronics',299.00) AS bronze(order_id, category, amount) WHERE amount IS NOT NULL`
    },
    {
      step: "3. Gold — Category Revenue KPIs",
      statement: `SELECT category, COUNT(*) AS orders, ROUND(SUM(amount), 2) AS total_revenue FROM VALUES ('AMZ-101','Electronics',149.99), ('AMZ-102','Home',64.50), ('AMZ-103','Electronics',299.00) AS silver(order_id, category, amount) GROUP BY category ORDER BY total_revenue DESC`
    }
  ];

  const results: DatabricksSqlStepResult[] = [];
  for (const s of statements) {
    const start = Date.now();
    try {
      const res = await fetchJsonWithTimeout(
        `${host}/api/2.0/sql/statements`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ warehouse_id: whId, statement: s.statement, wait_timeout: "25s" })
        },
        28000
      );
      if (!res.ok) {
        results.push({ step: s.step, statement: s.statement, ok: false, error: `HTTP ${res.status}`, durationMs: Date.now() - start });
        continue;
      }
      const data = await res.json();
      if (data?.status?.state === "SUCCEEDED") {
        const cols = (data?.manifest?.schema?.columns || []).map((c: any) => String(c.name));
        const rows = data?.result?.data_array || [];
        results.push({ step: s.step, statement: s.statement, ok: true, columns: cols, rows, durationMs: Date.now() - start });
      } else {
        results.push({
          step: s.step,
          statement: s.statement,
          ok: false,
          error: data?.status?.error?.message || `State: ${data?.status?.state || "UNKNOWN"}`,
          durationMs: Date.now() - start
        });
      }
    } catch (err: any) {
      results.push({ step: s.step, statement: s.statement, ok: false, error: err?.message || "Execution error", durationMs: Date.now() - start });
    }
  }

  return {
    ok: results.every((r) => r.ok),
    warehouseId: whId,
    warehouseName: whName,
    steps: results
  };
}

