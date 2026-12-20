// The themes drawn for this firmware: previews and files.
import christmasScenes from "./assets/christmas.json";
import christmasSheet from "./assets/christmas.png?url";
import robotScenes from "./assets/theme.json";
import robotSheet from "./assets/theme.png?url";

export const PACKS = {
  christmas: { name: "Christmas", sheet: christmasSheet, scenes: christmasScenes, file: "christmas-theme.zip" },
  robot: { name: "Mr. Robot", sheet: robotSheet, scenes: robotScenes, file: "mrrobot-theme.zip" },
};
export type Pack = keyof typeof PACKS;
