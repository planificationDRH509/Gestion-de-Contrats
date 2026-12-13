import { useState } from "react";
import { useAuth } from "../auth/auth";
import { exportSupabaseSql } from "./exportSupabaseSql";

const remote = import.meta.env.VITE_DATA_PROVIDER === "supabase";

function inferFilename(disposition = ""): string {
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }

  const basicMatch = disposition.match(/filename="?([^";]+)"?/i);
  if (basicMatch?.[1]) {
    return basicMatch[1];
  }

  return `contribution-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`;
}

async function exportLocalSql() {
  const response = await fetch("/api/local/backup/sql", { cache: "no-store" });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error || "Impossible de générer le backup SQL.");
  }
  if (!/^application\/sql(?:;|$)/i.test(response.headers.get("Content-Type") ?? "")) {
    throw new Error("Le serveur SQLite local est indisponible.");
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error("Le fichier SQL est vide.");
  return { blob, filename: inferFilename(response.headers.get("Content-Disposition") ?? "") };
}

export function BackupSqlPage() {
  const { user } = useAuth();
  const [isExporting, setIsExporting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleExportSqlBackup() {
    setIsExporting(true);
    setSuccessMessage(null);
    setErrorMessage(null);

    try {
      const { blob, filename } = remote
        ? { blob: await exportSupabaseSql(user), filename: inferFilename() }
        : await exportLocalSql();
      const downloadUrl = URL.createObjectURL(blob);

      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1_000);
      }

      setSuccessMessage(`Backup SQL exporté: ${filename}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur durant l'export SQL.";
      setErrorMessage(message);
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div className="page-container settings-detail-page">
      <div className="section-header page-header">
        <div>
          <span className="page-eyebrow">Paramètres</span>
          <h1 className="section-title">Backup SQL</h1>
          <p className="section-subtitle">
            {remote
              ? "Téléchargez les données synchronisées avec Supabase au format SQL."
              : "Téléchargez un export SQL complet de la base locale SQLite pour sauvegarde."}
          </p>
        </div>
      </div>

      <div className="card" style={{ maxWidth: "860px", padding: "24px" }}>
        <div style={{ display: "grid", gap: "10px" }}>
          <div style={{ fontWeight: 700, color: "var(--ink)" }}>Contenu de l'export</div>
          <div className="helper-text">
            {remote
              ? "Fiches d’identification, contrats, dossiers, lots, hashtags, impressions et référentiels."
              : "Le fichier inclut la structure SQL et les données des tables locales (`identification`, `contrat`, `dossiers`, etc.)."}
          </div>
          <div className="helper-text">
            Format: `.sql` compatible SQLite pour restauration ultérieure.
          </div>
        </div>

        <div style={{ marginTop: "20px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleExportSqlBackup()}
            disabled={isExporting}
          >
            <span className="material-symbols-rounded" style={{ fontSize: "18px" }}>
              download
            </span>
            {isExporting ? "Export en cours..." : "Exporter la base en SQL"}
          </button>

          <span className="badge" style={{ fontSize: "12px" }}>
            Source: {remote ? "Supabase" : "SQLite local"}
          </span>
        </div>

        {successMessage ? (
          <div
            style={{
              marginTop: "16px",
              border: "1px solid #86efac",
              background: "#f0fdf4",
              color: "#166534",
              borderRadius: "12px",
              padding: "10px 12px",
              fontSize: "14px"
            }}
          >
            {successMessage}
          </div>
        ) : null}

        {errorMessage ? (
          <div
            style={{
              marginTop: "16px",
              border: "1px solid #fca5a5",
              background: "#fef2f2",
              color: "#991b1b",
              borderRadius: "12px",
              padding: "10px 12px",
              fontSize: "14px"
            }}
          >
            {errorMessage}
          </div>
        ) : null}
      </div>
    </div>
  );
}
