import React from "react";

const names = { A: "Arête", B: "Creux", C: "Placement" };
const coordinates = (points) => points.map(([x, y]) => x + "," + y).join(" ");
export const pleatCm = (value) =>
  value.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

export function PleatGuides({ mark, detailed = false }) {
  const [edge, , target] = mark.guides;
  const band = [...edge.points, ...target.points.slice().reverse()];
  const delta = target.points[0][0] - edge.points[0][0];
  // Stay inside both ends, including on a sloping panel seam.
  const top = Math.max(...mark.guides.map((g) => g.points[0][1]));
  const bottom = Math.min(...mark.guides.map((g) => g.points.at(-1)[1]));
  const arrowY = top + (bottom - top) * 0.33;
  function atY(points,y) {
    const i = points.findIndex((p,i) => i > 0 && y >= Math.min(p[1],points[i-1][1]) && y <= Math.max(p[1],points[i-1][1]));
    if (i < 1) return points[0][0];
    const [x0,y0] = points[i-1], [x1,y1] = points[i];
    return x0 + (x1-x0) * (y-y0) / (y1-y0 || 1);
  }
  const labelY = top + (bottom - top) * .17;
  const tip = atY(target.points, arrowY),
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
              x={atY(points, labelY)}
              y={labelY}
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
          d={`M${atY(edge.points, arrowY)} ${arrowY}H${tip}m${-wing} ${-wing * 0.72} ${wing} ${wing * 0.72} ${-wing} ${wing * 0.72}`}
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
        <g key={sign} transform={`translate(${(1-sign)*sx} 0) scale(${sign} 1)`}>
          {marks.map((mark, i) => (
            <PleatGuides key={i} mark={mark} />
          ))}
        </g>
      ))}
    </g>
  );
}
