// Stations run from the waistband to the foot of the zipper.
export function zipperPosition(finish) {
  return Number.isFinite(finish?.zipPosition)
    ? Math.max(0, Math.min(1, finish.zipPosition)) : finish?.closed === false ? 0 : 1;
}

export function buttonFastened(finish, index) {
  return finish?.buttonStates?.[index] ?? (finish?.closed !== false);
}

export function closureGeometry({closed, buttonStates, zipPosition, ...shape}) {
  return shape;
}
