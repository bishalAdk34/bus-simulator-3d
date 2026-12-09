import './ui/styles.css';
import { Game } from './game/Game';

const app = document.getElementById('app')!;
const game = new Game(app);
// handy for debugging in the console
(window as unknown as { game: Game }).game = game;
