/* ============================================================================
   Access Review Copilot — IndexedDB, CSV/XLSX Parser, Peer-Group & Risk Engine
   ============================================================================ */
(() => {
  const DB_NAME = "AccessReviewCopilotDB";
  const DB_VERSION = 1;
  const STORE_NAME = "workspace";
  const STATE_KEY = "copilot_state_v3";

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ── IndexedDB Persistence ──────────────────────────────────────────────────
  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function loadState() {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function saveState(payload) {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(payload, STATE_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch {
      return false;
    }
  }

  async function clearState() {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(STATE_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch {
      return false;
    }
  }

  // ── Date & Column Normalization ────────────────────────────────────────────
  function daysAgoStr(days) {
    const d = new Date(Date.now() - days * 86400000);
    return d.toISOString().slice(0, 10);
  }

  function daysBetweenToday(dateStr) {
    if (!dateStr || String(dateStr).trim() === "" || /^(never|jamais|n\/a|-)$/i.test(String(dateStr).trim())) {
      return 365; // Never connected treated as 365 days inactive
    }
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) return 0;
    const diff = Math.floor((Date.now() - parsed.getTime()) / 86400000);
    return Math.max(0, diff);
  }

  function inferSensitivity(app, role, explicitSens) {
    const exp = String(explicitSens || "").trim().toLowerCase();
    if (exp === "critical" || exp === "critique") return "Critical";
    if (exp === "high" || exp === "élevée" || exp === "elevee") return "High";
    if (exp === "medium" || exp === "moyenne") return "Medium";
    if (exp === "low" || exp === "faible") return "Low";

    const txt = `${app} ${role}`.toLowerCase();
    if (/root|global admin|domain admin|prod|erp|treasury|trésorerie|swift|sap|aws|azure|payroll|paie|cyberark|pam/.test(txt)) {
      return "Critical";
    }
    if (/admin|write|export|finance|crm|hr|rh|billing|github|sso/.test(txt)) {
      return "High";
    }
    if (/editor|analyst|approver|manager/.test(txt)) {
      return "Medium";
    }
    return "Low";
  }

  function normalizeRow(raw, idx) {
    const pickCol = (keys) => {
      for (const k of Object.keys(raw || {})) {
        const nk = k.trim().toLowerCase().replace(/[\s_-]+/g, "");
        if (keys.includes(nk)) return String(raw[k] ?? "").trim();
      }
      return "";
    };

    const user = pickCol(["utilisateur", "user", "username", "employe", "employee", "email", "nom"]) || `User-${idx + 1}`;
    const manager = pickCol(["manager", "responsable", "n+1", "supervisor"]) || "Unassigned Manager";
    const service = pickCol(["service", "department", "departement", "dept", "equipe", "team"]) || "General";
    const jobTitle = pickCol(["poste", "title", "jobtitle", "fonction", "rolemetier"]) || service;
    const app = pickCol(["application", "app", "system", "systeme", "outil"]) || "Internal App";
    const role = pickCol(["role", "droit", "roledroit", "entitlement", "permission", "acces", "access"]) || "Standard User";
    const lastLogin = pickCol(["datedederniereconnexion", "derniereconnexion", "lastlogin", "lastlogindate", "lastactivity"]);
    const grantedDate = pickCol(["datedattribution", "dateattribution", "granteddate", "assigneddate", "createdat"]) || daysAgoStr(180);
    const sensitivity = inferSensitivity(app, role, pickCol(["sensibilite", "sensitivity", "criticality"]));

    return {
      id: `ENT-${String(idx + 1).padStart(4, "0")}`,
      user,
      manager,
      service,
      jobTitle,
      app,
      role,
      sensitivity,
      lastLogin: lastLogin || "Never",
      grantedDate
    };
  }

  async function parseImportFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".csv") || name.endsWith(".txt")) {
      if (typeof Papa === "undefined") throw new Error("PapaParse non chargé");
      return new Promise((resolve, reject) => {
        Papa.parse(file, {
          header: true,
          skipEmptyLines: true,
          complete: (res) => resolve((res.data || []).map(normalizeRow)),
          error: (err) => reject(err)
        });
      });
    }
    if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
      if (typeof XLSX === "undefined") throw new Error("SheetJS (XLSX) non chargé");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: "" });
      return rows.map(normalizeRow);
    }
    throw new Error("Format non supporté. Utilisez .csv ou .xlsx");
  }

  // ── Enterprise Sample Dataset (triggers <5% peer anomaly & 60/90/180j dormancy) ──
  function generateSampleDataset() {
    const rows = [];
    let idx = 1;
    const add = (user, manager, service, jobTitle, app, role, lastDaysAgo, grantedDaysAgo, sensitivity) => {
      rows.push({
        id: `ENT-${String(idx++).padStart(4, "0")}`,
        user,
        manager,
        service,
        jobTitle,
        app,
        role,
        sensitivity: sensitivity || inferSensitivity(app, role),
        lastLogin: lastDaysAgo === null ? "Never" : daysAgoStr(lastDaysAgo),
        grantedDate: daysAgoStr(grantedDaysAgo)
      });
    };

    // 22 Finance peers so 1/22 = 4.5% (< 5% peer-group anomaly!)
    for (let i = 1; i <= 22; i++) {
      const uname = i === 1 ? "Elena Vance" : i === 2 ? "Marcus Chen" : `Finance.Analyst.${String(i).padStart(2, "0")}`;
      add(uname, "Victoria Sterling (VP Finance)", "Finance", "Financial Analyst", "SAP ERP", "Finance_Read_GL", i === 2 ? 125 : (i % 12) + 1, 360, "Medium");
    }
    // Peer-group anomalies in Finance (held by only 1 of 22 = 4.5% < 5%)
    add("Elena Vance", "Victoria Sterling (VP Finance)", "Finance", "Financial Analyst", "AWS Production", "IAM_AdministratorAccess", 195, 420, "Critical");
    add("Marcus Chen", "Victoria Sterling (VP Finance)", "Finance", "Financial Analyst", "SAP ERP", "Treasury_Wire_Approver", 110, 310, "Critical");

    // 22 IT Ops peers so 1/22 = 4.5% (< 5% peer-group anomaly!)
    for (let i = 1; i <= 22; i++) {
      const uname = i === 1 ? "David Miller" : i === 2 ? "Priya Nair" : `SysAdmin.${String(i).padStart(2, "0")}`;
      add(uname, "Y0C3F (CISO / IT Dir)", "IT Operations", "Systems Engineer", "Microsoft Entra ID", "Directory_Reader", i === 2 ? 75 : (i % 8) + 1, 290, "Low");
    }
    // Anomalies & dormant accounts in IT Ops
    add("David Miller", "Y0C3F (CISO / IT Dir)", "IT Operations", "Systems Engineer", "Microsoft Entra ID", "Global_Administrator", 145, 500, "Critical");
    add("Priya Nair", "Y0C3F (CISO / IT Dir)", "IT Operations", "Systems Engineer", "CyberArk PAM", "Vault_Root_BreakGlass", null, 240, "Critical");
    add("SysAdmin.03", "Y0C3F (CISO / IT Dir)", "IT Operations", "Systems Engineer", "GitHub Enterprise", "Org_Owner", 5, 180, "High");

    // 10 HR / Sales mixed
    add("Claire Dubois", "Robert Hayes (HR Dir)", "Human Resources", "HR Specialist", "Workday HRIS", "Payroll_Export_All", 98, 300, "Critical");
    add("Claire Dubois", "Robert Hayes (HR Dir)", "Human Resources", "HR Specialist", "Workday HRIS", "HR_Standard_View", 3, 400, "Medium");
    add("Kenji Sato", "Robert Hayes (HR Dir)", "Sales", "Account Exec", "Salesforce CRM", "CRM_Bulk_Export", 210, 450, "High");
    add("Kenji Sato", "Robert Hayes (HR Dir)", "Sales", "Account Exec", "Salesforce CRM", "Sales_Rep_Standard", 2, 450, "Low");

    return rows;
  }

  // ── IAM Risk, Dormancy & Peer-Group Engine ─────────────────────────────────
  function analyzeRecords(records, dormantThreshold = 90, anomalyThresholdPct = 5) {
    // Group peers by service (or service+jobTitle when large enough, here service provides clean statistical cohorts)
    const peersByService = {};
    const roleHoldersByService = {};

    records.forEach((r) => {
      const grp = r.service || "General";
      if (!peersByService[grp]) peersByService[grp] = new Set();
      peersByService[grp].add(r.user);

      const rk = `${grp}||${r.app}||${r.role}`;
      if (!roleHoldersByService[rk]) roleHoldersByService[rk] = new Set();
      roleHoldersByService[rk].add(r.user);
    });

    const sensWeightMap = { Critical: 4, High: 3, Medium: 2, Low: 1 };

    return records.map((r) => {
      const daysInactive = daysBetweenToday(r.lastLogin);
      const isDormant = daysInactive >= dormantThreshold;
      const neverConnected = r.lastLogin === "Never";

      const grp = r.service || "General";
      const peerGroupSize = peersByService[grp] ? peersByService[grp].size : 1;
      const holderCount = roleHoldersByService[`${grp}||${r.app}||${r.role}`]?.size || 1;
      const peerPct = Math.round((holderCount / Math.max(1, peerGroupSize)) * 1000) / 10;
      const isPeerAnomaly = peerGroupSize >= 3 && peerPct < anomalyThresholdPct;

      const sensW = sensWeightMap[r.sensitivity] || 1;
      const inactW = neverConnected || daysInactive >= 180 ? 4 : daysInactive >= 90 ? 3 : daysInactive >= 60 ? 2 : 1;
      const peerW = isPeerAnomaly ? 3 : peerPct < 20 ? 2 : 1;

      // Sensitivity × Inactivity × Peer Deviation (max raw 4*4*3 = 48) -> normalized 0..100
      const rawRisk = sensW * inactW * peerW;
      const riskScore = Math.min(100, Math.round((rawRisk / 48) * 100));
      const riskLevel = riskScore >= 65 ? "Critical" : riskScore >= 38 ? "High" : riskScore >= 18 ? "Medium" : "Low";

      let recommendation = "Conserver";
      if ((isDormant && (sensW >= 3 || isPeerAnomaly)) || riskScore >= 55 || (neverConnected && sensW >= 3)) {
        recommendation = "Révoquer";
      } else if (isDormant || isPeerAnomaly || sensW >= 3) {
        recommendation = "Réviser";
      }

      // Auto-generated French justification
      const reasons = [];
      if (neverConnected) reasons.push("aucune connexion enregistrée depuis l'attribution");
      else if (isDormant) reasons.push(`compte dormant (${daysInactive}j d'inactivité ≥ seuil ${dormantThreshold}j)`);
      else reasons.push(`activité récente (${daysInactive}j)`);

      if (isPeerAnomaly) reasons.push(`anomalie peer-group (${holderCount}/${peerGroupSize} soit ${peerPct}% du service ${grp} < ${anomalyThresholdPct}%)`);
      if (sensW >= 3) reasons.push(`privilège sensible (${r.sensitivity})`);

      const justification = `${recommendation} recommandé : ${reasons.join(" + ")}.`;

      const controls = ["ISO 27001 A.5.15", "ISO 27001 A.5.18"];
      if (sensW >= 3 || /erp|sap|finance|treasury|payroll|aws|entra|pam/i.test(`${r.app} ${r.role}`)) {
        controls.push("SOX 404 (ITGC)");
      }

      return {
        ...r,
        daysInactive,
        neverConnected,
        isDormant,
        peerGroupSize,
        holderCount,
        peerPct,
        isPeerAnomaly,
        riskScore,
        riskLevel,
        recommendation,
        justification,
        controls,
        requiresComment: recommendation !== "Conserver" || riskLevel === "Critical" || riskLevel === "High"
      };
    });
  }

  // ── Rubber-Stamping Detector (< 2s/row & 100% approvals) ───────────────────
  function detectRubberStamping(decisionsMap) {
    const byReviewer = {};
    Object.values(decisionsMap || {}).forEach((d) => {
      if (!d || !d.reviewer) return;
      if (!byReviewer[d.reviewer]) byReviewer[d.reviewer] = [];
      byReviewer[d.reviewer].push(d);
    });

    const summary = {};
    Object.entries(byReviewer).forEach(([rev, list]) => {
      const sorted = [...list].sort((a, b) => (a.tsMs || 0) - (b.tsMs || 0));
      const approvals = sorted.filter((d) => d.action === "approved").length;
      const approvalRate = sorted.length ? Math.round((approvals / sorted.length) * 100) : 0;
      let avgDeltaMs = 0;
      if (sorted.length >= 2) {
        let sum = 0;
        let intervals = 0;
        for (let i = 1; i < sorted.length; i++) {
          const delta = Math.max(0, (sorted[i].tsMs || 0) - (sorted[i - 1].tsMs || 0));
          if (delta <= 60000) {
            sum += delta;
            intervals++;
          }
        }
        avgDeltaMs = intervals ? Math.round(sum / intervals) : 0;
      }
      const flagged = sorted.length >= 3 && approvalRate === 100 && avgDeltaMs > 0 && avgDeltaMs < 2000;
      summary[rev] = { count: sorted.length, approvals, approvalRate, avgDeltaMs, flagged };
    });
    return summary;
  }

  // ── Exports (CSV, XLSX Campaign Pack, Audit PDF) ───────────────────────────
  function exportDecisionsCSV(analyzed, decisions, filename = "Yousecop_IAM_Reviewer_Decisions.csv") {
    const header = "ID;Utilisateur;Manager;Service;Application;Role;Sensibilite;JoursInactif;PeerPct;ScoreRisque;Recommandation;Decision;Reviewer;Horodatage;Commentaire;Controles";
    const rows = analyzed.map((a) => {
      const d = decisions[a.id] || {};
      const decLabel = d.action === "approved" ? "Approuvé" : d.action === "revoked" ? "Révoqué" : "En attente";
      return [
        a.id, a.user, a.manager, a.service, a.app, a.role, a.sensitivity,
        a.daysInactive, `${a.peerPct}%`, a.riskScore, a.recommendation,
        decLabel, d.reviewer || "", d.timestamp || "", (d.comment || "").replace(/"/g, '""'), a.controls.join(" | ")
      ].map((v) => `"${v}"`).join(";");
    });
    const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportManagerXlsx(managerName, analyzed, decisions) {
    const subset = managerName ? analyzed.filter((a) => a.manager === managerName) : analyzed;
    const rows = subset.map((a) => {
      const d = decisions[a.id] || {};
      return {
        ID: a.id,
        Utilisateur: a.user,
        Service: a.service,
        Application: a.app,
        Role_Droit: a.role,
        Sensibilite: a.sensitivity,
        Derniere_Connexion: a.lastLogin,
        Jours_Inactivite: a.daysInactive,
        Peer_Group_Pct: `${a.peerPct}%`,
        Anomalie_Peer: a.isPeerAnomaly ? "OUI (<5%)" : "Non",
        Score_Risque: a.riskScore,
        Recommandation_Copilot: a.recommendation,
        Justification_Auto: a.justification,
        Decision_Reviewer: d.action === "approved" ? "Approuvé" : d.action === "revoked" ? "Révoqué" : "À statuer",
        Commentaire_Obligatoire: d.comment || "",
        Controles: a.controls.join(", ")
      };
    });
    if (typeof XLSX === "undefined") {
      exportDecisionsCSV(subset, decisions, `Campagne_${(managerName || "All").replace(/[^a-z0-9]/gi, "_")}.csv`);
      return;
    }
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 10 }, { wch: 20 }, { wch: 16 }, { wch: 20 }, { wch: 24 }, { wch: 11 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 44 }, { wch: 16 }, { wch: 30 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, ws, "Revue Acces");
    XLSX.writeFile(wb, `Campagne_IAM_${(managerName || "Global").replace(/[^a-z0-9]/gi, "_")}.xlsx`);
  }

  function exportAuditPdfReport(analyzed, decisions, rubberStats, settings) {
    const decList = analyzed.filter((a) => decisions[a.id]);
    const approved = decList.filter((a) => decisions[a.id].action === "approved").length;
    const revoked = decList.filter((a) => decisions[a.id].action === "revoked").length;
    const dormant = analyzed.filter((a) => a.isDormant).length;
    const anomalies = analyzed.filter((a) => a.isPeerAnomaly).length;
    const flaggedReviewers = Object.entries(rubberStats).filter(([, v]) => v.flagged);

    const rowsHtml = analyzed
      .map((a) => {
        const d = decisions[a.id] || {};
        const dec = d.action === "approved" ? "APPROUVÉ" : d.action === "revoked" ? "RÉVOQUÉ" : "EN ATTENTE";
        return `<tr>
          <td class="mono">${esc(a.id)}</td>
          <td><strong>${esc(a.user)}</strong><br/><span class="sub">${esc(a.service)}</span></td>
          <td>${esc(a.app)}<br/><span class="sub">${esc(a.role)}</span></td>
          <td>${a.riskScore}/100 (${esc(a.riskLevel)})</td>
          <td>${esc(dec)}</td>
          <td>${esc(d.reviewer || "—")}<br/><span class="sub">${esc(d.timestamp || "")}</span></td>
          <td>${esc(d.comment || a.justification)}</td>
        </tr>`;
      })
      .join("");

    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Rapport d'Audit IAM — Access Review Copilot</title>
  <style>
    body { font-family: "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 28px; line-height: 1.45; }
    .hdr { border-bottom: 3px solid #0d5ea6; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; }
    h1 { margin: 0; font-size: 20px; color: #0d5ea6; }
    .sub { font-size: 11px; color: #64748b; }
    .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; background: #f8fafc; }
    .kpi .l { font-size: 10px; text-transform: uppercase; color: #64748b; }
    .kpi .v { font-size: 18px; font-weight: 800; }
    .alert { background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239; padding: 10px; border-radius: 8px; font-size: 12px; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #eff6ff; font-weight: 700; }
    .mono { font-family: ui-monospace, Menlo, monospace; }
    @media print { body { margin: 12mm; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>Rapport d'Audit de Revue des Accès (IAM)</h1>
      <div class="sub">Access Review Copilot · Seuil dormant: ${settings.dormantThreshold}j · Anomalie Peer-Group: &lt;${settings.anomalyThresholdPct}%</div>
      <div class="sub">Référentiels : ISO/IEC 27001 (A.5.15, A.5.18) &amp; SOX 404 (ITGC)</div>
    </div>
    <div class="sub mono">${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC</div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="l">Total Accès</div><div class="v">${analyzed.length}</div></div>
    <div class="kpi"><div class="l">Approuvés</div><div class="v">${approved}</div></div>
    <div class="kpi"><div class="l">Révoqués</div><div class="v">${revoked}</div></div>
    <div class="kpi"><div class="l">Comptes Dormants</div><div class="v">${dormant}</div></div>
    <div class="kpi"><div class="l">Anomalies &lt;5%</div><div class="v">${anomalies}</div></div>
  </div>
  ${flaggedReviewers.length ? `<div class="alert"><strong>Alerte Rubber-Stamping détectée :</strong> ${flaggedReviewers.map(([r, v]) => `${esc(r)} (${v.approvalRate}% approuvé en ${v.avgDeltaMs}ms/ligne)`).join(", ")}</div>` : ""}
  <table>
    <thead><tr><th>ID</th><th>Utilisateur</th><th>Application / Rôle</th><th>Risque</th><th>Décision</th><th>Décideur / Date</th><th>Justification / Commentaire</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

    const win = window.open("", "_blank", "width=1020,height=780");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 250);
    } else {
      const blob = new Blob([html], { type: "text/html;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Access_Review_Audit_Report.html";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function downloadSampleXlsx() {
    const sampleRows = [
      { utilisateur: "Elena Vance", manager: "Victoria Sterling", service: "Finance", poste: "Financial Analyst", application: "AWS Production", role: "IAM_AdministratorAccess", sensibilite: "Critical", derniere_connexion: "2026-04-10", date_attribution: "2025-10-01" },
      { utilisateur: "Marcus Chen", manager: "Victoria Sterling", service: "Finance", poste: "Financial Analyst", application: "SAP ERP", role: "Finance_Read_GL", sensibilite: "Medium", derniere_connexion: "2026-12-10", date_attribution: "2025-06-15" },
      { utilisateur: "David Miller", manager: "Y0C3F", service: "IT Operations", poste: "Systems Engineer", application: "Microsoft Entra ID", role: "Global_Administrator", sensibilite: "Critical", derniere_connexion: "2026-06-01", date_attribution: "2025-01-20" },
      { utilisateur: "Priya Nair", manager: "Y0C3F", service: "IT Operations", poste: "Systems Engineer", application: "CyberArk PAM", role: "Vault_Root_BreakGlass", sensibilite: "Critical", derniere_connexion: "Never", date_attribution: "2026-02-01" },
      { utilisateur: "Claire Dubois", manager: "Robert Hayes", service: "Human Resources", poste: "HR Specialist", application: "Workday HRIS", role: "Payroll_Export_All", sensibilite: "Critical", derniere_connexion: "2026-09-05", date_attribution: "2025-11-12" }
    ];
    if (typeof XLSX === "undefined") {
      const header = Object.keys(sampleRows[0]).join(",");
      const body = sampleRows.map((r) => Object.values(r).join(",")).join("\n");
      const blob = new Blob(["\uFEFF" + header + "\n" + body], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Access_Review_Template.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    ws["!cols"] = [{ wch: 18 }, { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 20 }, { wch: 24 }, { wch: 12 }, { wch: 18 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws, "Droits_IAM");
    XLSX.writeFile(wb, "Access_Review_Template.xlsx");
  }

  window.IAM_ENGINE = {
    loadState,
    saveState,
    clearState,
    parseImportFile,
    generateSampleDataset,
    analyzeRecords,
    detectRubberStamping,
    exportDecisionsCSV,
    exportManagerXlsx,
    exportAuditPdfReport,
    downloadSampleXlsx
  };
})();
