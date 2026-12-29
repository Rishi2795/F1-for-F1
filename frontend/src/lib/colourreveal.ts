// The colour reveal used for the photographs on this page: they start grey and dim, then flood with colour (slightly past natural, so it
// "pops") as the scene scrolls into view, settling from a small zoom. Same filter functions in the same order on both ends so it can animate.
export const GREY = { filter: "grayscale(1) brightness(0.55) saturate(1)", scale: 1.12 };
export const COLOUR = { filter: "grayscale(0) brightness(1) saturate(1.25)", scale: 1 };
export const reveal = (i: number) => ({ duration: 1.5, delay: 0.15 + i * 0.16, ease: [0.22, 1, 0.36, 1] as const });
