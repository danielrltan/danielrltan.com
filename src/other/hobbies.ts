import { outBackSoft, seg } from "../seams/curves";

export interface Hobby {
  id: string;
  file: string;
  label: string;
  caption: string;
}

export const HOBBIES: readonly Hobby[] = [
  { id: "belt",     file: "glove.glb",    label: "Kickboxing",   caption: "gloves up, the discipline of throwing a clean combination and taking the hit." },
  { id: "piano",    file: "piano.glb",    label: "Piano",        caption: "an hour at the keys before anyone else is up." },
  { id: "pc",       file: "gpu.glb",      label: "Workstation",  caption: "the desk is the workshop is the lab is the rabbit hole." },
  { id: "shoe",     file: "boot.glb",     label: "Fashion",      caption: "a fit is a sentence. Punctuation matters." },
  { id: "keyboard", file: "keyboard.glb", label: "Keyboards",    caption: "tactile under the fingers, loud in the room. on purpose." },
  { id: "cursor",   file: "cursor.glb",   label: "Design",       caption: "obsession over the line weight no one will ever notice." },
  { id: "car",      file: "car.glb",      label: "Cars",         caption: "spool, whistle, dump: the soundtrack of a good morning." },
  { id: "yarn",     file: "donut.glb",    label: "3D Modelling", caption: "started with the Blender donut, stayed for the topology." },
  { id: "luggage",  file: "luggage.glb",  label: "Travel",       caption: "the carry-on is packed by Thursday for a Saturday I haven't booked." },
  { id: "ski",      file: "ski.glb",      label: "Skiing",       caption: "blue light, edges biting, the mountain quiet under it all." },
];

export interface HobbiesMotion {
  arrival: number;
  doors: number;
  labels: number;
  depthK: number;
  D: number;
  ranks: number[];
  maxYOffset: number;
}

export const hobbiesMotion: HobbiesMotion = {
  arrival: 1,
  doors: 0,
  labels: 0,
  depthK: 1.3,
  D: 0,
  ranks: [0, 1],
  maxYOffset: 0,
};

const WAVE_LAG = 0.35;
const WAVE_SPAN = 0.65;
export function arrivalOf(rank: number, arrival: number): number {
  return seg(arrival, WAVE_LAG * rank, WAVE_LAG * rank + WAVE_SPAN);
}

export function liftOf(rank: number, arrival: number): number {
  return 1 - outBackSoft(arrivalOf(rank, arrival));
}

const LABEL_LAG = 0.7;
const LABEL_SPAN = 0.3;
export function labelOf(rank: number, labels: number): number {
  return seg(labels, LABEL_LAG * rank, LABEL_LAG * rank + LABEL_SPAN);
}

let wake: (() => void) | null = null;
export function setHobbiesWake(f: (() => void) | null): void {
  wake = f;
}

export function refreshHobbiesMirror(): void {
  const m = hobbiesMotion;
  let max = -Infinity;
  for (const r of m.ranks) max = Math.max(max, liftOf(r, m.arrival));
  m.maxYOffset = m.D * max;
}

export function hobbiesChanged(): void {
  refreshHobbiesMirror();
  wake?.();
}

if (typeof window !== "undefined") {
  (window as Window & { __hobbies?: HobbiesMotion }).__hobbies = hobbiesMotion;
}
