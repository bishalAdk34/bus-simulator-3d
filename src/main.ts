import './ui/styles.css';
import { Game } from './game/Game';
import { runStandalone } from './scenery/lakeside/standalone';

const app = document.getElementById('app')!;
const lakeside = new URLSearchParams(location.search).get('lakeside');
if (lakeside) {
  // ?lakeside=view|record: just the Pokhara Lakeside flythrough, no game (for recording the video)
  runStandalone(lakeside, app);
} else {
  const game = new Game(app);
  // handy for debugging in the console
  (window as unknown as { game: Game }).game = game;
}
