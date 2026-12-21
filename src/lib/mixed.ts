import { variants, type Variant } from "./variants";
export type Mix = {
  order: Variant[];
  length: 1 | 3 | 6 | "orbit";
  random: boolean;
};
export type Rotation = Mix & { hand: number; limit: number; next: Variant };
export type Mode = Variant | "mixed" | "blackjack" | "baccarat";
export const defaultMix: Mix = {
  order: [...variants],
  length: 6,
  random: false,
};

export function rotation(
  config: Mix,
  current: Variant,
  seats: number,
  rng = Math.random,
): Rotation {
  const { order, length, random } = config;
  if (
    order.length < 2 ||
    !order.includes(current) ||
    new Set(order).size !== order.length ||
    order.some((v) => !variants.includes(v))
  )
    throw Error("rotation");
  const choices = order.filter((v) => v !== current);
  const next = random
    ? choices[Math.floor(rng() * choices.length)]
    : order[(order.indexOf(current) + 1) % order.length];
  return {
    order,
    length,
    random,
    hand: 1,
    limit: length === "orbit" ? seats : length,
    next,
  };
}
export function rotate(m: Rotation, seats: number, rng = Math.random) {
  return m.hand < m.limit
    ? { ...m, hand: m.hand + 1 }
    : rotation(m, m.next, seats, rng);
}
