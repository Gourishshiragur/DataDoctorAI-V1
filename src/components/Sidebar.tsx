import React from "react";
import { 
  LayoutDashboard, 
  GitFork, 
  Activity, 
  Cpu, 
  Settings, 
  Terminal,
  Database,
  ShieldCheck,
  Zap,
  FileText,
  LineChart,
  MessageSquare,
  User,
  LogOut,
  X,
  Award,
  Globe,
  BarChart3
} from "lucide-react";
import { AuthenticatedUser } from "./AuthModal";

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  settings: { mode: 'Demo' | 'Enterprise' };
  onChangeMode: (mode: 'Demo' | 'Enterprise') => void;
  currentUser: AuthenticatedUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  onCloseMobile?: () => void;
}

export default function Sidebar({
  activeTab,
  setActiveTab,
  settings,
  onChangeMode,
  currentUser,
  onOpenAuth,
  onLogout,
  onCloseMobile
}: SidebarProps) {
  const menuItems = [
    { id: "showcase", label: "Portfolio Showcase", hint: "Architecture, skills & 60s demo", icon: Award },
    { id: "playbook", label: "Architect Playbook", hint: "PySpark, tuning, costs & AI guide", icon: Cpu },
    { id: "dashboard", label: "Dashboard", hint: "Overview & 4-step guide", icon: LayoutDashboard },
    { id: "sources", label: "Live Sources", hint: "APIs, Amazon, Banking & DLQ", icon: Globe },
    { id: "builder", label: "Pipelines", hint: "Upload data & build flows", icon: GitFork },
    { id: "monitor", label: "Runs & Repairs", hint: "Watch live runs & fix errors", icon: Activity },
    { id: "lake", label: "Data Tables", hint: "Raw, cleaned & summary tables", icon: Database },
    { id: "report", label: "Gold Report", hint: "Charts, KPIs & Databricks sync", icon: BarChart3 },
    { id: "conversational_ai", label: "AI Copilot", hint: "Ask questions & fix code", icon: MessageSquare },
    { id: "studio", label: "SQL & MCP Studio", hint: "SQL, MCP tools & agent memory", icon: Terminal },
    { id: "enterprise", label: "Automation & Safety", hint: "Schedules, docs & security", icon: ShieldCheck },
    { id: "settings", label: "Settings", hint: "Free vs Enterprise & API keys", icon: Settings },
  ];

  return (
    <div id="sidebar-container" className="w-64 bg-slate-900 border-r border-slate-800 text-slate-300 flex flex-col h-full shrink-0">
      {/* Brand Header */}
      <div id="sidebar-brand" className="p-5 border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div id="brand-logo-bg" className="bg-cyan-500/15 p-2 rounded-lg border border-cyan-500/30 shrink-0">
            <Zap className="h-5 w-5 text-cyan-400" />
          </div>
          <div className="min-w-0">
            <h1 id="brand-title" className="font-semibold text-lg text-white tracking-tight leading-none truncate">DataDoctor AI</h1>
            <span id="brand-tagline" className="text-[11px] text-slate-400 font-mono tracking-wider mt-1 block">DATA &amp; AI WORKSPACE</span>
          </div>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Mode Switcher */}
      <div id="mode-badge-container" className="p-3.5 mx-4 mt-4 rounded-lg bg-slate-950 border border-slate-800/80 flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 font-medium">Mode</span>
            <span className={`text-[10px] font-mono font-semibold ${settings.mode === "Enterprise" ? "text-amber-400" : "text-emerald-400"}`}>
              {settings.mode === "Enterprise" ? "Cloud & APIs" : "Full Flow Free"}
            </span>
          </div>
          <div className="flex bg-slate-900 border border-slate-800 p-0.5 rounded-md">
            <button
              type="button"
              onClick={() => onChangeMode("Demo")}
              title="Runs the complete workflow right away with built-in free engines — no paid keys needed."
              className={`flex-1 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                settings.mode !== "Enterprise"
                  ? "bg-slate-800 text-cyan-400 border border-slate-700/60"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              Free
            </button>
            <button
              type="button"
              onClick={() => onChangeMode("Enterprise")}
              title="Connect your own paid Databricks, Snowflake, Postgres, or OpenAI/Gemini keys."
              className={`flex-1 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                settings.mode === "Enterprise"
                  ? "bg-slate-800 text-amber-400 border border-slate-700/60"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              Enterprise
            </button>
          </div>
          <p className="text-[10px] text-slate-500 leading-snug">
            {settings.mode === "Enterprise"
              ? "Uses your own cloud clusters & AI keys."
              : "Includes pipelines, lake, AI chat, RAG & security."}
          </p>
        </div>
      </div>

      {/* Nav Menu */}
      <nav id="sidebar-nav" className="flex-1 px-4 py-5 space-y-1 overflow-y-auto">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              id={`nav-item-${item.id}`}
              onClick={() => setActiveTab(item.id)}
              title={item.hint}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors shrink-0 cursor-pointer border ${
                isActive
                  ? "bg-slate-800 text-white border-slate-700/70"
                  : "border-transparent text-slate-400 hover:text-white hover:bg-slate-800/50"
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-cyan-400" : "text-slate-400"}`} />
              <div className="min-w-0 flex-1">
                <span className="text-sm font-medium block leading-tight truncate">{item.label}</span>
                <span className="text-[10px] text-slate-500 block leading-tight mt-0.5 truncate">{item.hint}</span>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Account / Workspace Card */}
      <div className="px-4 py-3 border-t border-slate-800/80">
        {currentUser ? (
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{currentUser.name}</p>
              <p className="text-[10px] text-slate-400 truncate">{currentUser.workspaceName}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-rose-400 cursor-pointer shrink-0"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <User className="h-3.5 w-3.5 text-cyan-400" />
            Sign In / Create Account
          </button>
        )}
      </div>

      {/* Footer */}
      <div id="sidebar-footer" className="px-4 py-3 border-t border-slate-800 text-xs text-slate-500 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
          <span className="whitespace-nowrap">SQLite DB Ready</span>
        </div>
        <span className="font-mono text-[10px] text-emerald-400">FREE</span>
      </div>
    </div>
  );
}
