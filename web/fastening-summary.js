import { fmt } from "./project";
import { garmentOf, POSITIONS } from "./catalog";
export function classicZip(p) {
  if (
    garmentOf(p) !== "skirt" ||
    p.settings.zipConfig ||
    p.settings.buttonConfig
  )
    return null;
  return {
    position: p.settings.fly ? "front" : "back",
    length: Math.min(
      20,
      Math.max(9, p.measures.hipDepth - (p.settings.waistband ? 3 : 0) + 2),
    ),
    visible: !!p.settings.fly,
  };
}
export function fasteningSummary(p, button) {
  const classic = !button && classicZip(p);
  if (classic)
    return (
      fmt(classic.length) +
      " cm · " +
      POSITIONS[classic.position] +
      " · Pose classique"
    );
  if (!p.settings[button ? "buttons" : "fly"]) return "Ajouter";
  if (button) {
    const cfg = p.settings.buttonConfig;
    return cfg
      ? cfg.count +
          " · " +
          POSITIONS[cfg.position] +
          " · " +
          (cfg.mode === "opening" ? "Ouvrants" : "Décoratifs")
      : "Pose classique";
  }
  const cfg = p.settings.zipConfig;
  return cfg
    ? fmt(cfg.length) +
        " cm · " +
        POSITIONS[cfg.position] +
        " · " +
        (cfg.visible ? "Visible" : "Invisible")
    : "Braguette devant";
}
