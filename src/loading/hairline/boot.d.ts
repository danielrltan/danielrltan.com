export interface HairlineReadout {
  textContent: string | null;
}
export interface HairlineHandle {
  set(value: number): void;
  destroy(): void;
}
export declare const boot: {
  name: string;
  means: string;
  rules: number[];
  range: [number, number, number];
  tour: Array<[number, number] | null> | null;
  mount(els: { stage: HTMLElement; svg: SVGSVGElement; read: HairlineReadout }, value: number): HairlineHandle;
};
