import React from "react";

const silhouettes = {
  custom: "M24 16h36l16 16v51H24Z",
  dress: "M35 13 43 11Q44 23 50 24Q56 23 57 11L65 13Q62 27 70 34L83 85Q52 94 17 85L30 34Q38 27 35 13Z",
  skirt:
    "M33 17 Q50 20 67 17 Q69 35 72 46 L81 84 Q51 91 19 84 L28 46 Q32 32 33 17Z",
  shirt:
    "M40 14 Q50 21 60 14 L72 19 93 57 83 62 68 39 70 83 Q50 89 30 83 L32 39 17 62 7 57 28 19Z",
  trousers: "M32 14 Q50 17 68 14 L72 34 70 87 54 87 50 46 46 87 30 87 28 35Z",
  waistcoat: "M32 14 41 11 50 40 59 11 68 14Q65 35 75 39L70 74 58 84 50 73 42 84 30 74 25 39Q35 35 32 14Z",
  jacket: "M39 13 45 11 50 27 55 11 61 13 71 18Q76 22 80 39L88 78 78 81 68 47 70 83Q58 88 50 78 43 88 30 83L32 47 22 81 12 78 20 39Q24 23 29 18Z",
};
const seams = {
  custom: "M60 16v16h16 M34 72 40 50Q48 57 55 39L66 55 62 73Z",
  dress: "M42 12Q44 26 50 27Q56 26 58 12 M35 17Q36 30 30 35 M65 17Q64 30 70 35 M20 81Q50 90 80 81",
  skirt:
    "M33 22 Q50 25 67 22 M22 80 Q50 86 78 80 M38 23l3 14 2-14m14 0 2 14 3-14",
  shirt:
    "M40 14l-1 12 10-6 10 6 1-12 M50 21v62 M13 54l8 6 M79 60l8-6 M32 79q17 6 36 0",
  trousers:
    "M32 20q18 3 36 0 M49 22v18 M32 24l-3 12 M67 24l4 12 M32 83h13 M55 83h13",
  waistcoat: "M42 17l10 29-3 27 M31 57l12-3m14 0 12 3 M50 48v1m0 8v1m0 8v1",
  jacket: "M41 14l-6 14 6 1-4 5 14 19 11-19-4-5 6-1-6-14 M51 53l-2 24 M31 61l12-2m14 0 12 2 M56 40l10-2",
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
