import React, { useEffect, useState } from "react";
import { api, fmt } from "./project";
import { PleatGuides, pleatCm } from "./pleat-guides";
import { materialNames, pieceMaterials } from "./fabric-zones";
import { useCutSwatches } from "./pattern-cloth";

const coords = (points) => points.map(([x, y]) => x + "," + y).join(" ");
function bounds(points) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}
export function PatternBoard({ draft, project, fabricTarget, setFabricTarget, openFabricEditor }) {
  const [localTarget, setLocalTarget] = useState("");
  const target = fabricTarget ?? localTarget;
  const choose = setFabricTarget || setLocalTarget;
  const [scope, id] = target.split("/");
  const all = draft?.pieces || [];
  const materials = Object.keys(materialNames).filter(m => all.some(part => pieceMaterials(part).includes(m)));
  const filter = scope === "material" && materials.includes(id) ? id : "";
  const selected = materialNames[scope] && all.some(part => part.id === id && pieceMaterials(part).includes(scope)) ? id : null;
  const [showFabric, setShowFabric] = useState(true);
  const cuts = all.filter(part => !filter || pieceMaterials(part).includes(filter))
    .map(piece => {
      const material = (selected === piece.id ? scope : filter) || pieceMaterials(piece)[0];
      const cut = piece.materialCuts?.find(c => c.material === material);
      return { piece, pieceId: piece.id, material, points: cut?.net ? piece.seam : piece.points, cut };
    });
  const swatches = useCutSwatches(project, showFabric ? cuts : []);
  const [compare, setCompare] = useState(false);
  const [reference, setReference] = useState(null);
  const hasPleats = !!draft?.pleats;
  useEffect(() => {
    if (!compare || !hasPleats) return;
    const controller = new AbortController();
    const plain = {
      ...project,
      settings: { ...project.settings, pleats: false },
    };
    api("pattern", "POST", plain, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted)
          setReference({ project, pieces: result.pieces });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setReference({ project, error: e.message });
      });
    return () => controller.abort();
  }, [compare, hasPleats, project]);
  if (!draft) return null;
  const boxes = cuts.map(item => ({ ...item, box: bounds(item.points) }));
  const area = boxes.reduce(
    (sum, { box }) => sum + (box.w + 5) * (box.h + 5),
    0,
  );
  const targetWidth = Math.max(
    ...boxes.map(({ box }) => box.w),
    Math.sqrt(area * 1.65),
  );
  let nextX = 0,
    nextY = 0,
    shelfHeight = 0,
    width = 0;
  const parts = boxes.map((item) => {
    const { box } = item;
    if (nextX && nextX + box.w > targetWidth) {
      nextX = 0;
      nextY += shelfHeight + 6;
      shelfHeight = 0;
    }
    const origin = [nextX - box.x, nextY - box.y];
    nextX += box.w + 5;
    shelfHeight = Math.max(shelfHeight, box.h);
    width = Math.max(width, nextX);
    return { ...item, origin };
  });
  const chosen = parts.find(({ piece }) => piece.id === selected);
  const selectedPiece = chosen?.piece;
  const front = parts.find(({ piece }) =>
    piece.marks.some((m) => m.type === "pleat"),
  );
  const frontVisible =
    front &&
    (!selectedPiece || selectedPiece.marks.some((m) => m.type === "pleat"));
  const plain =
    compare && hasPleats && reference?.project === project ? reference : null;
  const viewport = chosen
    ? [
        chosen.origin[0] + chosen.box.x - 4,
        chosen.origin[1] + chosen.box.y - 4,
        chosen.box.w + 8,
        chosen.box.h + 8,
      ]
    : [-5, -5, width + 5, nextY + shelfHeight + 10];
  return (
    <div className="drawing-view">
      {materials.length > 1 && !selectedPiece && (
        <label className="cut-layer-choice">Matière à examiner
          <select value={filter} onChange={e => choose(e.target.value ? "material/" + e.target.value : "")}>
            <option value="">Toutes les matières</option>
            {materials.map(m => <option key={m} value={m}>{materialNames[m]}</option>)}
          </select>
        </label>
      )}
      <svg
        className="plan-svg"
        viewBox={viewport.join(" ")}
        aria-label="Pièces du patron à plat"
      >
        {showFabric && swatches.definitions}
        {(chosen ? [chosen] : parts).map(({ piece, material, points, cut, origin, box }) => {
          function select() {
            choose(selected === piece.id ? "" : material + "/" + piece.id);
          }
          return (
            <g
              key={piece.id}
              role="button"
              tabIndex={0}
              aria-pressed={selected === piece.id}
              aria-label={piece.name}
              transform={"translate(" + origin.join(" ") + ")"}
              opacity={selectedPiece && selected !== piece.id ? 0.45 : 1}
              onClick={select}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  select();
                }
              }}
              style={{ cursor: "pointer" }}
            >
              <polygon
                points={coords(points)}
                fill={showFabric ? swatches.fill(piece.id, material) : "#ead9c3"}
                stroke="#7d5c50"
                strokeWidth=".30"
              />
              {!cut?.net && <polygon
                points={coords(piece.seam)}
                fill="none"
                stroke="#976a54"
                strokeWidth=".21"
                strokeDasharray="1 .55"
              />}
              {piece.marks.some((m) => m.type === "pleat") && plain?.pieces && (
                <polygon
                  className="unpleated-outline"
                  points={coords(
                    plain.pieces.find((q) => q.id === piece.id)?.points ?? [],
                  )}
                  fill="none"
                >
                  <title>
                    Contour de coupe sans plis, aligné au milieu devant
                  </title>
                </polygon>
              )}
              {piece.marks.map((m, i) => {
                if (m.type === "pleat" && m.guides)
                  return (
                    <PleatGuides key={i} mark={m} detailed={!!selectedPiece} />
                  );
                const fastening = [
                  "zip",
                  "button",
                  "placket",
                  "buttonhole",
                ].includes(m.type);
                return (
                  <g key={i}>
                    <title>{m.label}</title>
                    {m.points.length === 1 ? (
                      <circle
                        cx={m.points[0][0]}
                        cy={m.points[0][1]}
                        r={fastening ? ".45" : ".38"}
                        fill={fastening ? "#34695f" : "#885a4b"}
                      />
                    ) : (
                      <polyline
                        points={coords(m.points)}
                        fill="none"
                        stroke={fastening ? "#34695f" : m.type === "gather" ? "#68527d" : "#976a54"}
                        strokeWidth={fastening || m.type === "gather" ? ".35" : ".22"}
                      />
                    )}
                  </g>
                );
              })}
              {!selectedPiece && (
                <text
                  x={box.x + box.w / 2}
                  y={box.y + box.h / 2}
                  fontSize={Math.max(1.15, Math.min(2.5, box.w / 6.5))}
                  fill="#58473d"
                  textAnchor="middle"
                >
                  {piece.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {project && <label className="fabric-plan-toggle">
        <input type="checkbox" checked={showFabric} onChange={e => setShowFabric(e.target.checked)} />
        Voir le tissu sur les pièces
      </label>}
      {selectedPiece && (
        <div className="piece-instruction">
          <span>{selectedPiece.name} · {chosen.cut
            ? chosen.cut.quantity + (chosen.cut.pair ? " en miroir" : selectedPiece.fold ? " au pli" : " sur une épaisseur") + (chosen.cut.net ? " · sans marge" : "")
            : selectedPiece.cutInstruction}</span>
          {pieceMaterials(selectedPiece).length > 1 && (
            <label className="cut-layer-choice">Couche du gabarit
              <select value={chosen.material} onChange={e => choose(e.target.value + "/" + selectedPiece.id)}>
                {pieceMaterials(selectedPiece).map(m => <option key={m} value={m}>{materialNames[m]}</option>)}
              </select>
            </label>
          )}
          {openFabricEditor && <button className="text-btn" onClick={openFabricEditor}>Choisir le tissu</button>}
          <button className="text-btn" onClick={() => choose("")}>Toutes les pièces</button>
        </div>
      )}
      {hasPleats && front && (
        <div className="pleat-reading">
          <div className="pleat-caption">
            <strong>Deux plis couchés devant</strong>
            <span>
              +{pleatCm(draft.pleats.intakePerPleatCm)} cm par demi-devant
            </span>
          </div>
          {frontVisible && (
            <div className="pleat-direction">
              <i aria-hidden="true" />
              Amener A sur C en formant le creux en B.
            </div>
          )}
          <div className="pleat-actions">
            {!chosen?.piece.marks.some((m) => m.type === "pleat") && (
              <button type="button" onClick={() => choose(front.material + "/" + front.piece.id)}>
                Agrandir le devant
              </button>
            )}
            {frontVisible && (
              <button
                type="button"
                aria-pressed={compare}
                onClick={() => setCompare((v) => !v)}
              >
                {compare
                  ? "Masquer le contour sans plis"
                  : "Superposer le contour sans plis"}
              </button>
            )}
          </div>
          {frontVisible && compare && (
            <small role="status">
              {plain?.error
                ? "Comparaison indisponible. " + plain.error
                : plain
                  ? "Le pointillé bleu indique la coupe sans plis, à la même échelle."
                  : "Calcul du contour sans plis…"}
            </small>
          )}
        </div>
      )}
      <div className="drawing-key">
        <span>
          <i /> Ligne de coupe
        </span>
        <span>
          <i className="dashed" /> Ligne de couture
        </span>
        {draft.patternId === "gathered-dress" && (
          <span title="Longueurs mesurées sur la ligne de couture, sur tout le tour de taille">
            <i style={{ borderColor: "#68527d", borderWidth: 2 }} />
            Froncer {fmt(draft.style.skirtTopCircumference)} cm de jupe sur {fmt(draft.finishedWaist)} cm de corsage
          </span>
        )}
        {draft.fasteners &&
          (draft.fasteners.buttons || draft.fasteners.zip) && (
            <span>
              <i style={{ borderColor: "#34695f", borderWidth: 2 }} />
              Repères de fermeture
            </span>
          )}
      </div>
    </div>
  );
}
