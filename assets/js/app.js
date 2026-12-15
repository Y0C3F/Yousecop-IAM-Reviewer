/* ============================================================================
   Access Review Copilot — React 18 IAM Governance UI
   ============================================================================ */
(() => {
  const { useState, useEffect, useMemo, useRef } = React;
  const h = React.createElement;
  const ENG = window.IAM_ENGINE;

  const NAV_ITEMS = [
    { id: "dashboard", label: "Dashboard", icon: "layout-dashboard" },
    { id: "reviewer", label: "Vue Reviewer", icon: "user-check" },
    { id: "explorer", label: "Explorer & Import", icon: "table-2" },
    { id: "guide", label: "Guide Import & Sources", icon: "book-open" },
    { id: "campaigns", label: "Campagnes Manager", icon: "users" },
    { id: "compliance", label: "ISO 27001 & SOX", icon: "shield-check" },
    { id: "settings", label: "Paramètres", icon: "settings" }
  ];

  function riskBadgeStyle(level) {
    if (level === "Critical") return { background: "#ffe4e6", color: "#be123c" };
    if (level === "High") return { background: "#fef3c7", color: "#b45309" };
    if (level === "Medium") return { background: "#eff6ff", color: "#1d4ed8" };
    return { background: "#ecfdf5", color: "#047857" };
  }

  function recBadgeStyle(rec) {
    if (rec === "Révoquer") return { background: "#ffe4e6", color: "#be123c" };
    if (rec === "Réviser") return { background: "#fef3c7", color: "#b45309" };
    return { background: "#ecfdf5", color: "#047857" };
  }

  function App() {
    const [activeView, setActiveView] = useState("dashboard");
    const [records, setRecords] = useState([]);
    const [decisions, setDecisions] = useState({});
    const [activityLog, setActivityLog] = useState([]);
    const [settings, setSettings] = useState({
      dormantThreshold: 90,
      anomalyThresholdPct: 5,
      reviewerName: "Y0C3F (IAM Reviewer)"
    });
    const [managerFilter, setManagerFilter] = useState("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [recFilter, setRecFilter] = useState("all");
    const [commentDrafts, setCommentDrafts] = useState({});
    const [toastMsg, setToastMsg] = useState("");
    const [loaded, setLoaded] = useState(false);
    const fileInputRef = useRef(null);

    const notify = (msg) => {
      setToastMsg(msg);
      setTimeout(() => setToastMsg(""), 2800);
    };

    // Initial load from IndexedDB + URL ?manager=... support
    useEffect(() => {
      const params = new URLSearchParams(window.location.search);
      const urlMgr = params.get("manager");
      if (urlMgr) {
        setManagerFilter(urlMgr);
        setActiveView("reviewer");
      }

      ENG.loadState().then((saved) => {
        if (saved && Array.isArray(saved.records) && saved.records.length) {
          setRecords(saved.records);
          setDecisions(saved.decisions || {});
          setActivityLog(saved.activityLog || []);
          if (saved.settings) setSettings((s) => ({ ...s, ...saved.settings }));
        } else {
          const sample = ENG.generateSampleDataset();
          setRecords(sample);
          setActivityLog([
            { id: 1, text: `Dataset Entreprise chargé (${sample.length} droits d'accès)`, time: "À l'instant", color: "#1d6fdc" },
            { id: 2, text: "Analyse Peer-Group (<5%) & Comptes Dormants activée", time: "À l'instant", color: "#10b981" }
          ]);
        }
        setLoaded(true);
      });
    }, []);

    // Persist to IndexedDB whenever state changes
    useEffect(() => {
      if (!loaded) return;
      ENG.saveState({ records, decisions, activityLog, settings });
    }, [loaded, records, decisions, activityLog, settings]);

    useEffect(() => {
      if (typeof lucide !== "undefined") lucide.createIcons();
    });

    const analyzed = useMemo(
      () => ENG.analyzeRecords(records, settings.dormantThreshold, settings.anomalyThresholdPct),
      [records, settings.dormantThreshold, settings.anomalyThresholdPct]
    );

    const rubberStats = useMemo(() => ENG.detectRubberStamping(decisions), [decisions]);
    const flaggedReviewers = useMemo(
      () => Object.entries(rubberStats).filter(([, v]) => v.flagged),
      [rubberStats]
    );

    const managers = useMemo(() => [...new Set(analyzed.map((a) => a.manager))], [analyzed]);

    const filteredAnalyzed = useMemo(() => {
      const q = searchQuery.trim().toLowerCase();
      return analyzed.filter((a) => {
        if (managerFilter !== "all" && a.manager !== managerFilter) return false;
        if (recFilter !== "all" && a.recommendation !== recFilter) return false;
        if (q && !`${a.user} ${a.manager} ${a.service} ${a.app} ${a.role}`.toLowerCase().includes(q)) return false;
        return true;
      });
    }, [analyzed, managerFilter, recFilter, searchQuery]);

    // KPIs
    const kpis = useMemo(() => {
      const total = analyzed.length;
      const dormant = analyzed.filter((a) => a.isDormant).length;
      const anomalies = analyzed.filter((a) => a.isPeerAnomaly).length;
      const revokeRec = analyzed.filter((a) => a.recommendation === "Révoquer").length;
      const reviewRec = analyzed.filter((a) => a.recommendation === "Réviser").length;
      const keepRec = analyzed.filter((a) => a.recommendation === "Conserver").length;
      const decided = analyzed.filter((a) => decisions[a.id]).length;
      const approved = analyzed.filter((a) => decisions[a.id]?.action === "approved").length;
      const revoked = analyzed.filter((a) => decisions[a.id]?.action === "revoked").length;
      const completionPct = total ? Math.round((decided / total) * 100) : 0;
      return { total, dormant, anomalies, revokeRec, reviewRec, keepRec, decided, approved, revoked, completionPct };
    }, [analyzed, decisions]);

    // Group by user for Vue Reviewer
    const usersGrouped = useMemo(() => {
      const map = {};
      filteredAnalyzed.forEach((a) => {
        if (!map[a.user]) {
          map[a.user] = { user: a.user, manager: a.manager, service: a.service, jobTitle: a.jobTitle, items: [] };
        }
        map[a.user].items.push(a);
      });
      return Object.values(map);
    }, [filteredAnalyzed]);

    function handleDecision(item, action) {
      const comment = (commentDrafts[item.id] ?? decisions[item.id]?.comment ?? "").trim();
      if (item.requiresComment && !comment) {
        notify(`Commentaire obligatoire pour ${item.user} — ${item.role} (${item.riskLevel})`);
        return;
      }
      const now = new Date();
      const entry = {
        action,
        comment,
        reviewer: settings.reviewerName,
        timestamp: now.toISOString().slice(0, 19).replace("T", " "),
        tsMs: now.getTime()
      };
      setDecisions((prev) => ({ ...prev, [item.id]: entry }));
      setActivityLog((prev) => [
        {
          id: Date.now(),
          text: `${settings.reviewerName} a ${action === "approved" ? "approuvé" : "révoqué"} ${item.role} (${item.user})`,
          time: now.toLocaleTimeString([], { hour12: false }),
          color: action === "approved" ? "#10b981" : "#ef4444"
        },
        ...prev.slice(0, 14)
      ]);
      notify(`${action === "approved" ? "Approuvé" : "Révoqué"} : ${item.user} — ${item.role}`);
    }

    async function handleFileUpload(e) {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = await ENG.parseImportFile(file);
        if (!parsed.length) return notify("Aucune ligne trouvée dans le fichier");
        setRecords(parsed);
        setDecisions({});
        setActivityLog((prev) => [
          { id: Date.now(), text: `Importé ${parsed.length} accès depuis ${file.name}`, time: "À l'instant", color: "#1d6fdc" },
          ...prev.slice(0, 14)
        ]);
        notify(`Importé ${parsed.length} droits d'accès depuis ${file.name}`);
      } catch (err) {
        notify(`Erreur import : ${err.message}`);
      } finally {
        e.target.value = "";
      }
    }

    function downloadSampleCsv() {
      const csv = [
        "utilisateur,manager,service,poste,application,role,sensibilite,derniere_connexion,date_attribution",
        "Elena Vance,Victoria Sterling,Finance,Financial Analyst,AWS Production,IAM_AdministratorAccess,Critical,2026-04-10,2025-10-01",
        "Marcus Chen,Victoria Sterling,Finance,Financial Analyst,SAP ERP,Finance_Read_GL,Medium,2026-12-10,2025-06-15",
        "David Miller,Y0C3F,IT Operations,Systems Engineer,Microsoft Entra ID,Global_Administrator,Critical,2026-06-01,2025-01-20"
      ].join("\n");
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Access_Review_Sample.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ── View Renderers ───────────────────────────────────────────────────────
    function renderDashboard() {
      const maxBar = Math.max(1, kpis.total);
      const pctKeep = Math.round((kpis.keepRec / maxBar) * 100);
      const pctRev = Math.round((kpis.reviewRec / maxBar) * 100);
      const pctRevoke = Math.round((kpis.revokeRec / maxBar) * 100);

      return h("div", { className: "space-y-5" },
        // Royal-Blue Hero Card (Matches reference image)
        h("div", { className: "arc-hero space-y-4" },
          h("div", { className: "flex flex-wrap items-center justify-between gap-3" },
            h("div", null,
              h("h2", { className: "text-xl font-extrabold" }, "Welcome back, IAM Reviewer"),
              h("p", { className: "text-xs text-sky-100/90 mt-0.5" },
                `Seuil dormant : ${settings.dormantThreshold}j · Anomalie Peer-Group : <${settings.anomalyThresholdPct}% · Mapping ISO 27001 (A.5.15, A.5.18) & SOX`)
            ),
            h("div", { className: "flex flex-wrap gap-2" },
              h("button", {
                className: "px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold border border-white/25 cursor-pointer",
                onClick: () => fileInputRef.current?.click()
              }, "Importer CSV / XLSX"),
              h("button", {
                className: "px-3.5 py-2 rounded-lg bg-white text-blue-800 hover:bg-sky-50 text-xs font-bold cursor-pointer",
                onClick: () => ENG.exportAuditPdfReport(analyzed, decisions, rubberStats, settings)
              }, "Rapport PDF Audit")
            )
          ),
          h("div", { className: "grid grid-cols-2 lg:grid-cols-4 gap-3" },
            h("div", { className: "arc-hero-tile" },
              h("div", { className: "text-[11px] text-sky-100" }, "Droits Analysés"),
              h("div", { className: "text-2xl font-extrabold mt-1" }, kpis.total),
              h("div", { className: "text-[11px] text-sky-100/80 mt-0.5" }, `${managers.length} managers`)
            ),
            h("div", { className: "arc-hero-tile" },
              h("div", { className: "text-[11px] text-sky-100" }, `Comptes Dormants (≥${settings.dormantThreshold}j)`),
              h("div", { className: "text-2xl font-extrabold mt-1" }, kpis.dormant),
              h("div", { className: "text-[11px] text-amber-200 mt-0.5" }, "Revue prioritaire")
            ),
            h("div", { className: "arc-hero-tile" },
              h("div", { className: "text-[11px] text-sky-100" }, `Anomalies Peer (<${settings.anomalyThresholdPct}%)`),
              h("div", { className: "text-2xl font-extrabold mt-1" }, kpis.anomalies),
              h("div", { className: "text-[11px] text-rose-200 mt-0.5" }, "Écart au groupe métier")
            ),
            h("div", { className: "arc-hero-tile" },
              h("div", { className: "text-[11px] text-sky-100" }, "Avancement Campagne"),
              h("div", { className: "text-2xl font-extrabold mt-1" }, `${kpis.completionPct}%`),
              h("div", { className: "text-[11px] text-emerald-200 mt-0.5" }, `${kpis.decided}/${kpis.total} statués`)
            )
          )
        ),

        // 4 White Metric Cards with Color-Coded Progress Bars
        h("div", { className: "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" },
          [
            { label: "Total Entitlements", val: kpis.total, pct: 100, col: "#1d6fdc", sub: `${usersGrouped.length} utilisateurs` },
            { label: "Conserver (Bas Risque)", val: kpis.keepRec, pct: pctKeep, col: "#10b981", sub: `${pctKeep}% du périmètre` },
            { label: "À Réviser / Dormants", val: kpis.reviewRec, pct: pctRev, col: "#f59e0b", sub: `${kpis.dormant} dormants détectés` },
            { label: "À Révoquer (Critique)", val: kpis.revokeRec, pct: pctRevoke, col: "#7c3aed", sub: `${kpis.revoked} déjà ${kpis.revoked > 1 ? "révoqués" : "révoqué"}` }
          ].map((m, i) =>
            h("div", { key: i, className: "arc-card space-y-2.5" },
              h("div", { className: "flex items-center justify-between text-xs text-slate-500 font-semibold" },
                h("span", null, m.label),
                h("span", { className: "arc-pill", style: { background: `${m.col}18`, color: m.col } }, `${m.pct}%`)
              ),
              h("div", { className: "text-2xl font-extrabold text-slate-900" }, m.val),
              h("div", { className: "arc-bar-track" },
                h("div", { className: "arc-bar-fill", style: { width: `${m.pct}%`, background: m.col } })
              ),
              h("div", { className: "text-[11px] text-slate-400" }, m.sub)
            )
          )
        ),

        // Middle Grid: Horizontal Analytics + Live Activity
        h("div", { className: "grid grid-cols-1 lg:grid-cols-12 gap-4" },
          h("div", { className: "arc-card lg:col-span-8 space-y-4" },
            h("div", { className: "flex items-center justify-between" },
              h("div", null,
                h("h3", { className: "text-sm font-extrabold text-slate-900" }, "Risk & Recommendation Analytics"),
                h("p", { className: "text-xs text-slate-500" }, "Répartition automatique : Sensibilité × Inactivité × Écart au groupe")
              ),
              h("div", { className: "flex gap-1.5" },
                [60, 90, 180].map((d) =>
                  h("button", {
                    key: d,
                    className: settings.dormantThreshold === d ? "arc-btn-primary text-xs" : "arc-btn-secondary text-xs",
                    onClick: () => setSettings((s) => ({ ...s, dormantThreshold: d }))
                  }, `${d}j`)
                )
              )
            ),
            h("div", { className: "space-y-3" },
              [
                { name: "Recommandé : Conserver", count: kpis.keepRec, pct: pctKeep },
                { name: "Recommandé : Réviser", count: kpis.reviewRec, pct: pctRev },
                { name: "Recommandé : Révoquer", count: kpis.revokeRec, pct: pctRevoke }
              ].map((b, idx) =>
                h("div", { key: idx, className: "space-y-1" },
                  h("div", { className: "flex justify-between text-xs font-semibold text-slate-700" },
                    h("span", null, b.name),
                    h("span", null, `${b.count} accès (${b.pct}%)`)
                  ),
                  h("div", { className: "arc-h-bar-track" },
                    h("div", { className: "arc-h-bar-fill", style: { width: `${Math.max(8, b.pct)}%` } }, `${b.pct}%`)
                  )
                )
              )
            )
          ),

          h("div", { className: "arc-card lg:col-span-4 space-y-3" },
            h("div", { className: "flex items-center justify-between" },
              h("h3", { className: "text-sm font-extrabold text-slate-900" }, "Live Audit Activity"),
              h("span", { className: "text-[11px] font-bold text-emerald-600" }, "● Live")
            ),
            h("div", { className: "space-y-2.5 max-h-60 overflow-y-auto pr-1" },
              activityLog.map((a) =>
                h("div", { key: a.id, className: "flex items-start gap-2.5 text-xs border-b border-slate-100 pb-2" },
                  h("span", { className: "w-2 h-2 rounded-full mt-1.5 shrink-0", style: { background: a.color } }),
                  h("div", null,
                    h("div", { className: "font-semibold text-slate-800" }, a.text),
                    h("div", { className: "text-[10px] text-slate-400" }, a.time)
                  )
                )
              )
            )
          )
        ),

        // Quick Actions (2x2 colorful tiles) + Pending Actions (3 tinted cards)
        h("div", { className: "grid grid-cols-1 lg:grid-cols-12 gap-4" },
          h("div", { className: "arc-card lg:col-span-5 space-y-3" },
            h("h3", { className: "text-sm font-extrabold text-slate-900" }, "Quick Actions"),
            h("div", { className: "grid grid-cols-2 gap-3" },
              h("button", { className: "arc-qa-btn", style: { background: "#1d6fdc" }, onClick: () => fileInputRef.current?.click() },
                h("div", { className: "text-xs font-extrabold" }, "Importer CSV / XLSX"),
                h("div", { className: "text-[11px] text-sky-100 mt-0.5" }, "Charger droits IAM")
              ),
              h("button", { className: "arc-qa-btn", style: { background: "#10b981" }, onClick: () => setActiveView("reviewer") },
                h("div", { className: "text-xs font-extrabold" }, "Vue Reviewer"),
                h("div", { className: "text-[11px] text-emerald-100 mt-0.5" }, "Approuver / Révoquer")
              ),
              h("button", { className: "arc-qa-btn", style: { background: "#f97316" }, onClick: () => ENG.exportDecisionsCSV(analyzed, decisions) },
                h("div", { className: "text-xs font-extrabold" }, "Exporter CSV"),
                h("div", { className: "text-[11px] text-orange-100 mt-0.5" }, "Décisions horodatées")
              ),
              h("button", { className: "arc-qa-btn", style: { background: "#7c3aed" }, onClick: () => setActiveView("campaigns") },
                h("div", { className: "text-xs font-extrabold" }, "Mode Campagne"),
                h("div", { className: "text-[11px] text-violet-100 mt-0.5" }, "Liens par manager")
              )
            )
          ),

          h("div", { className: "arc-card lg:col-span-7 space-y-3" },
            h("div", { className: "flex items-center justify-between" },
              h("h3", { className: "text-sm font-extrabold text-slate-900" }, "Pending Actions"),
              h("span", { className: "arc-pill bg-rose-50 text-rose-600" }, `${kpis.dormant + kpis.anomalies} alertes`)
            ),
            h("div", { className: "grid grid-cols-1 md:grid-cols-3 gap-3" },
              h("div", { className: "arc-pending-amber rounded-xl p-3.5 space-y-2" },
                h("div", { className: "text-xl font-extrabold text-amber-700" }, kpis.dormant),
                h("div", { className: "text-xs font-bold text-slate-800" }, "Comptes Dormants"),
                h("div", { className: "text-[11px] text-slate-600" }, `Inactifs ≥ ${settings.dormantThreshold} jours`),
                h("button", { className: "arc-btn-primary w-full justify-center text-xs", style: { background: "#ea580c" }, onClick: () => { setRecFilter("Réviser"); setActiveView("reviewer"); } }, "Review Now →")
              ),
              h("div", { className: "arc-pending-blue rounded-xl p-3.5 space-y-2" },
                h("div", { className: "text-xl font-extrabold text-blue-700" }, kpis.anomalies),
                h("div", { className: "text-xs font-bold text-slate-800" }, "Anomalies Peer (<5%)"),
                h("div", { className: "text-[11px] text-slate-600" }, "Droits rares dans le service"),
                h("button", { className: "arc-btn-primary w-full justify-center text-xs", onClick: () => { setRecFilter("Révoquer"); setActiveView("reviewer"); } }, "Inspecter →")
              ),
              h("div", { className: "arc-pending-rose rounded-xl p-3.5 space-y-2" },
                h("div", { className: "text-xl font-extrabold text-rose-700" }, flaggedReviewers.length),
                h("div", { className: "text-xs font-bold text-slate-800" }, "Rubber-Stamping"),
                h("div", { className: "text-[11px] text-slate-600" }, "100% approuvé en <2s/ligne"),
                h("button", { className: "arc-btn-primary w-full justify-center text-xs", style: { background: "#e11d48" }, onClick: () => setActiveView("compliance") }, "Audit Détails →")
              )
            )
          )
        )
      );
    }

    function renderReviewer() {
      return h("div", { className: "space-y-4" },
        flaggedReviewers.length > 0 && h("div", { className: "arc-pending-rose rounded-xl p-3.5 flex items-center justify-between gap-3" },
          h("div", { className: "text-xs text-rose-900 font-semibold" },
            `Alerte Rubber-Stamping : ${flaggedReviewers.map(([r, v]) => `${r} (${v.approvalRate}% approuvé en ${v.avgDeltaMs}ms/ligne)`).join(", ")}`),
          h("span", { className: "arc-pill bg-rose-600 text-white" }, "AUDIT ALERT")
        ),

        h("div", { className: "arc-card flex flex-wrap items-center gap-3" },
          h("select", { className: "arc-select", value: managerFilter, onChange: (e) => setManagerFilter(e.target.value) },
            h("option", { value: "all" }, `Tous les managers (${managers.length})`),
            managers.map((m) => h("option", { key: m, value: m }, m))
          ),
          h("select", { className: "arc-select", value: recFilter, onChange: (e) => setRecFilter(e.target.value) },
            h("option", { value: "all" }, "Toutes recommandations"),
            h("option", { value: "Révoquer" }, "Révoquer"),
            h("option", { value: "Réviser" }, "Réviser"),
            h("option", { value: "Conserver" }, "Conserver")
          ),
          h("input", { className: "arc-input flex-1 min-w-[200px]", value: searchQuery, onChange: (e) => setSearchQuery(e.target.value), placeholder: "Rechercher utilisateur, application, rôle..." }),
          h("button", { className: "arc-btn-secondary", onClick: () => { setManagerFilter("all"); setRecFilter("all"); setSearchQuery(""); } }, "Réinitialiser")
        ),

        h("div", { className: "grid grid-cols-1 xl:grid-cols-2 gap-4" },
          usersGrouped.map((grp) =>
            h("div", { key: grp.user, className: "arc-card space-y-3" },
              h("div", { className: "flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5" },
                h("div", null,
                  h("div", { className: "text-base font-extrabold text-slate-900" }, grp.user),
                  h("div", { className: "text-xs text-slate-500" }, `${grp.jobTitle} · ${grp.service} · Manager : ${grp.manager}`)
                ),
                h("span", { className: "arc-pill bg-blue-50 text-blue-700" }, `${grp.items.length} accès`)
              ),
              h("div", { className: "space-y-3" },
                grp.items.map((item) => {
                  const dec = decisions[item.id];
                  const draft = commentDrafts[item.id] ?? dec?.comment ?? "";
                  return h("div", { key: item.id, className: "p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2" },
                    h("div", { className: "flex flex-wrap items-center justify-between gap-2" },
                      h("div", null,
                        h("span", { className: "font-bold text-xs text-slate-900" }, `${item.app} — ${item.role}`),
                        h("div", { className: "text-[11px] text-slate-500 font-mono" }, `Dernière connexion: ${item.lastLogin} (${item.daysInactive}j) · Peer: ${item.peerPct}%`)
                      ),
                      h("div", { className: "flex items-center gap-1.5" },
                        h("span", { className: "arc-pill", style: riskBadgeStyle(item.riskLevel) }, `${item.riskScore}/100 ${item.riskLevel}`),
                        h("span", { className: "arc-pill", style: recBadgeStyle(item.recommendation) }, item.recommendation)
                      )
                    ),
                    h("div", { className: "text-[11.5px] text-slate-600 bg-white px-2.5 py-1.5 rounded-lg border border-slate-100" }, item.justification),
                    h("div", { className: "flex flex-wrap items-center gap-2" },
                      h("input", {
                        className: "arc-input flex-1 min-w-[180px] text-xs",
                        value: draft,
                        onChange: (e) => setCommentDrafts((p) => ({ ...p, [item.id]: e.target.value })),
                        placeholder: item.requiresComment ? "Commentaire obligatoire (accès à risque)..." : "Commentaire optionnel..."
                      }),
                      h("button", {
                        className: dec?.action === "approved" ? "arc-btn-primary text-xs" : "arc-btn-secondary text-xs",
                        style: dec?.action === "approved" ? { background: "#10b981" } : {},
                        onClick: () => handleDecision(item, "approved")
                      }, dec?.action === "approved" ? "Approuvé ✓" : "Approuver"),
                      h("button", {
                        className: dec?.action === "revoked" ? "arc-btn-primary text-xs" : "arc-btn-secondary text-xs",
                        style: dec?.action === "revoked" ? { background: "#ef4444" } : {},
                        onClick: () => handleDecision(item, "revoked")
                      }, dec?.action === "revoked" ? "Révoqué ✕" : "Révoquer")
                    )
                  );
                })
              )
            )
          )
        )
      );
    }

    function renderExplorer() {
      return h("div", { className: "space-y-4" },
        h("div", { className: "arc-card flex flex-wrap items-center justify-between gap-3" },
          h("div", null,
            h("h3", { className: "text-sm font-extrabold text-slate-900" }, "Explorateur des Droits & Import CSV / XLSX"),
            h("p", { className: "text-xs text-slate-500" }, "Colonnes supportées : utilisateur, manager, service, application, rôle/droit, dernière connexion, date d'attribution.")
          ),
          h("div", { className: "flex flex-wrap gap-2" },
            h("button", { className: "arc-btn-primary", onClick: () => fileInputRef.current?.click() }, "Importer CSV / XLSX"),
            h("button", { className: "arc-btn-secondary", onClick: () => setActiveView("guide") }, "Guide d'Import (?)"),
            h("button", { className: "arc-btn-secondary", onClick: downloadSampleCsv }, "Modèle CSV"),
            h("button", { className: "arc-btn-secondary", onClick: () => ENG.downloadSampleXlsx() }, "Modèle XLSX"),
            h("button", { className: "arc-btn-secondary", onClick: () => ENG.exportDecisionsCSV(filteredAnalyzed, decisions) }, "Exporter CSV")
          )
        ),
        h("div", { className: "arc-card p-0 overflow-x-auto" },
          h("table", { className: "arc-table" },
            h("thead", null,
              h("tr", null,
                h("th", null, "ID"),
                h("th", null, "Utilisateur / Service"),
                h("th", null, "Application / Rôle"),
                h("th", null, "Inactivité"),
                h("th", null, "Peer-Group"),
                h("th", null, "Score Risque"),
                h("th", null, "Recommandation"),
                h("th", null, "Décision")
              )
            ),
            h("tbody", null,
              filteredAnalyzed.map((a) => {
                const dec = decisions[a.id];
                return h("tr", { key: a.id },
                  h("td", { className: "font-mono text-xs text-slate-500" }, a.id),
                  h("td", null, h("div", { className: "font-bold text-slate-900" }, a.user), h("div", { className: "text-[11px] text-slate-500" }, `${a.service} · ${a.manager}`)),
                  h("td", null, h("div", { className: "font-semibold" }, a.app), h("div", { className: "text-[11px] font-mono text-slate-500" }, a.role)),
                  h("td", null, h("span", { className: a.isDormant ? "text-amber-700 font-bold" : "text-slate-600" }, `${a.daysInactive}j`)),
                  h("td", null, h("span", { className: a.isPeerAnomaly ? "text-rose-600 font-bold" : "text-slate-600" }, `${a.peerPct}%`)),
                  h("td", null, h("span", { className: "arc-pill", style: riskBadgeStyle(a.riskLevel) }, `${a.riskScore}/100`)),
                  h("td", null, h("span", { className: "arc-pill", style: recBadgeStyle(a.recommendation) }, a.recommendation)),
                  h("td", null, dec ? (dec.action === "approved" ? "Approuvé" : "Révoqué") : "En attente")
                );
              })
            )
          )
        )
      );
    }

    function renderCampaigns() {
      return h("div", { className: "space-y-4" },
        h("div", { className: "arc-card" },
          h("h3", { className: "text-sm font-extrabold text-slate-900" }, "Mode Campagne — Découpage par Manager"),
          h("p", { className: "text-xs text-slate-500 mt-0.5" }, "Chaque manager dispose d'un lien dédié (?manager=...) et d'un export Excel autonome pour sa revue.")
        ),
        h("div", { className: "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" },
          managers.map((mgr) => {
            const sub = analyzed.filter((a) => a.manager === mgr);
            const decCount = sub.filter((a) => decisions[a.id]).length;
            const pct = sub.length ? Math.round((decCount / sub.length) * 100) : 0;
            const highRisk = sub.filter((a) => a.riskLevel === "Critical" || a.riskLevel === "High").length;
            const shareUrl = `${window.location.origin}${window.location.pathname}?manager=${encodeURIComponent(mgr)}`;
            return h("div", { key: mgr, className: "arc-card space-y-3" },
              h("div", { className: "flex items-start justify-between gap-2" },
                h("div", null,
                  h("div", { className: "text-sm font-extrabold text-slate-900" }, mgr),
                  h("div", { className: "text-xs text-slate-500" }, `${sub.length} accès · ${highRisk} risques élevés`)
                ),
                h("span", { className: "arc-pill bg-blue-50 text-blue-700" }, `${pct}%`)
              ),
              h("div", { className: "arc-bar-track" },
                h("div", { className: "arc-bar-fill", style: { width: `${pct}%`, background: "#1d6fdc" } })
              ),
              h("div", { className: "flex flex-wrap gap-2 pt-1" },
                h("button", { className: "arc-btn-primary text-xs", onClick: () => { setManagerFilter(mgr); setActiveView("reviewer"); } }, "Ouvrir Vue Manager"),
                h("button", { className: "arc-btn-secondary text-xs", onClick: () => { navigator.clipboard?.writeText(shareUrl); notify(`Lien copié pour ${mgr}`); } }, "Copier Lien"),
                h("button", { className: "arc-btn-secondary text-xs", onClick: () => ENG.exportManagerXlsx(mgr, analyzed, decisions) }, "Pack .xlsx")
              )
            );
          })
        )
      );
    }

    function renderCompliance() {
      const isoCtrls = [
        { id: "ISO 27001 A.5.15", title: "Contrôle d'accès & Principe du moindre privilège", desc: "Détection automatique des anomalies peer-group (<5%) et révocation des droits excessifs.", count: analyzed.filter((a) => a.controls.includes("ISO 27001 A.5.15")).length },
        { id: "ISO 27001 A.5.18", title: "Droits d'accès — Revue périodique & comptes dormants", desc: `Identification des comptes inactifs (≥${settings.dormantThreshold}j) et traçabilité reviewer horodatée.`, count: analyzed.filter((a) => a.controls.includes("ISO 27001 A.5.18")).length },
        { id: "SOX 404 (ITGC)", title: "Sarbanes-Oxley — Contrôles Généraux IT & Séparation des tâches", desc: "Couverture des applications critiques financières/ERP/Cloud avec commentaire obligatoire et détection anti rubber-stamping.", count: analyzed.filter((a) => a.controls.includes("SOX 404 (ITGC)")).length }
      ];
      return h("div", { className: "space-y-4" },
        h("div", { className: "grid grid-cols-1 md:grid-cols-3 gap-4" },
          isoCtrls.map((c) =>
            h("div", { key: c.id, className: "arc-card space-y-2" },
              h("span", { className: "arc-pill bg-blue-50 text-blue-700" }, c.id),
              h("h3", { className: "text-sm font-extrabold text-slate-900" }, c.title),
              h("p", { className: "text-xs text-slate-600" }, c.desc),
              h("div", { className: "text-xs font-mono font-bold text-emerald-700 pt-1" }, `${c.count} accès mappés`)
            )
          )
        ),
        h("div", { className: "arc-card flex flex-wrap items-center justify-between gap-3" },
          h("div", null,
            h("h3", { className: "text-sm font-extrabold text-slate-900" }, "Piste d'Audit & Détection Rubber-Stamping"),
            h("p", { className: "text-xs text-slate-500" }, "Exportez le rapport d'audit complet (qui a décidé quoi, quand, pourquoi) pour vos auditeurs ISO 27001 / SOX.")
          ),
          h("div", { className: "flex gap-2" },
            h("button", { className: "arc-btn-primary", onClick: () => ENG.exportAuditPdfReport(analyzed, decisions, rubberStats, settings) }, "Générer Rapport PDF Audit"),
            h("button", { className: "arc-btn-secondary", onClick: () => ENG.exportDecisionsCSV(analyzed, decisions) }, "Exporter Preuves CSV")
          )
        )
      );
    }

    function renderGuide() {
      const schemaCols = [
        { col: "utilisateur", aliases: "user, username, employe, email, nom", req: "Obligatoire", fmt: "Elena Vance", note: "Identifiant unique de l'utilisateur audité." },
        { col: "manager", aliases: "responsable, n+1, supervisor", req: "Recommandé", fmt: "Victoria Sterling", note: "Utilisé pour le découpage en Mode Campagne." },
        { col: "service", aliases: "department, departement, dept, team", req: "Obligatoire", fmt: "Finance", note: "Base du calcul Peer-Group (<5% d'anomalie)." },
        { col: "poste", aliases: "title, jobtitle, fonction", req: "Optionnel", fmt: "Financial Analyst", note: "Affiché sur les cartes Reviewer." },
        { col: "application", aliases: "app, system, systeme, outil", req: "Obligatoire", fmt: "AWS Production", note: "Sert aussi à inférer la sensibilité (ERP/AWS/PAM)." },
        { col: "role / droit", aliases: "role, droit, entitlement, permission", req: "Obligatoire", fmt: "IAM_AdministratorAccess", note: "Rôle ou privilège évalué lors de la campagne." },
        { col: "sensibilite", aliases: "sensitivity, criticality", req: "Optionnel", fmt: "Critical / High / Medium / Low", note: "Auto-détectée si absente (root, admin, sap, aws...)." },
        { col: "derniere_connexion", aliases: "last_login, lastactivity", req: "Recommandé", fmt: "2026-04-10 ou Never", note: "Calcule l'inactivité (60/90/180j). 'Never' = 365j." },
        { col: "date_attribution", aliases: "granted_date, created_at", req: "Optionnel", fmt: "2025-10-01", note: "Date d'octroi initial du droit." }
      ];

      const sources = [
        {
          name: "Active Directory (On-Premise)",
          badge: "PowerShell AD",
          how: "Exécutez ce script PowerShell sur un contrôleur de domaine ou poste RSAT pour exporter utilisateurs, managers, groupes et LastLogonDate :",
          cmd: `Get-ADUser -Filter * -Properties Manager,Department,Title,LastLogonDate,MemberOf | ForEach-Object { $u=$_; $mgr=(Get-ADUser $u.Manager -ErrorAction SilentlyContinue).Name; foreach($g in $u.MemberOf){ [PSCustomObject]@{ utilisateur=$u.Name; manager=$mgr; service=$u.Department; poste=$u.Title; application="Active Directory"; role=($g -split ',')[0] -replace '^CN=',''; derniere_connexion=if($u.LastLogonDate){$u.LastLogonDate.ToString('yyyy-MM-dd')}else{'Never'} } } } | Export-Csv ad_access_export.csv -NoTypeInformation -Encoding UTF8`
        },
        {
          name: "Microsoft Entra ID (Azure AD)",
          badge: "Graph / Portal",
          how: "Portail Entra → Identity → Users → Download users (ou Microsoft Graph PowerShell avec SignInActivity pour la dernière connexion) :",
          cmd: `Connect-MgGraph -Scopes "User.Read.All","AuditLog.Read.All"; Get-MgUser -All -Property DisplayName,Department,JobTitle,SignInActivity | Select-Object @{N='utilisateur';E={$_.DisplayName}},@{N='service';E={$_.Department}},@{N='poste';E={$_.JobTitle}},@{N='application';E={'Entra ID'}},@{N='role';E={'Assigned_Role'}},@{N='derniere_connexion';E={$_.SignInActivity.LastSignInDateTime}} | Export-Csv entra_export.csv -NoTypeInformation -Encoding UTF8`
        },
        {
          name: "Okta (SSO & Lifecycle)",
          badge: "Admin Console",
          how: "Okta Admin Console → Reports → Reports → Application Access Audit (ou App Usage) → Export CSV. Renommez ou conservez les colonnes User, Manager, Department, Application, Role, Last Login.",
          cmd: `# Okta CLI / API v1\ncurl -s -H "Authorization: SSWS $OKTA_TOKEN" "https://$OKTA_DOMAIN/api/v1/users?limit=200" | jq -r '.[] | [.profile.displayName,.profile.manager,.profile.department,"Okta",.profile.title,.lastLogin] | @csv'`
        },
        {
          name: "AWS IAM & Identity Center",
          badge: "AWS CLI",
          how: "Générez le Credential Report IAM (inclut password_last_used et access_key_last_used) ou exportez les assignments IAM Identity Center :",
          cmd: `aws iam generate-credential-report\naws iam get-credential-report --query Content --output text | base64 -d > aws_iam_credential_report.csv`
        },
        {
          name: "Google Workspace & GCP IAM",
          badge: "Admin / gcloud",
          how: "Google Admin Console → Reporting → User Reports → Accounts (Last Login) ou export des politiques IAM d'un projet GCP :",
          cmd: `gcloud projects get-iam-policy $PROJECT_ID --flatten="bindings[].members" --format="csv(bindings.members:label=utilisateur,bindings.role:label=role)" > gcp_iam_export.csv`
        },
        {
          name: "SAP ERP, SailPoint & CyberArk",
          badge: "ERP / IGA / PAM",
          how: "SAP : transaction SUIM (rapport RSUSR002 / utilisateurs par rôle) → Export Spreadsheet (.xlsx). SailPoint IIQ : Intelligence → Reports → Identity Entitlements Detail. CyberArk : Export Vault Data (EVD) → Safes & Permissions.",
          cmd: `# SAP SUIM → Menu Utilisateurs → Par critères complexes → Exécuter → Liste → Exporter → Tableur (.xlsx)`
        }
      ];

      return h("div", { className: "space-y-5" },
        // 1. How to Import (4 steps)
        h("div", { className: "arc-card space-y-4" },
          h("div", { className: "flex flex-wrap items-center justify-between gap-3" },
            h("div", null,
              h("h3", { className: "text-base font-extrabold text-slate-900" }, "1. Comment importer vos droits d'accès (4 étapes)"),
              h("p", { className: "text-xs text-slate-500 mt-0.5" }, "Chargez n'importe quel export CSV (UTF-8 / point-virgule ou virgule) ou Excel (.xlsx / .xls) issu de votre annuaire ou IGA.")
            ),
            h("div", { className: "flex flex-wrap gap-2" },
              h("button", { className: "arc-btn-primary", onClick: () => fileInputRef.current?.click() }, "Importer un fichier maintenant"),
              h("button", { className: "arc-btn-secondary", onClick: downloadSampleCsv }, "Modèle CSV"),
              h("button", { className: "arc-btn-secondary", onClick: () => ENG.downloadSampleXlsx() }, "Modèle Excel (.xlsx)")
            )
          ),
          h("div", { className: "grid grid-cols-1 md:grid-cols-4 gap-3" },
            [
              { step: "Étape 1", title: "Exporter la source IAM", desc: "Extrayez les comptes & rôles depuis AD, Entra ID, Okta, AWS, SAP ou SailPoint." },
              { step: "Étape 2", title: "Vérifier les colonnes", desc: "Vérifiez la présence de utilisateur, service, application, rôle et dernière connexion." },
              { step: "Étape 3", title: "Importer (.csv / .xlsx)", desc: "Cliquez sur Importer CSV / XLSX : PapaParse / SheetJS normalise tout automatiquement." },
              { step: "Étape 4", title: "Auditer & Exporter", desc: "Traitez les dormants / anomalies <5% dans Vue Reviewer et générez le PDF d'audit." }
            ].map((s) =>
              h("div", { key: s.step, className: "p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1" },
                h("span", { className: "arc-pill bg-blue-50 text-blue-700" }, s.step),
                h("div", { className: "text-xs font-extrabold text-slate-900 pt-1" }, s.title),
                h("div", { className: "text-[11.5px] text-slate-600" }, s.desc)
              )
            )
          )
        ),

        // 2. Expected Schema
        h("div", { className: "arc-card space-y-3 p-0 overflow-hidden" },
          h("div", { className: "px-5 pt-4 pb-2" },
            h("h3", { className: "text-sm font-extrabold text-slate-900" }, "2. Format & Mapping Automatique des Colonnes (FR / EN)"),
            h("p", { className: "text-xs text-slate-500" }, "Les noms de colonnes sont insensibles à la casse, aux espaces et aux accents. Les alias anglais courants sont reconnus automatiquement.")
          ),
          h("div", { className: "overflow-x-auto" },
            h("table", { className: "arc-table" },
              h("thead", null,
                h("tr", null,
                  h("th", null, "Colonne FR"),
                  h("th", null, "Alias EN acceptés"),
                  h("th", null, "Statut"),
                  h("th", null, "Exemple"),
                  h("th", null, "Rôle dans le moteur")
                )
              ),
              h("tbody", null,
                schemaCols.map((c) =>
                  h("tr", { key: c.col },
                    h("td", { className: "font-mono font-bold text-blue-700 text-xs" }, c.col),
                    h("td", { className: "font-mono text-[11px] text-slate-500" }, c.aliases),
                    h("td", null, h("span", { className: `arc-pill ${c.req === "Obligatoire" ? "bg-rose-50 text-rose-700" : c.req === "Recommandé" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}` }, c.req)),
                    h("td", { className: "font-mono text-xs text-slate-700" }, c.fmt),
                    h("td", { className: "text-xs text-slate-600" }, c.note)
                  )
                )
              )
            )
          )
        ),

        // 3. IAM Sources & Ready-to-copy Commands
        h("div", { className: "arc-card space-y-3" },
          h("div", null,
            h("h3", { className: "text-sm font-extrabold text-slate-900" }, "3. D'où viennent les exports ? (6 Sources IAM & Commandes)"),
            h("p", { className: "text-xs text-slate-500" }, "Copiez directement la commande ou suivez le chemin d'export de votre plateforme IAM.")
          ),
          h("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-4" },
            sources.map((src) =>
              h("div", { key: src.name, className: "p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5 flex flex-col justify-between" },
                h("div", { className: "space-y-1.5" },
                  h("div", { className: "flex items-center justify-between gap-2" },
                    h("span", { className: "text-sm font-extrabold text-slate-900" }, src.name),
                    h("span", { className: "arc-pill bg-blue-50 text-blue-700" }, src.badge)
                  ),
                  h("p", { className: "text-xs text-slate-600" }, src.how)
                ),
                h("div", { className: "space-y-2" },
                  h("pre", { className: "text-[11px] font-mono bg-slate-900 text-sky-200 p-2.5 rounded-lg overflow-x-auto whitespace-pre-wrap break-all" }, src.cmd),
                  h("button", {
                    className: "arc-btn-secondary text-xs",
                    onClick: () => { navigator.clipboard?.writeText(src.cmd); notify(`Commande copiée : ${src.name}`); }
                  }, "Copier la commande")
                )
              )
            )
          )
        ),

        // 4. Privacy & IndexedDB Architecture
        h("div", { className: "arc-pending-blue rounded-xl p-4 flex flex-wrap items-center justify-between gap-3" },
          h("div", null,
            h("div", { className: "text-xs font-extrabold text-blue-900" }, "4. Confidentialité & Traitement 100 % Local (Zero-Upload)"),
            h("div", { className: "text-xs text-blue-800 mt-0.5" }, "Vos fichiers CSV/XLSX sont analysés localement dans votre navigateur via PapaParse et SheetJS, puis stockés dans IndexedDB (AccessReviewCopilotDB). Aucune donnée RH ou IAM ne quitte votre poste.")
          ),
          h("span", { className: "arc-pill bg-blue-600 text-white" }, "CLIENT-SIDE ONLY")
        )
      );
    }

    function renderSettings() {
      return h("div", { className: "arc-card max-w-2xl space-y-4" },
        h("h3", { className: "text-base font-extrabold text-slate-900" }, "Paramètres Access Review Copilot & IndexedDB"),
        h("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-4" },
          h("div", null,
            h("label", { className: "block text-xs font-semibold text-slate-600 mb-1" }, "Seuil Comptes Dormants (jours)"),
            h("select", {
              className: "arc-select w-full",
              value: settings.dormantThreshold,
              onChange: (e) => setSettings((s) => ({ ...s, dormantThreshold: Number(e.target.value) }))
            },
              h("option", { value: 60 }, "60 jours"),
              h("option", { value: 90 }, "90 jours (Recommandé)"),
              h("option", { value: 180 }, "180 jours")
            )
          ),
          h("div", null,
            h("label", { className: "block text-xs font-semibold text-slate-600 mb-1" }, "Seuil Anomalie Peer-Group (%)"),
            h("input", {
              type: "number",
              className: "arc-input w-full",
              value: settings.anomalyThresholdPct,
              min: 1,
              max: 50,
              onChange: (e) => setSettings((s) => ({ ...s, anomalyThresholdPct: Number(e.target.value) || 5 }))
            })
          )
        ),
        h("div", null,
          h("label", { className: "block text-xs font-semibold text-slate-600 mb-1" }, "Identité du Reviewer"),
          h("input", {
            className: "arc-input w-full",
            value: settings.reviewerName,
            onChange: (e) => setSettings((s) => ({ ...s, reviewerName: e.target.value }))
          })
        ),
        h("div", { className: "flex flex-wrap gap-2 pt-2" },
          h("button", {
            className: "arc-btn-primary",
            onClick: () => {
              const s = ENG.generateSampleDataset();
              setRecords(s);
              setDecisions({});
              notify("Jeu de données Entreprise rechargé");
            }
          }, "Recharger Dataset Démo"),
          h("button", { className: "arc-btn-secondary", onClick: downloadSampleCsv }, "Télécharger Modèle CSV"),
          h("button", {
            className: "arc-btn-secondary text-rose-600",
            onClick: async () => {
              await ENG.clearState();
              setDecisions({});
              notify("Décisions IndexedDB réinitialisées");
            }
          }, "Vider Décisions IndexedDB")
        )
      );
    }

    return h("div", { className: "arc-shell" },
      h("input", { ref: fileInputRef, type: "file", accept: ".csv,.xlsx,.xls", className: "hidden", onChange: handleFileUpload }),
      // Royal-Blue Sidebar
      h("aside", { className: "arc-sidebar" },
        h("div", { className: "px-2 pb-4 mb-2 border-b border-white/15" },
          h("div", { className: "text-sm font-extrabold tracking-tight" }, "Yousecop-IAM-Reviewer"),
          h("div", { className: "text-[11px] text-sky-200/80" }, "Access Review Copilot")
        ),
        NAV_ITEMS.map((item) =>
          h("button", {
            key: item.id,
            className: `arc-nav-btn ${activeView === item.id ? "active" : ""}`,
            onClick: () => setActiveView(item.id)
          },
            h("i", { "data-lucide": item.icon, className: "w-4 h-4" }),
            h("span", null, item.label)
          )
        ),
        h("div", { className: "mt-auto pt-4 border-t border-white/15 px-2 text-[11px] text-sky-100/80 space-y-1" },
          h("div", { className: "font-bold text-white" }, settings.reviewerName),
          h("div", null, "IndexedDB · Offline Ready")
        )
      ),

      // Main Workspace
      h("div", { className: "arc-main" },
        h("header", { className: "arc-topbar" },
          h("div", null,
            h("h1", { className: "text-lg font-extrabold text-slate-900" }, NAV_ITEMS.find((n) => n.id === activeView)?.label || "Dashboard"),
            h("p", { className: "text-xs text-slate-500" }, "Revue des accès, détection comptes dormants, peer-group (<5%) & conformité ISO 27001 / SOX")
          ),
          h("div", { className: "flex flex-wrap items-center gap-2" },
            h("button", { className: "arc-btn-secondary", onClick: () => fileInputRef.current?.click() }, "Importer CSV / XLSX"),
            h("button", { className: "arc-btn-secondary", onClick: () => ENG.exportDecisionsCSV(analyzed, decisions) }, "Export CSV"),
            h("button", { className: "arc-btn-primary", onClick: () => ENG.exportAuditPdfReport(analyzed, decisions, rubberStats, settings) }, "Rapport PDF")
          )
        ),
        h("div", { className: "arc-content" },
          activeView === "dashboard" && renderDashboard(),
          activeView === "reviewer" && renderReviewer(),
          activeView === "explorer" && renderExplorer(),
          activeView === "guide" && renderGuide(),
          activeView === "campaigns" && renderCampaigns(),
          activeView === "compliance" && renderCompliance(),
          activeView === "settings" && renderSettings()
        )
      ),

      toastMsg && h("div", {
        className: "fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg"
      }, toastMsg)
    );
  }

  const root = ReactDOM.createRoot(document.getElementById("root"));
  root.render(h(App));
})();
