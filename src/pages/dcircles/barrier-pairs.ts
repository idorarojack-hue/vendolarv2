/** One side of a DCircles barrier pair: "Over 2" counts digits above 2, "Under 7" digits below 7. */
export type TBarrierSide = { kind: 'over' | 'under'; digit: number };
export type TBarrierPair = { id: string; left: TBarrierSide; right: TBarrierSide };

/** Over N / Under N+1 split every digit between the two sides; the extra pairs compare two barriers. */
export const BARRIER_PAIRS: TBarrierPair[] = [
    ...Array.from({ length: 9 }, (_, d) => ({
        id: String(d),
        left: { kind: 'over' as const, digit: d },
        right: { kind: 'under' as const, digit: d + 1 },
    })),
    { id: 'over2-over5', left: { kind: 'over', digit: 2 }, right: { kind: 'over', digit: 5 } },
    { id: 'under7-under4', left: { kind: 'under', digit: 7 }, right: { kind: 'under', digit: 4 } },
    { id: 'under7-under5', left: { kind: 'under', digit: 7 }, right: { kind: 'under', digit: 5 } },
];

/** Older saves stored the barrier as a number (4 = Over 4 / Under 5). */
export const findBarrierPair = (saved: unknown): TBarrierPair =>
    BARRIER_PAIRS.find(pair => pair.id === String(saved)) ?? BARRIER_PAIRS[4];

export const sideWins = (side: TBarrierSide, digit: number) =>
    side.kind === 'over' ? digit > side.digit : digit < side.digit;

/** Share of the digits (0-100) that would have won this side. */
export const sidePercent = (side: TBarrierSide, counts: number[]) => {
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (!total) return 0;
    const wins = counts.reduce((sum, count, digit) => (sideWins(side, digit) ? sum + count : sum), 0);
    return (wins / total) * 100;
};
