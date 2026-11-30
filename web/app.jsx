import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  ChevronRight,
  CircleHelp,
  Copy,
  Download,
  FolderOpen,
  Layers,
  Pencil,
  Plus,
  Redo2,
  Ruler,
  Scissors,
  SlidersHorizontal,
  Undo2,
  UserRound,
} from "lucide-react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/instrument-serif/latin-400.css";
import { api, fmt, useWorkspace } from "./project";
import { PocketDialog } from "./pocket-editor";
import { GarmentPanel, IconButton, MannequinPanel } from "./panels";
import { FabricPanel } from "./fabric-panel";
import { SeamChecks } from "./seam-checks";
import { PieceLibrary, CopyDrawing } from "./piece-library";
import { FittingJournal } from "./fitting-journal";
import { Workbench } from "./workbench";
import { CustomAssembly, CustomWorkbench } from "./custom-workbench";
import { PatternGallery } from "./pattern-gallery";
import { Library } from "./library";
import { ProfilesDialog } from "./profiles";
import { CutDialog, Dialog, ExportDialog, Guide, NameDialog } from "./dialogs";
import { FasteningDialog } from "./fastening-dialog";
import { MeasurementDialog } from "./measurement-dialog";
import { SewingGuideDialog } from "./sewing-guide";
import { GARMENTS, garmentOf, upperBody } from "./catalog";
import "./style.css";

