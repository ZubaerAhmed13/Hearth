// The little picture of each game.
import { INFO } from "./meta";
import { PIC } from "./pics";
export const Art = ({ k }: { k: string }) => <img src={PIC[`tile_${k}`]} alt="" width={540} height={380} className="art" decoding="async" />;
export const tileBg = (k: string) => ({ background: `radial-gradient(120% 90% at 50% 22%, color-mix(in srgb, ${INFO[k].bg[0]} 82%, #fff), ${INFO[k].bg[0]} 45%, ${INFO[k].bg[1]})` });
