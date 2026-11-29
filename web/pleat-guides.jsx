import React from "react";

const names = { A: "Arête", B: "Creux", C: "Placement" };
const coordinates = (points) => points.map(([x, y]) => x + "," + y).join(" ");
export const pleatCm = (value) =>
  value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

export function PleatGuides({ mark, detailed = false }) {
  const [edge, valley, target] = mark.guides;
  const band = [
    edge.points[0],
    target.points[0],
    target.points[1],
    edge.points[1],
  ];
  const delta = target.points[0][0] - edge.points[0][0];
  // Stay inside both ends, including on a sloping panel seam.
  const top = Math.max(...mark.guides.map((g) => g.points[0][1]));
  const bottom = Math.min(...mark.guides.map((g) => g.points[1][1]));
  const arrowY = top + (bottom - top) * 0.33;
  const tip = target.points[0][0],
    wing = Math.min(0.95, delta * 0.25);
  return (
    <g
      className="pleat-guides"
      aria-label={`Pli couché, réserve de ${pleatCm(mark.intakeCm)} cm`}
    >
      <title>{`Pli couché · ${pleatCm(mark.intakeCm)} cm de tissu. Amener A sur C.`}</title>
      <polygon points={coordinates(band)} fill="#c389ae" fillOpacity=".52" />
      {mark.guides.map(({ code, points }) => (
        <g key={code}>
          <title>
            {code} · {names[code]}
          </title>
          <polyline
            className={"pleat-line line-" + code}
            points={coordinates(points)}
            fill="none"
          />
          {detailed && bottom - top > 5 && (
            <text
              className="pleat-letter"
              x={points[0][0]}
              y={top + (bottom - top) * 0.17}
              textAnchor="middle"
              fontSize={Math.min(2.45, delta * 0.53)}
            >
              {code}
            </text>
          )}
        </g>
      ))}
      {bottom - top > 2 * wing && (
        <path
          className="pleat-arrow"
          d={`M${edge.points[0][0]} ${arrowY}H${tip}m${-wing} ${-wing * 0.72} ${wing} ${wing * 0.72} ${-wing} ${wing * 0.72}`}
          fill="none"
        >
          <title>Sens du pli · amener A sur C</title>
        </path>
      )}
    </g>
  );
}

export function PlacedPleats({ template, placement, folded }) {
  const marks = template?.marks.filter((m) => m.type === "pleat" && m.guides);
  if (!marks?.length) return null;
  const flip = placement.mirrored ? -1 : 1;
  const [x, y] = placement.points[0],
    [sx, sy] = template.points[0];
  return (
    <g
      transform={`translate(${x - flip * sx} ${y - sy}) scale(${flip} 1)`}
      pointerEvents="none"
    >
      {(template.fold && !folded ? [1, -1] : [1]).map((sign) => (
        <g key={sign} transform={`scale(${sign} 1)`}>
          {marks.map((mark, i) => (
            <PleatGuides key={i} mark={mark} />
          ))}
        </g>
      ))}
    </g>
  );
}
