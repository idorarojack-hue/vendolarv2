import { buildBotXml, evaluateMarket, pickBest, tradeLabel } from '../scanner-engine';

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
            multiplier: 2,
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
    });
});
