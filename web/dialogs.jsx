import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  FileText,
  LoaderCircle,
  Printer,
  Scissors,
  X,
} from "lucide-react";
import { NumberField, Toggle, IconButton } from "./panels";
import { api, fmt } from "./project";
import { GARMENTS, tailoredTop, upperBody } from "./catalog";
import { MODELS, modelOf } from "./models";
import { StudioPrintOptions } from "./studio-print";
import { GarmentArt } from "./garment-art";

export function Dialog({ title, close, children, wide = false }) {
  const node = useRef(null);
  useEffect(() => {
    const el = node.current,
      old = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      old?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={node}
      aria-label={title}
      className={"dialog " + (wide ? "wide" : "")}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-inner">
        <div className="dialog-head">
          <h2>{title}</h2>
          <IconButton icon={X} label="Fermer" onClick={close} />
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Guide({ close, garment, patternId }) {
  return (
    <Dialog title="Prendre les mensurations" close={close}>
      <p>
        Utilise un mètre ruban souple. Tiens-toi debout, dans une posture
        naturelle, et garde un doigt sous le ruban.
      </p>
      <dl className="guide-list">
        <dt>Stature</dt>
        <dd>Mesure du sol au sommet de la tête, pieds nus.</dd>
        <dt>Tour de taille</dt>
        <dd>
          Place le ruban horizontalement au creux de la taille. Note la mesure
          du corps, l’aisance se règle ensuite sur le vêtement.
        </dd>
        <dt>Tour de bassin</dt>
        <dd>
          Fais le tour de la partie la plus forte des hanches et des fesses.
          Vérifie dans un miroir que le ruban reste horizontal.
        </dd>
        <dt>Hauteur de bassin</dt>
        <dd>
          Sur le côté du corps, mesure verticalement entre la ligne de taille et
          la ligne où tu as pris le tour de bassin.
        </dd>
        {upperBody(garment) && (
          <>
            <dt>Tour de poitrine</dt>
            <dd>
              Fais le tour du buste au point le plus fort, le ruban horizontal
              sous les bras.
            </dd>
            <dt>Tour de cou</dt>
            <dd>Suis la base du cou avec le ruban.</dd>
            <dt>Carrure</dt>
            <dd>Mesure dans le dos, de la pointe d’une épaule à l’autre.</dd>
            {garment === "shirt" && patternId && (
              <>
                <dt>Tour de poignet</dt>
                <dd>
                  Entoure le poignet au niveau de l’os, le ruban posé contre la
                  peau.
                </dd>
              </>
            )}
            {["shirt", "jacket"].includes(garment) && <>
            <dt>Longueur de bras</dt>
            <dd>
              Coude légèrement plié, mesure de la pointe de l’épaule au poignet
              en passant par le coude.
            </dd>
            </>}
          </>
        )}
        {garment === "dress" && (
          <>
            <dt>Longueur du buste et hauteur sous le bras</dt>
            <dd>Mesure de la jonction cou–épaule jusqu’à la taille dans le dos. Puis mesure verticalement de la taille au niveau de l’aisselle, sur le côté.</dd>
            <dt>Pente d’épaule</dt>
            <dd>Relève en degrés l’angle entre la ligne d’épaule et l’horizontale.</dd>
          </>
        )}
        {patternId === "strapless-dress" && <>
          <dt>Haut et dessous de poitrine</dt>
          <dd>Pour ajuster les découpes du bustier, relève le tour juste au-dessus de la poitrine, puis le tour juste en dessous. Renseigne ces deux valeurs dans Toutes les mensurations.</dd>
        </>}
        {tailoredTop(garment) && (
          <>
            <dt>Mesures du buste</dt>
            <dd>Pars de la jonction du cou et de l’épaule. Mesure jusqu’à la pointe de poitrine devant, puis jusqu’à la taille en passant par le dos. Mesure aussi la hauteur entre la taille et l’aisselle.</dd>
            <dt>Petites hanches</dt>
            <dd>Place le ruban horizontalement au niveau des os saillants des hanches et relève le tour, puis la distance verticale depuis la taille jusqu’au ruban.</dd>
            <dt>Pente d’épaule</dt>
            <dd>Relève en degrés l’angle formé par la ligne d’épaule et l’horizontale, de la base du cou à la pointe de l’épaule.</dd>
            {garment === "jacket" && <><dt>Manche tailleur</dt><dd>Relève le tour du bras au plus fort, le tour du poignet et la distance de l’épaule à la pointe du coude, bras légèrement fléchi.</dd></>}
          </>
        )}
        {garment === "trousers" && (
          <>
            <dt>Hauteur de montant</dt>
            <dd>
              Assieds-toi sur une surface plane. Mesure verticalement de la
              taille à la surface du siège.
            </dd>
            <dt>Entrejambe</dt>
            <dd>
              Mesure le long de l’intérieur de la jambe, de l’entrejambe au bas
              souhaité.
            </dd>
            <dt>Tour de cuisse</dt>
            <dd>
              Entoure la partie la plus forte de la cuisse avec le ruban à
              l’horizontale.
            </dd>
          </>
        )}
      </dl>
      <button className="primary" onClick={close}>
        Revenir à l’atelier
      </button>
    </Dialog>
  );
}
export function NameDialog({
  kind,
  initial,
  submit,
  close,
  initialModel,
  browse,
}) {
  const [model, setModel] = useState(
    initialModel || modelOf({ garment: "skirt" }),
  );
  const garment = model.garment;
  const [name, setName] = useState(initial),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <Dialog
      title={
        kind === "rename"
          ? "Renommer le projet"
          : kind === "copy"
            ? "Dupliquer le projet"
            : "Nouveau projet"
      }
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          try {
            await submit(name.trim(), garment, model.patternId);
            close();
          } catch (e) {
            setErr(e.message);
            setBusy(false);
          }
        }}
      >
        {kind === "new" && (
          <fieldset className="garment-chooser">
            <legend>Vêtement de départ</legend>
            <div>
              {Object.entries(GARMENTS).map(([key, item]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={garment === key}
                  onClick={() => {
                    if (garment === key) return;
                    if (!name.trim() || name === model.name)
                      setName(item.title);
                    setModel(modelOf({ garment: key }));
                  }}
                >
                  <GarmentArt garment={key} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {kind === "new" &&
          MODELS.filter((m) => m.garment === garment).length > 1 && (
            <label className="new-model-select">
              Modèle de patron
              <select
                value={model.id}
                onChange={(e) => {
                  const target = MODELS.find((m) => m.id === e.target.value);
                  if (!name.trim() || name === model.name) setName(target.name);
                  setModel(target);
                }}
              >
                {MODELS.filter((m) => m.garment === garment).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        <label className="form-label">
          Nom du projet
          <input
            autoFocus
            required
            maxLength={100}
            value={name}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {err && <p role="alert">{err}</p>}
        <button className="primary" disabled={busy || !name.trim()}>
          {kind === "rename"
            ? "Enregistrer"
            : kind === "copy"
              ? "Créer la copie"
              : "Créer le projet"}
        </button>
      </form>
      {kind === "new" && (
        <button type="button" className="new-catalog-link" onClick={browse}>
          Parcourir la bibliothèque de patrons
        </button>
      )}
    </Dialog>
  );
}
function PdfProof({project,format=project.settings.printFormat ?? "A4"}) {
  const [url,setUrl]=useState(""),[error,setError]=useState("");
  const [loaded,setLoaded]=useState(false);
  const frame=useRef(null);
  useEffect(()=>{
    const request=new AbortController();let objectUrl;
    setUrl("");setError("");setLoaded(false);
    const paper={...project,settings:{...project.settings,printFormat:format}};
    api("export","POST",paper,{signal:request.signal}).then(blob=>{
      if(request.signal.aborted)return;
      objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);
    }).catch(reason=>{if(!request.signal.aborted)setError(reason.message);});
    return ()=>{request.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[project,format]);
  function print() {
    try {
      frame.current.contentWindow.focus();
      frame.current.contentWindow.print();
    } catch {
      setError("Ouvre le PDF dans un onglet pour utiliser la commande Imprimer de ton navigateur.");
    }
  }
  if(error && !url)return <p role="alert" className="inline-error">{error}</p>;
  if(!url)return <p role="status">Génération de l’aperçu…</p>;
  return <div className="export-proof"><div className="print-proof-actions">
    <button type="button" className="primary" disabled={!loaded} onClick={print}><Printer size={16}/>Imprimer le PDF</button>
    <a target="_blank" rel="noreferrer" href={url}>Ouvrir dans un onglet</a></div>
    {error && <p role="alert" className="inline-error">{error}</p>}
    <iframe ref={frame} title="Aperçu du PDF à imprimer" src={url} onLoad={()=>setLoaded(true)}/></div>;
}

export function PrintA4Dialog({project,close}) {
  return <Dialog title="Imprimer tout le patron en A4" close={close} wide>
    <p>Choisis le papier A4 et l’échelle 100 % dans la fenêtre d’impression. Mesure le carré de 10 × 10 cm en page 2 avant d’assembler les feuilles.</p>
    <PdfProof project={project} format="A4"/>
  </Dialog>;
}

export function ExportDialog({
  p,
  draft,
  error,
  edit,
  close,
  projectId,
  archiveProjectId=projectId,
  flush,
  openGuide,
}) {
  const [busy, setBusy] = useState(false),
    [fail, setFail] = useState(""),
    [done, setDone] = useState(false);
  const [editions, setEditions] = useState([]);
  const [proof,setProof]=useState(false);
  const format=p.settings.printFormat ?? "A4";
  const paperName=format==="planche" ? "Planche unique" : format;
  useEffect(() => {
    if (!archiveProjectId) return;
    let active = true;
    api("projects/" + archiveProjectId + "/exports")
      .then((rows) => {
        if (active) setEditions(rows);
      })
      .catch((e) => {
        if (active) setFail(e.message);
      });
    return () => {
      active = false;
    };
  }, [archiveProjectId]);
  async function download() {
    setBusy(true);
    setFail("");
    try {
      const edition = projectId ? await api("projects/" + projectId + "/export", "POST", {
        revision: (await flush()).revision,
      }) : null;
      const url = edition?.url ?? URL.createObjectURL(await api("export", "POST", p));
      const a = document.createElement("a");
      a.href = url;
      a.download = p.name + " – Patron "+paperName+".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (!edition) setTimeout(() => URL.revokeObjectURL(url), 60000);
      else setEditions((items) => [
        edition,
        ...items.filter((x) => x.id !== edition.id),
      ]);
      setDone(true);
    } catch (e) {
      setFail(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Exporter le patron" close={close} wide={proof}>
      <div className="export-file">
        <FileText />
        <div>
          <strong>{p.name}</strong>
          <small>PDF vectoriel · {paperName} · Taille réelle</small>
        </div>
      </div>
      <p>
        {format==="planche" ? "Toutes les pièces sont réunies sur une seule page à taille réelle pour le traceur."
          : "Le PDF réunit toutes les pièces à taille réelle, le plan de coupe avec son métrage et la notice de couture."}
      </p>
      <NumberField
        label="Largeur utile du tissu"
        value={p.settings.fabricWidth}
        min={50}
        max={300}
        onChange={(v) => {
          setDone(false);
          edit((o) => ({ ...o, settings: { ...o.settings, fabricWidth: v } }));
        }}
      />
      <Toggle
        label="Couper sur tissu plié"
        value={p.settings.fabricFold}
        onChange={(v) => {
          setDone(false);
          edit((o) => ({ ...o, settings: { ...o.settings, fabricFold: v } }));
        }}
      />
      <details className="export-settings"><summary>Réglages d’impression</summary>
        <StudioPrintOptions settings={p.settings} edit={update=>{setDone(false);edit(update);}}/></details>
      <div className="export-summary">
        <span>
          Pièces de patron <b>{draft?.pieces.length ?? "—"}</b>
        </span>
        <span>
          {draft?.materialLayouts?.length ? (draft.layout.fabricLabel || "Tissu principal à prévoir") : "Métrage net"}{" "}
          <b>
            {draft
              ? ((draft.materialLayouts?.length ? draft.layout.purchaseCm : draft.layout.lengthCm) / 100).toLocaleString("fr-FR", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })
              : "—"}{" "}
            m
          </b>
        </span>
      </div>
      {draft?.materialLayouts?.length > 0 && (
        <ul className="export-materials">{draft.materialLayouts.map(({ material, name, layout }) =>
          <li key={material}>{name} <b>{fmt(layout.purchaseCm)} cm</b></li>)}</ul>
      )}
      {draft?.pleats && (
        <p className="print-note">
          Devant à deux plis couchés · repères A, B et C sur les gabarits.
        </p>
      )}
      <p className="print-note">
        {format==="planche" ? "Imprime à 100 %. La règle au bas de la planche doit mesurer 10 cm."
          : "Imprime d’abord le carré de contrôle à 100 %. Il doit mesurer 10 cm sur chaque côté."}
      </p>
      {(fail || error) && (
        <p className="inline-error" role="alert">
          {fail || error}
        </p>
      )}
      <button type="button" className="outline full" aria-expanded={proof} disabled={busy || !!error || !draft}
        onClick={()=>setProof(!proof)}><FileText size={16}/>{proof ? "Masquer l’aperçu du PDF" : "Voir le PDF avant impression"}</button>
      {proof && draft && <PdfProof project={p}/>}
      <button
        className="primary full"
        disabled={busy || !!error || !draft}
        onClick={download}
      >
        {busy ? (
          <LoaderCircle className="spinning" size={16} />
        ) : (
          <Download size={16} />
        )}{" "}
        {busy
          ? "Préparation du PDF…"
          : done
            ? "Télécharger à nouveau"
            : "Valider et télécharger · "+paperName}
      </button>
      {done && (
        <div className="export-done" role="status">
          <Check size={14} /> {projectId ? "PDF validé et enregistré" : "PDF prêt à imprimer"}
        </div>
      )}
      <button type="button" className="outline export-guide" disabled={busy || !!error || !draft} onClick={openGuide}>
        Lire ou imprimer la notice seule
      </button>
      {editions.length > 0 && (
        <details className="editions">
          <summary>{archiveProjectId===projectId ? "Patrons validés" : "PDF du projet d’origine"} ({editions.length})</summary>
          {editions.map((e) => (
            <a href={e.url} download key={e.id}>
              Révision {e.revision} ·{" "}
              {new Date(e.created).toLocaleString("fr-FR")} · {e.printFormat==="planche" ? "Planche unique" : (e.printFormat ?? "A4")+" · "+(e.hasSewingGuide ? "Avec notice" : "Ancienne édition")}{" "}
              <Download size={13} />
            </a>
          ))}
        </details>
      )}
    </Dialog>
  );
}
export function CutDialog({ p, draft, edit, close, initial, onTrace }) {
  const current = p.settings.cut,
    max = draft?.bodyLength ?? p.settings.length - 3;
  const [cut, setCut] = useState(
      initial ||
        current || {
          panel: "front",
          centerY: Math.round(max * 0.6),
          sideY: Math.round(max * 0.7),
        },
    ),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const height = 165,
    top = 10;
  const projectY = (v) => top + (v / max) * height;
  function draw(e) {
    const svg = e.currentTarget,
      pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    const field = q.x < 80 ? "centerY" : "sideY";
    setCut({
      ...cut,
      [field]: Math.max(
        2,
        Math.min(max - 2, Math.round(((q.y - top) / height) * max)),
      ),
    });
  }
  async function save(value) {
    setBusy(true);
    const next = { ...p, settings: { ...p.settings, cut: value } };
    try {
      await api("pattern", "POST", next);
      edit(() => next);
      close();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Tracer une découpe" close={close}>
      <p>
        Touche le bord du milieu puis le côté du panneau pour positionner ta
        ligne de couture. Le patron sera séparé en deux pièces.
      </p>
      <div className="segments">
        {[
          ["front", "Devant"],
          ["back", "Dos"],
        ].map(([k, l]) => (
          <button
            key={k}
            aria-pressed={cut.panel === k}
            onClick={() => setCut({ ...cut, panel: k })}
          >
            {l}
          </button>
        ))}
      </div>
      <button
        className="outline small full trace-button"
        onClick={() => onTrace(cut.panel)}
      >
        <Scissors size={15} />
        Placer la découpe sur le mannequin
      </button>
      <svg
        className="cut-diagram"
        viewBox="0 0 160 188"
        onClick={draw}
        aria-label="Ajuster la hauteur de la ligne de coupe"
      >
        <path
          d="M22 10 Q65 15 112 10 Q131 40 138 75 L143 175 H22 Z"
          fill="#edddc6"
          stroke="#8b6958"
        />
        <line
          x1="22"
          x2="139"
          y1={projectY(cut.centerY)}
          y2={projectY(cut.sideY)}
          stroke="#90462e"
          strokeDasharray="3 2"
        />
        {[
          [22, cut.centerY],
          [139, cut.sideY],
        ].map(([x, v]) => (
          <circle key={x} cx={x} cy={projectY(v)} r="3.5" fill="#90462e" />
        ))}
      </svg>
      <NumberField
        label="Hauteur au milieu"
        value={cut.centerY}
        min={2}
        max={max - 2}
        onChange={(v) => setCut({ ...cut, centerY: v })}
      />
      <NumberField
        label="Hauteur au côté"
        value={cut.sideY}
        min={2}
        max={max - 2}
        onChange={(v) => setCut({ ...cut, sideY: v })}
      />
      {err && (
        <p className="inline-error" role="alert">
          {err}
        </p>
      )}
      <div className="dialog-actions">
        {current && (
          <button
            className="outline"
            disabled={busy}
            onClick={() => save(null)}
          >
            Retirer la découpe
          </button>
        )}
        <button className="primary" disabled={busy} onClick={() => save(cut)}>
          Appliquer la découpe
        </button>
      </div>
    </Dialog>
  );
}
