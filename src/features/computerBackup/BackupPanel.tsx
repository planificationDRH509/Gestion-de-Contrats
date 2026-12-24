import { useEffect, useRef, useState } from "react";
import type { AuthUser } from "../auth/auth";
import { readArchive, restoreData } from "./archive";
import { canPickDirectory, directoryWritable, pickDirectory } from "./files";
import { backupError, changeDirectory, readSettings, recoveryCode, saveBackup, statusEvent, type BackupSettings } from "./manager";
import "./computerBackup.css";

export function BackupPanel({ user, blocked, onBusy, onRestored }: {
  user: AuthUser; blocked: boolean; onBusy: (busy: boolean) => void; onRestored: () => Promise<void>;
}) {
  const [settings, setSettings] = useState<BackupSettings>();
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [secret, setSecret] = useState("");
  const [file, setFile] = useState<File>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const automatic = canPickDirectory();
  const folder = settings?.directory;
  useEffect(() => {
    let active = true;
    const reload = () => {
      void readSettings(user).then(value => { if (active) setSettings(value); })
        .catch(() => { if (active) setError("Lecture des paramètres de sauvegarde impossible."); });
    };
    reload();
    window.addEventListener(statusEvent, reload);
    return () => { active = false; window.removeEventListener(statusEvent, reload); };
  }, [user]);

  const run = async (operation: () => Promise<void>) => {
    if (running.current || blocked) return;
    running.current = true;
    onBusy(true);
    setBusy(true);
    setError("");
    setNotice("");
    try { await operation(); }
    catch (reason) {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) setError(backupError(reason));
    } finally {
      setBusy(false);
      running.current = false;
      onBusy(false);
    }
  };
  const choose = () => run(async () => {
    const directory = await pickDirectory();
    await changeDirectory(user, directory);
    await saveBackup(user, "now");
  });
  const restore = () => run(async () => {
    if (!file) return;
    const archive = await readArchive(user, file, secret);
    const date = new Date(archive.createdAt).toLocaleString("fr-FR");
    if (!window.confirm(`Restaurer la sauvegarde du ${date} sur cet ordinateur ?`)) return;
    const applied = await restoreData(user, archive);
    setSecret("");
    setFile(undefined);
    setRestoring(false);
    setNotice(applied ? "Sauvegarde restaurée." : "Sauvegarde déjà restaurée.");
    if (applied) await onRestored();
  });
  return <details className="computer-backup" onToggle={event => {
    if (!event.currentTarget.open) { setCode(""); setSecret(""); setCopied(false); }
  }}>
    <summary>
      <span className="material-symbols-rounded" aria-hidden="true">save</span>
      Sauvegarde sur ordinateur
      {settings?.problem ? <small className="backup-problem">Interrompue</small> :
        folder && settings?.last ? <small>{new Date(settings.last.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</small> : null}
      <span className="material-symbols-rounded backup-expand" aria-hidden="true">expand_more</span>
    </summary>
    <fieldset disabled={busy || blocked} className="computer-backup-body">
      {restoring ? <>
        <label className="field">Fichier de sauvegarde
          <input type="file" accept=".contribution,application/octet-stream"
            onChange={event => setFile(event.target.files?.[0])} />
        </label>
        <label className="field">Clé de récupération
          <input autoComplete="off" className="input" type="password" value={secret}
            onChange={event => setSecret(event.target.value)} />
        </label>
        <div className="sync-issue-actions">
          <button type="button" className="btn btn-primary" disabled={!secret.trim() || !file} onClick={restore}>Restaurer le fichier</button>
          <button type="button" className="btn btn-outline" onClick={() => {
            setRestoring(false); setSecret(""); setError(""); setFile(undefined);
          }}>Annuler</button>
        </div>
      </> : <>
        {folder && <div className="computer-backup-folder">
          <span className="material-symbols-rounded" aria-hidden="true">folder</span>
          {folder.name}
        </div>}
        {code && <div className="computer-backup-code">
          <label className="field">Clé de récupération
            <textarea value={code} readOnly spellCheck={false} rows={2} onFocus={event => event.target.select()} />
          </label>
          <button type="button" className="btn btn-outline" onClick={() => run(async () => {
            await navigator.clipboard.writeText(code);
            setCopied(true);
          })}>{copied ? "Clé copiée" : "Copier la clé"}</button>
        </div>}
        <div className="sync-issue-actions">
          {!settings || !code ? <button type="button" className="btn btn-outline" onClick={() => run(async () => {
            setCode(await recoveryCode(user)); setCopied(false);
          })}>{settings ? "Afficher la clé" : "Générer ma clé"}</button> :
          <button type="button" className="btn btn-outline" onClick={() => setCode("")}>Masquer la clé</button>}
          {settings && automatic && <button type="button" className={folder ? "btn btn-outline" : "btn btn-primary"}
            onClick={choose}>{folder ? "Changer de dossier" : "Activer la sauvegarde automatique"}</button>}
          {folder && automatic && <>
            <button type="button" className="btn btn-primary" onClick={() => run(async () => {
              if (!await directoryWritable(folder, true)) throw new Error("Accès au dossier requis.");
              await saveBackup(user, "now");
            })}>{settings.problem ? "Réautoriser et sauvegarder" : "Sauvegarder maintenant"}</button>
            <button type="button" className="btn btn-outline" onClick={() => run(async () => {
              if (window.confirm("Arrêter les sauvegardes automatiques sur cet ordinateur ?")) await changeDirectory(user);
            })}>Désactiver</button>
          </>}
          {settings && <button type="button" className="btn btn-outline" onClick={() => run(async () => {
            await saveBackup(user, "download");
            setNotice("Téléchargement lancé.");
          })}>Télécharger une copie</button>}
          <button type="button" className="btn btn-outline" onClick={() => {
            setRestoring(true); setCode(""); setNotice(""); setError("");
          }}>Restaurer</button>
        </div>
      </>}
    </fieldset>
    {(error || settings?.problem) && <p className="sync-issues-error" role="alert">{error || settings?.problem}</p>}
    {(busy || notice) && <p className="sync-issues-status" role="status">{busy ? "En cours…" : notice}</p>}
  </details>;
}
