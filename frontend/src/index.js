/* The website lives in src/arena. It draws itself into the page in index.html. */
import { start, hook } from './arena/app.js';
import { standings, share } from './arena/pages.js';

hook.standings = standings;
hook.share = share;
start();
