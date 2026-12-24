const SECTIONS_CONFIG = [
  { bit: 1, label: "А" },
  { bit: 2, label: "Б" },
  { bit: 4, label: "Бустер" },
];

export const hasMaskBit = (mask, bit) => Math.floor((mask || 0) / bit) % 2 === 1;
export const activeSections = (mask) =>
  SECTIONS_CONFIG.filter(({ bit }) => hasMaskBit(mask, bit));
