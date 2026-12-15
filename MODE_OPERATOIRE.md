# Mode Opératoire — Yousecop-IAM-Reviewer

Guide d'utilisation pour préparer un export IAM, lancer une campagne de revue des accès et générer les preuves d'audit ISO 27001 / SOX.

---

## 1. Préparer et Importer vos Droits (CSV / XLSX)

1. Ouvrez l'onglet **Guide Import & Sources** dans l'application pour consulter les commandes d'export prêtes à copier pour :
   - **Active Directory (On-Premise)** (`Get-ADUser ... | Export-Csv`)
   - **Microsoft Entra ID (Azure AD)** (`Get-MgUser` / `SignInActivity`)
   - **Okta** (*Application Access Audit*)
   - **AWS IAM** (`aws iam generate-credential-report`)
   - **Google Workspace / GCP IAM** (`gcloud projects get-iam-policy`)
   - **SAP ERP (`SUIM`), SailPoint & CyberArk**
2. Vous pouvez aussi télécharger un modèle vierge depuis **Explorer & Import** (`Modèle CSV` ou `Modèle XLSX`).
3. Cliquez sur **Importer CSV / XLSX** en haut à droite pour charger votre fichier (traitement 100 % local, stockage dans `IndexedDB`).

---

## 2. Configurer les Seuils de Détection

Dans **Paramètres** (ou directement depuis le **Dashboard**) :
- **Seuil Comptes Dormants** : choisissez `60`, `90` ou `180` jours.
- **Seuil Anomalie Peer-Group** : `5 %` par défaut.
- **Identité du Reviewer** : renseignez le nom/identifiant qui apparaîtra dans le rapport d'audit PDF/CSV.

---

## 3. Effectuer la Revue (Vue Reviewer & Mode Campagne)

1. Dans **Vue Reviewer**, chaque carte regroupe les accès d'un utilisateur avec son score de risque (`0–100`), sa recommandation (`Conserver` / `Réviser` / `Révoquer`) et sa justification automatique.
2. Pour tout accès critique, élevé ou recommandé à la révocation, **un commentaire de justification est obligatoire** avant de pouvoir cliquer sur **Approuver** ou **Révoquer**.
3. Dans **Campagnes Manager**, utilisez **Ouvrir Vue Manager**, **Copier Lien** (`?manager=...`) ou **Pack `.xlsx`** pour déléguer la revue à chaque responsable.

---

## 4. Contrôles Anti-Rubber-Stamping & Livrables d'Audit

- Si un reviewer approuve `100 %` des accès en moins de `2 secondes` par ligne, une **alerte Rubber-Stamping** s'affiche dans la Vue Reviewer, le Dashboard et le Rapport PDF.
- Exportez vos preuves finales via **Export CSV** (décisions horodatées) ou **Rapport PDF** (synthèse complète pour auditeurs ISO 27001 A.5.15 / A.5.18 et SOX 404).
