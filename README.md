# Yousecop-IAM-Reviewer

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-0ea5e9?style=flat-square)](https://y0c3f.github.io/Yousecop-IAM-Reviewer/)

> **Access Review Copilot & IAM Governance Suite — Revue des accès (CSV/XLSX), Détection des comptes dormants (60/90/180j), Analyse Peer-Group (<5%), Scoring de risque, Détection du Rubber-Stamping, Mode Campagne par Manager, Mapping ISO 27001 (A.5.15, A.5.18) & SOX 404.**

![Yousecop-IAM-Reviewer Dashboard](docs/screenshots/dashboard.png)

---

## Contexte du Projet (Project Context)

Les revues périodiques des droits d'accès (*Access Reviews*) sont exigées par l'**ISO/IEC 27001 (A.5.15, A.5.18)** et **SOX 404 (ITGC)**, mais elles sont souvent réalisées sur des tableurs statiques propices aux oublis et au *rubber-stamping*.

**Yousecop-IAM-Reviewer** est un copilote IAM 100 % côté client (**React 18 + PapaParse + SheetJS + IndexedDB**) qui transforme un export brut d'annuaire ou d'IGA en une campagne d'audit interactive, traçable et prête pour les auditeurs.

---

## Captures d'Écran (Screenshots)

| Vue Reviewer Simplifiée (Cartes & Commentaire Obligatoire) | Guide d'Import & Sources IAM (AD, Entra, Okta, AWS, GCP, SAP) |
| :---: | :---: |
| ![Vue Reviewer](docs/screenshots/reviewer-view.png) | ![Guide Import & Sources](docs/screenshots/import-guide.png) |

---

## Fonctionnalités Principales & Avancées

- **Import Universel CSV / XLSX** (`PapaParse` & `SheetJS`) avec mapping automatique FR/EN (`utilisateur`, `manager`, `service`, `poste`, `application`, `role/droit`, `sensibilite`, `derniere_connexion`, `date_attribution`).
- **Détection des Comptes Dormants** : seuil configurable (`60`, `90`, `180` jours) + comptes jamais connectés (`Never`).
- **Analyse Peer-Group (`< 5 %`)** : compare chaque utilisateur à ses collègues du même service ; tout droit détenu par moins de `5 %` du groupe est signalé comme anomalie.
- **Score de Risque & Recommandation Automatique** : formule `Sensibilité × Inactivité × Écart au groupe` (`0–100`), recommandation (`Conserver` / `Réviser` / `Révoquer`) et justification rédigée automatiquement.
- **Vue Reviewer Simplifiée** : 1 carte par utilisateur, boutons **Approuver / Révoquer**, et **commentaire obligatoire** pour les accès à risque élevé ou à révoquer.
- **Détection du Rubber-Stamping** : alerte automatique si un reviewer approuve `100 %` des lignes en moins de `2 secondes` par ligne.
- **Mode Campagne par Manager** : liens filtrés (`?manager=...`) et export **Pack Excel `.xlsx`** dédié par manager.
- **Mapping ISO 27001 (`A.5.15`, `A.5.18`) & SOX 404** + **Exports Décisions CSV & Rapport PDF d'Audit** (*qui a décidé quoi, quand, pourquoi*).
- **Persistance Locale (`IndexedDB`)** : `AccessReviewCopilotDB` sans aucune fuite de données RH/IAM vers un serveur externe.

---

## Démarrage Rapide

```bash
git clone https://github.com/Y0C3F/Yousecop-IAM-Reviewer.git
cd Yousecop-IAM-Reviewer
python -m http.server 8774 --bind 127.0.0.1
```

Ouvrez ensuite `http://127.0.0.1:8774/` dans votre navigateur (voir [MODE_OPERATOIRE.md](MODE_OPERATOIRE.md)).

---

## Licence

Distribué sous licence **MIT** — voir [LICENSE](LICENSE).
