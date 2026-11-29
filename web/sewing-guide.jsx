import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Dialog } from "./dialogs";
import { api } from "./project";
import "./sewing-guide.css";

export function SewingGuideDialog({ project, close }) {
  const [guide, setGuide] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setGuide(null);
    setError("");
    api("guide", "POST", project, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setGuide(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [project, attempt]);

  async function download() {
    setBusy(true);
    setError("");
    try {
      const pdf = await api("guide/pdf", "POST", project);
      const url = URL.createObjectURL(pdf);
      const a = document.createElement("a");
      a.href = url;
      a.download = project.name + " – Notice de couture.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const pieces = new Map(guide?.pieces.map((piece) => [piece.id, piece]));
  return (
    <Dialog title="Notice de couture" close={close} wide>
      <article className="sewing-guide">
        {error && <p role="alert" className="inline-error">{error}</p>}
        {!guide ? (
          error ? (
            <button className="outline" onClick={() => setAttempt(attempt + 1)}>Réessayer</button>
          ) : <p role="status">Préparation de la notice…</p>
        ) : (
          <>
            <div className="sewing-guide-heading">
              <div>
                <strong>{project.name}</strong>
                <p>{project.name !== guide.model && guide.model + " · "}{guide.steps.length} étapes</p>
              </div>
              <button className="outline" disabled={busy} onClick={download}>
                <Download size={16} /> {busy ? "Préparation du PDF…" : "Télécharger la notice A4"}
              </button>
            </div>
            <details>
              <summary>Avant de couper · pièces et fournitures</summary>
              {guide.credit && <p>{guide.credit}</p>}
              <p>{guide.preparation}</p>
              <h3>Pièces à couper</h3>
              <ul className="guide-cut-list">
                {guide.pieces.map((piece) => (
                  <li key={piece.id}><span>{piece.number}. {piece.name}</span><small>{piece.instruction}</small></li>
                ))}
              </ul>
              <h3>Fournitures</h3>
              <ul>{guide.supplies.map((item) => <li key={item}>{item}</li>)}</ul>
            </details>
            <h3>Ordre de montage</h3>
            <ol className="sewing-steps">
              {guide.steps.map((step, i) => (
                <li key={i}>
                  <h4>{step.title}</h4>
                  <ul className="step-pieces" aria-label="Pièces à utiliser">
                    {step.pieces.map((id) => {
                      const piece = pieces.get(id);
                      return <li key={id}>N° {piece.number} · {piece.name}</li>;
                    })}
                  </ul>
                  <p>{step.text}</p>
                </li>
              ))}
            </ol>
            <button className="outline" onClick={close}>Fermer la notice</button>
          </>
        )}
      </article>
    </Dialog>
  );
}
