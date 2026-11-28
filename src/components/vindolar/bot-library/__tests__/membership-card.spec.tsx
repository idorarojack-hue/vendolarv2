import { fireEvent, render, screen } from '@testing-library/react';
import { TStoredBot } from '@/services/vindolar/free-bots-schema';
import { fromMembershipDraft, MembershipCard, membershipAction, toMembershipDraft } from '../membership-card';

jest.mock('@deriv-com/translations', () => ({
    localize: (text: string) => text,
}));

const base: TStoredBot = {
    id: 'b',
    name: 'AI Version Two',
    description: 'Digit bot',
    contract_label: '',
    market_label: '',
};

const renderCard = (bot: TStoredBot, is_owner = false) => {
    const onView = jest.fn();
    const onPurchaseWithoutLink = jest.fn();
    render(
        <MembershipCard
            bot={bot}
            is_owner={is_owner}
            loading={false}
            onView={onView}
            onPurchaseWithoutLink={onPurchaseWithoutLink}
        />
    );
    return { onView, onPurchaseWithoutLink };
};

describe('MembershipCard', () => {
    it('shows the card details and links Purchase to the purchase link', () => {
        renderCard({
            ...base,
            membership: {
                tag: 'AI Version Two',
                highlight: '96%',
                highlight_label: 'Accuracy',
                features: ['Adaptive Stake Management'],
                action: 'purchase',
                purchase_url: 'https://example.com/buy',
            },
        });
        expect(screen.getByText('96%')).toBeInTheDocument();
        expect(screen.getByText('On request')).toBeInTheDocument();
        expect(screen.getByText('Adaptive Stake Management')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Purchase/ })).toHaveAttribute('href', 'https://example.com/buy');
    });

    it('asks users to contact the owner when there is no purchase link', () => {
        const { onPurchaseWithoutLink } = renderCard({ ...base, membership: { action: 'purchase', price: '50' } });
        expect(screen.getByText('50')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Purchase/ }));
        expect(onPurchaseWithoutLink).toHaveBeenCalled();
    });

    it('opens the bot for View cards, and has no button for display-only cards', () => {
        const { onView } = renderCard({ ...base, xml: '<xml/>', membership: { action: 'view' } });
        fireEvent.click(screen.getByRole('button', { name: 'View bot' }));
        expect(onView).toHaveBeenCalled();
    });

    it('has no button for display-only cards', () => {
        renderCard({ ...base, xml: '<xml/>', membership: { action: 'display' } });
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('blocks the button for users but not for the owner', () => {
        renderCard({ ...base, blocked: true, membership: { action: 'purchase', purchase_url: 'https://example.com' } });
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Blocked/ })).toBeDisabled();
    });

    it('treats bots published before cards existed as View cards', () => {
        expect(membershipAction({ ...base, xml: '<xml/>' })).toBe('view');
        expect(membershipAction(base)).toBe('display');
    });

    it('turns the form draft into a clean card', () => {
        const draft = toMembershipDraft(undefined, true);
        expect(draft.action).toBe('purchase');
        expect(
            fromMembershipDraft({ ...draft, tag: '  ', price: ' 30 ', features_text: 'One\n\n Two ', featured: false })
        ).toEqual({ action: 'purchase', price: '30', features: ['One', 'Two'] });
    });
});