function Brand() {
  return (
    <div className="brand">
      <svg
        className="brand-mark"
        aria-hidden="true"
        viewBox="0 0 43 43"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g transform="rotate(-26 21 21)">
          <path d="M12 7h18a1.5 1.5 0 0 1 0 3H12a1.5 1.5 0 0 1 0-3zm0 23h18a1.5 1.5 0 0 1 0 3H12a1.5 1.5 0 0 1 0-3zm3-20v20m12-20v20m-12-16 12-3m-12 7 12-3m-12 7 12-3m-12 7 12-3m-12 7 12-3" />
          <path d="M29 31q8 1 5 6-3 4-7 0" />
        </g>
      </svg>
      <span>Lisière</span>
    </div>
  );
}
function Stats({ draft, p }) {
  const retouched = Object.values(p.settings.shapeEdits || {}).some(points => points.length);
  return (
    <div className="stats">
      {[
        p.garment === "custom" ? [Scissors, "Coutures déclarées", p.settings.customSeams?.length ?? 0, ""] : [
          Ruler,
          (upperBody(garmentOf(p)) ? "Poitrine" : "Taille") + (retouched ? " avant retouches" : " finie"),
          fmt(
            upperBody(garmentOf(p))
              ? draft?.finishedChest
              : draft?.finishedWaist,
          ),
          "cm",
        ],
        [Layers, "Pièces du patron", draft?.pieces?.length ?? "—", ""],
        [
          Scissors,
          draft?.materialLayouts?.length ? "Tissu principal" : "Métrage net",
          draft && !draft.layoutError
            ? (draft.layout.lengthCm / 100).toLocaleString("fr-FR", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
            : "—",
          "m",
        ],
      ].map(([Icon, label, value, unit]) => (
        <div key={label}>
          <Icon size={17} />
          <span>{label}</span>
          <b>
            {value} <small>{unit}</small>
          </b>
        </div>
      ))}
    </div>
  );
}
function App() {
  const ws = useWorkspace(),
    p = ws.project;
  const custom = p?.garment === "custom";
  const [customPiece,selectCustomPiece] = useState("");
  useEffect(() => selectCustomPiece(""), [ws.activeId]);
  const [compact, setCompact] = useState(
    () => matchMedia("(max-width:1040px)").matches,
  );
  useEffect(() => {
    const q = matchMedia("(max-width:1040px)");
    const update = () => setCompact(q.matches);
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  const [route, setRoute] = useState(() => location.hash.slice(1));
  const [newModel, setNewModel] = useState(null);
  const [newMannequin, setNewMannequin] = useState(null);
  const [section, activeModel] = route.split("/");
  const page =
    section === "patrons"
      ? "patrons"
      : section === "projets"
        ? "library"
        : "atelier";
  function setPage(page, id) {
    const next =
      page === "patrons"
        ? id
          ? "patrons/" + id
          : "patrons"
        : page === "library"
          ? "projets"
          : "atelier";
    if (location.hash.slice(1) !== next) location.hash = next;
    setRoute(next);
  }
  useEffect(() => {
    const sync = () => setRoute(location.hash.slice(1));
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function newProject(model, mannequin) {
    setNewMannequin(mannequin || null);
    setNewModel(model || null);
    setModal("new");
  }
  const [view, setView] = useState("3d"),
    [tab, setTab] = useState("coupe"),
    [drawer, setDrawer] = useState(""),
    [modal, setModal] = useState(""),
    [draft, setDraft] = useState(null),
    [calcError, setCalcError] = useState(""),
    [notice, setNotice] = useState("");
  const [fabricTarget, setFabricTarget] = useState("");
  const exportReady = !!draft && !calcError && (!custom ||
    (draft.garment === "custom" && draft.pieces.length > 0 && !draft.openPieceCount &&
     !draft.layoutError && p.settings.customPieces?.every(part => part.closed)));
  useEffect(() => setFabricTarget(""), [ws.activeId]);
  function openFabricEditor() {
    if (compact) setDrawer("fabric");
    else document.getElementById("fabric-target")?.focus();
  }
  const fabrics = p && <FabricPanel p={p} draft={draft} edit={ws.edit} target={fabricTarget} setTarget={setFabricTarget} />;
  const [trace, setTrace] = useState(null),
    [cutInitial, setCutInitial] = useState(null);
  const [picking, setPicking] = useState(null);
  const [buttonInitial, setButtonInitial] = useState(null);
  function endPick(point) {
    setButtonInitial({ ...picking, ...point });
    setPicking(null);
    setModal("buttons");
  }
  function startPick(config) {
    setPicking(config);
    setTrace(null);
    setModal("");
    setView("3d");
  }
  function startCut() {
    setDrawer("");
    setPicking(null);
    setCutInitial(null);
    setModal("cut");
  }
  function tracePoint(depth) {
    if (!trace) return;
    const y = Math.round(depth * 2) / 2;
    if (trace.centerY === undefined) {
      setTrace({ ...trace, centerY: y });
      return;
    }
    setCutInitial({ panel: trace.panel, centerY: trace.centerY, sideY: y });
    setTrace(null);
    setModal("cut");
  }
  const notify = (msg) => setNotice(msg);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (!p) return;
    let live = true;
    const c = new AbortController();
    const t = setTimeout(
      () =>
        api("pattern", "POST", p, { signal: c.signal })
          .then((x) => {
            if (live) {
              setDraft(x);
              setCalcError("");
            }
          })
          .catch((e) => {
            if (live && e.name !== "AbortError") {
              setDraft(null);
              setCalcError(e.message);
            }
          }),
      70,
    );
    return () => {
      live = false;
      clearTimeout(t);
      c.abort();
    };
  }, [p]);
  useEffect(() => {
    const handler = (e) => {
      const tag = e.target.tagName;
      if (
        modal ||
        page !== "atelier" ||
        ["INPUT", "SELECT", "TEXTAREA"].includes(tag)
      )
        return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) ws.redo();
        else ws.undo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [ws, modal, page]);
  async function library() {
    if (!p) {
      setPage("library");
      return;
    }
    try {
      await ws.list();
      setPage("library");
      setDrawer("");
    } catch (e) {
      notify(e.message);
    }
  }
  function selectZone(k) {
    setTab("coupe");
    const el = document.getElementById("reg-" + k);
    if (el && getComputedStyle(el).display !== "none")
      el.focus({ preventScroll: true });
  }
  function close() {
    setModal("");
  }
  const left = p && (
      <MannequinPanel
        p={p}
        edit={ws.edit}
        allMeasurements={() => { setDrawer(""); setModal("measurements"); }}
        profiles={() => {
          setDrawer("");
          setModal("profiles");
        }}
        guide={() => {
          setDrawer("");
          setModal("guide");
        }}
      />
    ),
    right = custom ? <CustomAssembly p={p} draft={draft} edit={ws.edit} selectedPieceId={customPiece}
      onSelectPiece={selectCustomPiece}/> : p && (
      <GarmentPanel
        p={p}
        draft={draft}
        edit={ws.edit}
        tab={tab}
        setTab={setTab}
        onCut={startCut}
        onPockets={() => { setDrawer(""); setModal("pockets"); }}
        onFastening={(kind) => {
          setDrawer("");
          setPicking(null);
          setButtonInitial(null);
          setModal(kind);
        }}
      />
    );
  return (
    <>
      <header className="topbar">
        <button
          className="brand-button"
          aria-label="Lisière, ouvrir l’atelier"
          onClick={() => setPage("atelier")}
        >
          <Brand />
        </button>
        <i className="header-divider" />
        <nav className="main-nav">
          <button
            className={page === "atelier" ? "active" : ""}
            onClick={() => setPage("atelier")}
          >
            <Scissors size={16} />
            Atelier
          </button>
          <button
            className={page === "patrons" ? "active" : ""}
            onClick={() => setPage("patrons")}
          >
            <BookOpen size={16} />
            Patrons
          </button>
          <button
            className={page === "library" ? "active" : ""}
            onClick={library}
          >
            <FolderOpen size={16} />
            Mes projets
          </button>
        </nav>
        <div className="header-right">
          <span className="save-state">
            <i />
            {ws.status}
          </span>
          <button
            className="help-btn"
            title="Aide de l’atelier"
            aria-label="Aide de l’atelier"
            onClick={() => setModal("help")}
          >
            <CircleHelp size={19} />
          </button>
        </div>
      </header>
      {page === "patrons" ? (
        <PatternGallery
          source={p}
          activeId={activeModel}
          select={(id) => setPage("patrons", id)}
          start={newProject}
        />
      ) : !p && ws.status !== "Bibliothèque vide" ? (
        <main className="loading">
          <h1>Atelier Lisière</h1>
          <p>{ws.error || "Ouverture du projet…"}</p>
          {ws.error && (
            <button className="outline" onClick={() => location.reload()}>
              Réessayer
            </button>
          )}
        </main>
      ) : page === "library" || !p ? (
        <main className="shell">
          <Library
            ws={ws}
            onOpen={async (row) => {
              await ws.open(row);
              setDraft(null);
              setCalcError("");
              setTrace(null);
              setPicking(null);
              setPage("atelier");
              setView("3d");
            }}
            onNew={() => newProject()}
            onEmpty={() => setPage("library")}
          />
        </main>
      ) : (
        <main className="shell">
          <div className="project-bar">
            <div className="project-name">
              <div className="crumb">
                <button onClick={library}>Mes projets</button>
                <ChevronRight size={12} />
                <span>Atelier de patronage</span>
              </div>
              <div className="title-line">
                <h1>{p.name}</h1>
                <button
                  className="rename"
                  aria-label="Renommer le projet"
                  title="Renommer le projet"
                  onClick={() => setModal("rename")}
                >
                  <Pencil size={15} />
                </button>
              </div>
            </div>
            <div className="project-actions">
              <button
                type="button"
                className="outline new-garment"
                onClick={() => newProject()}
              >
                <Plus size={16} />
                Nouveau vêtement
              </button>
              <div className="history">
                <IconButton
                  icon={Undo2}
                  label="Annuler"
                  disabled={!ws.canUndo}
                  onClick={ws.undo}
                />
                <IconButton
                  icon={Redo2}
                  label="Rétablir"
                  disabled={!ws.canRedo}
                  onClick={ws.redo}
                />
              </div>
              <button className="outline notice-trigger" disabled={!exportReady} onClick={() => setModal("sewing-guide")}>
                <BookOpen size={16} />
                Notice de couture
              </button>
              <button
                className="primary export-trigger"
                disabled={!exportReady}
                onClick={() => setModal("export")}
              >
                <Download size={17} />
                Exporter le patron
              </button>
            </div>
          </div>
          {ws.error && (
            <div className="notice warning" role="alert">
              {ws.error}
              <button onClick={() => setModal("copy")}>
                Enregistrer une copie
              </button>
            </div>
          )}
          <div className="mobile-controls">
            <button className="outline" onClick={() => setDrawer("left")}>
              <UserRound size={15} />
              Mannequin
            </button>
            <button className="outline" onClick={() => setDrawer("right")}>
              <SlidersHorizontal size={15} />
              {GARMENTS[garmentOf(p)].panel}
            </button>
            <button className="outline" onClick={() => setDrawer("fabric")}>
              <Layers size={15} /> Tissus du patron
            </button>
          </div>
          <div className="workspace">
            <div className="left-column">{!compact && <>{left}{fabrics}</>}</div>
            <div className="center-column">
              {custom ? <CustomWorkbench key={ws.activeId} p={p} draft={draft} edit={ws.edit} calcError={calcError}
                selectedPieceId={customPiece} onSelectPiece={selectCustomPiece}/> : <Workbench
                key={ws.activeId}
                p={p}
                edit={ws.edit}
                draft={draft}
                view={view}
                setView={setView}
                fabricTarget={fabricTarget}
                setFabricTarget={setFabricTarget}
                openFabricEditor={openFabricEditor}
                calcError={calcError}
                onSelect={selectZone}
                trace={trace}
                onTracePoint={tracePoint}
                picking={picking}
                onButtonPoint={endPick}
                cancelPick={() => endPick({})}
                cancelTrace={() => setTrace(null)}
              />}
              {!custom && <SeamChecks p={p} draft={draft} edit={ws.edit}/>}
              <Stats draft={draft} p={p} />
              <div className="project-tools"><button className="outline" disabled={!draft?.pieces?.length || !!calcError}
                onClick={()=>setModal("fittings")}><BookOpen size={16}/> Carnet d’essayage</button>
                {!custom && <button className="outline" disabled={!draft || !!calcError}
                  onClick={()=>setModal("draw-copy")}><Pencil size={15}/> Dessiner à partir de ce patron</button>}
                <button className="outline" onClick={()=>setModal("piece-library")}><FolderOpen size={15}/> Bibliothèque de pièces</button>
              </div>
            </div>
            <div className="right-column">{!compact && right}</div>
          </div>
          <div className="workspace-foot">
            <span>
              <i /> Atelier local
            </span>
            <button onClick={() => setModal("copy")}>
              <Copy size={13} />
              Dupliquer le projet
            </button>
          </div>
        </main>
      )}
      {drawer && p && (
        <Dialog
          close={() => setDrawer("")}
          title={drawer === "fabric" ? "Tissus du patron" : drawer === "left" ? "Mannequin" : GARMENTS[garmentOf(p)].panel}
        >
          <div className="drawer-panel">{drawer === "fabric" ? fabrics : drawer === "left" ? left : right}</div>
          <button className="primary full" onClick={() => setDrawer("")}>
            {view === "3d" ? "Revenir au modèle" : "Revenir au patron"}
          </button>
        </Dialog>
      )}
      {modal === "draw-copy" && p && <CopyDrawing p={p} ws={ws} close={close} done={()=>{setDraft(null);close();}}/>}
      {modal === "piece-library" && p && <PieceLibrary p={p} draft={draft} ws={ws} close={close}
        selected={custom ? customPiece : ""} selectPiece={selectCustomPiece}/>}
      {modal === "fittings" && p && <FittingJournal p={p} edit={ws.edit} close={close} />}
      {modal === "pockets" && p && draft?.patchPocket &&
        <PocketDialog p={p} draft={draft} edit={ws.edit} close={close} />}
      {["buttons", "zip"].includes(modal) && p && (
        <FasteningDialog
          p={p}
          kind={modal}
          edit={ws.edit}
          close={close}
          initial={modal === "buttons" ? buttonInitial : null}
          onPick={startPick}
        />
      )}
      {modal === "measurements" && p && <MeasurementDialog p={p} edit={ws.edit} close={close} />}
      {modal === "profiles" && p && (
        <ProfilesDialog p={p} edit={ws.edit} close={close} />
      )}
      {modal === "guide" && (
        <Guide close={close} garment={garmentOf(p)} patternId={p?.patternId} />
      )}
      {modal === "help" && (
        <Dialog title="Utiliser l’atelier" close={close}>
          <p>Pour créer ton propre vêtement, choisis « Nouveau vêtement » puis « Dessin libre ». Trace chaque pièce sur la grille en centimètres et ferme son contour. Dans « Assemblage des pièces », indique quels bords seront cousus ensemble.</p>
          <p>
            Choisis un mannequin et entre ses mensurations. Tourne autour du
            vêtement au doigt ou à la souris. Dans la vue 3D, « Ajuster les mesures »
            permet d’ajuster les mesures générales comme la taille ou la longueur.
          </p>
          <p>
            Pour ajuster une zone précise, active « Retoucher par points » sur
            le mannequin ou dans « Patron à plat ». Touche la pièce puis fais
            glisser le point. Le rayon règle la largeur de tissu entraînée.
            Passe d’une vue à l’autre pour vérifier la forme, puis choisis
            « Appliquer au patron ». Tu peux ajouter d’autres points ou
            reprendre un point appliqué dans la liste.
          </p>
          <p>
            Dans « Plan de coupe », règle la largeur de ton tissu pour obtenir le métrage.
            L’export A4 rassemble le dossier prêt à imprimer.
          </p>
          <p>
            Le serveur de l’atelier conserve tes projets. Depuis un iPad
            connecté au même réseau Wi-Fi, ouvre l’adresse réseau de Lisière.
          </p>
          <button className="outline" onClick={() => setModal("guide")}>
            <BookOpen size={15} />
            Guide de mesure
          </button>
        </Dialog>
      )}
      {modal === "export" && p && (
        <ExportDialog
          openGuide={() => setModal("export-guide")}
          projectId={ws.activeId}
          flush={ws.flush}
          p={p}
          draft={draft}
          error={calcError}
          edit={ws.edit}
          close={close}
        />
      )}
      {(modal === "sewing-guide" || modal === "export-guide") && p && (
        <SewingGuideDialog project={p} close={modal === "export-guide" ? () => setModal("export") : close} />
      )}
      {modal === "cut" && p && (
        <CutDialog
          p={p}
          draft={draft}
          edit={ws.edit}
          close={close}
          initial={cutInitial}
          onTrace={(panel) => {
            setModal("");
            setView("3d");
            setTrace({ panel });
          }}
        />
      )}
      {["new", "rename", "copy"].includes(modal) && (
        <NameDialog
          kind={modal}
          initialModel={newModel}
          browse={() => {
            close();
            setPage("patrons");
          }}
          initial={
            modal === "rename"
              ? p.name
              : modal === "copy"
                ? p.name + " — copie"
                : newModel?.name || "Jupe droite"
          }
          close={close}
          submit={async (name, garment, patternId) => {
            if (modal === "rename") {
              ws.edit((o) => ({ ...o, name }));
              await ws.flush();
            } else {
              await ws.create(name, modal === "copy", garment, patternId, newMannequin);
              setDraft(null);
              setCalcError("");
              setTrace(null);
              setPicking(null);
              setTab("coupe");
              setPage("atelier");
              setView("3d");
            }
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
