import React, { useEffect, useRef, useState } from "react";
import { Camera, Check, ImagePlus, Layers, RotateCcw } from "lucide-react";
import { Dialog } from "./dialogs";
import { NumberField } from "./panels";
import { api } from "./project";
import { modelById } from "./models";
import {
  FABRICS,
  motif,
  selectedFabric,
  tileUrl,
  uploadSample,
} from "./fabrics";
import { fabricProject, fabricZones } from "./fabric-zones";
import "./fabric.css";

const colours = [
  ["#A65F48", "Terracotta"],
  ["#84856A", "Sauge"],
  ["#BFAE8C", "Lin naturel"],
  ["#536676", "Bleu ardoise"],
  ["#3B3837", "Charbon"],
];
function cutPhoto(canvas, photo, zoom, x, y, pixels) {
  const side = Math.min(photo.naturalWidth, photo.naturalHeight) / zoom;
  canvas.width = canvas.height = pixels;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, pixels, pixels);
  ctx.drawImage(
    photo,
    ((photo.naturalWidth - side) * x) / 100,
    ((photo.naturalHeight - side) * y) / 100,
    side,
    side,
    0,
    0,
    pixels,
    pixels,
  );
}
function PhotoDialog({ file, close, onSave }) {
  const [photo, setPhoto] = useState(null),
    [error, setError] = useState("");
  const [name, setName] = useState(
    file.name.replace(/\.[^.]*$/, "").slice(0, 60) || "Mon tissu",
  );
  const [width, setWidth] = useState("10"),
    [zoom, setZoom] = useState(1);
  const [x, setX] = useState(50),
    [y, setY] = useState(50),
    [busy, setBusy] = useState(false);
  const preview = useRef(null);
  useEffect(() => {
    if (file.size > 35 * 1024 * 1024) {
      setError("Choisis une photo de moins de 35 Mo.");
      return;
    }
    const url = URL.createObjectURL(file),
      img = new Image();
    img.onload = () => setPhoto(img);
    img.onerror = () =>
      setError(
        "Ce navigateur ne lit pas cette photo. Essaie une image JPEG, PNG ou WebP.",
      );
    img.src = url;
    return () => {
      img.onload = img.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [file]);
  useEffect(() => {
    if (photo && preview.current)
      cutPhoto(preview.current, photo, zoom, x, y, 330);
  }, [photo, zoom, x, y]);
  async function save(e) {
    e.preventDefault();
    if (!photo || busy) return;
    setBusy(true);
    setError("");
    try {
      const tile = document.createElement("canvas");
      let data;
      for (const size of [768, 576, 384]) {
        cutPhoto(tile, photo, zoom, x, y, size);
        data = tile.toDataURL("image/jpeg", 0.83);
        if (data.length <= 218000) break;
      }
      const sample = await uploadSample({
        name: name.trim(),
        image: data,
        widthCm: Number(width),
      });
      onSave(sample, Number(width));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Photographier le tissu"
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="fabric-upload" onSubmit={save}>
        <p>
          Cadre à plat un carré du tissu. Pour un imprimé, fais coïncider les
          bords opposés du motif à répéter.
        </p>
        {photo && (
          <>
            <canvas
              ref={preview}
              className="fabric-crop"
              aria-label="Carré de tissu qui sera répété"
            />
            {[
              [zoom, setZoom, 1, 5, 0.05, "Grossissement"],
              [x, setX, 0, 100, 1, "Cadrage horizontal"],
              [y, setY, 0, 100, 1, "Cadrage vertical"],
            ].map(([value, set, min, max, step, label]) => (
              <label className="fabric-crop-adjust" key={label}>
                {label}
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={value}
                  onChange={(e) => set(+e.target.value)}
                />
              </label>
            ))}
            <label className="form-label">
              Nom du tissu
              <input
                required
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="form-label">
              Largeur réelle du carré (cm)
              <input
                required
                type="number"
                min=".5"
                max="80"
                step=".1"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
              />
            </label>
          </>
        )}
        {!photo && !error && <p role="status">Ouverture de la photo…</p>}
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        <button
          className="primary full"
          disabled={!photo || busy || !name.trim()}
        >
          {busy ? "Enregistrement…" : "Ajouter au nuancier partagé"}
        </button>
      </form>
    </Dialog>
  );
}

export function FabricPanel({ p, draft, edit }) {
  const [samples, setSamples] = useState([]),
    [file, setFile] = useState(null),
    [listError, setListError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [chosenZone, setChosenZone] = useState("");
  const zones = fabricZones(p, draft);
  const zone = zones.find((item) => item.id === chosenZone)?.id || "";
  const override = p.settings.fabricZones?.[zone];
  const followsLeg = p.garment === "trousers" && zone === "pockets" &&
    (p.settings.fabricZones?.["left-leg"] || p.settings.fabricZones?.["right-leg"]);
  const inheritedLegs = followsLeg && !override;
  const current = fabricProject(p, zone);
  const camera = useRef(null),
    picker = useRef(null);
  const f = selectedFabric(current),
    selected = zone && !override ? "inherit" : f.kind === "photo" ? f.sampleId : f.kind;
  const original = modelById(p.patternId);
  useEffect(() => {
    const ctrl = new AbortController();
    api("fabrics", "GET", undefined, { signal: ctrl.signal })
      .then((rows) => {
        if (!ctrl.signal.aborted) {
          setSamples(rows);
          setListError("");
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted)
          setListError("Le nuancier photographié est indisponible.");
      });
    return () => ctrl.abort();
  }, [refresh]);
  function apply(next, color = current.settings.color) {
    edit((old) => {
      const settings = { ...old.settings };
      if (!zone) {
        settings.fabric = next;
        settings.color = color;
      } else {
        const overrides = { ...settings.fabricZones };
        if (next) overrides[zone] = { ...next, color };
        else delete overrides[zone];
        if (Object.keys(overrides).length) settings.fabricZones = overrides;
        else delete settings.fabricZones;
      }
      return { ...old, settings };
    }, "tissu-" + (zone || "principal"));
  }
  function useSample(photo, width = 10) {
    apply({
      kind: "photo",
      sampleId: photo.id,
      name: photo.name,
      averageColor: photo.averageColor,
      widthCm: width,
      angle: 0,
    });
  }
  const seen = f.kind !== "photo" || samples.some((s) => s.id === f.sampleId);
  const options = seen
    ? samples
    : [...samples, { id: f.sampleId, name: f.name || "Tissu photographié" }];
  function select(value) {
    if (value === "inherit") apply(null);
    else if (FABRICS[value])
      apply({ kind: value, widthCm: value === "stripe" ? 3 : 5, angle: 0 });
    else {
      const photo = options.find((s) => s.id === value);
      if (photo) useSample(photo, photo.widthCm || 10);
    }
  }
  function openPhoto(e) {
    if (e.target.files?.[0]) setFile(e.target.files[0]);
    e.target.value = "";
  }
  return (
    <div className="panel-body material">
      <div className="section-heading no-top">
        <h3>Tissu</h3>
        <Layers size={15} />
      </div>
      {zones.length > 0 && (
        <label className="fabric-zone">
          Appliquer le tissu à
          <select value={zone} onChange={(e) => setChosenZone(e.target.value)}>
            <option value="">Tissu principal</option>
            {zones.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      )}
      <div className="fabric-choice">
        <span className="fabric-tile">
          {(inheritedLegs ? ["left-leg", "right-leg"] : [zone]).map(id => {
            const cloth = fabricProject(p, id);
            const url = tileUrl(cloth);
            return <span key={id} className="cloth-sample" style={url ?
              { backgroundImage: 'url("' + url + '")', backgroundSize: "cover" } :
              { "--cloth": cloth.settings.color }} />;
          })}
        </span>
        <label>
          Étoffe
          <select
            aria-label="Étoffe"
            value={selected}
            onChange={(e) => select(e.target.value)}
          >
            {zone && <option value="inherit">{followsLeg ? "Suivre le tissu de chaque jambe" : "Utiliser le tissu principal"}</option>}
            <optgroup label="Nuancier de l’atelier">
              {Object.entries(FABRICS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </optgroup>
            {options.length > 0 && (
              <optgroup label="Tissus photographiés">
                {options.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      </div>
      {(zone === "left-leg" || zone === "right-leg") && (
        <p className="fabric-fit-note">Gauche et droite se lisent sur le pantalon porté. Ce choix couvre le devant et le dos de la jambe.</p>
      )}
      {f.kind !== "photo" && (
        <div className="swatches" aria-label="Couleur du tissu">
          {[
            ...(original?.reference?.free
              ? [[original.color, "Teinte du modèle"]]
              : []),
            ...colours,
          ].map(([c, label]) => (
            <button
              key={c}
              aria-label={label}
              title={label}
              aria-pressed={current.settings.color?.toLowerCase() === c.toLowerCase()}
              style={{ "--swatch": c }}
              onClick={() => apply(f, c)}
            >
              {current.settings.color?.toLowerCase() === c.toLowerCase() && (
                <Check size={12} strokeWidth={3} />
              )}
            </button>
          ))}
          <label className="custom-cloth-color" title="Choisir une autre couleur">
            <input type="color" aria-label="Couleur personnalisée" value={current.settings.color || "#536676"}
              onChange={(e) => apply(f, e.target.value)} />
          </label>
        </div>
      )}
      {!inheritedLegs && motif(f.kind) && (
        <div className="fabric-pattern-settings">
          <NumberField
            label="Largeur du motif"
            min={0.5}
            max={80}
            value={f.widthCm}
            onChange={(widthCm) => { if (widthCm !== f.widthCm) apply({ ...f, widthCm }); }}
          />
          <NumberField
            label="Rotation du motif"
            unit="°"
            min={-180}
            max={180}
            value={f.angle}
            onChange={(angle) => { if (angle !== f.angle) apply({ ...f, angle }); }}
          />
        </div>
      )}
      <div className="fabric-actions">
        <button className="outline" onClick={() => camera.current.click()}>
          <Camera size={15} /> Photographier
        </button>
        <button className="outline" onClick={() => picker.current.click()}>
          <ImagePlus size={15} /> Importer une photo
        </button>
      </div>
      {zone && override && (
        <button type="button" className="text-btn fabric-reset" onClick={() => apply(null)}>
          <RotateCcw size={13} /> {followsLeg ? "Suivre le tissu de chaque jambe" : "Rétablir le tissu principal"}
        </button>
      )}
      <input
        type="file"
        ref={camera}
        accept="image/*"
        capture="environment"
        hidden
        aria-label="Appareil photo du tissu"
        onChange={openPhoto}
      />
      <input
        type="file"
        ref={picker}
        accept="image/*"
        hidden
        aria-label="Image du tissu"
        onChange={openPhoto}
      />
      {listError && (
        <p role="alert" className="inline-error">
          {listError}{" "}
          <button className="text-btn" onClick={() => setRefresh((r) => r + 1)}>
            Réessayer
          </button>
        </p>
      )}
      {file && (
        <PhotoDialog
          file={file}
          close={() => setFile(null)}
          onSave={(photo, width) => {
            setSamples((rows) => [
              ...rows.filter((row) => row.id !== photo.id),
              photo,
            ]);
            useSample(photo, width);
            setFile(null);
          }}
        />
      )}
    </div>
  );
}
