import React from "react";

const silhouettes = {
  skirt:
    "M33 17 Q50 20 67 17 Q69 35 72 46 L81 84 Q51 91 19 84 L28 46 Q32 32 33 17Z",
  shirt:
    "M40 14 Q50 21 60 14 L72 19 93 57 83 62 68 39 70 83 Q50 89 30 83 L32 39 17 62 7 57 28 19Z",
  trousers: "M32 14 Q50 17 68 14 L72 34 70 87 54 87 50 46 46 87 30 87 28 35Z",
};
const seams = {
  skirt:
    "M33 22 Q50 25 67 22 M22 80 Q50 86 78 80 M38 23l3 14 2-14m14 0 2 14 3-14",
  shirt:
    "M40 14l-1 12 10-6 10 6 1-12 M50 21v62 M13 54l8 6 M79 60l8-6 M32 79q17 6 36 0",
  trousers:
    "M32 20q18 3 36 0 M49 22v18 M32 24l-3 12 M67 24l4 12 M32 83h13 M55 83h13",
};
export function GarmentArt({ garment, children, className = "" }) {
  return (
    <svg
      className={className}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
    >
      <path
        d={silhouettes[garment]}
        stroke="currentColor"
        strokeWidth="1.5"
        fill="currentColor"
        fillOpacity=".1"
        strokeLinejoin="round"
      />
      <path
        d={seams[garment]}
        stroke="currentColor"
        strokeWidth=".95"
        strokeDasharray="2 1"
        strokeLinecap="round"
      />
      {children}
    </svg>
  );
}
