import { RefObject, useEffect, useState } from 'react';

/**
 * Whether an element is on (or near) the screen. Used to stop redrawing live cards that are scrolled away.
 * Browsers without IntersectionObserver count everything as visible.
 */
export const useInView = (ref: RefObject<Element>, rootMargin = '200px') => {
    const [in_view, setInView] = useState(() => typeof IntersectionObserver === 'undefined');

    useEffect(() => {
        const element = ref.current;
        if (!element || typeof IntersectionObserver === 'undefined') return undefined;
        const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref, rootMargin]);

    return in_view;
};
