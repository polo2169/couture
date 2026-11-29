import { fmt } from "./project";
import { garmentOf, POSITIONS } from "./catalog";
import { styledTrouser } from "./models";

export function zipFinish(p, cfg) {
  if (cfg.position === "front" && styledTrouser(p.patternId))
    return cfg.visible ? "Zip apparent" : "Braguette sous patte";
  return cfg.visible ? "Visible" : "Invisible";
}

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
        zipFinish(p, cfg)
    : "Braguette devant";
}
