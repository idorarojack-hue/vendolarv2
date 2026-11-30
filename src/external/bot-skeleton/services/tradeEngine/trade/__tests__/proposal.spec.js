import ProposalMixin from '../Proposal';
import { proposalsReady } from '../state/actions';

let onProposal;

jest.mock('../../../api/api-base', () => ({
    api_base: {
        api: {
            onMessage: () => ({
                subscribe: handler => {
                    onProposal = handler;
                    return { unsubscribe: () => {} };
                },
            }),
            send: jest.fn(),
        },
        pushSubscription: jest.fn(),
    },
}));

class Engine {
    constructor() {
        this.data = { proposals: [] };
        this.store = { dispatch: jest.fn() };
        this.startPromise = Promise.resolve();
    }

    getPurchaseReference() {
        return 'ref-1';
    }
}

const Proposal = ProposalMixin(Engine);
const template = {
    contract_type: 'DIGITUNDER',
    passthrough: { contract_type: 'DIGITUNDER', purchase_reference: 'ref-1' },
};
const quote = { id: 'q-1', payout: 9.36, ask_price: 7.6 };

const setUp = () => {
    const engine = new Proposal();
    engine.proposal_templates = [template];
    engine.observeProposals();
    return engine;
};

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('proposals on the current Deriv API', () => {
    it('get ready when the passthrough comes back only inside echo_req', async () => {
        const engine = setUp();
        onProposal({
            data: { msg_type: 'proposal', proposal: quote, echo_req: { passthrough: template.passthrough } },
        });
        await flush();
        expect(engine.store.dispatch).toHaveBeenCalledWith(proposalsReady());
        // The bot can now pick the quote it asked for and buy it.
        expect(engine.selectProposal('DIGITUNDER')).toEqual({ id: 'q-1', askPrice: 7.6 });
    });

    it('still work when the passthrough is at the top level (older API)', async () => {
        const engine = setUp();
        onProposal({ data: { msg_type: 'proposal', proposal: quote, passthrough: template.passthrough } });
        await flush();
        expect(engine.store.dispatch).toHaveBeenCalledWith(proposalsReady());
    });
});
