import { useMannequinTape } from "./mannequin-tape.jsx";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Box,
  Download,
  Grid2X2,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { MODELS, modelById, modelPreviewUrl } from "./models";
import { api, fmt, makeProject } from "./project";
import { createScene } from "./scene";
import { PatternBoard } from "./pattern-board";
import { StudioScene } from "./studio-scene";
import { SewingGuideDialog } from "./sewing-guide";
import { upperBody } from "./catalog";
import "./pattern-gallery.css";

const categories = {
  all: "Tous",
  dress: "Robes",
  shirt: "Chemises et blouses",
  trousers: "Pantalons",
  waistcoat: "Gilets",
  jacket: "Vestes",
  skirt: "Jupes",
};
const poses = {
  iso: "Perspective",
  front: "Devant",
  back: "Dos",
  left: "Côté",
};
async function readLocal(path, signal, format = "json") {
  const res = await fetch(path, { signal });
  if (!res.ok) throw new Error("Le fichier du patron est indisponible.");
  return res[format]();
}
export function PatternScene({ project, draft }) {
  const host = useRef(null),
    scene = useRef(null);
  const [error, setError] = useState("");
  const [pose, setPose] = useState("iso");
  const [mannequinOnly, setMannequinOnly] = useState(false);
  useEffect(() => {
    let instance;
    try {
      instance = createScene(host.current);
      scene.current = instance;
      instance.setGuides(false);
      setError("");
      setPose("iso");
    } catch {
      setError(
        "Le mannequin n’a pas pu être affiché. Les pièces à plat restent accessibles.",
      );
    }
    return () => {
      instance?.dispose();
      scene.current = null;
    };
  }, [project.garment, project.patternId]);
  useEffect(() => {
    scene.current?.update(project);
    scene.current?.setPattern(draft);
  }, [project, draft]);
  useEffect(() => {
    scene.current?.setMannequinOnly(mannequinOnly);
  }, [mannequinOnly, project.garment, project.patternId]);
  const tape = useMannequinTape(scene, project, !error && (mannequinOnly || (project.garment === "custom" && !draft?.pieces?.length)));
  return (
    <div className="model-viewport graph">
      <div ref={host} className="scene-host" />
      <div className="gallery-camera">
        {Object.entries(poses).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={pose === id}
            onClick={() => {
              scene.current?.setView(id);
              setPose(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tape}
      <div className="gallery-zoom">
        {(project.garment !== "custom" || draft?.pieces?.length > 0) && (
          <button type="button" aria-pressed={mannequinOnly}
            onClick={() => setMannequinOnly(value => !value)}>Mannequin seul</button>
        )}
        {[
          [Plus, "Agrandir le mannequin", () => scene.current?.zoom(1.2)],
          [Minus, "Réduire le mannequin", () => scene.current?.zoom(1 / 1.2)],
          [
            RotateCcw,
            "Recadrer",
            () => {
              scene.current?.reset();
              setPose("iso");
            },
          ],
        ].map(([Icon, label, act]) => (
          <button
            type="button"
            key={label}
            aria-label={label}
            title={label}
            onClick={act}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      {error && (
        <p className="viewer-message" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SourceDrawing({ model }) {
  const [sheet, setSheet] = useState(null),
    [selected, select] = useState(""),
    [crop, setCrop] = useState(null),
    [error, setError] = useState("");
  useEffect(() => {
    const control = new AbortController();
    readLocal(model.previewUrl, control.signal, "text")
      .then((text) => {
        const xml = new DOMParser().parseFromString(text, "image/svg+xml");
        if (xml.documentElement.localName !== "svg")
          throw new Error("Plan illisible.");
        setSheet(xml);
      })
      .catch((e) => {
        if (!control.signal.aborted) setError(e.message);
      });
    return () => control.abort();
  }, [model.previewUrl]);
  const parts = sheet ? [...sheet.querySelectorAll("g[data-piece]")] : [];
  useEffect(() => {
    if (!sheet || !selected) {
      setCrop(null);
      return;
    }
    const copy = sheet.documentElement.cloneNode(true);
    const part = [...copy.querySelectorAll("g[data-piece]")].find(
      (g) => g.dataset.piece === selected,
    );
    if (!part) return;
    for (const g of copy.querySelectorAll("g[data-piece]"))
      if (g !== part) g.remove();
    if (part.dataset.viewbox)
      copy.setAttribute("viewBox", part.dataset.viewbox);
    copy.removeAttribute("width");
    copy.removeAttribute("height");
    const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(copy)], {
        type: "image/svg+xml",
      }),
    );
    setCrop({ id: selected, url });
    return () => URL.revokeObjectURL(url);
  }, [sheet, selected]);
  return (
    <div className="source-drawing graph">
      {parts.length > 0 && (
        <label>
          Pièce à examiner{" "}
          <select value={selected} onChange={(e) => select(e.target.value)}>
            <option value="">Planche complète</option>
            {parts.map((g) => (
              <option key={g.dataset.piece} value={g.dataset.piece}>
                {g.dataset.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <img
          src={selected && crop?.id === selected ? crop.url : model.previewUrl}
          alt={
            selected
              ? parts.find((g) => g.dataset.piece === selected)?.dataset.label
              : "Pièces du patron " + model.name
          }
        />
      )}
    </div>
  );
}

function PatternCard({ model, external, select }) {
  return (
    <a
      className={"pattern-card " + (external ? "source-card" : "")}
      href={"#patrons/" + model.id}
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
          e.preventDefault();
          select(model.id);
        }
      }}
    >
      <div className="pattern-image">
        <img
          src={
            external
              ? model.previewUrl
              : modelPreviewUrl(model.id)
          }
          alt={
            external
              ? "Planche de " + model.name
              : model.name + " sur le mannequin, de trois quarts et de dos"
          }
          loading="lazy"
        />
      </div>
      <div className="pattern-card-copy">
        <h3>{model.name}</h3>
        <p>{external ? model.designer : model.subtitle}</p>
      </div>
    </a>
  );
}

function StudioPreview({model}){
  const [preview,setPreview]=useState(null);
  useEffect(()=>{
    const controller=new AbortController();
    async function prepare(){
      const options={signal:controller.signal};
      const project=await api("drawing/from-pattern","POST",model,options);
      const draft=await api("pattern","POST",project,options);
      if(!controller.signal.aborted)setPreview({model,project,draft});
    }
    prepare().catch(error=>{if(!controller.signal.aborted)setPreview({model,error:error.message});});
    return ()=>controller.abort();
  },[model]);
  if(preview?.model!==model)return <p className="viewer-empty" role="status">Placement des pièces sur le mannequin…</p>;
  if(preview.error)return <p className="viewer-empty" role="alert">{preview.error}</p>;
  return <div className="model-viewport"><StudioScene project={preview.project} draft={preview.draft} running={false} resetKey={0}/></div>;
}

function PatternDetail({ model, external, source, back, openStudio, initialPiece }) {
  const [openGuide, setOpenGuide] = useState(false);
  const [previewProfile, setPreviewProfile] = useState(model.reference?.free && model.garment !== "dress" ? "homme" : "femme"),
    [view, setView] = useState(external || initialPiece ? "flat" : "model"),
    [paperTarget, setPaperTarget] = useState(initialPiece ? "fabric/" + initialPiece : ""),
    [result, setResult] = useState(null),
    [error, setError] = useState("");
  const local = useMemo(
    () =>
      external
        ? null
        : makeProject(
            model.name,
            model.garment,
            previewProfile === "own" ? source : { profile: previewProfile },
            model.patternId,
          ),
    [model, source, previewProfile, external],
  );
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError("");
    let work;
    if (external && model.sceneUrl)
      work = readLocal(model.sceneUrl, controller.signal).then((scene) => ({
        project: { ...scene, garment: model.garment },
        draft: scene.draft,
      }));
    else if (!external)
      work = api("pattern", "POST", local, { signal: controller.signal }).then(
        (draft) => ({ project: local, draft }),
      );
    work
      ?.then((x) => {
        if (!controller.signal.aborted) setResult(x);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [model, external, local]);
  const draft = result?.draft;
  const base = external ? model.designer : draft?.sourceDesign ? "Lisière × FreeSewing" : "Lisière";
  return (
    <main className="pattern-gallery detail-page">
      <button type="button" className="back-to-patterns" onClick={back}>
        <ArrowLeft size={16} />
        Tous les patrons
      </button>
      <header className="catalog-heading">
        <h1>{model.name}</h1>
        <p>
          {base} <span>·</span> {categories[model.garment]}
        </p>
      </header>
      <div className="pattern-details">
        <section className="preview-pane" aria-label="Visualisation du patron">
          <div className="preview-tabs">
            {(!external || model.sceneUrl) && (
              <button
                type="button"
                aria-pressed={view === "model"}
                onClick={() => setView("model")}
              >
                <Box size={16} />
                Mannequin 3D
              </button>
            )}
            <button
              type="button"
              aria-pressed={view === "flat"}
              onClick={() => setView("flat")}
            >
              <Grid2X2 size={16} />
              Pièces à plat
            </button>
          </div>
          {view === "flat" && external ? (
            <SourceDrawing model={model} />
          ) : error ? (
            <p className="viewer-empty" role="alert">
              {error}
            </p>
          ) : draft ? (
            view === "flat" ? (
              <div className="catalog-flat graph">
                <PatternBoard draft={draft} project={local} fabricTarget={paperTarget} setFabricTarget={setPaperTarget} />
              </div>
            ) : (
              external ? <PatternScene project={result.project} draft={draft}/> : <StudioPreview model={local}/>
            )
          ) : (
            <p className="viewer-empty" role="status">
              Calcul du mannequin et des pièces…
            </p>
          )}
        </section>
        <aside className="pattern-info">
          <h2>La coupe</h2>
          <p>{model.description}</p>
          {external ? (
            <>
              <dl>
                <div>
                  <dt>Création</dt>
                  <dd>{model.designer}</dd>
                </div>
                <div>
                  <dt>Gabarit fourni</dt>
                  <dd>{model.sizeLabel}</dd>
                </div>
                <div>
                  <dt>Pièces du patron</dt>
                  <dd>{model.pieceCount}</dd>
                </div>
                <div>
                  <dt>Licence</dt>
                  <dd>
                    <a href={model.licenseUrl} target="_blank" rel="noreferrer">
                      {model.license}
                    </a>
                  </dd>
                </div>
              </dl>
              {view === "model" && (
                <p className="model-note">
                  Aperçu paramétrique aux mesures de cette planche.
                </p>
              )}
              <a
                className="primary catalog-primary"
                href={model.fileUrl}
                download
              >
                <Download size={16} />
                Télécharger le tracé SVG
              </a>
              <a className="outline catalog-guide" href={`https://freesewing.eu/docs/designs/${model.id}/instructions/`}
                 target="_blank" rel="noreferrer">Notice de montage FreeSewing (anglais) <ArrowUpRight size={15} /></a>
              <a
                className="source-link"
                href={model.sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                Voir le patron chez FreeSewing <ArrowUpRight size={15} />
              </a>
            </>
          ) : (
            <>
              <div className="specimen-profile">
                <label>
                  Mensurations de l’aperçu
                  <select
                    value={previewProfile}
                    onChange={(e) => setPreviewProfile(e.target.value)}
                  >
                    {["femme", "homme", "enfant"].map((profile) =>
                      <option value={profile} key={profile}>Mannequin de référence · {profile}</option>)}
                    {source && (
                      <option value="own">
                        Mannequin du projet · {source.profile}
                      </option>
                    )}
                  </select>
                </label>
              </div>
              {draft && (
                <dl>
                  <div>
                    <dt>
                      {upperBody(model.garment)
                        ? "Poitrine finie"
                        : "Taille finie"}
                    </dt>
                    <dd>
                      {fmt(draft.finishedChest ?? draft.finishedWaist)} cm
                    </dd>
                  </div>
                  <div>
                    <dt>
                      {model.garment === "trousers"
                        ? "Tour de bas de jambe"
                        : "Longueur"}
                    </dt>
                    <dd>
                      {fmt(
                        model.garment === "trousers"
                          ? draft.hemCircumference
                          : draft.length,
                      )}{" "}
                      cm
                    </dd>
                  </div>
                  <div>
                    <dt>Pièces du patron</dt>
                    <dd>{draft.pieces.length}</dd>
                  </div>
                </dl>
              )}
              <button
                className="primary catalog-primary"
                type="button"
                disabled={!draft}
                onClick={() => openStudio(model,local)}
              >
                <Plus size={16} />
                Ouvrir les pièces dans le studio
              </button>
              <button type="button" className="outline catalog-guide" disabled={!draft} onClick={() => setOpenGuide(true)}>
                Lire la notice de couture
              </button>
              {model.reference && (
                <div className="reference-link">
                  <h3>{model.reference.free ? "Patron gratuit de référence" : "Patron publié de coupe proche"}</h3>
                  <a
                    href={model.reference.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {model.reference.name}
                    <ArrowUpRight size={15} />
                  </a>
                  <p>{model.reference.detail}</p>
                  {model.reference.specimen && (
                    <a className="specimen-link" href={"#patrons/" + model.reference.specimen}>
                      Examiner les pièces du patron {model.reference.name.split(" · ")[0]}
                    </a>
                  )}
                </div>
              )}
            </>
          )}
        </aside>
        {openGuide && local && <SewingGuideDialog project={local} close={() => setOpenGuide(false)} />}
      </div>
    </main>
  );
}

export function PatternGallery({ source, activeId, select, openStudio, initialPiece }) {
  const [filter, setFilter] = useState("all"),
    [external, setExternal] = useState(null),
    [failure, setFailure] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setFailure("");
    readLocal("/vendor-patterns/index.json", c.signal)
      .then((list) => {
        if (!c.signal.aborted) setExternal(list);
      })
      .catch(() => {
        if (!c.signal.aborted)
          setFailure("Les patrons FreeSewing n’ont pas pu être chargés.");
      });
    return () => c.abort();
  }, [retry]);
  const current =
    modelById(activeId) || external?.find((x) => x.id === activeId);
  if (current)
    return (
      <PatternDetail
        key={current.id + "/" + (initialPiece ?? "")}
        model={current}
        initialPiece={initialPiece}
        external={!modelById(current.id)}
        source={source}
        back={() => select("")}
        openStudio={openStudio}
      />
    );
  const visible = (list) =>
    list.filter((x) => filter === "all" || x.garment === filter);
  const loadingError = failure && (
    <p role="alert">
      {failure}{" "}
      <button className="text-btn" onClick={() => setRetry((v) => v + 1)}>
        Réessayer
      </button>
    </p>
  );
  if (activeId)
    return (
      <main className="pattern-gallery">
        <h1>Bibliothèque de patrons</h1>
        {loadingError || (
          <p role="status">
            {external ? "Ce patron est introuvable." : "Chargement du patron…"}
          </p>
        )}
        <button className="outline" onClick={() => select("")}>
          Tous les patrons
        </button>
      </main>
    );
  const local = visible(MODELS),
    published = visible(external || []),
    publisherLinks = local.filter((model) => model.reference?.free && !model.reference.specimen);
  return (
    <main className="pattern-gallery">
      <header className="catalog-heading">
        <h1>Bibliothèque de patrons</h1>
        <p>
          Examine les pièces à plat et la coupe sur le mannequin avant de
          choisir ton modèle.
        </p>
        <button className="outline" onClick={() => openStudio(null)}><Plus size={16}/>Dessiner à partir de zéro</button>
      </header>
      <div className="catalog-filter" aria-label="Type de vêtement">
        {Object.entries(categories).map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {name}
          </button>
        ))}
      </div>
      <section>
        <div className="collection-heading">
          <h2>Modèles sur mesure</h2>
          <span>Atelier Lisière</span>
        </div>
        <div className="pattern-grid">
          {local.map((m) => (
            <PatternCard key={m.id} model={m} select={select} />
          ))}
        </div>
      </section>
      {(published.length > 0 || !external) && (
        <section>
          <div className="collection-heading">
            <h2>Patrons publiés</h2>
            <span>FreeSewing</span>
          </div>
          {loadingError ||
            (!external && <p role="status">Chargement des planches…</p>)}
          <div className="pattern-grid">
            {published.map((m) => (
              <PatternCard key={m.id} model={m} external select={select} />
            ))}
          </div>
        </section>
      )}
      {publisherLinks.length > 0 && (
        <section className="publisher-links">
          <div className="collection-heading"><h2>Patrons gratuits chez les créateurs</h2></div>
          <ul>
            {publisherLinks.map((model) => (
              <li key={model.id}>
                <a href={model.reference.url} target="_blank" rel="noreferrer">
                  {model.reference.name} <ArrowUpRight size={15} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
