import type { Component } from "react-three-game/viewer";

/** Gameplay presentation for all collider shapes on this node. */
export const SurfaceComponent: Component = {
  name: "FPSSurface",
  category: "physics",
  description: "Surface response and radar visibility for this object's colliders.",
  properties: {
    impact: { type: "select", default: "concrete", options: [
      { value: "concrete", label: "Concrete" }, { value: "metal", label: "Metal" },
      { value: "ground", label: "Ground" },
    ] },
    showOnRadar: { type: "boolean", default: true },
  },
};
