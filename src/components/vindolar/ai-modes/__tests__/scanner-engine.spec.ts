import {
    buildBotXml,
    evaluateMarket,
    isOneSecondIndex,
    nominalRatio,
    pickBest,
    recoveryFactor,
    tradeLabel,
} from '../scanner-engine';

const market = (symbol: string, digits: number[]) => ({
    symbol,
    name: symbol,
    pip_size: 2,
    quotes: digits.map(digit => 100 + digit / 100),
});
const repeat = (pattern: number[], times: number) => Array.from({ length: times }, () => pattern).flat();

describe('scanner engine', () => {
    it('scores Over and Under by the share of ticks that would have won', () => {
        const [over, under] = evaluateMarket(market('A', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), [1]);
        expect(over).toMatchObject({ contract_type: 'DIGITOVER', barrier: 1, win_share: 80, edge: 0 });
        expect(under).toMatchObject({ contract_type: 'DIGITUNDER', barrier: 8, win_share: 80, edge: 0 });
    });

    it('picks the most lopsided market', () => {
        const even = market('EVEN', repeat([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 4));
        const low = market('LOW', repeat([0, 1, 2, 3, 4, 5, 6, 7, 3, 4], 4));
        const best = pickBest([even, low], [1]);
        expect(best).toMatchObject({ symbol: 'LOW', contract_type: 'DIGITUNDER', barrier: 8, win_share: 100 });
        expect(tradeLabel(best!)).toBe('Under 8');
    });

    it('returns nothing when no market answered', () => {
        expect(pickBest([], [1, 2, 3])).toBeNull();
    });

    it('builds a well-formed bot with the chosen trade and limits', () => {
        const xml = buildBotXml({
            symbol: '1HZ75V',
            contract_type: 'DIGITUNDER',
            barrier: 8,
            stake: 0.5,
            recovery_factor: 2.5,
            take_profit: 5,
            stop_loss: 10,
            currency: 'USD',
        });
        const doc = new DOMParser().parseFromString(xml, 'text/xml');
        expect(doc.querySelector('parsererror')).toBeNull();
        expect(xml).toContain('<field name="SYMBOL_LIST">1HZ75V</field>');
        expect(xml).toContain('<field name="PURCHASE_LIST">DIGITUNDER</field>');
        expect(xml).toContain('has_prediction="true"');
        expect(xml).toContain('<field name="NUM">-10</field>');
        expect(doc.querySelectorAll('block[type="trade_again"]')).toHaveLength(1);
        // Recovery: the factor is in the bot, and the stake is held to the stop-loss room
        expect(xml).toContain('<field name="NUM">2.5</field>');
        expect(xml).toContain('Loss To Recover');
        expect(doc.querySelectorAll('block[type="math_round"]')).toHaveLength(1);
    });

    it('trades 1-second indices only', () => {
        expect(['1HZ10V', '1HZ100V', '1HZ15V'].every(isOneSecondIndex)).toBe(true);
        expect(['R_100', 'R_10', 'JD100', 'RDBULL', 'stpRNG'].some(isOneSecondIndex)).toBe(false);
    });

    it('sizes recovery so one win takes back the chosen share of the loss', () => {
        // Under 7 paying 1.40: a 1.00 loss at 100% needs a 2.50 stake (2.50 x 0.40 = 1.00)
        expect(recoveryFactor(100, 1.4)).toBeCloseTo(2.5);
        expect(recoveryFactor(80, 1.4)).toBeCloseTo(2);
        expect(recoveryFactor(150, 1.4)).toBeCloseTo(3.75);
        expect(nominalRatio({ contract_type: 'DIGITUNDER', barrier: 7 })).toBeCloseTo(1.386, 3);
        expect(nominalRatio({ contract_type: 'DIGITOVER', barrier: 2 })).toBeCloseTo(1.386, 3);
    });

    it('puts the full Under 7 setup ahead of a more lopsided market', () => {
        // 7, 8, 9 weak and fading, and the three most frequent digits are 0, 1, 2
        const older = repeat([7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 0, 1, 2, 0, 1, 2, 3], 3);
        const newer = repeat([0, 1, 2, 3, 4, 5, 6, 0, 1, 2], 6);
        const setup = market('SETUP', [...older, ...newer]);
        const lopsided = market('LOPSIDED', repeat([4, 5, 6, 7, 8, 9, 4, 5, 6, 7], 12));
        const best = pickBest([lopsided, setup], [1, 2, 3]);
        expect(best).toMatchObject({ symbol: 'SETUP', contract_type: 'DIGITUNDER', barrier: 7, is_setup: true });
        // The setup names Under 7 only: scanning another pair does not claim it
        expect(evaluateMarket(setup, [1]).some(candidate => candidate.is_setup)).toBe(false);
    });
});
