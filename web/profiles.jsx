import React, { useEffect, useRef, useState } from "react";
import { Check, Pencil, Plus, RotateCcw, Ruler, Trash2 } from "lucide-react";
import { Dialog } from "./dialogs";
import { api, fmt } from "./project";

import {
  MEASURES,
  fillMeasures,
  defaultLength,
  garmentOf,
  switchFit,
} from "./catalog";
const fields = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))",
  gap: ".65rem",
};
const buttons = {
  display: "flex",
  flexWrap: "wrap",
  gap: ".45rem",
  marginTop: ".8rem",
};
const selectStyle = {
  width: "100%",
  padding: ".55rem",
  border: "1px solid var(--line)",
  borderRadius: 5,
  background: "var(--paper)",
  minHeight: "38px",
};
const today = () => {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
};
const dateLabel = (date) =>
  new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(date + "T12:00:00"));

function Measures({ profile, measures }) {
  return (
    <div className="export-summary" style={{ margin: "12px 0" }}>
      <span>
        Base du mannequin<b>{profile[0].toUpperCase() + profile.slice(1)}</b>
      </span>
      {Object.entries(MEASURES)
        .filter(([k]) => measures[k] !== undefined)
        .map(([k, [label, , , unit = "cm"]]) => (
          <span key={k}>
            {label}
            <b>{fmt(measures[k])} {unit}</b>
          </span>
        ))}
    </div>
  );
}

