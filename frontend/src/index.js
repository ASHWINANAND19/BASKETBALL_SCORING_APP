/* The website lives in src/arena. It draws itself into the page in public/index.html; React isn't used, react-scripts only bundles it. */
import { start, hook } from './arena/app.js';
import { standings, share } from './arena/pages.js';

hook.standings = standings;
hook.share = share;
start();
