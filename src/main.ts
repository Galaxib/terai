import { mount } from 'svelte';
import './themes.css';
import './app.css';
import App from './App.svelte';
import { hydrateLocalState } from './lib/session';
import { installErrorLogging, logInfo } from './lib/logger';

installErrorLogging();

const target = document.getElementById('app');
if (!target) throw new Error('Missing #app root');

// Load saved theme/profile settings before the first render so the theme
// applied by the pre-paint script in index.html is not overwritten.
hydrateLocalState();

const app = mount(App, { target });
logInfo('app', 'UI mounted');

export default app;