export function ProfilesDialog({ p, edit, close }) {
  const [cards, setCards] = useState([]),
    [card, setCard] = useState(null),
    [revision, setRevision] = useState(0);
  const [mode, setMode] = useState("view"),
    [alias, setAlias] = useState(""),
    [when, setWhen] = useState(today);
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const serial = useRef(0),
    pending = useRef(false);
  function display(data) {
    setCard(data);
    setRevision(data?.history?.[0]?.revision ?? 0);
    setMode(data ? "view" : "new");
    setAlias("");
    setWhen(today());
  }
  async function list(prefer, token, previousRevision) {
    const rows = await api("profiles");
    const selected = rows.find((r) => r.id === prefer) || rows[0];
    const data = selected ? await api("profiles/" + selected.id) : null;
    if (serial.current === token) {
      setCards(rows);
      display(data);
      if (
        data &&
        data.id === prefer &&
        data.history.some((h) => h.revision === previousRevision)
      )
        setRevision(previousRevision);
    }
  }
  useEffect(() => {
    const token = ++serial.current;
    list(p.measurementReference?.id, token, p.measurementReference?.revision)
      .catch((e) => {
        if (serial.current === token) setError(e.message);
      })
      .finally(() => {
        if (serial.current === token) setBusy(false);
      });
    return () => {
      serial.current++;
    };
  }, []);
  async function run(fn) {
    if (pending.current || busy) return;
    pending.current = true;
    const token = ++serial.current;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await fn(token);
    } catch (e) {
      if (serial.current === token) setError(e.message);
    } finally {
      pending.current = false;
      if (serial.current === token) setBusy(false);
    }
  }
  function goto(next) {
    setMode(next);
    setAlias(next === "rename" ? card?.alias || "" : "");
    setWhen(today());
    setError("");
    setMessage("");
  }
  const snapshot = card?.history.find((record) => record.revision === revision);
  async function save(event) {
    event.preventDefault();
    await run(async (token) => {
      const body = {
        profile: p.profile,
        measures: p.measures,
        measuredOn: when,
      };
      let data;
      if (mode === "new")
        data = await api("profiles", "POST", { ...body, alias: alias.trim() });
      if (mode === "append")
        data = await api("profiles/" + card.id + "/measurements", "POST", {
          ...body,
          version: card.version,
        });
      if (mode === "rename")
        data = await api("profiles/" + card.id, "PUT", {
          alias: alias.trim(),
          version: card.version,
        });
      await list(data.id, token);
      if (serial.current === token)
        setMessage(
          mode === "rename"
            ? "La fiche a été renommée."
            : "Les mesures ont été enregistrées.",
        );
    });
  }
  async function destroy() {
    await run(async (token) => {
      await api("profiles/" + card.id + "?version=" + card.version, "DELETE");
      await list(undefined, token);
      if (serial.current === token) setMessage("Fiche supprimée.");
    });
  }
  function apply() {
    if (!card || !snapshot) return;
    edit((old) => {
      const type = snapshot.profile;
      const lengths = {
        ...old.profileLengths,
        [old.profile]: old.settings.length,
      };
      const garment = garmentOf(old);
      const samePerson = old.measurementReference?.id === card.id && old.profile === type;
      const measures = fillMeasures(
        garment,
        type,
        samePerson ? { ...old.measures, ...snapshot.measures } : snapshot.measures,
        old.patternId,
      );
      const followsInseam =
        garment === "trousers" &&
        old.settings.length ===
          defaultLength(garment, old.profile, old.measures);
      const length =
        type === old.profile && !followsInseam
          ? old.settings.length
          : ((type === old.profile ? undefined : lengths[type]) ??
            defaultLength(garment, type, measures, old.patternId));
      return {
        ...old,
        profile: type,
        measures,
        profileMeasures: {
          ...old.profileMeasures,
          [old.profile]: { ...old.measures },
          [type]: measures,
        },
        profileLengths: lengths,
        settings: switchFit(old, type, length),
        measurementReference: {
          id: card.id,
          revision: snapshot.revision,
          measuredOn: snapshot.measuredOn,
        },
      };
    });
    close();
  }
  return (
    <Dialog
      wide
      title="Profils enregistrés"
      close={() => {
        if (!pending.current) close();
      }}
    >
      {cards.length > 0 && (
        <div style={fields}>
          <label className="form-label">
            Personne
            <select
              style={selectStyle}
              value={card?.id || ""}
              disabled={busy || mode === "delete"}
              onChange={(e) => {
                const id = e.target.value;
                run(async (token) => {
                  const data = await api("profiles/" + id);
                  if (serial.current === token) display(data);
                });
              }}
            >
              {cards.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.alias}
                </option>
              ))}
            </select>
          </label>
          {card && mode === "view" && (
            <label className="form-label">
              Prise de mesures
              <select
                style={selectStyle}
                disabled={busy}
                value={revision}
                onChange={(e) => setRevision(Number(e.target.value))}
              >
                {card.history.map((h) => (
                  <option value={h.revision} key={h.revision}>
                    {dateLabel(h.measuredOn)} · {h.revision}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {busy && !card && mode === "view" && (
        <p role="status">Chargement des fiches…</p>
      )}
      {mode === "view" && snapshot && (
        <>
          <Measures profile={snapshot.profile} measures={snapshot.measures} />
          <button
            type="button"
            className="primary full"
            disabled={busy}
            onClick={apply}
          >
            <Check size={16} />
            Appliquer cette prise au projet
          </button>
          <div style={buttons}>
            <button
              type="button"
              className="outline small"
              disabled={busy}
              onClick={() => goto("append")}
            >
              <Ruler size={14} />
              Ajouter les mesures actuelles
            </button>
            <button
              type="button"
              className="outline small"
              disabled={busy}
              onClick={() => goto("new")}
            >
              <Plus size={14} />
              Nouvelle fiche
            </button>
            <button
              type="button"
              className="outline small"
              disabled={busy}
              onClick={() => goto("rename")}
            >
              <Pencil size={14} />
              Renommer
            </button>
            <button
              type="button"
              className="outline small"
              disabled={busy}
              onClick={() => goto("delete")}
            >
              <Trash2 size={14} />
              Supprimer
            </button>
          </div>
        </>
      )}
      {["new", "append", "rename"].includes(mode) && (
        <form onSubmit={save}>
          <p>
            {mode === "new"
              ? cards.length
                ? "Créer une fiche avec les mesures actuelles du mannequin."
                : "Enregistre les mensurations du mannequin pour les réutiliser dans un autre projet."
              : mode === "append"
                ? "Ajouter à la fiche de " +
                  card.alias +
                  " une prise datée des mesures actuellement saisies dans l’atelier."
                : "Modifier le prénom ou le pseudonyme de cette fiche."}
          </p>
          <div style={fields}>
            {mode !== "append" && (
              <label className="form-label">
                Prénom ou pseudonyme
                <input
                  required
                  maxLength={80}
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                />
              </label>
            )}
            {mode !== "rename" && (
              <label className="form-label">
                Date des mesures
                <input
                  required
                  type="date"
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                />
              </label>
            )}
          </div>
          {mode !== "rename" && (
            <Measures profile={p.profile} measures={p.measures} />
          )}
          <div className="dialog-actions">
            {card && (
              <button
                type="button"
                disabled={busy}
                className="outline"
                onClick={() => goto("view")}
              >
                Annuler
              </button>
            )}
            <button
              disabled={
                busy ||
                (mode !== "append" && !alias.trim()) ||
                (mode !== "rename" && !when)
              }
              className="primary"
            >
              {mode === "new"
                ? "Créer la fiche"
                : mode === "append"
                  ? "Enregistrer la prise"
                  : "Enregistrer le nom"}
            </button>
          </div>
        </form>
      )}
      {mode === "delete" && card && (
        <>
          <p>
            Supprimer la fiche de {card.alias} et{" "}
            {card.history.length === 1
              ? "sa prise de mesures"
              : "ses " + card.history.length + " prises de mesures"}
            &nbsp;? Les projets conservent les valeurs qu’ils ont déjà
            utilisées.
          </p>
          <div className="dialog-actions">
            <button
              className="outline"
              disabled={busy}
              onClick={() => goto("view")}
            >
              Conserver la fiche
            </button>
            <button className="primary" disabled={busy} onClick={destroy}>
              <Trash2 size={15} />
              Supprimer la fiche
            </button>
          </div>
        </>
      )}
      {error && (
        <div>
          <p role="alert" className="inline-error">
            {error}
          </p>
          <button
            type="button"
            className="outline small"
            disabled={busy}
            onClick={() => run((token) => list(card?.id, token))}
          >
            <RotateCcw size={14} />
            Actualiser les fiches
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </Dialog>
  );
}
