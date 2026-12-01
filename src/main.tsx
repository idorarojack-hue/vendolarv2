import { configure } from 'mobx';
import ReactDOM from 'react-dom/client';
import { AuthWrapper } from './app/AuthWrapper';
// Removed AnalyticsInitializer import - analytics dependency removed
// See migrate-docs/ANALYTICS_IMPLEMENTATION_GUIDE.md for re-implementation
import { startDevtoolsGuard } from './utils/devtools-guard';
import { performVersionCheck } from './utils/version-check';
import { initViewMode } from './utils/view-mode';
import './styles/index.scss';

// Phones that chose "Desktop view" get it back before the first paint.
initViewMode();

// Blocks the page while browser developer tools (Inspect) are open. Off on localhost.
startDevtoolsGuard();

// Configure MobX to handle multiple instances in production builds
configure({ isolateGlobalState: true });

// Perform version check FIRST - before any other operations
performVersionCheck();

// Removed AnalyticsInitializer() call - analytics dependency removed

ReactDOM.createRoot(document.getElementById('root')!).render(<AuthWrapper />);
