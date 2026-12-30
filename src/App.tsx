import React, { useState, useEffect } from "react";
import { Menu, Zap } from "lucide-react";
import Sidebar from "./components/Sidebar";
import DashboardView from "./components/DashboardView";
import PipelineBuilderView from "./components/PipelineBuilderView";
import MonitorRepairView from "./components/MonitorRepairView";
import SettingsView from "./components/SettingsView";
import ConversationalAIView from "./components/ConversationalAIView";
import DataLakeExplorerView from "./components/DataLakeExplorerView";
import EnterpriseHubView from "./components/EnterpriseHubView";
import SeniorStudioView from "./components/SeniorStudioView";
import IngestionHubView from "./components/IngestionHubView";
import GoldReportView from "./components/GoldReportView";
import PortfolioShowcaseView from "./components/PortfolioShowcaseView";
import ArchitectPlaybookView from "./components/ArchitectPlaybookView";
import AuthModal, { AuthenticatedUser } from "./components/AuthModal";
import { Pipeline, PipelineRun, CredentialSettings } from "./types";

const SESSION_KEY = "datadoctor_session_token";

export default function App() {
  const [activeTab, setActiveTab] = useState<string>("showcase");
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [runs, setRuns] = useState<PipelineRun[]>([]);
  const [settings, setSettings] = useState<CredentialSettings>({ mode: "Demo" });
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthenticatedUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navigateTab = (tab: string) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  // Initial data loader
  const loadData = () => {
    fetch("/api/pipelines")
      .then(res => res.json())
      .then(setPipelines)
      .catch(e => console.error("Error loading pipelines", e));

    fetch("/api/runs")
      .then(res => res.json())
      .then(setRuns)
      .catch(e => console.error("Error loading runs", e));

    fetch("/api/settings")
      .then(res => res.json())
      .then(setSettings)
      .catch(e => console.error("Error loading settings", e));
  };

  useEffect(() => {
    loadData();
    const token = sessionStorage.getItem(SESSION_KEY);
    if (token) {
      fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` }
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.authenticated && data.user) {
            setCurrentUser(data.user);
          } else {
            sessionStorage.removeItem(SESSION_KEY);
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleAuthenticated = (user: AuthenticatedUser, token: string) => {
    sessionStorage.setItem(SESSION_KEY, token);
    setCurrentUser(user);
  };

  const handleLogout = async () => {
    const token = sessionStorage.getItem(SESSION_KEY);
    if (token) {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      }).catch(() => {});
    }
    sessionStorage.removeItem(SESSION_KEY);
    setCurrentUser(null);
  };

  // Poll runs if there is an active running pipeline
  useEffect(() => {
    let interval: any = null;
    if (activeRunId) {
      interval = setInterval(() => {
        fetch("/api/runs")
          .then(res => res.json())
          .then((data: PipelineRun[]) => {
            setRuns(data);
            const current = data.find(r => r.id === activeRunId);
            if (current && current.status !== "RUNNING") {
              setActiveRunId(null);
            }
          })
          .catch(e => console.error("Error polling runs", e));
      }, 2000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [activeRunId]);

  const handleSavePipeline = (pipeline: Pipeline) => {
    fetch("/api/pipelines", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pipeline)
    })
      .then(res => res.json())
      .then(() => {
        loadData();
      })
      .catch(e => console.error("Error saving pipeline", e));
  };

  const handleRunPipeline = (pipelineId: string, resumeRunId?: string) => {
    fetch("/api/pipelines/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pipelineId, resumeRunId })
    })
      .then(res => res.json())
      .then((data) => {
        if (data.success) {
          setActiveRunId(data.runId);
          loadData();
          // Immediately redirect to Monitor screen to watch execution live
          setActiveTab("monitor");
        }
      })
      .catch(e => console.error("Error running pipeline", e));
  };

  const handleSaveSettings = (updated: CredentialSettings) => {
    setSettings(updated);
    loadData();
  };

  const handleChangeMode = (newMode: 'Demo' | 'Enterprise') => {
    const updated = { ...settings, mode: newMode };
    setSettings(updated);
    fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: newMode })
    })
      .then((res) => res.json())
      .then(() => loadData())
      .catch((e) => console.error("Error switching mode", e));
  };

  return (
    <div
      id="app-container"
      className="flex flex-col lg:flex-row h-screen w-screen bg-slate-950 text-slate-100 overflow-hidden font-sans"
    >
      {/* Mobile / Tablet compact header bar */}
      <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-slate-900 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="bg-cyan-500/15 p-1.5 rounded-lg border border-cyan-500/30 shrink-0">
            <Zap className="h-4 w-4 text-cyan-400" />
          </div>
          <span className="font-semibold text-sm text-white truncate">DataDoctor AI</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>
      </header>

      {/* Desktop fixed sidebar */}
      <div className="hidden lg:flex h-full shrink-0">
        <Sidebar
          activeTab={activeTab}
          setActiveTab={navigateTab}
          settings={settings}
          onChangeMode={handleChangeMode}
          currentUser={currentUser}
          onOpenAuth={() => setAuthModalOpen(true)}
          onLogout={handleLogout}
        />
      </div>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-50 flex h-full max-w-[85vw]">
            <Sidebar
              activeTab={activeTab}
              setActiveTab={navigateTab}
              settings={settings}
              onChangeMode={handleChangeMode}
              currentUser={currentUser}
              onOpenAuth={() => {
                setMobileMenuOpen(false);
                setAuthModalOpen(true);
              }}
              onLogout={handleLogout}
              onCloseMobile={() => setMobileMenuOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main viewport */}
      <main id="main-viewport" className="flex-1 overflow-y-auto overflow-x-hidden bg-slate-950 p-4 sm:p-6 lg:p-8">
        {activeTab === "showcase" && (
          <PortfolioShowcaseView
            onNavigate={navigateTab}
            onRefreshData={loadData}
          />
        )}

        {activeTab === "playbook" && (
          <ArchitectPlaybookView onNavigate={navigateTab} />
        )}

        {activeTab === "sources" && (
          <IngestionHubView
            onNavigateToReport={() => navigateTab("report")}
            onNavigateToLake={() => navigateTab("lake")}
            onRefreshData={loadData}
          />
        )}

        {activeTab === "report" && (
          <GoldReportView onRefreshData={loadData} />
        )}

        {activeTab === "dashboard" && (
          <DashboardView 
            pipelines={pipelines} 
            runs={runs} 
            onViewRun={(runId) => {
              setActiveRunId(runId);
              setActiveTab("monitor");
            }}
            onNavigateToBuilder={() => setActiveTab("builder")}
            onNavigateToMonitor={() => setActiveTab("monitor")}
            onNavigateToLake={() => setActiveTab("lake")}
            onNavigateToCopilot={() => setActiveTab("conversational_ai")}
            onNavigateToEnterprise={() => setActiveTab("enterprise")}
            onRunPipeline={handleRunPipeline}
          />
        )}

        {activeTab === "builder" && (
          <PipelineBuilderView 
            onSavePipeline={handleSavePipeline} 
            onRunPipeline={handleRunPipeline} 
            onNavigateToLake={() => setActiveTab("lake")}
          />
        )}

        {activeTab === "monitor" && (
          <MonitorRepairView 
            pipelines={pipelines} 
            runs={runs} 
            activeRunId={activeRunId} 
            onRunPipeline={handleRunPipeline}
            onRefreshRuns={loadData}
            onNavigateToLake={() => setActiveTab("lake")}
          />
        )}

        {activeTab === "lake" && (
          <DataLakeExplorerView
            onRunSamplePipeline={() => {
              const target =
                pipelines.find((p) => p.id === "pipeline_medallion_batch") ||
                pipelines[0];
              if (target) {
                handleRunPipeline(target.id);
              } else {
                setActiveTab("builder");
              }
            }}
            onNavigateToBuilder={() => setActiveTab("builder")}
          />
        )}

        {activeTab === "conversational_ai" && (
          <ConversationalAIView
            pipelines={pipelines}
            onRunPipeline={(pipelineId) => {
              loadData();
              handleRunPipeline(pipelineId);
            }}
            onRefreshData={loadData}
          />
        )}

        {activeTab === "studio" && (
          <SeniorStudioView />
        )}

        {activeTab === "enterprise" && (
          <EnterpriseHubView
            pipelines={pipelines}
            onNavigateToLake={() => setActiveTab("lake")}
          />
        )}

        {activeTab === "settings" && (
          <SettingsView 
            onSaveSettings={handleSaveSettings} 
          />
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
